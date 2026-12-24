import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { MODEL_BATCH_CAPACITY, ModelBatches } from "../../client/src/renderer/model_batches.js";
import { buildingOutsideView } from "../../client/src/renderer/upright_building_sprite.js";
import { ModelGroups } from "../../client/src/renderer/model_groups.js";

class Container {
  constructor(parent) {
    this.children = [];
    this.visible = this.renderable = true;
    this.alpha = 1;
    this.scale = { x: 1 };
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
  constructor(_, scene) { this.capacity = MODEL_BATCH_CAPACITY; this.targets = []; this.scene = scene; }
  push(root, kind, instance) { this.targets.push(instance); }
  reset() { this.targets.length = 0; }
  destroy() { this.destroyed = true; }
}
// Both regular and isolated pages track the sun without traversing the meshes.
{
  const scene = new T.Scene();
  const sun = new T.DirectionalLight();
  scene.add(sun, new T.HemisphereLight());
  const family = new ModelGroups(Batch, T, scene, null, 192);
  const pages = [family.create(), family.create(true)];
  for (const page of pages) {
    assert.equal(page.scene.matrixWorldAutoUpdate, false);
    const lightLayers = page.scene.children[0].shadow.camera.layers;
    assert.ok(lightLayers.isEnabled(0) && lightLayers.isEnabled(1));
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 1);
    page.scene.add(mesh);
    for (const x of [23, -71, 0]) {
      sun.position.set(x, 45, -x);
      sun.castShadow = x > 0;
      family.start(page);
      const before = page.scene.children.map(node => node.matrixWorld.clone());
      assert.equal(page.scene.children[0].castShadow, sun.castShadow);
      assert.ok(new T.Vector3().setFromMatrixPosition(before[0]).equals(sun.position));
      page.scene.updateMatrixWorld();
      assert.deepEqual(page.scene.children.map(node => node.matrixWorld), before);
    }
  }
}

// Offscreen color work can be omitted only if the next unit keeps its atlas slot.
for (const tilt of [0, 35, 45]) {
  const units = new Container();
  const renderer = {
    layers: { units }, app: { renderer: { screen: { width: 1200, height: 800 }, resolution: 1.5 } },
    world: { x: 0, y: 0, scale: { x: 2 } }, _mapTiltDegrees: tilt,
    _directModels: { groups: [] },
  };
  const submitted = [];
  class BuildingBatch extends Batch {
    begin(instance) { this.targets.push(instance); }
    push(_, kind, instance) { submitted.push(this.targets.length); this.begin(instance); }
  }
  const family = new ModelGroups(BuildingBatch, T, new T.Scene(), null, 192);
  const distant = { building: true, modelAnchor: .5, modelSize: 192, container: new Container(units) };
  const centerX = tilt ? 600 : 300;
  distant.container.y = tilt ? 400 : 200;
  distant.container.x = centerX - 1200;
  const edge = { ...distant, container: new Container(units) };
  edge.container.x = centerX - 395; // Two CSS pixels of a zoomed 192px tile are still in view.
  edge.container.y = distant.container.y;
  family.push(renderer, {}, "barracks", distant);
  family.push(renderer, {}, "factory", edge);
  family.push(renderer, {}, "factory", distant, false, {});
  family.push(renderer, {}, "tank", { ...distant, building: false });
  assert.deepEqual(submitted, [1, 2, 3], "keep partial tiles, casters and units");
  assert.equal(family.groups[0].targets[0], distant);
  family.reset();
  family.selfShadow = true;
  family.push(renderer, {}, "barracks", distant);
  assert.equal(submitted.length, 4, "self-shadow grid still includes distant geometry");
  family.reset();
  family.selfShadow = false;
  renderer.world.x = 2400;
  family.push(renderer, {}, "barracks", distant);
  assert.equal(submitted.length, 5, "re-entry draws immediately");
  assert.equal(buildingOutsideView(renderer, distant), false);
  const cached = distant.tileVisibility;
  assert.equal(buildingOutsideView(renderer, distant), false);
  assert.equal(distant.tileVisibility, cached, "reuse unchanged projection");
  renderer.world.scale.x = 0.25;
  assert.equal(buildingOutsideView(renderer, distant), true, "zoom invalidates the tile test");
  renderer.world.scale.x = 2;
  assert.equal(buildingOutsideView(renderer, distant), false, "return to visible without a stale frame");
  if (tilt) {
    family.reset();
    distant.container.y = 5000;
    family.push(renderer, {}, "barracks", distant);
    assert.equal(submitted.length, 6, "keep fallback body when projection crosses the horizon");
  }
  family.destroy();
}

// A hidden rig may warm through its reserved slot once per page. Real color
// batches must receive current poses immediately if a jump outruns warmup.
{
  const units = new Container();
  const renderer = {
    layers: { units }, app: { renderer: { screen: { width: 800, height: 600 }, resolution: 1 } },
    world: { x: 0, y: 0, scale: { x: 1 } }, _directModels: { groups: [] },
  };
  const paint = new Set(["roof"]);
  const family = new ModelGroups(ModelBatches, T, new T.Scene(), new T.OrthographicCamera(), 192, null, paint);
  const bodies = ["barracks", "factory", "depot"].map(kind => {
    const container = new Container(units);
    container.x = -500;
    container.y = 200;
    const root = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial());
    return { kind, model: { root }, container, modelAnchor: .5, modelSize: 192, building: true };
  });
  function draw(frame) {
    family.reset();
    renderer._directModels.groups.length = 0;
    renderer._renderFrameCount = frame;
    for (const body of bodies) family.push(renderer, body.model.root, body.kind, body);
    assert.deepEqual(family.groups.flatMap(group => group.targets), bodies);
    return family.groups.flatMap(group => group.active.map(batch => batch.directSlots[0]));
  }
  assert.deepEqual(draw(0), []);
  family.groups[0].capacity = 2;
  assert.deepEqual(draw(12), [], "do not force queued paint uploads");
  paint.clear();
  assert.deepEqual(draw(13), [0], "only one cold rig across regular and overflow pages");
  assert.deepEqual(draw(14), []);
  assert.deepEqual(draw(25), [1], "skip the resident rig without spending the allowance");
  bodies[2].container.x = 400;
  assert.deepEqual(draw(26), [0], "visible overflow tile need not wait");
  bodies[2].container.x = -500;
  assert.deepEqual(draw(37), [], "all plans resident");
  family.destroy();
  for (const { model: { root } } of bodies) {
    root.material.dispose();
    root.geometry.dispose();
  }
}

const previous = globalThis.PIXI;
const events = [];
const disposed = [];
globalThis.PIXI = {
  Container,
  RenderContainer: class extends Container { constructor({render}) { super(); this.render = render; } },
  Rectangle: class { constructor(x,y,width,height) { Object.assign(this, { x,y,width,height }); } },
  Texture: class { constructor(options) { Object.assign(this, options); } destroy(source) { assert.equal(source, false); } },
  RenderTexture: { create: options => ({ ...options, source: {}, destroy() { disposed.push(this); } }) },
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
    draw(group, views) { events.push([group.targets.length, views.length]); },
    destroy() {},
  };
  const faded = {container: new Container(units), modelAnchor: .5, modelSize: 80};
  faded.container.y = 1.5;
  faded.container.alpha = .35;
  family.push(renderer, {}, "rifleman", faded);
  assert.deepEqual(events, [], "opacity alone does not require an extra pass");
  const halo = {container: new Container(units), radiant: true, modelAnchor: .5, modelSize: 80};
  family.push(renderer, {}, "warrior", halo);
  assert.deepEqual(events, [[1, 1]]);
  assert.equal(family.effect.targets.length, 0);
  assert.equal(halo.sprite.texture.scaleMode, "nearest");
  bodies[1].container.scale.x = .85;
  direct.prepare();
  assert.deepEqual(events.slice(1), [[225,225],[3,3]]);
  assert.equal(faded.container.alpha, .35);
  assert.equal(faded.sprite.texture.source, bodies.at(-1).sprite.texture.source);
  assert.notEqual(faded.sprite.texture, bodies.at(-1).sprite.texture);
  assert.equal(bodies[0].sprite.texture.source, bodies[1].sprite.texture.source);
  assert.notEqual(bodies[0].sprite.texture.source, bodies.at(-1).sprite.texture.source);
  assert.deepEqual({...bodies[1].sprite.texture.frame}, {x:80,y:0,width:68,height:68});
  assert.equal(bodies[1].strip.frameWidth, 68);
  assert.equal(bodies[15].sprite.texture.frame.y, 80);
  direct.reset();
  family.reset();
  family.selfShadow = true;
  family.push(renderer, {}, "rifleman", faded);
  assert.deepEqual(events.slice(3), [[1, 1]], "a self-shadowed fade keeps its own light grid");
  assert.equal(family.effect.selfShadow, true);
  assert.equal(faded.sprite.texture.scaleMode, "nearest");
  family.selfShadow = false;
  direct.reset();
  family.reset();
  const external = {container: new Container(new Container()), modelAnchor: .5, modelSize: 80};
  external.container.alpha = .4;
  family.push(renderer, {}, "rifleman", external);
  assert.deepEqual(direct.effects, [external], "out-of-layer fades still render immediately");
  assert.equal(family.effect.selfShadow, false);
  assert.equal(external.sprite.visible, true);
  assert.equal(external.container.alpha, .4);
  assert.equal(direct.groups.length, 0);
  direct.reset();
  family.reset();
  faded.container.alpha = 1;
  bodies[1].container.scale.x = 1;
  for (const body of [faded, bodies[1]]) family.push(renderer, {}, "rifleman", body);
  direct.prepare();
  assert.equal(faded.sprite.visible, true);
  assert.equal(faded.sprite.texture.source, bodies[0].sprite.texture.source);
  assert.equal(bodies[1].strip.frameWidth, 80);
  assert.equal(bodies[1].sprite.texture.frame.width, 80);
  assert.equal(direct.groups.length, 1);
  // Queued bodies retain their visibility until the page resolves. Avoid
  // dirtying the sorted scene twice between presentations of a stable view.
  const body = bodies[1];
  Object.assign(body.container, { x: 600, y: 400 });
  Object.assign(body.sprite, { x: 0, y: 0, anchor: { x: .5, y: .5, set() {} }, scale: { x: 1, y: 1, set() {} } });
  PIXI.PerspectiveMesh = class { setCorners(...points) { this.points = points; } };
  renderer.app.renderer.screen = { width: 1200, height: 800 };
  renderer.app.renderer.resolution = 2;
  renderer.world = { scale: { x: 1 }, x: 0, y: 0 };
  renderer._mapTiltDegrees = 35;
  const queue = () => {
    direct.reset();
    family.reset();
    family.push(renderer, {}, "rifleman", body);
  };
  queue();
  direct.prepare();
  assert.equal(body.sprite.visible, false);
  assert.equal(body.uprightMesh.visible, true);
  const points = body.uprightMesh.points;
  queue();
  assert.equal(body.uprightMesh.visible, true);
  direct.prepare();
  assert.equal(body.uprightMesh.points, points);
  body.container.x = -1800;
  queue();
  direct.prepare();
  assert.equal(body.sprite.visible, false, "fully offsheet bodies never expose the flat fallback");
  assert.equal(body.uprightMesh.visible, false);
  assert.equal(body.uprightMesh.points, points, "skip offsheet 8×8 grid updates");
  assert.equal(family.groups[0].targets[0], body, "preserve the body's page slot");
  body.container.x = 600;
  queue();
  direct.prepare();
  assert.equal(body.uprightMesh.visible, true, "restore an unchanged cached mesh on re-entry");
  assert.equal(body.uprightMesh.points, points);
  body.container.x = -1800;
  body.sprite.filters = [{}];
  queue();
  direct.prepare();
  assert.equal(body.uprightMesh.visible, true, "filters can expand a body beyond its corners");
  body.sprite.filters = null;
  body.container.x = 600;
  body.container.y = 5000;
  queue();
  direct.prepare();
  assert.equal(body.sprite.visible, true);
  assert.equal(body.uprightMesh.visible, false);
  renderer._mapTiltDegrees = 0;
  queue();
  assert.equal(body.sprite.visible, true);
  direct.prepare();
  assert.equal(body.uprightMesh.visible, false);
  const vehicles = new ModelGroups(Batch, T, new T.Scene(), null, 192);
  for (let i=0; i<65; i++) {
    const container = new Container(units);
    container.scale.x = i === 0 ? 1.2 : i === 1 ? .75 : 1;
    vehicles.push(renderer, {}, "vehicle", {container, modelSize:192, modelAnchor:.5});
  }
  direct.prepare();
  assert.equal(vehicles.groups.length, 2);
  assert.deepEqual(vehicles.groups[0].targets.slice(0,3).map(b=>b.sprite.texture.frame.width), [230,144,192]);
  assert.equal(direct.pages.get(vehicles.groups[0]).target.width, 1840);
  for (let i=0; i<60; i++) direct.reset();
  assert.equal(direct.pages.size, 0);
  direct.destroy();
  family.destroy();
  vehicles.destroy();
  assert.equal(disposed.length, 5);
  assert.ok(family.groups.every(group => group.destroyed));
} finally {
  if (previous === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previous;
}
console.log("Direct model pixel density, overflow and batched opacity and isolated effects passed");
