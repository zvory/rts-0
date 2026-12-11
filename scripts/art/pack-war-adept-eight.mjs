#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { STRIP, DIAGONAL_FRAME_ORIGINS } from "../../client/src/renderer/rigs/war_adept_eight_metadata.js";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";

const asset = new URL("../../client/assets/rigs/war-adept-eight-v1/", import.meta.url);
const cardinal = new URL("../../client/assets/rigs/war-adept-cardinal-v2/generated/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1893, 831]);

const { frameWidth, frameHeight, frameColumns } = STRIP;
const diag = packWarAdeptFrames(source, {
  frameWidth, frameHeight, frameColumns, frameCount: 8,
  frameOrigins: DIAGONAL_FRAME_ORIGINS,
  cuts: [
    [0, 475, 952, 1390, 1893],
    [0, 475, 952, 1390, 1893],
  ],
  sourceOrigins: [
    [253, 368], [710, 343], [1180, 379], [1610, 349],
    [222, 753], [701, 720], [1201, 757], [1636, 732],
  ],
  rowCut: 404,
  scale: .79,
});

for (const [name, diagonal] of Object.entries(diag)) {
  const approved = PNG.sync.read(fs.readFileSync(new URL(`${name}.png`, cardinal)));
  const atlas = new PNG({ width: approved.width, height: approved.height * 2 });
  for (let i = 0; i < 8; i++) {
    const srcX = i % frameColumns * frameWidth;
    const srcY = Math.floor(i / frameColumns) * frameHeight;
    const dstX = (2 * i) % frameColumns * frameWidth;
    const dstY = Math.floor((2 * i) / frameColumns) * frameHeight;
    PNG.bitblt(approved, atlas, srcX, srcY, frameWidth, frameHeight, dstX, dstY);
    PNG.bitblt(diagonal, atlas, srcX, srcY, frameWidth, frameHeight, dstX + frameWidth, dstY);
  }
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(atlas);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale War Adept ${name} atlas`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}
