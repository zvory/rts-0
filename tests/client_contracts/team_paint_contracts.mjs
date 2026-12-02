import assert from "node:assert/strict";
import { composeTeamPaintRgba } from "../../client/src/renderer/rigs/team_paint.js";

// Reference source-over formula; the production loop's unpainted fast path must match it bit for bit.
function referenceCompose(base, paint, color) {
  const output = new Uint8ClampedArray(base.length);
  const tint = [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
  for (let i = 0; i < base.length; i += 4) {
    const p = paint[i + 3] / 255, b = base[i + 3] / 255 * (1 - p), alpha = p + b;
    for (let channel = 0; channel < 3; channel += 1) {
      output[i + channel] = alpha ? Math.round((paint[i + channel] * tint[channel] * p + base[i + channel] * b) / alpha) : 0;
    }
    output[i + 3] = Math.round(alpha * 255);
  }
  return output;
}

{
  // Every base byte/alpha pair under absent paint, then every (base alpha, paint alpha) pair.
  const unpaintedBase = new Uint8ClampedArray(256 * 256 * 4), unpaintedPaint = new Uint8ClampedArray(256 * 256 * 4);
  for (let value = 0; value < 256; value += 1) for (let alpha = 0; alpha < 256; alpha += 1) {
    const i = (value * 256 + alpha) * 4;
    unpaintedBase.set([value, 255 - value, (value * 7) & 255, alpha], i);
    unpaintedPaint.set([(value * 13) & 255, value, 255 - value, 0], i);
  }
  const mixedBase = new Uint8ClampedArray(256 * 256 * 4), mixedPaint = new Uint8ClampedArray(256 * 256 * 4);
  for (let baseAlpha = 0; baseAlpha < 256; baseAlpha += 1) for (let paintAlpha = 0; paintAlpha < 256; paintAlpha += 1) {
    const i = (baseAlpha * 256 + paintAlpha) * 4;
    mixedBase.set([77, 231, 178, baseAlpha], i);
    mixedPaint.set([178, 77, 129, paintAlpha], i);
  }
  for (const color of [0x000000, 0xffffff, 0x0072b2, 0xd55e00, 0x009e73, 0xcc79a7]) {
    assert.deepEqual(composeTeamPaintRgba(unpaintedBase, unpaintedPaint, color), referenceCompose(unpaintedBase, unpaintedPaint, color),
      "unpainted texels copy the base pixel exactly as the general formula would");
    assert.deepEqual(composeTeamPaintRgba(mixedBase, mixedPaint, color), referenceCompose(mixedBase, mixedPaint, color),
      "painted texels keep the general source-over formula");
  }
}

console.log("team_paint_contracts: ok");
