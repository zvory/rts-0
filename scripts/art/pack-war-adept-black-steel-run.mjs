#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_run_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-black-steel-run-v1/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1893, 831]);

const { frameWidth, frameHeight, frameColumns, frameCount, frameOrigins } = STRIP;
const atlas = packWarAdeptFrames(source, {
  frameWidth, frameHeight, frameColumns, frameCount, frameOrigins,
  cuts: [[0, 475, 980, 1350, 1893], [0, 475, 995, 1350, 1893]],
  sourceOrigins: [
    [225, 296], [696, 266], [1186, 274], [1659, 275],
    [238, 706], [720, 700], [1182, 692], [1660, 713],
  ],
  rowCut: 398,
  scale: .81 * 1.25,
});

for (const [name, image] of Object.entries(atlas)) {
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale blackened-steel War Adept running ${name} atlas`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}
