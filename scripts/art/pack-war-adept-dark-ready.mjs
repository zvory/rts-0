#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_dark_ready_metadata.js";

import { packWarAdeptPoseFrame } from "./war-adept-pose-raster.mjs";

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

for (const [sheet, name] of sourceSheets.entries()) {
  const source = PNG.sync.read(read(`references/${name}/candidate.png`));
  const { scale, frames } = registration[name];
  frames.forEach((heading, index) => {
    const frame = sheet * framesPerSheet + index;
    packWarAdeptPoseFrame(atlas, source, heading, origins[frame], scale, frame, STRIP);
  });
}

for (const [layer, png] of Object.entries(atlas)) {
  const path = `generated/${layer}.png`;
  const data = PNG.sync.write(png);
  if (process.argv.includes("--check")) assert(read(path).equals(data), `Outdated dark ready layer: ${path}`);
  else fs.writeFileSync(new URL(path, root), data);
}
