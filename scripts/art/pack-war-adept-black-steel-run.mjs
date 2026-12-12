#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import { packWarAdeptFrames } from "./war-adept-pack.mjs";
import { STRIP } from "../../client/src/renderer/rigs/war_adept_black_steel_run_metadata.js";
import { PAGES as INTERMEDIATE_PAGES } from "../../client/src/renderer/rigs/war_adept_intermediate_run_metadata.js";
import { PAGES as STANDARD_PAGES } from "../../client/src/renderer/rigs/war_adept_standard_run_metadata.js";

const asset = new URL("../../client/assets/rigs/war-adept-black-steel-run-v1/", import.meta.url);
const check = process.argv.includes("--check");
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
  scale: .81 * 1.20,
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

const sizeReferenceUrl = new URL("references/size-normalized/", asset);
const sizeRegistration = JSON.parse(fs.readFileSync(new URL("registration.json", sizeReferenceUrl)));
const sizeRows = new Map(sizeRegistration.headings.map((heading, row) => [heading, row]));
assert.equal(sizeRows.size, sizeRegistration.headings.length);
const sizeAtlases = Object.fromEntries(Object.keys(keyframes).map(name => {
  const atlas = PNG.sync.read(fs.readFileSync(new URL(`${name}.png`, sizeReferenceUrl)));
  assert.deepEqual([atlas.width, atlas.height], [frameWidth * eastCycle.count, frameHeight * sizeRows.size]);
  return [name, atlas];
}));

function copyNormalizedCycle(name, image, heading, start, origins) {
  const row = sizeRows.get(heading);
  if (row === undefined) return;
  assert.deepEqual(origins.slice(start, start + eastCycle.count), sizeRegistration.origins[heading]);
  for (let phase = 0; phase < eastCycle.count; phase++) {
    const frame = start + phase;
    PNG.bitblt(sizeAtlases[name], image, phase * frameWidth, row * frameHeight,
      frameWidth, frameHeight, frame % frameColumns * frameWidth, Math.floor(frame / frameColumns) * frameHeight);
  }
}

function writeAtlas(name, image) {
  const path = new URL(`generated/${name}.png`, asset);
  const bytes = PNG.sync.write(image);
  if (check) {
    assert.ok(fs.readFileSync(path).equals(bytes), `Stale War Adept run atlas ${name}`);
  } else {
    fs.writeFileSync(path, bytes);
  }
}

for (const [name, keys] of Object.entries(keyframes)) {
  const image = new PNG({ width: keys.width, height: frameHeight * Math.ceil(frameCount / frameColumns) });
  PNG.bitblt(keys, image, 0, 0, keys.width, keys.height, 0, 0);
  PNG.bitblt(east[name], image, 0, 0, keys.width, east[name].height, 0, keys.height);
  copyNormalizedCycle(name, image, 4, eastCycle.start, frameOrigins);
  writeAtlas(name, image);
}

// RGB gains from the approved comparison with each heading's two neighbors.
const approvedRunToneGains = {
  1: 0.8158502151548847,  // NNE, between N and NE
  3: 0.8434927743900165,  // ENE, between NE and E
  7: 0.9586889599372508,  // SSE, between SE and S
  9: 0.869581097023798,   // SSW, between S and SW
  11: 0.8873201803277546, // WSW, between SW and W
};

function applyRunTone(image, x, y, gain) {
  for (let row = y; row < y + frameHeight; row++) {
    const end = (row * image.width + x + frameWidth) * 4;
    for (let pixel = (row * image.width + x) * 4; pixel < end; pixel += 4) {
      for (let channel = 0; channel < 3; channel++) {
        image.data[pixel + channel] = Math.round(image.data[pixel + channel] * gain);
      }
    }
  }
}

// Copy registered review cells into bounded production pages without resampling.
const registration = JSON.parse(fs.readFileSync(new URL("references/full-run/origins.json", asset)));
const standardHeadings = registration.groups.flat();
const intermediateHeadings = [1, 3, 5, 7, 9, 11, 13, 15];
const wnwHeading = 13;
function readReviewAtlas(path, rows) {
  const atlas = PNG.sync.read(fs.readFileSync(new URL(path, asset)));
  assert.deepEqual([atlas.width, atlas.height], [frameWidth * eastCycle.count, frameHeight * rows], path);
  return atlas;
}

function createReviewPacker(pages, headings, output, origins) {
  const sourceRows = new Map(headings.map((heading, row) => [heading, row]));
  assert.equal(sourceRows.size, headings.length, `Duplicate ${output} review heading`);
  const layouts = pages.map(page => {
    assert.deepEqual([page.frameWidth, page.frameHeight], [frameWidth, frameHeight]);
    const cycles = Object.entries(page.directional.runCycles).sort((a, b) => a[1].start - b[1].start);
    assert.equal(page.frameCount, cycles.length * eastCycle.count);
    assert.equal(page.frameOrigins.length, page.frameCount);
    return cycles.map(([headingKey, { start, count }], slot) => {
      const heading = Number(headingKey);
      const row = sourceRows.get(heading);
      assert.ok(sourceRows.delete(heading), `Missing or repeated ${output} review heading ${heading}`);
      assert.equal(count, eastCycle.count);
      assert.equal(start, slot * count);
      if (origins) assert.deepEqual(page.frameOrigins.slice(start, start + count), sizeRegistration.origins[heading] ?? origins[heading]);
      return { heading, row, start, count };
    });
  });
  assert.equal(sourceRows.size, 0, `Unpacked ${output} review headings`);

  return (name, source, replacements = {}, toneGains = {}) => {
    for (const [index, page] of pages.entries()) {
      const columns = page.frameColumns;
      const image = new PNG({
        width: frameWidth * columns,
        height: frameHeight * Math.ceil(page.frameCount / columns),
      });
      for (const { heading, row, start, count } of layouts[index]) {
        const replacement = replacements[heading];
        for (let phase = 0; phase < count; phase++) {
          const frame = start + phase;
          const x = frame % columns * frameWidth;
          const y = Math.floor(frame / columns) * frameHeight;
          PNG.bitblt(replacement || source, image, phase * frameWidth, replacement ? 0 : row * frameHeight,
            frameWidth, frameHeight, x, y);
          const gain = toneGains[heading];
          if (gain !== undefined) applyRunTone(image, x, y, gain);
        }
        copyNormalizedCycle(name, image, heading, start, page.frameOrigins);
      }
      writeAtlas(`${output}-${index}-${name}`, image);
    }
  };
}

const packIntermediate = createReviewPacker(INTERMEDIATE_PAGES, intermediateHeadings, "intermediate");
const packStandard = createReviewPacker(STANDARD_PAGES, standardHeadings, "standard", registration.origins);
for (const name of Object.keys(keyframes)) {
  const intermediate = readReviewAtlas(`references/intermediate/registered-${name}.png`, intermediateHeadings.length);
  const darkWnw = readReviewAtlas(`references/intermediate/wnw/dark-registered-${name}.png`, 1);
  const standard = readReviewAtlas(`references/full-run/registered-${name}.png`, standardHeadings.length);
  packIntermediate(name, intermediate, { [wnwHeading]: darkWnw }, approvedRunToneGains);
  packStandard(name, standard);
}
