import { MORTAR_IMPACT_DURATION_MS, MORTAR_INNER_RADIUS_TILES } from "../config.js";
import { loadWorkerSafeTexture } from "./raster_primitives.js";

// scripts/art/compact-impact.mjs bakes three 30-frame variants and one glow mask.
const CELL = 96;
const FRAMES = 30;
const GLOW = 3 * FRAMES;

export class CompactImpacts {
  constructor(pixi, renderer, load = loadWorkerSafeTexture) {
    this.pixi = pixi;
    this.renderer = renderer;
    this.layer = renderer.layers.feedback;
    this.frames = [];
    this.pool = [];
    this.panzerfaustPool = [];
    this.lights = [];
    this.used = 0;
    renderer._trackVisualAsset("compact-impact", load(pixi, "/assets/effects/compact-impact.png").then(sheet => {
      if (this.destroyed) {
        sheet.destroy(true);
        return null;
      }
      this.sheet = sheet;
      return sheet;
    }), { source: "compactImpact", required: false });
  }

  frame(index) {
    return this.frames[index] ??= new this.pixi.Texture({
      source: this.sheet.source,
      frame: new this.pixi.Rectangle(index % 10 * CELL, Math.floor(index / 10) * CELL, CELL, CELL),
    });
  }

  sprite(texture) {
    const sprite = new this.pixi.Sprite(texture);
    sprite.anchor.set(0.5);
    this.layer.addChild(sprite);
    return sprite;
  }

  update(impacts, now, tileSize) {
    return this.updatePool(this.pool, impacts, now, tileSize);
  }

  updatePanzerfaust(impacts, now) {
    // A direct hit has no splash radius. Keep it smaller than the 24 px HE minimum.
    return this.updatePool(this.panzerfaustPool, impacts, now, null);
  }

  updatePool(pool, impacts, now, tileSize) {
    if (!this.sheet) return false;
    let count = 0;
    for (const impact of impacts) {
      const age = now - impact.createdAt;
      if (!(age >= 0 && age < MORTAR_IMPACT_DURATION_MS)) continue;
      this.renderer._night?.flashes.push([impact.x, impact.y, tileSize === null ? 62 : 112, 1.82, age, 370]);
      const radius = tileSize === null ? 18 : Math.max(MORTAR_INNER_RADIUS_TILES * tileSize + 8, impact.radiusTiles * tileSize);
      const wall = tileSize === null && Number.isFinite(impact.normal);
      const index = (wall ? 100 : (impact.seed >>> 0) % 3 * FRAMES) + Math.floor(age * FRAMES / MORTAR_IMPACT_DURATION_MS);
      const texture = this.frame(index);
      if (!pool[count]) {
        const glow = this.sprite(this.frame(GLOW));
        glow.blendMode = "screen";
        const burst = this.sprite(texture);
        burst.alpha = 0.5;
        pool.push({ glow, burst });
      }
      const { glow, burst } = pool[count++];
      burst.anchor.set(wall ? 22 / CELL : 0.5, 0.5);
      burst.rotation = wall ? impact.normal : 0;
      burst.alpha = wall ? 0.88 : 0.5;
      burst.visible = true;
      burst.texture = texture;
      burst.position.set(impact.x, impact.y);
      // One atlas pixel spans 64 / 39.552 world pixels at the reference radius.
      burst.scale.set(radius / 39.552);
      glow.visible = age < 245;
      if (glow.visible) {
        glow.position.set(impact.x, impact.y);
        glow.scale.set(radius * 3.57 / CELL);
        glow.alpha = 0.25 * (1 - age / 245) ** 1.7;
      }
    }
    for (; count < pool.length; count++) {
      pool[count].glow.visible = pool[count].burst.visible = false;
    }
    return true;
  }

  resetLights() {
    for (const light of this.lights) light.visible = false;
    this.used = 0;
  }

  muzzleLight(x, y, radius, age) {
    if (!this.sheet || age >= 165) return;
    const light = this.lights[this.used++] ??= this.sprite(this.frame(GLOW));
    light.visible = true;
    light.blendMode = "screen";
    light.position.set(x, y);
    light.scale.set(radius * 8 / CELL);
    light.alpha = 0.52 * (1 - age / 165) ** 1.6;
  }

  destroy() {
    for (const light of this.lights) light.destroy();
    this.destroyed = true;
    for (const { glow, burst } of [...this.pool, ...this.panzerfaustPool]) {
      glow.destroy();
      burst.destroy();
    }
    for (const frame of this.frames) frame?.destroy();
    this.sheet?.destroy(true);
    this.sheet = null;
  }
}
