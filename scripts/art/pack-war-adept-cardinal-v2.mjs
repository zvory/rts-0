#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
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
const atlas = packWarAdeptFrames(source, { ...STRIP, cuts, sourceOrigins, rowCut, scale });

for (const [name, image] of Object.entries(atlas)) {
  const file = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(file).equals(bytes), `Stale War Adept ${name} page`);
  } else {
    fs.writeFileSync(file, bytes);
  }
}
