import assert from "node:assert/strict";
import { ExhaustBatch } from "../../client/src/renderer/exhaust_batch.js";

const queue = [];
const group = { onChildViewUpdate: run => queue.push(run) };
const layer = {
  children: [],
  addChild(child) { this.children.push(child); child.parentRenderGroup = group; },
};
const P = {
  Container: class {
    groupColor = 0xffffff;
    groupAlpha = 0.5;
    groupBlendMode = "normal";
    groupTransform = { x: 3 };
    destroy() { layer.children.splice(layer.children.indexOf(this), 1); }
  },
  Matrix: class {
    set(a, b, c, d, tx, ty) { Object.assign(this, { a, b, c, d, tx, ty }); }
    appendFrom(local, parent) { Object.assign(this, local); this.tx += parent.x; }
  },
  BatchableSprite: class {
    destroy() { this.destroyed = true; }
  },
  multiplyColors: color => color,
};
const draws = [], updates = [];
const renderer = { _roundPixels: 0, renderPipes: {
  batch: { addToBatch(quad) {
    draws.push(quad);
    quad._batcher = { updateElement(item) { updates.push(item); } };
  } },
  blendMode: { pushBlendMode() {}, popBlendMode() {} },
} };
const batch = new ExhaustBatch(P, layer, renderer);
const pipe = renderer.renderPipes.rtsExhaust;
const texture = {};
function draw(count, x) {
  batch.used = 0;
  for (let i = 0; i < count; i++) batch.push(texture, x + i, 2, 8, 0x123456, 0.75);
  batch.finish();
  draws.length = updates.length = 0;
  if (queue.some(run => pipe.validateRenderable(run))) {
    for (const child of layer.children) child.collectRenderablesSimple({});
  } else {
    for (const run of queue) pipe.updateRenderable(run);
  }
  queue.length = 0;
}

draw(2, 7);
const first = draws[0];
assert.equal(first.groupColorAlpha, 0x5f563412);
assert.equal(first.texture, texture);
assert.equal(first.transform.a, 0.25);
assert.equal(first.transform.tx, 10);
draw(2, 8);
assert.equal(updates.length, 2);
assert.equal(updates[0], first);
assert.equal(first.transform.tx, 11);
const sword = { collectRenderablesSimple() { draws.push(this); } };
layer.addChild(sword);
draw(3, 10);
assert.deepEqual(draws.map(q => q === sword ? "sword" : q.transform.tx), [13, 14, "sword", 15]);
draw(1, 5);
assert.deepEqual(draws, [first, sword]);
draw(0, 1);
assert.deepEqual(draws, [sword]);
draw(2, 2);
assert.equal(draws[0], first);
batch.destroy();
assert(first.destroyed);
assert.deepEqual(layer.children, [sword]);
assert(!renderer.renderPipes.rtsExhaust);
