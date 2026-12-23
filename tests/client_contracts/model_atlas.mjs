import { VehicleAtlas } from "../../client/src/renderer/vehicle_atlas.js";
import { VehicleTiles } from "../../client/src/renderer/vehicle_tiles.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION } from "../../client/src/renderer/model_lighting.js";
import { frameStripShadowOverrides } from "../../client/src/renderer/frame_strip_shadow_overrides.js";
import { DEFAULT_MAP_SUN } from "../../client/src/config.js";

import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { build as buildTank } from "../../client/src/renderer/kj_tank.js";
import { build as buildCommandCar } from "../../client/src/renderer/kj_command_car.js";
import { ModelAtlas, atlasSide } from "../../client/src/renderer/model_atlas.js";

{
  const tank = buildTank(T, "tank");
  const turret = tank.muzzle.parent.parent;
  const hull = turret.parent;
  const chassis = hull.parent;
  for (const aim of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
    const axis = new T.Vector3(Math.sin(aim), 0, Math.cos(aim));
    tank.update({ aim });
    const rest = turret.position.clone();
    tank.update({ aim, shotAge: 0.0325, turretKick: 1 });
    assert(chassis.position.distanceTo(axis.clone().multiplyScalar(-4.5 * 0.75)) < 1e-9,
      "chassis covers three quarters of its kick halfway through the 65 ms impulse");
    const pitch = [0, 0.08, 0.28, 0.48, 0.65].map(shotAge => {
      const turretKick = 1 - shotAge / 0.65;
      tank.update({ aim, shotAge, turretKick });
      const rollback = shotAge === 0 ? 0 : 4.5 * turretKick;
      assert(chassis.position.distanceTo(axis.clone().multiplyScalar(-rollback)) < 1e-9);
      assert.equal(chassis.position.y, 0);
      assert(Math.abs(tank.muzzle.parent.position.z * chassis.scale.x + 8 * turretKick) < 1e-9);
      assert.equal(chassis.quaternion.w, 1, "tracks stay grounded");
      if (shotAge === 0) {
        assert.deepEqual(turret.position, rest);
        assert.equal(tank.muzzle.parent.position.z * chassis.scale.x, -8);
      }
      return axis.clone().applyQuaternion(hull.quaternion).y;
    });
    assert.equal(pitch[0], 0);
    assert(pitch[1] > -pitch[2] && -pitch[2] > pitch[3] && pitch[3] > 0);
    assert.equal(pitch[4], 0);
  }
}

assert.equal(atlasSide(320, 4096), 12);
assert.equal(atlasSide(192, 8192), 15);
assert.equal(atlasSide(640, 16384), 7);
const oldPixi = globalThis.PIXI;
const oldCanvas = globalThis.OffscreenCanvas;
const sheets = [];
class Texture {
  constructor({ source, frame, dynamic }) { Object.assign(this, { source, frame, dynamic }); }
  static from(canvas) {
    const sheet = new Texture({ source: { canvas, update() {}, resize() {} } });
    sheets.push(sheet);
    return sheet;
  }
  update() { this.updated = true; }
  updateUvs() { this.uvChanges = (this.uvChanges ?? 0) + 1; }
  destroy(withSource) { this.destroyed = withSource; }
}
try {
  globalThis.PIXI = { Texture, Rectangle: class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  } };
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { transferFromImageBitmap: image => { this.image = image; } }; }
  };
  const renders = [];
  const gpu = {
    capabilities: { maxTextureSize: 4096 },
    getContext: () => ({
      MAX_RENDERBUFFER_SIZE: 1, MAX_VIEWPORT_DIMS: 2,
      getParameter: key => key === 1 ? 2048 : [1024, 640],
    }),
    domElement: { transferToImageBitmap: () => renders.length },
    setSize(width, height) { Object.assign(this.domElement, { width, height }); },
    render(scene, camera) {
      const parts = scene.children.filter(o => o.visible);
      const centers = [];
      for (let i = 0; i < parts[0].count; i++) {
        const matrix = new T.Matrix4();
        parts[0].getMatrixAt(i, matrix);
        const { x, y } = new T.Vector3().setFromMatrixPosition(matrix).project(camera);
        centers.push([Math.round((x+1)*this.domElement.width/2), Math.round((1-y)*this.domElement.height/2)]);
      }
      renders.push({ counts: parts.map(o => o.count), centers, colors: [...parts[0].instanceColor.array.slice(0,6)] });
    },
  };
  const camera = new T.OrthographicCamera(-5, 5, 5, -5, 0.01, 50);
  camera.position.set(0, 20, 14);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const scene = new T.Scene();
  const atlas = new ModelAtlas(T, gpu, scene, camera, 320);
  const root = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  const flash = body.clone();
  const tracks = new T.InstancedMesh(body.geometry, body.material, 3);
  flash.material = new T.MeshBasicMaterial();
  flash.position.x = 4;
  tracks.setMatrixAt(1, new T.Matrix4().makeTranslation(2, 0, 0));
  root.add(body, flash, tracks);
  const units = Array.from({ length: 5 }, () => ({ sprite: {}, uprightMesh: {} }));
  for (const [i, unit] of units.entries()) {
    body.material.color.setHex(i === 0 ? 0xff0000 : 0x00ff00);
    flash.visible = i === 0;
    atlas.push(root, "tank", unit);
  }
  atlas.flush();
  for (const unit of units) {
    assert.ok(Math.abs(unit.modelBounds[1] - 0.75) < 1e-6,
      "each tile includes the translated track and excludes flash and atlas page offsets");
  }
  assert.deepEqual(renders[0].counts, [4, 1, 12]);
  assert.deepEqual(renders[0].centers, [[160,160],[480,160],[160,480],[480,480]]);
  assert.deepEqual(renders[0].colors, [1,0,0,0,1,0]);
  assert.deepEqual(renders[1].counts, [1, 3]);
  assert.deepEqual(renders[1].centers, [[160,160]]);
  assert.notEqual(units[0].sprite.texture.source, units[4].sprite.texture.source);
  for (const unit of units) assert.equal(unit.sprite.texture, unit.uprightMesh.texture);
  atlas.push(root, "tank", units[4]);
  atlas.flush();
  assert.equal(units[4].sprite.texture.source.canvas, gpu.domElement);
  assert.equal(units[0].sprite.texture.source.canvas.image, 1);
  assert.deepEqual(renders[2].counts, [1, 3], "old instances cannot leak into the next frame");
  atlas.push(root, "tank", units[4]);
  atlas.push(root, "tank", units[0]);
  atlas.flush();
  assert.ok(units[4].sprite.texture.updated, "resize refreshes the existing tile");
  atlas.push(root, "rifleman", units[0]);
  atlas.push(root, "rifleman", units[1], true);
  atlas.flush();
  assert.deepEqual(scene.children.filter(mesh => mesh.visible).map(mesh => mesh.material.userData.entrenched),
    [false, false, true, true], "mixed poses use separate clipping shaders");
  const poses = [];
  const shadow = { layer: { addModelPart(geometry, m) { poses.push([m[12], m[13], m[14]]); } } };
  body.castShadow = tracks.castShadow = true;
  flash.visible = true;
  body.position.set(1, 2, 3);
  tracks.setMatrixAt(1, new T.Matrix4().makeTranslation(4, 5, 6));
  atlas.push(root, "posed", units[0], false, shadow);
  body.position.x = 7;
  tracks.visible = false;
  atlas.push(root, "posed", units[1], false, shadow);
  assert.deepEqual(poses, [[1,2,3], [0,0,0], [4,5,6], [0,0,0], [7,2,3]],
    "only visible casters use the current pose before tile offsets, including nested instances");
  atlas.flush();
  // The rendered attachments move independently of the selectable body.
  for (const [kind, build, count] of [["tank", buildTank, 1], ["command_car", buildCommandCar, 2]]) {
    const model = build(T, kind);
    model.update({});
    const attachments = [];
    model.root.traverse(part => {
      if (part.userData.excludeFromPicking) attachments.push(part);
    });
    assert.equal(attachments.length, count);
    if (kind === "tank") assert.equal(model.muzzle.parent.parent, attachments[0]);
    const before = { sprite: {} }, after = { sprite: {} };
    atlas.push(model.root, kind, before);
    assert.ok(before.modelBounds.every(Number.isFinite));
    if (kind === "tank") model.update({ aim: Math.PI / 2 });
    else for (const whip of attachments) whip.position.y += 10;
    atlas.push(model.root, kind, after);
    assert.deepEqual(after.modelBounds, before.modelBounds, kind + " click area follows the body");
    atlas.flush();
  }
  // The stub caps pages at 640px. Three full-size, separate shelves
  // will overflow even when the four-instance palette still has room.
  const packer = new VehicleTiles(640);
  for (const kind of ["tank", "artillery"]) assert.ok(packer.place(kind, {}));
  assert.equal(packer.place("scout_plane", {}), false);
  packer.reset();
  const unsupported = {};
  assert.ok(packer.place("scout_plane", unsupported));
  assert.equal(unsupported.packedTile.width, 320);

  const mixed = new VehicleAtlas(T, gpu, new T.Scene(), camera, 320);
  gpu.shadowMap = { enabled: false };
  const sample = new T.Group().add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()));
  const draw = (kind, i) => mixed.push(sample, kind, units[i]);
  draw("worker", 0);
  draw("worker", 1);
  mixed.flush();
  assert.deepEqual(renders.at(-1).centers, [[72,84],[216,84]]);
  const bounds = units[0].modelBounds.slice();
  const texture = units[0].sprite.texture;
  draw("scout_plane", 0);
  draw("worker", 1);
  mixed.flush();
  assert.equal(units[0].sprite.texture, texture);
  assert.equal(texture.frame.width, 320);
  assert.equal(texture.dynamic, true);
  assert.ok(texture.uvChanges);
  assert.equal(units[1].sprite.texture.frame.y, 320);
  for (let i = 0; i < units.length; ++i) draw("worker", i);
  mixed.flush();
  assert.equal(units[0].sprite.texture.source.canvas.width, 576);
  assert.notEqual(units[0].sprite.texture.source, units[4].sprite.texture.source);
  // Two planes fill one row. The third needs another 320px below
  // the worker and plane rows, before the four-instance limit is hit.
  draw("worker", 0);
  for (let i = 1; i <= 3; ++i) draw("scout_plane", i);
  mixed.flush();
  const copied = units[0].sprite.texture.source;
  assert.deepEqual([copied.canvas.width, copied.canvas.height], [640, 464]);
  assert.equal(units[2].sprite.texture.source, copied);
  assert.equal(units[3].sprite.texture.source.canvas, gpu.domElement);
  assert.deepEqual(renders.at(-1).centers, [[160,160]]);
  gpu.shadowMap.enabled = true;
  draw("worker", 0);
  mixed.flush();
  assert.deepEqual(renders.at(-1).centers, [[160,160]]);
  assert.equal(units[0].sprite.texture.frame.width, 320);
  assert.deepEqual(units[0].modelBounds, bounds);
  mixed.destroy();
  atlas.destroy();
  assert.equal(scene.children.length, 0);
  assert.ok(sheets.every(sheet => sheet.destroyed));
} finally {
  if (oldPixi === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = oldPixi;
  if (oldCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = oldCanvas;
}
const lighting = createModelLighting(T, new T.Scene());
const classic = { azimuthDegrees: 315, elevationDegrees: 35 };
const low = { azimuthDegrees: 90, elevationDegrees: 10 };
for (const sun of [classic, low, { azimuthDegrees: 180, elevationDegrees: 89 }, undefined, classic]) {
  const atlasShadow = lighting.sync(sun);
  const { x, y, z } = lighting.sun.position;
  const { azimuthDegrees, elevationDegrees } = sun ?? DEFAULT_MAP_SUN;
  const azimuth = azimuthDegrees * Math.PI / 180;
  const length = 1 / Math.tan(elevationDegrees * Math.PI / 180);
  // Project a unit-height point onto the ground, then through the atlas camera.
  assert.ok(Math.abs(-x / y + Math.sin(azimuth) * length) < 1e-9);
  assert.ok(Math.abs(-z / y * Math.sin(MODEL_CAMERA_ELEVATION) - Math.cos(azimuth) * length) < 1e-9);
  assert.equal(atlasShadow, sun !== low);
  const renderer = { _map: { sun }, _experimentalGraphicsEnabled: true, _kjExperiment: { supports: kind => !["rifleman", "machine_gunner", "panzerfaust"].includes(kind) },
    _rifleman3dExperiment: {}, _panzerfaust3dExperiment: {} };
  const entities = ["rifleman", "machine_gunner", "panzerfaust", "tank", "rocket_launcher", "scout_car", "worker", "scout_plane"].map(kind => ({ kind, id: kind }));
  const overrides = frameStripShadowOverrides(renderer, entities, new Map());
  for (const { id } of entities) {
    assert.deepEqual(overrides.get(id), { volumes: [], model: true }, id + " uses mesh shadows at every elevation");
  }
}

console.log("Model atlas projection, map sunlight, overflow, reuse and teardown passed");
