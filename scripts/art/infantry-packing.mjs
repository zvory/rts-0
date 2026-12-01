import {materialMask} from './infantry-static-review-pixels.mjs';

// Fixed infantry sampling policy. Physical source calibration is a separate input.
// One texture texel covers half a world pixel, regardless of the unit or source DPI.
export const INFANTRY_WORLD_UNITS_PER_TEXEL = 0.5;
export const MAX_INFANTRY_TEXTURE_SIZE = 2048;

export function infantryAtlasScale(sourceWorldUnitsPerPixel) {
  if (!Number.isFinite(sourceWorldUnitsPerPixel) || sourceWorldUnitsPerPixel <= 0) {
    throw new Error('Infantry source calibration must be finite and positive');
  }
  return sourceWorldUnitsPerPixel / INFANTRY_WORLD_UNITS_PER_TEXEL;
}

export function validateInfantryAtlas({width, height, worldScale}) {
  if (worldScale !== INFANTRY_WORLD_UNITS_PER_TEXEL) {
    throw new Error('Infantry atlas must use the shared world-units-per-texel policy');
  }
  if (![width, height].every(v => Number.isInteger(v) && v > 0 && v <= MAX_INFANTRY_TEXTURE_SIZE)) {
    throw new Error('Infantry atlas dimensions must fit the shared texture limit');
  }
}

// Shared source-resolution material split and premultiplied area resampler.
// Callers own pose registration and atlas layout, never the target sampling density.
export function rasterizeInfantryFrame({
  cell, sourceWorldUnitsPerPixel, sourcePivot, texturePivot,
  target, frame, columns, frameWidth, frameHeight = frameWidth,
}) {
  const factor = infantryAtlasScale(sourceWorldUnitsPerPixel);
  const [ox, oy] = texturePivot.map((v, axis) => v - sourcePivot[axis] * factor);
  const sums = new Float64Array(frameWidth * frameHeight * 6);
  let clipped = 0;
  for (const p of cell.body) {
    const i = p * 4, r = cell.rgba[i] / 255, g = cell.rgba[i + 1] / 255;
    const b = cell.rgba[i + 2] / 255, a = cell.rgba[i + 3] / 255;
    const mask = materialMask(r * 255, g * 255, b * 255), pa = a * mask, fa = a - pa;
    const layers = [(r - (r - g) * mask) * fa, g * fa, (b - (b - g) * mask) * fa,
      fa, Math.max(r, g, b) * pa, pa];
    const x0 = p % cell.w * factor + ox, y0 = Math.floor(p / cell.w) * factor + oy;
    const x1 = x0 + factor, y1 = y0 + factor;
    if (x0 < 0 || y0 < 0 || x1 > frameWidth || y1 > frameHeight) clipped++;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(frameHeight, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(frameWidth, Math.ceil(x1)); x++) {
        const area = Math.max(0, Math.min(x1, x + 1) - Math.max(x0, x))
          * Math.max(0, Math.min(y1, y + 1) - Math.max(y0, y));
        const j = (y * frameWidth + x) * 6;
        for (let c = 0; c < 6; c++) sums[j + c] += layers[c] * area;
      }
    }
  }
  if (clipped) throw new Error(`Infantry frame ${frame} clips ${clipped} source pixels`);
  const bx = frame % columns * frameWidth, by = Math.floor(frame / columns) * frameHeight;
  if (bx + frameWidth > target.fixed.width || by + frameHeight > target.fixed.height) {
    throw new Error(`Infantry frame ${frame} exceeds its atlas layout`);
  }
  let left = frameWidth, top = frameHeight, right = -1, bottom = -1;
  for (let y = 0; y < frameHeight; y++) {
    for (let x = 0; x < frameWidth; x++) {
      const i = (y * frameWidth + x) * 6, j = ((by + y) * target.fixed.width + bx + x) * 4;
      const fa = sums[i + 3], pa = sums[i + 5];
      if (fa + pa <= 0) continue;
      target.fixed.data.set([
        fa ? Math.round(sums[i] / fa * 255) : 0,
        fa ? Math.round(sums[i + 1] / fa * 255) : 0,
        fa ? Math.round(sums[i + 2] / fa * 255) : 0,
        Math.round((pa < 1 ? fa / (1 - pa) : 0) * 255),
      ], j);
      const light = pa ? Math.round(sums[i + 4] / pa * 255) : 0;
      target.paint.data.set([light, light, light, Math.round(pa * 255)], j);
      target.coverage?.data.set([255, 255, 255, Math.round((fa + pa) * 255)], j);
      if (fa + pa >= 8 / 255) {
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
  }
  if (right < left || bottom < top) throw new Error(`Empty infantry frame ${frame}`);
  return {bounds: {x: left, y: top, width: right - left + 1, height: bottom - top + 1}, scale: factor, clipped};
}
