#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_run_metadata.js";

import { PAGES as INTERMEDIATE_PAGES } from "../../client/src/renderer/rigs/war_adept_intermediate_run_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-black-steel-run-v1/", import.meta.url);
const source = PNG.sync.read(fs.readFileSync(new URL("references/source.png", asset)));
assert.deepEqual([source.width, source.height], [1893, 831]);

const { frameWidth, frameHeight, frameColumns, frameCount, frameOrigins, directional } = STRIP;
const keyframeCount = directional.directionCount;
const eastCycle = directional.runCycles[2];
assert.equal(eastCycle.start, keyframeCount);
assert.equal(eastCycle.start % frameColumns, 0, "The east cycle starts on a new atlas row");
assert.equal(frameCount, keyframeCount + eastCycle.count);
assert.equal(frameOrigins.length, frameCount);

const keyframes = packWarAdeptFrames(source, {
  frameWidth, frameHeight, frameColumns, frameCount: keyframeCount, frameOrigins,
  cuts: [[0, 475, 980, 1350, 1893], [0, 475, 995, 1350, 1893]],
  sourceOrigins: [
    [225, 296], [696, 266], [1186, 274], [1659, 275],
    [238, 706], [720, 700], [1182, 692], [1660, 713],
  ],
  rowCut: 398,
  scale: .81 * 1.25,
});

const eastSource = PNG.sync.read(fs.readFileSync(new URL("references/east-cycle-source.png", asset)));
assert.deepEqual([eastSource.width, eastSource.height], [2172, 724]);
const eastCuts = [0, 543, 1086, 1629, 2172];
const east = packWarAdeptFrames(eastSource, {
  frameWidth, frameHeight, frameColumns, frameCount: eastCycle.count,
  frameOrigins: frameOrigins.slice(eastCycle.start),
  cuts: [eastCuts, eastCuts],
  sourceOrigins: [[249, 317], [794, 317], [1339, 317], [1884, 312],
    [249, 654], [794, 663], [1339, 677], [1884, 678]],
  rowCut: 362,
  scale: .67 * .8,
  armorValueTrim: 11,
});

for (const [name, keys] of Object.entries(keyframes)) {
  const image = new PNG({ width: keys.width, height: frameHeight * Math.ceil(frameCount / frameColumns) });
  PNG.bitblt(keys, image, 0, 0, keys.width, keys.height, 0, 0);
  PNG.bitblt(east[name], image, 0, 0, keys.width, east[name].height, 0, keys.height);
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (process.argv.includes("--check")) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale blackened-steel War Adept running ${name} atlas`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}


// Repack the exact registered cells from the in-game review without resampling.
for (const name of Object.keys(keyframes)) {
  const source = PNG.sync.read(fs.readFileSync(new URL(`references/intermediate/registered-${name}.png`, asset)));
  assert.deepEqual([source.width, source.height], [frameWidth * 8, frameHeight * 8]);
  for (const [index, page] of INTERMEDIATE_PAGES.entries()) {
    const image = new PNG({
      width: page.frameWidth * page.frameColumns,
      height: page.frameHeight * Math.ceil(page.frameCount / page.frameColumns),
    });
    assert.equal(page.frameOrigins.length, page.frameCount);
    for (let frame = 0; frame < page.frameCount; frame++) {
      const sourceFrame = index * page.frameCount + frame;
      PNG.bitblt(source, image, sourceFrame % 8 * frameWidth, Math.floor(sourceFrame / 8) * frameHeight,
        frameWidth, frameHeight, frame % page.frameColumns * frameWidth, Math.floor(frame / page.frameColumns) * frameHeight);
    }
    const path = new URL(`generated/intermediate-${index}-${name}.png`, asset);
    const bytes = PNG.sync.write(image);
    if (process.argv.includes("--check")) {
      assert.ok(fs.readFileSync(path).equals(bytes), `Stale intermediate War Adept run atlas ${index} ${name}`);
    } else {
      fs.writeFileSync(path, bytes);
    }
  }
}
