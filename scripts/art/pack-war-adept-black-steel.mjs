#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { CARDINAL_FRAME_ORIGINS, STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-black-steel-v1/", import.meta.url);
const prior = new URL("../../client/assets/rigs/war-adept-eight-v1/generated/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1893, 831]);

const { frameWidth, frameHeight, frameColumns, frameCount } = STRIP;
const cardinals = packWarAdeptFrames(source, {
  frameWidth, frameHeight, frameColumns, frameCount: frameCount / 2,
  frameOrigins: CARDINAL_FRAME_ORIGINS,
  cuts: [
    [0, 475, 980, 1360, 1893],
    [0, 475, 995, 1360, 1893],
  ],
  sourceOrigins: [
    [239, 351], [696, 355], [1182, 355], [1640, 355],
    [235, 767], [677, 758], [1177, 763], [1654, 758],
  ],
  rowCut: 385,
  scale: .77,
});

for (const [name, cardinal] of Object.entries(cardinals)) {
  const atlas = PNG.sync.read(fs.readFileSync(new URL(`${name}.png`, prior)));
  for (let frame = 0; frame < frameCount / 2; frame++) {
    const srcX = frame % frameColumns * frameWidth;
    const srcY = Math.floor(frame / frameColumns) * frameHeight;
    const dstX = (2 * frame) % frameColumns * frameWidth;
    const dstY = Math.floor(2 * frame / frameColumns) * frameHeight;
    PNG.bitblt(cardinal, atlas, srcX, srcY, frameWidth, frameHeight, dstX, dstY);
  }
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(atlas);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale blackened-steel War Adept ${name} atlas`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}
