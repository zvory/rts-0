#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";

const asset = new URL("../../client/assets/rigs/war-adept-cardinal-v1/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1928, 815]);

// The generated west-ready spear extends left of its nominal column. These
// hand-measured crop divisions preserve both ends of each reviewed spear.
const cuts = [
  [0, 482, 964, 1446, 1928],
  [0, 475, 982, 1325, 1928],
];
const sourceOrigins = [
  [253, 333], [722, 346], [1170, 331], [1641, 353],
  [257, 753], [677, 744], [1182, 731], [1693, 738],
];
const frameWidth = 512;
const frameHeight = 512;
const frameColumns = 4;
const frameOrigins = [
  [256, 390], [256, 390], [256, 390], [256, 390],
  [256, 390], [216, 390], [256, 390], [309, 390],
];
const frameCount = frameOrigins.length;
const width = frameWidth * frameColumns;
const height = frameHeight * Math.ceil(frameCount / frameColumns);
const neutral = new PNG({ width, height });
const fixed = new PNG({ width, height });
const paint = new PNG({ width, height });

function smooth(low, high, value) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

for (let frame = 0; frame < frameCount; frame++) {
  const column = frame % frameColumns;
  const row = Math.floor(frame / frameColumns);
  const [sourceX, sourceY] = sourceOrigins[frame];
  const [originX, originY] = frameOrigins[frame];
  for (let y = row ? 376 : 0; y < (row ? source.height : 376); y++) {
    for (let x = cuts[row][column]; x < cuts[row][column + 1]; x++) {
      const src = (y * source.width + x) * 4;
      const alpha = source.data[src + 3] / 255;
      if (alpha === 0) continue;

      const dx = x - sourceX + originX;
      const dy = y - sourceY + originY;
      if (dx < 0 || dx >= frameWidth || dy < 0 || dy >= frameHeight) {
        assert.ok(alpha < .25, `Frame ${frame} clips authored art at ${x},${y}`);
        continue;
      }
      const dest = ((row * frameHeight + dy) * width + column * frameWidth + dx) * 4;
      source.data.copy(neutral.data, dest, src, src + 4);

      // Require a red-dominant purple hue so steel blues, warm gold and the red
      // waist cloth stay fixed. Preserve ordinary source-over alpha at edges.
      const r = source.data[src] / 255;
      const g = source.data[src + 1] / 255;
      const b = source.data[src + 2] / 255;
      const mask = smooth(.012, .058, r - b) * smooth(.008, .052, b - g);
      const paintAlpha = alpha * mask;
      const fixedAlpha = paintAlpha < 1 ? (alpha - paintAlpha) / (1 - paintAlpha) : 0;
      const luma = Math.round(255 * Math.max(r, g, b));
      paint.data.set([luma, luma, luma, Math.round(255 * paintAlpha)], dest);
      fixed.data.set([
        Math.round(255 * (r + (g - r) * mask)),
        Math.round(255 * g),
        Math.round(255 * (b + (g - b) * mask)),
        Math.round(255 * fixedAlpha),
      ], dest);
    }
  }
}

for (const [name, png] of [["neutral", neutral], ["fixed", fixed], ["paint", paint]]) {
  const file = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(png);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(file).equals(bytes), `Stale War Adept ${name} page`);
  } else {
    fs.writeFileSync(file, bytes);
  }
}
