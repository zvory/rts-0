import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { MODEL_BATCH_CAPACITY } from "../../client/src/renderer/model_batches.js";
import { ModelGroups } from "../../client/src/renderer/model_groups.js";

class Container {
  constructor(parent) {
    this.children = [];
    this.visible = this.renderable = true;
    this.alpha = 1;
    parent?.addChild(this);
  }
  addChild(child) { this.children.push(child); child.parent = this; }
  removeFromParent() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  destroy() { this.destroyed = true; }
  sortChildren() { this.children.sort((a, b) => a.y - b.y); }
}
class Batch {
  constructor(_, scene) { this.targets = []; this.scene = scene; }
  push(root, kind, instance) { this.targets.push(instance); }
  reset() { this.targets.length = 0; }
  destroy() { this.destroyed = true; }
}
const previous = globalThis.PIXI;
const events = [];
const disposed = [];
globalThis.PIXI = {
  Container,
  RenderContainer: class extends Container { constructor({render}) { super(); this.render = render; } },
  RenderTexture: { create: options => ({ ...options, destroy() { disposed.push(this); } }) },
  Sprite: class { anchor = { set() {} }; scale = { set() {} }; },
};
try {
  const units = new Container();
  const renderer = { layers: {units}, app: { renderer: {
    render({container}) { container.children[0].render(); },
  } } };
  const family = new ModelGroups(Batch, T, new T.Scene());
  const count = MODEL_BATCH_CAPACITY + 2;
  const bodies = Array.from({length: count}, (_, i) => {
    const container = new Container(units);
    container.y = count - i;
    const instance = { container, modelAnchor: .5, modelSize: 80 };
    family.push(renderer, {}, "rifleman", instance);
    return instance;
  });
  const direct = renderer._directModels;
  direct.gpu = {
    draw(groups, n, isolated) { events.push([groups.length, n, !!isolated]); },
    marker(z) { events.push(z); },
    finish() { events.push("end"); },
    destroy() {},
  };
  const faded = {container: new Container(units), modelAnchor: .5, modelSize: 80};
  faded.container.y = 1.5;
  faded.container.alpha = .35;
  family.push(renderer, {}, "rifleman", faded);
  assert.deepEqual(events, [[1, 1, true], "end"]);
  assert.equal(family.effect.targets.length, 0);
  assert.equal(faded.sprite.texture.scaleMode, "nearest");
  new Container(units).y = 1.6;
  new Container(units).y = 80.5;
  direct.prepare();
  for (const c of units.children) for (const marker of c.children) marker.render?.();
  assert.deepEqual(events.slice(2), [[2, count, false], 1-1/count, 1-80/count, "end"]);
  assert.ok(bodies[0].directDepth < bodies.at(-1).directDepth);
  direct.reset();
  family.reset();
  assert.ok(bodies.every(body => body.container.children.length === 0));
  faded.container.alpha = 1;
  family.push(renderer, {}, "rifleman", faded);
  direct.prepare();
  assert.equal(faded.sprite.visible, false);
  assert.equal(direct.groups.length, 1);
  assert.equal(faded.directDepth, 0);
  direct.destroy();
  family.destroy();
  assert.equal(disposed.length, 1);
  assert.ok(family.groups.every(group => group.destroyed));
} finally {
  if (previous === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previous;
}
console.log("Direct model ordering, overflow and isolated opacity passed");
