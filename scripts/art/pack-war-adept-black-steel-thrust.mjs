#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_thrust_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-black-steel-thrust-v1/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1622, 969]);
const { frameWidth, frameHeight, frameColumns, frameCount } = STRIP;
const atlas = packWarAdeptFrames(source, {
  frameWidth, frameHeight, frameColumns, frameCount,
  cuts: Array.from({ length: 3 }, () => [0, 380, 890, 1120, 1622]),
  rowCutsByColumn: [[0, 303, 635, 969], [0, 345, 680, 969], [0, 355, 685, 969], [0, 345, 685, 969]],
  sourceOrigins: [
    [205, 281], [580, 268], [1008, 281], [1400, 264],
    [205, 606], [580, 574], [1008, 608], [1400, 574],
    [205, 914], [580, 899], [1008, 911], [1400, 898],
  ],
  // Keep the reviewed sampling offsets separate from the runtime foot anchors.
  frameOrigins: Array.from({ length: frameCount }, (_, index) =>
    [[224, 350], [144, 305], [220, 303], [264, 304]][index % frameColumns]),
  scale: .96,
  armorValueTrim: 12,
});
for (const [name, image] of Object.entries(atlas)) {
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale War Adept thrust ${name} atlas`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}
