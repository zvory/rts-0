#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_dark_ready_metadata.js";

const root = new URL("../../client/assets/rigs/war-adept-dark-ready-v1/", import.meta.url);
const read = name => fs.readFileSync(new URL(name, root));
const registration = JSON.parse(read("references/registration.json"));
const origins = JSON.parse(read("references/frame-origins.json"));
const { frameWidth, frameHeight, frameColumns, frameCount } = STRIP;
const sourceSheets = ["north", "south"];
const sourceColumns = 4;
const sourceRows = 2;
const framesPerSheet = sourceColumns * sourceRows;
assert.equal(sourceSheets.length * framesPerSheet, frameCount, "Guide sheets must cover the full ready strip");
assert.equal(origins.length, frameCount, "Every ready frame needs an origin");
assert.deepEqual(origins, STRIP.frameOrigins, "Ready anchors must match the reviewed registration");
for (const name of sourceSheets) {
  assert.equal(registration[name].frames.length, framesPerSheet, `${name} must register every source cell`);
}
const atlas = Object.fromEntries(["neutral", "fixed", "paint"].map(layer =>
  [layer, new PNG({ width: frameWidth * frameColumns, height: frameHeight * Math.ceil(frameCount / frameColumns) })]));

// The accepted registration is part of the source data. Reapply its exact
// crop, matte, and Gaussian resampling independently for each painted view.
function connectedMatte(source, x0, y0, width, height) {
  const visited = new Uint8Array(width * height);
  let largest = [];
  function alphaAt(x, y) {
    return source.data[((y0 + y) * source.width + x0 + x) * 4 + 3];
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const start = y * width + x;
    if (visited[start] || alphaAt(x, y) < 55) continue;
    const component = [start];
    visited[start] = 1;
    for (const point of component) {
      const px = point % width;
      const py = Math.floor(point / width);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (visited[next] || alphaAt(nx, ny) < 55) continue;
        visited[next] = 1;
        component.push(next);
      }
    }
    if (component.length > largest.length) largest = component;
  }
  assert(largest.length, "Missing painted figure");
  const fringe = new Uint8Array(width * height);
  for (const point of largest) {
    const x = point % width;
    const y = Math.floor(point / width);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) fringe[ny * width + nx] = 1;
    }
  }
  return fringe;
}

function smooth(min, max, value) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

function packFrame(source, heading, origin, scale, frame) {
  const phase = frame % framesPerSheet;
  const sourceCol = phase % sourceColumns;
  const sourceRow = Math.floor(phase / sourceColumns);
  const x0 = Math.round(sourceCol * source.width / sourceColumns);
  const y0 = Math.round(sourceRow * source.height / sourceRows);
  const width = Math.round((sourceCol + 1) * source.width / sourceColumns) - x0;
  const height = Math.round((sourceRow + 1) * source.height / sourceRows) - y0;
  const fringe = connectedMatte(source, x0, y0, width, height);
  const [sourceX, sourceY] = heading.source;
  const [minX, minY, maxX, maxY] = heading.bounds;
  const radius = 1.7 / scale;
  const sigma = 0.65 / scale;
  const row = Math.floor(frame / frameColumns);
  const col = frame % frameColumns;

  for (let y = 0; y < frameHeight; y++) for (let x = 0; x < frameWidth; x++) {
    const px = sourceX + (x - origin[0]) / scale;
    const py = sourceY + (y - origin[1]) / scale;
    if (px < minX - radius - 2 || px > maxX + radius + 2
      || py < minY - radius - 2 || py > maxY + radius + 2) continue;

    let red = 0, green = 0, blue = 0, paint = 0, fixed = 0, shade = 0, total = 0;
    for (let yy = Math.max(0, Math.ceil(py - radius)); yy <= Math.min(height - 1, Math.floor(py + radius)); yy++) {
      for (let xx = Math.max(0, Math.ceil(px - radius)); xx <= Math.min(width - 1, Math.floor(px + radius)); xx++) {
        const weight = Math.exp(-0.5 * ((xx - px) ** 2 + (yy - py) ** 2) / (sigma * sigma));
        total += weight;
        if (!fringe[yy * width + xx]) continue;
        const i = ((yy + y0) * source.width + xx + x0) * 4;
        const [r, g, b, a] = source.data.subarray(i, i + 4);
        const sum = weight * a / 255;
        const dyed = sum * smooth(10, 33, r - g) * smooth(2, 18, b - g)
          * smooth(0.24, 0.38, b / (r || 1)) * smooth(42, 75, r);
        const undyed = sum - dyed;
        red += r * undyed;
        green += g * undyed;
        blue += b * undyed;
        paint += dyed;
        fixed += undyed;
        shade += Math.min(255, 22 + 0.91 * r) * dyed;
      }
    }

    if (!total || (fixed + paint) / total < 1 / 255) continue;
    const dest = ((row * frameHeight + y) * atlas.neutral.width + col * frameWidth + x) * 4;
    const value = Math.round(shade / (paint || 1));
    const magenta = [value, Math.round(value * 0.15), Math.round(value * 0.68)];
    const material = [red, green, blue];
    const neutral = material.map((v, i) => Math.round((v + paint * magenta[i]) / (fixed + paint)));
    const fabric = material.map(v => Math.round(v / (fixed || 1)));
    atlas.neutral.data.set([...neutral, Math.round(255 * (fixed + paint) / total)], dest);
    atlas.fixed.data.set([...fabric, Math.round(255 * fixed / (total - paint || 1))], dest);
    atlas.paint.data.set([value, value, value, Math.round(255 * paint / total)], dest);
  }
}

for (const [sheet, name] of sourceSheets.entries()) {
  const source = PNG.sync.read(read(`references/${name}/candidate.png`));
  const { scale, frames } = registration[name];
  frames.forEach((heading, index) => {
    const frame = sheet * framesPerSheet + index;
    packFrame(source, heading, origins[frame], scale, frame);
  });
}

for (const [layer, png] of Object.entries(atlas)) {
  const path = `generated/${layer}.png`;
  const data = PNG.sync.write(png);
  if (process.argv.includes("--check")) assert(read(path).equals(data), `Outdated dark ready layer: ${path}`);
  else fs.writeFileSync(new URL(path, root), data);
}
