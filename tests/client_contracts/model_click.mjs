import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { outlineDirection, ModelOutline, supportVertices, recordModelOutline } from "../../client/src/renderer/model_outline.js";
import { withModelOutlines } from "../../client/src/input/model_click.js";
import { buildSelectionScene, pickSelectionProxy, projectSelectionProxy, selectionProxiesInScreenRect } from "../../client/src/input/selection_projection.js";
import { createOrthographicProjectionSnapshot } from "../../client/src/camera_projection.js";

const camera = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 500);
camera.position.z = 100;
camera.updateMatrixWorld();
const outline = new ModelOutline(T, camera, 10);
const body = supportVertices(new T.BoxGeometry(14, 30, 8).translate(0, 15, 0));
const gun = supportVertices(new T.BoxGeometry(30, 4, 4).translate(15, 20, 0));
const unit = { id: 1, kind: "rifleman", x: 100, y: 100 };
const renderer = { _modelOutlines: new Map() };

assert.equal(outlineDirection(-0.2), outlineDirection(Math.PI * 2 - 0.2));
assert.equal(outlineDirection(0), outlineDirection(0.01));
assert.notEqual(outlineDirection(0), outlineDirection(Math.PI / 16));
{
  const instance = {
    container: { x: 100, y: 100, scale: { x: 1 } },
    sprite: { scale: { x: 1 }, anchor: { x: 0.5, y: 0.5 } }, strip: { frameWidth: 100 },
  };
  outline.begin(instance, false, 0);
  outline.add(body, new T.Matrix4());
  instance.modelBounds = outline.bounds;
  outline.begin(instance, false, 0);
  assert.equal(outline.sampling, false);
  instance.container.x = 200;
  instance.container.scale.x = 2;
  instance.sprite.anchor.y = 0.6;
  recordModelOutline(renderer, unit, instance);
  assert.deepEqual(renderer._modelOutlines.get(1), [200, 100, 200, 0.5, 0.6, ...outline.bounds]);
  outline.begin(instance, true, 0);
  assert.equal(outline.sampling, true, "trench entry changes clipping");
  assert.equal(outline.clip, 10);
}

function pose(angle, trench = false) {
  outline.reset(trench);
  outline.add(body, new T.Matrix4());
  outline.add(gun, new T.Matrix4().makeRotationY(angle));
  recordModelOutline(renderer, unit, {
    modelBounds: outline.bounds, container: { x: 100, y: 100, scale: { x: 1 } },
    sprite: { scale: { x: 1 }, anchor: { x: 0.5, y: 0.5 } }, strip: { frameWidth: 100 },
  });
  return renderer._modelOutlines.get(1);
}
const base = (zoom, mapTilt = 0) => buildSelectionScene({
  entities: [unit, { ...unit, id: 2, shotReveal: true }],
  experimentalGraphicsEnabled: true,
  projection: createOrthographicProjectionSnapshot({
    x: 0, y: 0, zoom, mapTilt, worldW: 1024, worldH: 1024, viewW: 800, viewH: 800,
  }, 800 / zoom),
});
const original = base(1);
const posed = data => withModelOutlines(original, new Map([[1, data], [2, data]]));
assert.equal(posed(pose(0)).proxies.length, 1);
assert.equal(posed([NaN]).proxies[0], original.proxies[0]);
assert.equal(withModelOutlines(original, undefined), original);
for (let i = 0; i < 32; i++) {
  const angle = i * Math.PI / 16;
  const scene = posed(pose(angle));
  const hit = (x, y) => pickSelectionProxy(scene, { x, y })?.id;
  assert.equal(hit(100 + 30 * Math.cos(angle), 80), 1, "moving barrel tip");
  assert.equal(hit(100, 68), 1, "near helmet");
  assert.equal(hit(100, 66), undefined, "old empty headroom");
  assert.equal(hit(100, 104), undefined, "no oversized anchor circle");
  assert.equal(scene.proxies[0].footprint, original.proxies[0].footprint);
  assert.equal(selectionProxiesInScreenRect(scene, { x: 96, y: 70, w: 8, h: 4 }).length, 0);
}
assert.equal(pickSelectionProxy(posed(pose(Math.PI / 2)), { x: 125, y: 80 }), null);
assert.equal(pickSelectionProxy(posed(pose(0, true)), { x: 100, y: 100 }), null);
for (const zoom of [0.2, 1, 4]) {
  const scene = withModelOutlines(base(zoom, 35), new Map([[1, pose(0)]]));
  const q = projectSelectionProxy(scene.proxies[0], scene.projection);
  const foot = scene.projection.project({ x: 100, y: 100, heightPx: 0 });
  const scale = zoom / foot.depth;
  assert.ok(Math.abs(q.screenDirectClickPolygon[0].y - (foot.y - 30 * scale)) < 1e-6);
  const margin = q.screenDirectClickPolygon[0].y - q.screenClickPolygon[0].y;
  const width = 37 * scale; // 7 left of center, 30 right to the gun tip
  assert.ok(Math.abs(margin - Math.max(3, width * 0.1)) < 1e-6);
  const narrow = posed(pose(Math.PI / 2)).proxies[0];
  const side = projectSelectionProxy(narrow, scene.projection);
  const sideMargin = side.screenClickPolygon[2].x - side.screenDirectClickPolygon[2].x;
  assert.ok(Math.abs(sideMargin - Math.max(3, 14 * scale * 0.1)) < 1e-6);
}
const upright = pose(Math.PI / 2);
const neighbor = [...upright];
neighbor[0] += 16;
const pair = withModelOutlines(buildSelectionScene({
  entities: [unit, { ...unit, id: 3, x: 116 }], projection: original.projection,
}), new Map([[1, upright], [3, neighbor]]));
assert.equal(pickSelectionProxy(pair, { x: 109.5, y: 80 }, { preference: p => Number(p.id === 1) }).id, 3,
  "a direct hit beats a preferred unit's halo");
assert.equal(pickSelectionProxy(pair, { x: 107.5, y: 80 }).id, 1, "nearest halo wins");
console.log("Posed model picking passed");
