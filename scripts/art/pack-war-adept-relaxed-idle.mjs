#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_relaxed_idle_metadata.js";
import { packWarAdeptPoseFrame } from "./war-adept-pose-raster.mjs";

const asset = new URL("../../client/assets/rigs/war-adept-relaxed-idle-v1/", import.meta.url);
const read = path => fs.readFileSync(new URL(path, asset));
const { frames } = JSON.parse(read("references/registration.json"));
const { origins, bounds } = JSON.parse(read("references/origins.json"));
const tones = JSON.parse(read("references/tone-report.json"));
const { frameWidth, frameHeight, frameColumns, frameCount } = STRIP;
const layers = ["neutral", "fixed", "paint"];
const atlas = Object.fromEntries(layers.map(layer => [layer, new PNG({
  width: frameWidth * frameColumns,
  height: frameHeight * Math.ceil(frameCount / frameColumns),
})]));

assert.deepEqual(origins, STRIP.frameOrigins);
assert.deepEqual(bounds, STRIP.poseGeometry.frameBounds);
assert.equal(frames.length, frameCount);
assert.deepEqual(tones.map(tone => tone.headingIndex), frames.map((_, index) => index));

const framesPerSheet = 8;
const northeast = 2;
const sheets = [0, 1].map(index => PNG.sync.read(read(`references/candidate-${index}.png`)));
for (const [frame, registration] of frames.entries()) {
  if (frame === northeast) continue;
  const sheet = sheets[Math.floor(frame / framesPerSheet)];
  packWarAdeptPoseFrame(atlas, sheet, registration, origins[frame], registration.scale, frame, STRIP);
}

// Retain the reviewed NE silhouette and origin from the previous 320px set.
const oldCell = 320;
const padding = (frameWidth - oldCell) / 2;
for (const layer of layers) {
  const previous = PNG.sync.read(read(`../war-adept-black-steel-v1/generated/${layer}.png`));
  PNG.bitblt(previous, atlas[layer], oldCell, 0, oldCell, oldCell, northeast * frameWidth + padding, padding);
}

// The accepted register and tone records are the packing inputs. Round half
// to even to reproduce the original 8-bit tone pass.
function roundColor(value) {
  const floor = Math.floor(value);
  return value - floor === 0.5 ? floor + floor % 2 : Math.round(value);
}

for (const [layer, png] of Object.entries(atlas)) {
  for (const [frame, { gain }] of tones.entries()) {
    const x = (frame % frameColumns) * frameWidth;
    const y = Math.floor(frame / frameColumns) * frameHeight;
    for (let row = 0; row < frameHeight; row++) for (let col = 0; col < frameWidth; col++) {
      const pixel = ((y + row) * png.width + x + col) * 4;
      const [red, green, blue] = png.data.subarray(pixel, pixel + 3);
      const cool = frame === northeast && layer !== "paint" && red > blue + 5 && green >= blue - 2;
      const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      for (let channel = 0; channel < 3; channel++) {
        const original = png.data[pixel + channel];
        const value = cool ? 0.08 * original + 0.92 * luma : original;
        png.data[pixel + channel] = Math.min(255, roundColor(value * gain));
      }
    }
  }
  const path = `generated/${layer}.png`;
  if (process.argv.includes("--check")) {
    assert(png.data.equals(PNG.sync.read(read(path)).data), `Outdated relaxed idle pixels: ${path}`);
  } else {
    fs.writeFileSync(new URL(path, asset), PNG.sync.write(png));
  }
}
