#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_cardinal_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-cardinal-v2/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1893, 831]);

// Authored crop divisions and pivots preserve the spear through the long sideways poses.
const cuts = [
  [0, 475, 980, 1350, 1893],
  [0, 475, 995, 1350, 1893],
];
const sourceOrigins = [
  [239, 351], [696, 355], [1182, 355], [1640, 355],
  [235, 767], [677, 758], [1177, 763], [1654, 758],
];
const rowCut = 385;
const scale = .86;
const footprint = 1 / scale;
const radius = 1.7 * footprint;
const sigma = .65 * footprint;
const gaussian = distance => Math.exp(-.5 * (distance / sigma) ** 2);

const { frameWidth, frameHeight, frameOrigins, frameColumns, frameCount } = STRIP;
const width = frameWidth * frameColumns;
const height = frameHeight * Math.ceil(frameCount / frameColumns);
const atlas = Object.fromEntries(["neutral", "fixed", "paint"].map(name => [name, new PNG({ width, height })]));

// Accumulate premultiplied fixed RGB, fixed coverage, paint value, and paint coverage
// separately so the selected Gaussian filter never leaks magenta into the fixed materials.
const channels = new Float32Array(source.width * source.height * 6);
function smooth(low, high, value) {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}
for (let src = 0, dest = 0; src < source.data.length; src += 4, dest += 6) {
  const [r, g, b, a] = source.data.subarray(src, src + 4);
  if (!a) continue;
  const mask = smooth(10, 33, r - g) * smooth(2, 18, b - g)
    * smooth(.24, .38, b / (r || 1)) * smooth(42, 75, r);
  const alpha = a / 255;
  const dyed = alpha * mask;
  const fixed = alpha - dyed;
  channels.set([r * fixed, g * fixed, b * fixed, fixed, Math.min(255, 22 + .91 * r) * dyed, dyed], dest);
}

const sums = new Float64Array(6);
for (let frame = 0; frame < frameCount; frame++) {
  const column = frame % frameColumns;
  const row = Math.floor(frame / frameColumns);
  const [sourceX, sourceY] = sourceOrigins[frame];
  const [originX, originY] = frameOrigins[frame];
  for (let y = 0; y < frameHeight; y++) for (let x = 0; x < frameWidth; x++) {
    const sx = sourceX + (x - originX) / scale;
    const sy = sourceY + (y - originY) / scale;
    const left = Math.max(cuts[row][column], Math.ceil(sx - radius));
    const right = Math.min(cuts[row][column + 1] - 1, Math.floor(sx + radius));
    const top = Math.max(row * rowCut, Math.ceil(sy - radius));
    const bottom = Math.min((row ? source.height : rowCut) - 1, Math.floor(sy + radius));
    sums.fill(0);
    let total = 0;
    for (let yy = top; yy <= bottom; yy++) for (let xx = left; xx <= right; xx++) {
      const weight = gaussian(Math.abs(xx - sx)) * gaussian(Math.abs(yy - sy));
      total += weight;
      const offset = (yy * source.width + xx) * 6;
      for (let channel = 0; channel < 6; channel++) sums[channel] += channels[offset + channel] * weight;
    }
    const [r, g, b, fixed, value, dyed] = sums;
    if (!total || (fixed + dyed) / total < 1 / 255) continue;
    const dest = ((row * frameHeight + y) * width + column * frameWidth + x) * 4;
    const shade = Math.round(value / (dyed || 1));
    const magenta = [shade, Math.round(shade * .15), Math.round(shade * .68)];
    const neutralRGB = [r, g, b].map((v, i) => Math.round((v + magenta[i] * dyed) / (fixed + dyed)));
    const fixedRGB = [r, g, b].map(v => Math.round(v / (fixed || 1)));
    atlas.neutral.data.set([...neutralRGB, Math.round((fixed + dyed) / total * 255)], dest);
    atlas.fixed.data.set([...fixedRGB, Math.round(255 * fixed / (total - dyed || 1))], dest);
    atlas.paint.data.set([shade, shade, shade, Math.round(255 * dyed / total)], dest);
  }
}

for (const [name, image] of Object.entries(atlas)) {
  const file = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(file).equals(bytes), `Stale War Adept ${name} page`);
  } else {
    fs.writeFileSync(file, bytes);
  }
}
