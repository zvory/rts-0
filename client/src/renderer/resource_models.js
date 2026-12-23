import { KIND } from "../protocol.js";
import { loadWorkerSafeTexture } from "./raster_primitives.js";

// scripts/art/bake-resources.mjs stores adjacent body and owner-paint cells.
const CELL = 156;
const COLUMNS = 13;
const MINE = 72;
const REST = MINE + 6;
const STEEL = REST + 1;
const OIL = STEEL + 1;

export function extractorPose(entity, now, constructing) {
  const pump = entity.kind === KIND.PUMP_JACK;
  if (constructing || entity.extractorActive !== true) return pump ? 0 : REST;
  const tick = Math.floor(now * 0.03) + entity.id * 13;
  return pump ? tick % MINE : MINE + tick % 6;
}

export class ResourceModels {
  constructor(pixi, renderer, load = loadWorkerSafeTexture) {
    this.pixi = pixi;
    this.frames = [];
    const ready = load(pixi, "/assets/rigs/resource-machinery/models.png").then(sheet => {
      if (this.destroyed) {
        sheet.destroy(true);
        return null;
      }
      sheet.source.scaleMode = "linear";
      this.sheet = sheet;
      return sheet;
    });
    renderer._trackVisualAsset("resource-models", ready, { required: false });
  }

  frame(index) {
    return this.frames[index] ??= new this.pixi.Texture({
      source: this.sheet.source,
      frame: new this.pixi.Rectangle(index % COLUMNS * CELL, Math.floor(index / COLUMNS) * CELL, CELL, CELL),
    });
  }

  deposit(g, kind, scale) {
    const half = 32 * scale;
    const texture = this.frame(2 * (kind === KIND.OIL ? OIL : STEEL));
    g.context.texture(texture, 0xffffff, -half, -half, 2 * half, 2 * half);
  }

  extractor(renderer, e, tint, now, constructing) {
    const pose = extractorPose(e, now, constructing);
    const key = `extractor|${pose}|${tint}`;
    const g = renderer._staticSlot("buildings", e.id, key);
    g.position.set(e.x, e.y);
    g.alpha = constructing ? 0.45 : 1;
    if (!g.rtsStaticRedraw) return;
    g.context.texture(this.frame(2 * pose), 0xffffff, -32, -32, 64, 64);
    g.context.texture(this.frame(2 * pose + 1), tint, -32, -32, 64, 64);
    g.rtsStaticRenderKey = key;
  }

  destroy() {
    this.destroyed = true;
    for (const frame of this.frames) frame?.destroy();
    this.frames.length = 0;
    this.sheet?.destroy(true);
    this.sheet = null;
  }
}
