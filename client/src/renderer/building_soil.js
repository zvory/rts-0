import { BUILDING_SOIL_SPANS } from './rigs/building_visual_scale.js';
import { maskBuildingSoil } from './building_soil_mask.js';
import { createWorkerSafeCanvas } from './raster_primitives.js';

// User-approved noise-based compacted earth, separate from the building body art.
// One material is shared per renderer and released with the last entity-owned slot.
const SIZE = 512;
const EXTENT = 80;
const MATERIALS = new WeakMap();
const clamp = value => Math.max(0, Math.min(1, value));
function smooth(lo, hi, value) {
  const t = clamp((value - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}
function hash(x, y, seed = 4181) {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const u = smooth(0, 1, x - ix), v = smooth(0, 1, y - iy);
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
export function buildingSoilPixels() {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let py = 0; py < SIZE; py++) for (let px = 0; px < SIZE; px++) {
    const x = (px + 0.5) * EXTENT * 2 / SIZE - EXTENT;
    const y = (py + 0.5) * EXTENT * 2 / SIZE - EXTENT - 3;
    const broad = noise(x * 0.085, y * 0.085, 4181);
    const medium = noise(x * 0.34, y * 0.34, 4182);
    const fine = hash(px, py, 4183);
    const qx = Math.abs(x) - 45, qy = Math.abs(y) - 37;
    const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 4;
    const brokenEdge = distance + (broad - 0.5) * 12 + (medium - 0.5) * 3;
    const coverage = 1 - smooth(-3, 8, brokenEdge);
    // Isotropic soil variation only: no directional marks, tracks or yard props.
    const alpha = coverage * (0.58 + broad * 0.18) * (0.84 + fine * 0.16);
    const variation = (medium - 0.5) * 18 + (fine - 0.5) * 10;
    const i = (py * SIZE + px) * 4;
    pixels.set([126 + variation, 102 + variation * 0.9, 71 + variation * 0.7, alpha * 255], i);
  }
  return { width: SIZE, height: SIZE, pixels };
}
function acquireMaterial(renderer) {
  let shared = MATERIALS.get(renderer);
  if (!shared) {
    const field = buildingSoilPixels(), canvas = createWorkerSafeCanvas(SIZE, SIZE);
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(SIZE, SIZE);
    image.data.set(field.pixels); ctx.putImageData(image, 0, 0);
    const texture = PIXI.Texture.from(canvas); texture.source.scaleMode = 'linear';
    shared = { texture, canvas, refs: 0 }; MATERIALS.set(renderer, shared);
  }
  shared.refs++;
  const sprite = new PIXI.Sprite(shared.texture);
  let released = false;
  return { sprite, destroy() {
    if (released) return;
    released = true;
    if (--shared.refs === 0) {
      shared.texture.destroy(true); shared.canvas.width = shared.canvas.height = 0;
      MATERIALS.delete(renderer);
    }
  } };
}
export function drawBuildingSoil(renderer, entity, alpha = 1, bounds = null) {
  const span = BUILDING_SOIL_SPANS[entity.kind] ?? 160;
  const key = `building-noise-soil-v3|${entity.kind}|${entity.x}|${entity.y}|${alpha}`;
  // The ground sprite and stencil share this slot. Retain their order and
  // terrain updates while hidden. The deposit bounds add a tile of slack.
  const half = span / 2;
  const inView = !bounds || !(entity.x + half < bounds.left || entity.x - half > bounds.right ||
    entity.y + half < bounds.top || entity.y - half > bounds.bottom);
  const slot = renderer._staticSlot('buildingShadows', `buildingSoil:${entity.id}`, key, undefined, inView);
  slot.position.set(0, 0);
  if (!slot.rtsBuildingSoil) {
    const material = acquireMaterial(renderer); slot.rtsBuildingSoil = material;
    slot.addChild(material.sprite);
    const destroy = slot.destroy.bind(slot);
    slot.destroy = options => { try { destroy({ ...options, children: true }); } finally { material.destroy(); } };
  }
  const sprite = slot.rtsBuildingSoil.sprite;
  sprite.width = sprite.height = span;
  sprite.position.set(entity.x - half, entity.y - half);
  sprite.alpha = alpha;
  maskBuildingSoil(renderer, slot, sprite, entity, span);
  slot.rtsStaticRenderKey = key;
}
