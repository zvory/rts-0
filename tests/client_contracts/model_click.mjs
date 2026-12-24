import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { recordModelOutline } from "../../client/src/renderer/model_outline.js";
import { withModelOutlines } from "../../client/src/input/model_click.js";
import { buildSelectionScene, pickSelectionProxy, projectSelectionProxy, selectionProxiesInScreenRect } from "../../client/src/input/selection_projection.js";
import { createOrthographicProjectionSnapshot } from "../../client/src/camera_projection.js";

const camera = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 500);
camera.position.z = 100;
camera.updateMatrixWorld();
const unit = { id: 1, kind: "rifleman", x: 100, y: 100 };
function box(entity = unit, facing = 0, scale = 1, trench = false, mounted = false) {
  const renderer = { _modelOutlines: new Map() };
  const container = { x: entity.x, y: entity.y, scale: { x: scale } };
  recordModelOutline(renderer, entity, { container }, facing, trench, mounted);
  return renderer._modelOutlines.get(entity.id);
}
assert.equal(box({ ...unit, shotReveal: true }), undefined);
assert.equal(box({ ...unit, visionOnly: true }), undefined);
const rifle = box();
assert.deepEqual(box({ ...unit, kind: "binoculars" }, Math.PI / 3), rifle, "scanning keeps the Rifleman click area");
assert.deepEqual(box(unit, Math.PI), rifle, "a weapon swing keeps the same click area");
assert.deepEqual(box(unit, 0, 2).slice(2), rifle.slice(2).map(x => 2 * x));
const gunner = { ...unit, kind: "machine_gunner" };
assert.ok(box(gunner, 0, 1, false, true)[2] > box(gunner)[2]);
assert.ok(box(gunner, 0, 1, true, true)[3] < box(gunner)[3], "trench wins over deployment");
const tank = { ...unit, kind: "tank" };
assert.deepEqual(box(tank), box({ ...tank, weaponFacing: Math.PI / 2 }));
assert.ok(box(tank)[2] > box(tank, Math.PI / 2)[2]);
for (const kind of ["tank", "rocket_launcher", "scout_car", "command_car", "anti_tank_gun", "artillery"]) {
  for (let i = 0; i < 32; i++) {
    const [, , half, top, bottom] = box({ ...unit, kind }, i * Math.PI / 16);
    assert.ok(half >= 13 && top >= 20 && bottom >= 9, kind + " covers the chassis");
  }
}
const base = (zoom, mapTilt = 0) => buildSelectionScene({
  entities: [unit, { ...unit, id: 2, shotReveal: true }],

  projection: createOrthographicProjectionSnapshot({
    x: 0, y: 0, zoom, mapTilt, worldW: 1024, worldH: 1024, viewW: 800, viewH: 800,
  }, 800 / zoom),
});
const original = base(1);
const posed = data => withModelOutlines(original, new Map([[1, data], [2, data]]));
const scene = posed(rifle);
assert.equal(scene.proxies.length, 1, "renderer data cannot introduce a reveal");
for (const invalid of [[NaN], [100, 100, -1, 20, 5], [100, 100, NaN, 20, 5], Array(13).fill(1)]) {
  assert.equal(posed(invalid).proxies[0], original.proxies[0]);
}
assert.equal(withModelOutlines(original, undefined), original);
const hit = (x, y) => pickSelectionProxy(scene, { x, y })?.id;
assert.equal(hit(100, 60), 1, "helmet");
assert.equal(hit(100, 105), 1, "feet");
assert.equal(hit(117, 80), 1, "side margin");
assert.equal(hit(120, 80), undefined);
assert.equal(pickSelectionProxy(posed(box(unit, 0, 1, true)), { x: 100, y: 67 }), null);
assert.equal(scene.proxies[0].footprint, original.proxies[0].footprint);
assert.equal(selectionProxiesInScreenRect(scene, { x: 96, y: 70, w: 8, h: 4 }).length, 0);
for (const zoom of [0.2, 1, 4]) {
  const tilted = withModelOutlines(base(zoom, 35), new Map([[1, rifle]]));
  const q = projectSelectionProxy(tilted.proxies[0], tilted.projection);
  const foot = tilted.projection.project({ x: 100, y: 100, heightPx: 0 });
  const scale = tilted.projection.camera.framingScale / foot.depth;
  assert.ok(Math.abs(q.screenDirectClickPolygon[0].y - (foot.y - 39 * scale)) < 1e-6);
  const margin = q.screenDirectClickPolygon[0].y - q.screenClickPolygon[0].y;
  assert.ok(Math.abs(margin - Math.max(4, 3.5 * scale)) < 1e-6);
}
const neighbor = { ...unit, id: 3, x: 131 };
const pair = withModelOutlines(buildSelectionScene({
  entities: [unit, neighbor], projection: original.projection,
}), new Map([[1, rifle], [3, box(neighbor)]]));
assert.equal(pickSelectionProxy(pair, { x: 117.5, y: 80 }, { preference: p => Number(p.id === 1) }).id, 3,
  "a direct hit beats a preferred unit's halo");
assert.equal(pickSelectionProxy(pair, { x: 115, y: 80 }).id, 1, "nearest halo wins");

// Muzzles still follow the full off-axis projection on both sides of the screen.
{
  const { updateModelPerspective, modelMuzzle } = await import("../../client/src/renderer/model_perspective.js");
  const { uprightWorldPoint, projectRendererWorldPoint } = await import("../../client/src/renderer/upright_unit_sprite.js");
  const view = {
    app: { renderer: { screen: { width: 800, height: 600 } } },
    world: { x: 0, y: 0, scale: { x: 2 } }, _mapTiltDegrees: 35,
  };
  const instance = {
    container: { x: 400, y: 340, scale: { x: 1.25 } },
    modelSize: 100, modelAnchor: .62,
  };
  const cam = camera.clone();
  cam.position.y = 12;
  cam.updateMatrixWorld();
  const tip = new T.Vector3(8, 20, 25);
  const muzzle = modelMuzzle(tip.clone(), cam, instance);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, [actual, expected]);
  for (const dx of [-300, 0, 300]) {
    view.world.x = dx;
    updateModelPerspective(view, instance);
    const projected = projectRendererWorldPoint(view, uprightWorldPoint(view, instance.container, muzzle));
    const distance = 1800 - 80 * Math.sin(35 * Math.PI / 180) - 25 * 2.5;
    near(projected.x, 400 + (dx + 8 * 2.5) * 1800 / distance);
    near(projected.y, 300 + (80 * Math.cos(35 * Math.PI / 180) - 20 * 2.5) * 1800 / distance);
  }
  view._mapTiltDegrees = 0;
  updateModelPerspective(view, instance);
  assert.equal(instance.perspective, null);
  assert.equal(uprightWorldPoint(view, instance.container, muzzle), muzzle);
}
console.log("Model body picking and perspective passed");
