import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { KIND } from "../../client/src/protocol.js";
import { ResourceModels, extractorPose } from "../../client/src/renderer/resource_models.js";
import { _drawResource } from "../../client/src/renderer/resources.js";

const png = PNG.sync.read(readFileSync(new URL("../../client/assets/rigs/resource-machinery/models.png", import.meta.url)));
let ready, released = 0;
const renderer = { _trackVisualAsset(id, promise) { ready = promise; } };
const samples = new Map();
let canvasReleased = false;
function createCanvas(width, height) {
  assert.deepEqual([width, height], [832, 1088]);
  return { getContext: () => ({
    drawImage(image, x, y, w, h, dx, dy, size, height) {
      assert.equal(image.data, png.data);
      assert.deepEqual([w,h], [156,156]);
      assert.equal(size, height);
      assert(!samples.has(dx + "," + dy));
      samples.set(dx + "," + dy, {x,y,width:w,height:h,size});
    },
  }) };
}
const pixi = {
  Rectangle: class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  },
  Texture: class {
    static from(canvas) {
      return { source: { resource: canvas }, destroy(full) { canvasReleased = full; } };
    }
    constructor({frame}) { this.frame = frame; }
    destroy() { this.destroyed = true; }
  },
};
const load = async () => ({ ...png, close() { released++; } });
const models = new ResourceModels(pixi, renderer, load, createCanvas);
await ready;
assert.equal(samples.size, 218);
assert.equal(models.sheet.source.scaleMode, "nearest");
assert.equal(released, 1);
function pixels(texture, index) {
  const frame = texture.frame;
  const { x, y, width, height, size } = samples.get(frame.x + "," + frame.y);
  assert.equal(y / 156 * 13 + x / 156, index);
  assert.deepEqual([frame.width, frame.height], [size, size]);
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
    assert(pixels(models.frame(2 * pose), 2 * pose) > 1000);
    assert(pixels(models.frame(2 * pose + 1), 2 * pose + 1) > 40, "visible team paint");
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
  const source = kind === KIND.OIL ? 160 : 158;
  assert(pixels(full[0], source) > 1000);
  assert.equal(full[0].frame.width, 64);
  _drawResource.call(renderer, { id: 1, kind, remaining: 0 }, { isVisible: () => false });
  assert.equal(g.alpha, 0.7);
  const empty = draws.pop();
  assert.equal(empty[0].frame.width, 35);
  for (let i = 0; i <= 100; ++i) {
    const scale = 0.55 + 0.45 * i / 100;
    models.deposit(g, kind, scale);
    const [texture,,x,y,w,h] = draws.pop();
    assert.equal(texture.frame.width, Math.round(scale * 64));
    assert.deepEqual([x,y,w,h], [-32*scale,-32*scale,64*scale,64*scale]);
    assert(pixels(texture, source) > 1000);
  }
  assert.equal(empty[4], full[4] * 0.55);
}
g.rtsStaticRedraw = true;
for (const kind of [KIND.PUMP_JACK, KIND.STEEL_MINE]) {
  const entity = {kind, id:23, extractorActive:true};
  models.extractor(renderer, entity, 0x1245ff, 1000, false);
  const [body, paint] = draws.splice(0);
  const pose = extractorPose(entity, 1000, false);
  assert.equal(body[0], models.frame(2 * pose));
  assert.equal(paint[0], models.frame(2 * pose + 1));
  assert.deepEqual(body.slice(1), [0xffffff,-32,-32,64,64]);
  assert.deepEqual(paint.slice(1), [0x1245ff,-32,-32,64,64]);
}
assert.equal(samples.size, 218);
const first = models.frame(0);
models.destroy();
assert(first.destroyed);
assert.equal(canvasReleased, true);
const late = new ResourceModels(pixi, renderer, load, createCanvas);
late.destroy();
await ready;
assert.equal(released, 2);
assert(!late.sheet);
const invalid = new ResourceModels(pixi, renderer, async () => ({ ...await load(), width: 1 }), createCanvas);
await assert.rejects(ready, /Invalid resource model sheet dimensions/);
assert.equal(released, 3);
assert(!invalid.sheet);
invalid.destroy();
console.log("Resource models: atlas coverage, cadence, idle poses, fog, depletion, team paint and teardown passed");
