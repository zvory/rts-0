import { KIND } from "../protocol.js";
import { modelPixels } from "./model_pixels.js";
import { createWorkerSafeCanvas, loadWorkerSafeTexture } from "./raster_primitives.js";

// scripts/art/bake-resources.mjs stores adjacent body and owner-paint cells.
const SOURCE_CELL = 156;
const SPAN = 64;
const CELL = modelPixels(SPAN);
export const MIN_DEPOSIT_SCALE = 0.55;
const MIN_CELL = modelPixels(SPAN * MIN_DEPOSIT_SCALE);
const COLUMNS = 13;
const MINE = 72;
const REST = MINE + 6;
const STEEL = REST + 1;
const OIL = STEEL + 1;

// Keep extractor body and paint adjacent. The remaining slots hold one
// steel/oil pair for each rounded size, sampled directly from the original.
const DEPOSITS = 2 * STEEL;
const FRAME_COUNT = DEPOSITS + 2 * (CELL - MIN_CELL + 1);

function prepareSheet(pixi, source, createCanvas) {
  try {
    if (source.width !== SOURCE_CELL * COLUMNS || source.height !== SOURCE_CELL * COLUMNS)
      throw new Error("Invalid resource model sheet dimensions.");
    const canvas = createCanvas(COLUMNS * CELL, Math.ceil(FRAME_COUNT / COLUMNS) * CELL);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const frames = [];
    for (let i = 0; i < FRAME_COUNT; i++) {
      const index = i < DEPOSITS ? i : 2 * (i % 2 ? OIL : STEEL);
      const size = i < DEPOSITS ? CELL : CELL - Math.floor((i - DEPOSITS) / 2);
      const x = i % COLUMNS * CELL, y = Math.floor(i / COLUMNS) * CELL;
      ctx.drawImage(source.source.resource, index % COLUMNS * SOURCE_CELL,
        Math.floor(index / COLUMNS) * SOURCE_CELL, SOURCE_CELL, SOURCE_CELL, x, y, size, size);
      frames.push(new pixi.Rectangle(x, y, size, size));
    }
    const sheet = pixi.Texture.from(canvas);
    sheet.source.scaleMode = "nearest";
    return { sheet, frames };
  } finally {
    source.destroy(true);
  }
}

export function extractorPose(entity, now, constructing) {
  const pump = entity.kind === KIND.PUMP_JACK;
  if (constructing || entity.extractorActive !== true) return pump ? 0 : REST;
  const tick = Math.floor(now * 0.03) + entity.id * 13;
  return pump ? tick % MINE : MINE + tick % 6;
}

export class ResourceModels {
  constructor(pixi, renderer, load = loadWorkerSafeTexture, createCanvas = createWorkerSafeCanvas) {
    this.pixi = pixi;
    this.frames = [];
    const ready = load(pixi, "/assets/rigs/resource-machinery/models.png").then(sheet => {
      if (this.destroyed) {
        sheet.destroy(true);
        return null;
      }
      const prepared = prepareSheet(pixi, sheet, createCanvas);
      this.rectangles = prepared.frames;
      this.sheet = prepared.sheet;
      return this.sheet;
    });
    renderer._trackVisualAsset("resource-models", ready, { required: false });
  }

  frame(index) {
    return this.frames[index] ??= new this.pixi.Texture({
      source: this.sheet.source,
      frame: this.rectangles[index],
    });
  }

  deposit(g, kind, scale) {
    const half = SPAN * scale / 2;
    const size = modelPixels(2 * half);
    const texture = this.frame(DEPOSITS + 2 * (CELL - size) + (kind === KIND.OIL ? 1 : 0));
    g.context.texture(texture, 0xffffff, -half, -half, 2 * half, 2 * half);
  }

  extractor(renderer, e, tint, now, constructing) {
    const pose = extractorPose(e, now, constructing);
    const key = `extractor|${pose}|${tint}`;
    const g = renderer._staticSlot("buildings", e.id, key);
    g.position.set(e.x, e.y);
    g.alpha = constructing ? 0.45 : 1;
    if (!g.rtsStaticRedraw) return;
    g.context.texture(this.frame(2 * pose), 0xffffff, -SPAN / 2, -SPAN / 2, SPAN, SPAN);
    g.context.texture(this.frame(2 * pose + 1), tint, -SPAN / 2, -SPAN / 2, SPAN, SPAN);
    g.rtsStaticRenderKey = key;
  }

  destroy() {
    this.destroyed = true;
    for (const frame of this.frames) frame?.destroy();
    this.frames.length = 0;
    this.rectangles = null;
    this.sheet?.destroy(true);
    this.sheet = null;
  }
}
