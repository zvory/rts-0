import { isDiscipleKind } from "../../client/src/protocol.js";
import { groupDiscipleParts } from "../../client/src/renderer/disciple_parts.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { posedGroupMatrix, VehicleBatches } from "../../client/src/renderer/vehicle_batches.js";
import { ModelGroups } from "../../client/src/renderer/model_groups.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION } from "../../client/src/renderer/model_lighting.js";
import { frameStripShadowOverrides } from "../../client/src/renderer/frame_strip_shadow_overrides.js";
import { DEFAULT_MAP_SUN } from "../../client/src/config.js";

import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { build as buildCommandCar } from "../../client/src/renderer/kj_command_car.js";
import { build as buildRocketTruck } from "../../client/src/renderer/kj_rocket_launcher.js";
import { build as buildWorker } from "../../client/src/renderer/kj_worker.js";
import { build as buildPlane } from "../../client/src/renderer/kj_scout_plane.js";
import { combineBuildingParts } from "../../client/src/renderer/building_geometry.js";
import { ModelBatches, MODEL_BATCH_CAPACITY } from "../../client/src/renderer/model_batches.js";

{
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-5, 5, 5, -5, 0.01, 50);
  camera.rotation.x = -0.7;
  const page = new ModelBatches(T, scene, camera, 192);
  page.selfShadow = true;
  const root = new T.Group();
  const pivot = new T.Group();
  const paint = new T.MeshStandardMaterial();
  pivot.add(new T.Mesh(new T.BoxGeometry(), paint), new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()));
  combineBuildingParts(T, pivot);
  root.add(pivot);
  for (let i = 0; i < 3; i++) {
    pivot.visible = i !== 1;
    pivot.position.y = i * 2;
    paint.color.setHex(i ? 0xff0000 : 0x00ff00);
    page.push(root, "yard", {}, false, null);
  }
  const [first, second] = page.prepareBatches();
  assert.deepEqual(scene.children, [first, second], "preserve distinct draws in order");
  assert.equal(second.streamOwner, first);
  assert.equal(second.instanceMatrix, first.instanceMatrix);
  assert.equal(second.instanceMatrix.array[16 + 13], 4);
  assert.equal(second.directSlots, first.directSlots);
  assert.deepEqual([...second.directSlots.slice(0, second.count)], [0, 2]);
  assert.deepEqual([...first.instanceColor.array.slice(0, 6)], [0, 1, 0, 1, 0, 0]);
  assert.deepEqual([...second.instanceColor.array.slice(0, 6)], [1, 1, 1, 1, 1, 1]);
  page.destroy();
}

{
  const camera = new T.OrthographicCamera(-5, 5, 5, -5, 0.01, 50);
  camera.position.set(0, 20, 14);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const scene = new T.Scene();
  const models = new ModelBatches(T, scene, camera, 320);
  const root = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  const flash = body.clone();
  const tracks = new T.InstancedMesh(body.geometry, body.material, 3);
  flash.material = new T.MeshBasicMaterial();
  flash.position.x = 4;
  tracks.setMatrixAt(1, new T.Matrix4().makeTranslation(2, 0, 0));
  root.add(body, flash, tracks);
  const units = Array.from({ length: MODEL_BATCH_CAPACITY }, () => ({}));
  for (const [i, unit] of units.entries()) {
    body.material.color.setHex(i === 0 ? 0xff0000 : 0x00ff00);
    flash.visible = i === 0;
    models.push(root, "tank", unit);
  }
  assert.deepEqual(models.prepareBatches(), scene.children, "one update per batch, including repeated track rows");
  const n = units.length;
  const [bodyBatch, flashBatch, trackBatch] = scene.children;
  assert.deepEqual(scene.children.map(mesh => mesh.count), [n, 1, n * 3]);
  assert.deepEqual([...bodyBatch.instanceColor.array.slice(0,6)], [1,0,0,0,1,0]);
  assert.equal(flashBatch.directSlots[0], 0);
  assert.equal(trackBatch.directSlots[n*3-1], n-1);
  assert.throws(() => models.push(root, "tank", {}), RangeError);
  models.reset();
  assert.equal(models.prepareBatches().length, 0, "a reset page has no active projection streams");
  assert.ok(scene.children.every(m => !m.visible && m.count === 0));
  models.push(root, "tank", units[4]);
  assert.deepEqual(models.prepareBatches(), [bodyBatch, trackBatch], "exclude the inactive flash");
  assert.deepEqual(scene.children.filter(mesh => mesh.visible).map(mesh => mesh.count), [1,3]);
  assert.equal(trackBatch.directSlots[2], 0);
  models.reset();
  models.push(root, "rifleman", units[0]);
  models.push(root, "rifleman", units[1], true);
  models.prepareBatches();
  assert.deepEqual(scene.children.filter(mesh => mesh.visible).map(mesh => mesh.material.userData.entrenched),
    [false, false, true, true], "mixed poses use separate clipping shaders");
  models.reset();
  const poses = [];
  const shadow = { layer: { addModelPart(geometry, m) { poses.push([m[12], m[13], m[14]]); } } };
  body.castShadow = tracks.castShadow = true;
  flash.visible = true;
  body.position.set(1, 2, 3);
  tracks.setMatrixAt(1, new T.Matrix4().makeTranslation(4, 5, 6));
  models.push(root, "posed", units[0], false, shadow);
  body.position.x = 7;
  tracks.visible = false;
  models.push(root, "posed", units[1], false, shadow);
  assert.deepEqual(poses, [[1,2,3], [0,0,0], [4,5,6], [0,0,0], [7,2,3]],
    "only visible casters use the current pose before light offsets, including nested instances");
  models.reset();
  const mixed = new VehicleBatches(T, new T.Scene(), camera, 320);
  const sample = new T.Group().add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()));
  const draw = i => mixed.push(sample, "worker", units[i]);
  draw(0);
  assert.equal(mixed.offsets, null);
  mixed.reset();
  mixed.selfShadow = true;
  draw(0);
  draw(1);
  assert.notDeepEqual(mixed.offsets[0], mixed.offsets[1]);
  const matrix = new T.Matrix4();
  for (const i of [0,1]) {
    mixed.scene.children[0].getMatrixAt(i, matrix);
    assert.equal(matrix.elements[12], Math.fround(mixed.offsets[i][0]));
    assert.equal(matrix.elements[14], Math.fround(mixed.offsets[i][1]));
  }
  mixed.reset();
  mixed.selfShadow = false;
  draw(0);
  assert.equal(mixed.offsets, null);
  mixed.scene.children[0].getMatrixAt(0, matrix);
  assert.deepEqual(matrix, new T.Matrix4());
  mixed.destroy();
  models.destroy();
  assert.equal(scene.children.length, 0);
}
{
  const camera = new T.OrthographicCamera(-80, 80, 80, -80, 0.01, 500);
  const models = new VehicleBatches(T, new T.Scene(), camera, 320, mergeGeometries);
  const model = buildCommandCar(T, "command_car");
  const stage = new T.Group().add(model.root);
  stage.rotation.y = 0.9;
  model.update({ ridePitch: 0.08, rideRoll: -0.12 });
  models.push(stage, "command_car", { model });
  const [hull, x, y, z] = model.lights;
  const matrix = posedGroupMatrix(hull).clone();
  hull.updateWorldMatrix(true, true);
  assert.deepEqual(matrix, hull.matrixWorld, "Command Car lights use the submitted hull pose");
  for (const side of [-1, 1]) {
    const anchor = new T.Vector3(side * x, y, z).applyMatrix4(matrix);
    const origin = new T.Vector3(side * x, y, z + 0.25).applyMatrix4(matrix);
    const ray = new T.Raycaster(origin, anchor.clone().sub(origin).normalize());
    const [lens] = ray.intersectObjects(hull.children, false);
    assert.ok(lens && lens.point.distanceTo(anchor) < 1e-5, "light originates on the lens face");
  }
  models.destroy();
}
{
  const camera = new T.OrthographicCamera(-80, 80, 80, -80, 0.01, 500);
  const models = new VehicleBatches(T, new T.Scene(), camera, 320);
  models.capacity = 64;
  const model = buildRocketTruck(T, "rocket_launcher", mergeGeometries);
  model.root.traverse(node => { if (node.isMesh) node.castShadow = true; });
  const casters = new Set();
  const shadow = { layer: { addModelPart(source) { casters.add(source); } } };
  for (const mixed of [false, true]) {
    models.reset();
    const expected = [], actual = Array(models.capacity).fill(0);
    for (let i = 0; i < models.capacity; i++) {
      model.update({
        rocketRackCount: mixed ? i % 19 : 18, wheelTravel: i, aim: i / 8,
        fire: mixed && i % 2 ? 1 : 0, wreckMs: mixed && i % 3 === 0 ? 400 : undefined,
      });
      let count = 0;
      model.root.traverseVisible(node => { if (node.isMesh) count++; });
      expected.push(count);
      const instance = { model };
      casters.clear();
      models.push(model.root, "rocket_launcher", instance, false, shadow);
      const [lampBase] = model.lights;
      const posed = posedGroupMatrix(lampBase).clone();
      lampBase.updateWorldMatrix(true, false);
      assert.deepEqual(posed, lampBase.matrixWorld, "rocket truck lamp pose");
      assert.equal(casters.size, count, "flash masks retain a separate identity per visible truck part");
    }
    models.prepareBatches();
    assert.ok(models.batches.size <= 20, "repeated rigid truck assemblies share draws");
    assert.ok(Math.max(...expected) <= 45, "truck shadow cost stays bounded at full load");
    if (mixed) assert.equal(expected[18] - expected[0], 18, "one caster per loaded round");
    for (const batch of models.batches.values()) {
      assert.ok(batch.count <= batch.instanceMatrix.count && batch.count <= batch.instanceColor.count);
      assert.ok(batch.count <= batch.directSlots.length);
      for (let row = 0; row < batch.count; row++) actual[batch.directSlots[row]]++;
    }
    assert.deepEqual(actual, expected, "each truck receives its own visible parts across a full page");
  }
  // A second page of the same rig shares only the solid sunlight shapes.
  const shapes = new Set([...casters].map(source => source.shadowShape));
  assert.ok(shapes.size <= 20 && !shapes.has(undefined));
  const firstPage = new Set(casters);
  const overflow = new VehicleBatches(T, new T.Scene(), camera, 320);
  casters.clear();
  overflow.push(model.root, "rocket_launcher", { model }, false, shadow);
  assert.equal(casters.size, firstPage.size);
  for (const source of casters) {
    assert.ok(shapes.has(source.shadowShape), "sunlight reuses the same geometry across pages");
    assert.ok(!firstPage.has(source), "each page keeps its own flash ordering");
  }
  overflow.destroy();
  models.destroy();
}
// The page can combine colors and poses, but flash masks still need one
// ordered caster per part.
const repeatedModels = [
  ["worker", buildWorker, 0.5], ["scout_plane", buildPlane, 0.5],
];
for (const kind of ["magic_adept", "warrior", "wind_adept", "bow_novice"]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  repeatedModels.push([kind, build, 0.9]);
}
for (const [kind, build, limit] of repeatedModels) {
  const camera = new T.OrthographicCamera(-80, 80, 80, -80, 0.01, 500);
  const model = build(T, kind);
  const reference = build(T, kind);
  if (isDiscipleKind(kind)) groupDiscipleParts(model.root);
  for (const rig of [model, reference]) rig.root.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = node.receiveShadow = true;
    if (rig === reference) delete node.userData.batchPart;
  });
  function capture(model) {
    const page = new VehicleBatches(T, new T.Scene(), camera, 320);
    page.capacity = 4;
    const casters = new Set(), rows = [];
    const shadow = { layer: { addModelPart(source) { casters.add(source); } } };
    for (let i = 0; i < page.capacity; i++) {
      model.update({ time: i * 0.3, distance: i * 20, moving: i % 2, fire: i % 3, color: i % 2 ? 0xff0000 : 0x00ff00 });
      const instance = { model };
      page.push(model.root, kind, instance, false, shadow);
    }
    for (const batch of page.batches.values()) {
      assert.ok(batch.count <= batch.instanceMatrix.count);
      const matrix = new T.Matrix4(), color = new T.Color();
      for (let i = 0; i < batch.count; i++) {
        batch.getMatrixAt(i, matrix);
        batch.getColorAt(i, color);
        rows.push([batch.directSlots[i], ...matrix.elements, ...color.toArray()]);
      }
    }
    const result = { draws: page.batches.size, rows: rows.sort(),
      parts: [...casters].map(source => source.attributes.position.array) };
    page.destroy();
    return result;
  }
  const expected = capture(reference), actual = capture(model);
  assert.ok(actual.draws < expected.draws * limit, kind + " repeated shapes share draws");
  assert.deepEqual(actual.rows, expected.rows);
  assert.deepEqual(actual.parts, expected.parts);
}
const scene = new T.Scene();
const lighting = createModelLighting(T, scene);
const classic = { azimuthDegrees: 315, elevationDegrees: 35 };
const low = { azimuthDegrees: 90, elevationDegrees: 10 };
for (const sun of [classic, low, { azimuthDegrees: 180, elevationDegrees: 89 }, undefined, classic]) {
  const selfShadow = lighting.sync(sun);
  const { x, y, z } = lighting.sun.position;
  const { azimuthDegrees, elevationDegrees } = sun ?? DEFAULT_MAP_SUN;
  const azimuth = azimuthDegrees * Math.PI / 180;
  const length = 1 / Math.tan(elevationDegrees * Math.PI / 180);
  // Project a unit-height point onto the ground, then through the model camera.
  assert.ok(Math.abs(-x / y + Math.sin(azimuth) * length) < 1e-9);
  assert.ok(Math.abs(-z / y * Math.sin(MODEL_CAMERA_ELEVATION) - Math.cos(azimuth) * length) < 1e-9);
  assert.equal(selfShadow, sun !== low);
  const renderer = { _map: { sun }, _kjExperiment: { supports: kind => !["rifleman", "machine_gunner", "panzerfaust"].includes(kind) },
    _rifleman3dExperiment: {}, _panzerfaust3dExperiment: {} };
  const entities = ["rifleman", "machine_gunner", "panzerfaust", "tank", "rocket_launcher", "scout_car", "worker", "scout_plane"].map(kind => ({ kind, id: kind }));
  const overrides = frameStripShadowOverrides(renderer, entities, new Map());
  for (const { id } of entities) {
    assert.deepEqual(overrides.get(id), { volumes: [], model: true }, id + " uses mesh shadows at every elevation");
  }
}

// Lab imports can switch lighting while the same model page is still resident.
{
  const groups = new ModelGroups(ModelBatches, T, scene, new T.OrthographicCamera(), 80);
  const page = groups.create();
  const [sky, key, fill] = page.scene.children;
  const shadow = key.shadow;
  for (const night of [false, true, false]) {
    assert.equal(lighting.sync(classic, night), !night);
    groups.start(page);
    assert.equal(key.shadow, shadow);
    assert.equal(sky.groundColor.getHex(), night ? 0xb5a58d : 0x403b38);
    assert.equal(fill.color.getHex(), night ? 0xe5efff : 0xb7d4f3);
    assert.equal(key.color.getHex(), night ? 0xebeefe : 0xffecd4);
    assert.deepEqual([sky.intensity, key.intensity, fill.intensity],
      night ? [3.7, 2.4, 2.6] : [1.35, 4.3, 0.6]);
  }
  page.destroy();
}

console.log("Model batch slots, map sunlight, capacity, reuse and teardown passed");

import { heightFor, publish, sync } from "../../client/src/renderer/resident_stream.js";
{
  const attr = new T.InstancedBufferAttribute(new Float32Array(24), 3);
  sync(attr, 4);
  const version = attr.version;
  attr.array[20] = 2; // Dormant rows must upload when they become live again.
  sync(attr, 4);
  assert.equal(attr.version, version);
  attr.array[4] = 3;
  attr.array[8] = 4;
  sync(attr, 4);
  assert.deepEqual(attr.updateRanges, [{start: 4, count: 5}]);
  attr.clearUpdateRanges();
  sync(attr, 7);
  assert.deepEqual(attr.updateRanges, [{start: 20, count: 1}]);
  attr.clearUpdateRanges();
  attr.array[20] = 0;
  sync(attr, 1);
  sync(attr, 7);
  assert.deepEqual(attr.updateRanges, [{start: 20, count: 1}]);

  const sizes = [];
  const buffer = {setDataWithSize(data, count) {this.data = data; sizes.push(count);}};
  const rows = new Float32Array(12);
  for (const size of [8, 8, 4, 8]) publish(buffer, rows, size);
  publish(buffer, rows.slice(), 8);
  assert.deepEqual(sizes, [8, 4, 8, 8]);
  assert.deepEqual([1, 2, 3, 16, 17, 129, 225].map(n => heightFor(n, 225)), [1, 2, 4, 16, 32, 225, 225]);
}
