import { ROCKET_BARRAGE_ROCKETS } from "../config.js";
import { KIND, TERRAIN } from "../protocol.js";

const SPACING = 24;
const BACKBLAST = [[-8, 1, 4], [2, 5, 9], [11, -4, 15]];
const SMALL = [[8, 5, 0]];
const LARGE = [[-11, -4, 0], [9, 6, 0]];
const VEHICLES = new Set([KIND.SCOUT_CAR, KIND.COMMAND_CAR, KIND.TANK, KIND.ROCKET_LAUNCHER]);

// Scorches are local to one map and recipient. Keep only a seed and pose for
// cold, offscreen burns. Rebuild their exact geometry when the camera returns.
export class GrassFires {
  constructor(pixi, layer) {
    this.pixi = pixi;
    this.layer = layer;
    this.cells = new Map();
    this.patches = new Set();
  }

  reset() {
    for (const p of this.patches) p.graphics?.destroy();
    this.patches.clear();
    this.cells.clear();
  }

  update(map, shells, decals, now, fog, bounds, graphics) {
    if (!map) return;
    const wet = map.weather === "rain" || map.weather === "storm" || map.rainIntensity > 0;
    for (const shot of shells) {
      if (!shot.rocket || now < shot.createdAt || !Number.isFinite(shot.shooterX + shot.shooterY)) continue;
      const angle = shot.facing ?? Math.atan2(shot.toY - shot.fromY, shot.toX - shot.fromX);
      this.ignite(map, shot.shooterX - 46 * Math.cos(angle), shot.shooterY - 46 * Math.sin(angle),
        angle + Math.PI, now, wet, fog, shot);
    }
    for (const d of decals ?? []) {
      if (d.decalClass !== "scorch" && d.decalClass !== "buildingScorch") continue;
      const live = d.deathEntityId > 0 && !d.quietWreck && VEHICLES.has(d.kind);
      this.ignite(map, d.x, d.y, 0, now, wet, fog, null, live ? d.kind : null);
    }
    for (const p of this.patches) {
      if (wet || now >= p.end) p.flames = null;
      if (p.shots && now - p.start > 8000) p.shots = null;
      if (bounds && (p.x < bounds.left - 40 || p.x > bounds.right + 40 ||
          p.y < bounds.top - 40 || p.y > bounds.bottom + 40)) {
        p.graphics?.destroy();
        p.graphics = null;
        continue;
      }
      const progress = p.jet ? p.count / ROCKET_BARRAGE_ROCKETS : 1;
      const darkness = p.jet ? .14 + .86 * progress : Math.min(1, .25 + (now - p.start) / 1600);
      if (!p.graphics || p.darkness !== darkness) {
        p.graphics ??= this.layer.addChildAt(new this.pixi.Graphics(), 0);
        drawAsh(p.graphics.clear(), p, progress, darkness);
        p.darkness = darkness;
      }
      if (!p.flames) continue;
      for (const flame of p.flames) {
        if (flame.born == null || !visible(fog, map, flame.x, flame.y)) continue;
        drawFlame(graphics, flame, now - flame.born);
      }
    }
  }

  ignite(map, x, y, angle, now, wet, fog, shot, kind) {
    const tx = Math.floor(x / map.tileSize), ty = Math.floor(y / map.tileSize);
    if (!(tx >= 0 && ty >= 0 && tx < map.width && ty < map.height)) return;
    if (shot && !visible(fog, map, x, y)) return;
    const stride = Math.ceil(map.width * map.tileSize / SPACING) + 2;
    const key = Math.floor(y / SPACING) * stride + Math.floor(x / SPACING);
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        const nearby = this.cells.get(key + row * stride + col);
        if (!nearby) continue;
        for (const p of nearby) {
          if ((p.x - x) ** 2 + (p.y - y) ** 2 >= SPACING ** 2) continue;
          if (shot && p.shots && p.from === shot.from && now - p.start <= 8000) {
            addRocket(p, shot, now);
          }
          return;
        }
      }
    }
    // History and non-explosive wrecks already have a durable decal. They
    // block a later ignition without replaying the death or painting it twice.
    let bucket = this.cells.get(key);
    if (!bucket) this.cells.set(key, bucket = []);
    const grass = map.terrain[ty * map.width + tx] === TERRAIN.GRASS;
    if (!grass || (!shot && (!kind || !visible(fog, map, x, y)))) {
      if (!shot) bucket.push({ x, y });
      return;
    }
    const p = {
      x, y, c: Math.cos(angle), s: Math.sin(angle), jet: !!shot, start: now,
      from: shot?.from, shots: shot ? new Set() : null, count: 0, end: now + 23000,
    };
    bucket.push(p);
    this.patches.add(p);
    if (!wet) {
      const spots = shot ? BACKBLAST : kind === KIND.SCOUT_CAR ? SMALL : LARGE;
      const random = generator(p);
      // Continue the same seeded sequence after the 150 four-sample ash flecks.
      for (let i = 0; i < 600; i++) random();
      p.flames = spots.map(([u, v, threshold]) => ({
        x: Math.round(x + p.c * u - p.s * v), y: Math.round(y + p.s * u + p.c * v),
        threshold, born: shot ? null : now, phase: random() * 100,
        life: 11500 + random() * 3000, size: 5 + random() * 2,
      }));
    }
    if (shot) addRocket(p, shot, now);
  }
}

function visible(fog, map, x, y) {
  return !fog || fog.isVisible(Math.floor(x / map.tileSize), Math.floor(y / map.tileSize));
}

function addRocket(p, shot, now) {
  if (p.count >= ROCKET_BARRAGE_ROCKETS) return;
  p.shots.add(shot.flightId ?? shot.createdAt);
  if (p.count === p.shots.size) return;
  p.count = p.shots.size;
  if (!p.flames) return;
  for (const flame of p.flames) {
    if (p.count === flame.threshold) flame.born = now;
  }
}

function generator(p) {
  let seed = Math.floor(p.x * 753 + p.y * 951);
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function drawAsh(g, p, progress, darkness) {
  const random = generator(p);
  for (let i = 0; i < 150; i++) {
    const angle = i * 2.4 + random() * .48, radius = Math.sqrt((i + 1) / 150);
    const u = Math.cos(angle) * radius * (p.jet ? 20 : 30);
    const v = Math.sin(angle) * radius * (p.jet ? 12 + u * .34 : 21);
    const x = Math.round(p.x + p.c * u - p.s * v), y = Math.round(p.y + p.s * u + p.c * v);
    const width = 2 + random() * 6, height = 1 + random() * 3;
    const opacity = (.2 + random() * .32) * (1 - i / 190);
    const distance = (x - p.x) * p.c + (y - p.y) * p.s;
    const spread = p.jet ? Math.min(1, Math.max(0, (progress * 40 - distance - 10) / 10)) : 1;
    if (spread) g.rect(x - width / 2, y - height / 2, width, height)
      .fill({ color: 0x191510, alpha: opacity * darkness * spread });
  }
}

function drawFlame(g, q, t) {
  if (t < 0 || t > q.life) return;
  const f = Math.floor(t / 83) + q.phase;
  const strength = Math.min(1, t / 380, (q.life - t) / 3400);
  const h = Math.round(q.size * strength * (.93 + .29 * Math.sin(f * 1.23) + .23 * Math.sin(f * .52)));
  if (!h) return;
  const { x, y } = q;
  g.ellipse(x, y, 6, 3).fill({ color: 0xff5905, alpha: .065 * strength });
  for (let j = 0; j < h; j++) {
    const u = j / h, dx = Math.round(u * (1.2 * Math.sin(f * .64 - j * .53) + 1));
    const w = Math.round(1.65 * (1 - u));
    g.rect(x + dx - w, y - j - 1, 2 * w + 1, 1).fill(u < .27 ? 0xff6506 : u < .62 ? 0xff9412 : 0xf74708);
    if (j < h * .58) g.rect(x + dx - Math.max(0, w - 1), y - j - 1, Math.max(1, 2 * w - 1), 1)
      .fill(j === 0 ? 0xfff1a0 : 0xffd431);
  }
  const spark = Math.floor(f) % 19;
  if (spark < 7 && strength > .5) g.rect(x + Math.round(spark * .6), y - h - spark - 1, 1, 1).fill(0xffbb32);
}
