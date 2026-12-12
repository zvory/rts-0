#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_run_metadata.js";

import { PAGES as INTERMEDIATE_PAGES } from "../../client/src/renderer/rigs/war_adept_intermediate_run_metadata.js";

import { PAGES as STANDARD_PAGES } from "../../client/src/renderer/rigs/war_adept_standard_run_metadata.js";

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


// Copy registered review cells into bounded production pages without resampling.
const registration = JSON.parse(fs.readFileSync(new URL("references/full-run/origins.json", asset)));
const standardHeadings = registration.groups.flat();
function readAtlas(path) {
  return PNG.sync.read(fs.readFileSync(new URL(path, asset)));
}

function packReviewPages({ pages, name, sourceFrame, output }) {
  for (const [index, page] of pages.entries()) {
    const image = new PNG({
      width: page.frameWidth * page.frameColumns,
      height: page.frameHeight * Math.ceil(page.frameCount / page.frameColumns),
    });
    assert.equal(page.frameOrigins.length, page.frameCount);
    for (let frame = 0; frame < page.frameCount; frame++) {
      const { source, row, column } = sourceFrame(index, frame);
      PNG.bitblt(source, image, column * frameWidth, row * frameHeight,
        frameWidth, frameHeight, frame % page.frameColumns * frameWidth, Math.floor(frame / page.frameColumns) * frameHeight);
    }
    const path = new URL(`generated/${output}-${index}-${name}.png`, asset);
    const bytes = PNG.sync.write(image);
    if (process.argv.includes("--check")) {
      assert.ok(fs.readFileSync(path).equals(bytes), `Stale War Adept ${output} run atlas ${index} ${name}`);
    } else {
      fs.writeFileSync(path, bytes);
    }
  }
}
for (const name of Object.keys(keyframes)) {
  const intermediate = readAtlas(`references/intermediate/registered-${name}.png`);
  const darkWnw = readAtlas(`references/intermediate/wnw/dark-registered-${name}.png`);
  const standard = readAtlas(`references/full-run/registered-${name}.png`);
  assert.deepEqual([intermediate.width, intermediate.height], [frameWidth * 8, frameHeight * 8]);
  assert.deepEqual([darkWnw.width, darkWnw.height], [frameWidth * 8, frameHeight]);
  assert.deepEqual([standard.width, standard.height], [frameWidth * 8, frameHeight * standardHeadings.length]);
  packReviewPages({
    pages: INTERMEDIATE_PAGES, name, output: "intermediate",
    sourceFrame(index, frame) {
      const row = index * 2 + Math.floor(frame / 8);
      return { source: row === 6 ? darkWnw : intermediate, row: row === 6 ? 0 : row, column: frame % 8 };
    },
  });
  packReviewPages({
    pages: STANDARD_PAGES, name, output: "standard",
    sourceFrame(index, frame) {
      const heading = registration.groups[index][Math.floor(frame / 8)];
      const phase = frame % 8;
      const page = STANDARD_PAGES[index];
      assert.equal(page.directional.runCycles[heading].start, frame - phase);
      assert.deepEqual(page.frameOrigins[frame], registration.origins[heading][phase]);
      return { source: standard, row: standardHeadings.indexOf(heading), column: phase };
    },
  });
}
