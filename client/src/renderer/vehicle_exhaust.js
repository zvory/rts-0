import { ExhaustBatch } from "./exhaust_batch.js";
import { damageTier } from "./vehicle_damage.js";
import { KIND } from "../protocol.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { rocketMount } from "./rocket_truck_flight.js";

const engines = new Map([
  [KIND.TANK, { rear: 25, side: 9, scale: 1.15 }],
  [KIND.SCOUT_CAR, { rear: 21, side: 6, scale: 0.85 }],
  [KIND.COMMAND_CAR, { rear: 21, side: 6, scale: 0.85 }],
  [KIND.ROCKET_LAUNCHER, { rear: 28, side: 7, scale: 1 }],
]);

function smokeTexture(pixi) {
  const canvas = createWorkerSafeCanvas(64, 64);
  const ctx = canvas.getContext("2d");
  const haze = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  haze.addColorStop(0, "#fff");
  haze.addColorStop(0.48, "#ffffffac");
  haze.addColorStop(1, "#ffffff00");
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, 64, 64);
  return pixi.Texture.from(canvas);
}

export class VehicleExhaust {
  constructor(pixi, layer, renderer) {
    if (pixi?.VERSION === "8.19.0" && renderer?.renderPipes) this.batch = new ExhaustBatch(pixi, layer, renderer);
    this.pixi = pixi;
    this.layer = layer;
    this.trails = new Map();
    this.pool = [];
    this.used = 0;
    this.frame = 0;
  }

  puff(x, y, radius, tint, alpha) {
    if (alpha < 0.01) return;
    if (this.batch) {
      this.texture ??= smokeTexture(this.pixi);
      this.batch.push(this.texture, x, y, radius, tint, alpha);
      return;
    }
    let sprite = this.pool[this.used++];
    if (!sprite) {
      this.texture ??= smokeTexture(this.pixi);
      sprite = new this.pixi.Sprite(this.texture);
      sprite.anchor.set(0.5);
      this.layer.addChild(sprite);
      this.pool.push(sprite);
    }
    sprite.visible = true;
    sprite.position.set(x, y);
    sprite.scale.set(radius / 32);
    sprite.tint = tint;
    sprite.alpha = alpha;
  }

  update(entities, shots, now, project) {
    if (this.batch) this.batch.used = 0;
    const previouslyVisible = this.used;
    this.used = 0;
    if (now < this.lastTime) this.trails.clear();
    this.lastTime = now;
    this.frame++;
    for (const e of entities) {
      const engine = engines.get(e.kind);
      if (!engine || e.visionOnly || e.hp === 0) continue;
      let trail = this.trails.get(e.id);
      if (!trail) {
        trail = { x: e.x, y: e.y, moved: -Infinity, next: now + (e.id * 137) % 500, puffs: [] };
        this.trails.set(e.id, trail);
      }
      trail.frame = this.frame;
      if (Math.hypot(e.x - trail.x, e.y - trail.y) > 0.1) {
        if (now - trail.moved > 100) trail.next = now;
        trail.moved = now;
        trail.x = e.x;
        trail.y = e.y;
      }
      const moving = now - trail.moved < 100;
      const tier = damageTier(e);
      if (tier >= 2) this.engineSmoke(e, tier, now, engine.scale, project);
      if (now >= trail.next) {
        const angle = e.facing || 0;
        const c = Math.cos(angle), s = Math.sin(angle);
        const origin = project(e, {
          x: e.x - c * engine.rear - s * engine.side,
          y: e.y - s * engine.rear + c * engine.side - 3,
        });
        const wobble = Math.sin(now * 0.027 + e.id) * 4;
        const push = moving ? 13 : 5;
        trail.puffs.push({ ...origin, born: now, moving,
          dx: -c * push - s * wobble + 4, dy: -s * push + c * wobble - 13 });
        trail.next = now + (moving ? 90 : 540);
      }
      while (trail.puffs.length && now - trail.puffs[0].born >= 580) trail.puffs.shift();
      for (const p of trail.puffs) {
        const t = (now - p.born) / 580;
        const size = engine.scale * (p.moving ? 1 : 0.72);
        this.puff(p.x + p.dx * t, p.y + p.dy * t, size * (5 + 12 * t),
          0x454646, (p.moving ? 0.55 : 0.32) * (1 - t));
      }
    }
    for (const [id, trail] of this.trails) {
      if (trail.frame !== this.frame) this.trails.delete(id);
    }
    for (const shot of shots) {
      const t = (now - shot.createdAt) / 440;
      if (!shot.rocket || t < 0 || t >= 1 || !this.trails.has(shot.from)) continue;
      const mount = rocketMount(shot, project);
      const c = Math.cos(mount.angle), s = Math.sin(mount.angle);
      for (let i = -1; i <= 1; i++) {
        const distance = 6 + (29 + i * 8) * t * (2 - t);
        const spread = i * 9 * t;
        this.puff(mount.x - c * distance - s * spread, mount.y - s * distance + c * spread - 7 * t,
          6 + 16 * t, i === 0 ? 0xffeed5 : 0xd6d3c8, 0.59 * (1 - t) ** 1.5);
      }
    }
    this.batch?.finish();
    for (let i = this.used; i < previouslyVisible; i++) this.pool[i].visible = false;
  }

  // Bounded independently of fire rate. Reuse exhaust sprites and its
  // texture, with a short rising plume distinct from tactical smoke.
  engineSmoke(e, tier, now, scale, project) {
    const critical = tier === 3;
    const facing = e.facing || 0;
    const offset = e.kind === KIND.TANK ? -23 : e.kind === KIND.ROCKET_LAUNCHER ? 21 : 14;
    const origin = project(e, {
      x: e.x + offset * Math.cos(facing),
      y: e.y + offset * Math.sin(facing) - 11,
    });
    const count = critical ? 5 : 4;
    const phase = now / 1150 + e.id * .37;
    for (let i = 0; i < count; i++) {
      const age = (phase + i / count) % 1;
      const rise = age * scale;
      const drift = 10 + 6 * Math.sin(phase * 3 + i);
      this.puff(origin.x + drift * rise, origin.y - rise * (critical ? 63 : 52),
        scale * (6 + age * (critical ? 19 : 15)), critical ? 0x201d1b : 0x2c2927,
        Math.min(1, age * 9) * (1 - age) * (critical ? 1 : .92));
    }
  }

  destroy() {
    this.batch?.destroy();
    for (const sprite of this.pool) sprite.destroy();
    this.texture?.destroy(true);
    this.pool.length = 0;
    this.trails.clear();
  }
}
