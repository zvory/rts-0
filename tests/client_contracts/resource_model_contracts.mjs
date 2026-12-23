import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { KIND } from "../../client/src/protocol.js";
import { ResourceModels, extractorPose } from "../../client/src/renderer/resource_models.js";
import { _drawResource } from "../../client/src/renderer/resources.js";

const png = PNG.sync.read(readFileSync(new URL("../../client/assets/rigs/resource-machinery/models.png", import.meta.url)));
let ready, released = 0;
const renderer = { _trackVisualAsset(id, promise) { ready = promise; } };
const pixi = {
  Rectangle: class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  },
  Texture: class {
    constructor({frame}) { this.frame = frame; }
    destroy() { this.destroyed = true; }
  },
};
const load = async () => ({ source: {}, destroy(full) { assert.equal(full, true); released++; } });
const models = new ResourceModels(pixi, renderer, load);
await ready;
function pixels(texture) {
  const { x, y, width, height } = texture.frame;
  assert(x + width <= png.width && y + height <= png.height);
  let opaque = 0;
  for (let j = y; j < y + height; j++) {
    for (let i = x; i < x + width; i++) {
      if (png.data[4 * (j * png.width + i) + 3] > 128) opaque++;
    }
  }
  return opaque;
}
for (const [kind, count] of [[KIND.PUMP_JACK, 72], [KIND.STEEL_MINE, 6]]) {
  const e = { kind, id: 23, extractorActive: true };
  const poses = new Set(Array.from({ length: count }, (_, i) => extractorPose(e, (i + 0.5) * 1000 / 30, false)));
  assert.equal(poses.size, count);
  assert.equal(extractorPose(e, 0, false), extractorPose(e, count * 1000 / 30, false));
  const rest = extractorPose(e, 1000, true);
  assert.equal(extractorPose({ ...e, extractorActive: false }, 0, false), rest);
  assert.equal(extractorPose({ kind, id: e.id }, 5000, false), rest);
  if (kind === KIND.STEEL_MINE) assert(!poses.has(rest), "resting breaker has no flying debris");
  for (const pose of [...poses, rest]) {
    assert(pixels(models.frame(2 * pose)) > 1000);
    assert(pixels(models.frame(2 * pose + 1)) > 40, "visible team paint");
  }
}
const draws = [];
const g = {
  position: { set() {} },
  context: { texture(...args) { draws.push(args); } },
  circle() { return this; },
  stroke({color}) { this.rim = color; },
};
renderer._resourceModels = models;
renderer._staticSlot = () => g;
for (const kind of [KIND.OIL, KIND.STEEL]) {
  _drawResource.call(renderer, { id: 1, kind, golden: true });
  assert.equal(g.rim, 0xffcd54);
  assert.equal(g.alpha, 1);
  const full = draws.pop();
  assert(pixels(full[0]) > 1000);
  _drawResource.call(renderer, { id: 1, kind, remaining: 0 }, { isVisible: () => false });
  assert.equal(g.alpha, 0.7);
  const empty = draws.pop();
  assert.equal(empty[0], full[0]);
  assert.equal(empty[4], full[4] * 0.55);
}
const first = models.frame(0);
models.destroy();
assert(first.destroyed);
const late = new ResourceModels(pixi, renderer, load);
late.destroy();
await ready;
assert.equal(released, 2);
assert(!late.sheet);
console.log("Resource models: atlas coverage, cadence, idle poses, fog, depletion, team paint and teardown passed");
