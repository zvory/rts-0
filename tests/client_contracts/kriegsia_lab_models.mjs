import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { isDiscipleKind, KIND, WEAPON_KIND } from "../../client/src/protocol.js";
import { createRigRenderContext } from "../../client/src/renderer/rigs/animation.js";
import { collectPintleShots, pintlePitch } from "../../client/src/renderer/pintle.js";
import { modelMotion } from "../../client/src/renderer/kj_motion.js";
import { sampleWeaponRecoilCycle } from "../../client/src/weapon_recoil_cycle.js";
import { modelScale } from "../../client/src/renderer/lab_model_render.js";
import { FACTION_CATALOGS } from "../../client/src/config/factions.js";

for (const kind of FACTION_CATALOGS.kriegsia.units) {
  const infantry = [KIND.BINOCULARS, KIND.RIFLEMAN, KIND.MACHINE_GUNNER, KIND.PANZERFAUST].includes(kind);
  if (!infantry) assert.ok(modelScale[kind] > 0, kind + " has a calibrated stage");
}

// Check the material sent to the vehicle batches, including reuse across owners.
for (const [kind, expected] of [
  [KIND.MORTAR_TEAM, 0x66c5ab], [KIND.ANTI_TANK_GUN, 0x00674b],
  [KIND.COMMAND_CAR, 0x66c5ab], [KIND.SCOUT_CAR, 0x009e73],
]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind, mergeGeometries);
  model.update({ color: 0x0072b2 });
  const materials = new Map();
  model.root.traverse(node => {
    if (node.isMesh) materials.set(node.material, node.material.color.getHex());
  });
  model.update({ color: 0x009e73 });
  const changed = [...materials].filter(([mat, before]) => mat.color.getHex() !== before);
  assert.deepEqual(changed.map(([mat]) => mat.color.getHex()), [expected], kind);
  if (kind === KIND.MORTAR_TEAM) {
    const slide = model.muzzle.parent;
    assert.ok(slide.children.some(node => node.material === changed[0][0]),
      "the recoiling tube carries team paint independently of the stationary yoke");
  }
}

// A scratch model alternates two entities, one stopping as the other
// starts moving. Every posed part must match a dedicated rig per entity.
for (const kind of Object.keys(modelScale).filter(kind => kind !== KIND.TANK)) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const shared = build(T, kind, mergeGeometries);
  const dedicated = [build(T, kind, mergeGeometries), build(T, kind, mergeGeometries)];
  function snapshot(model) {
    model.root.updateMatrixWorld(true);
    const parts = [];
    model.root.traverse(node => {
      if (node.isMesh) parts.push([node.visible, ...node.matrixWorld.elements, ...node.material.color.toArray()]);
    });
    return parts;
  }
  for (let i = 0; i < 8; i++) {
    const id = i % 2;
    const pose = {
      time: 1 + i / 10, moving: (i < 4) === Boolean(id), aim: id, fire: id,
      color: id ? 0x883300 : 0x003388, rocketRackCount: id * 12,
    };
    if (isDiscipleKind(kind)) {
      pose.distance = 11 * i;
      pose.moveBlend = [0, 1, 0.25, 0.75, 0.5, 0.25, 1, 0][i];
      pose.shotAge = i === 4 ? 0.32 : Infinity;
    }
    if (pose.moving) Object.assign(pose, {
      wheelTravel: i * 2, curvature: -0.01, ridePitch: 0.06, rideRoll: -0.04, whipPitch: 0.2, whipRoll: -0.1,
    });
    shared.update(pose);
    dedicated[id].update(pose);
    assert.deepEqual(snapshot(shared), snapshot(dedicated[id]), kind + " isolates each entity's pose");
  }
}

{
  const { build } = await import("../../client/src/renderer/kj_tank.js");
  const tank = build(T, KIND.TANK);
  const entity = { id: 7, kind: KIND.TANK, facing: 0.6, commanderFacing: -0.8 };
  const axisMG = new T.Vector3(Math.sin(1.4), 0, Math.cos(1.4));
  for (const weaponFacing of [0, 1.7, -2.8]) {
    const pose = kick => {
      const context = createRigRenderContext({ ...entity, weaponFacing }, {
        state: { weaponRecoil: (_, kind, now, weapon) => weapon === WEAPON_KIND.TANK_COAX ? kick : 0 },
      });
      tank.update({ aim: entity.facing - weaponFacing, ...modelMotion({}, entity, context) });
      assert.equal(tank.pintleMuzzle.visible, Boolean(kick));
      assert.equal(tank.muzzle.visible, false);
      assert(tank.pintleMuzzle.getWorldDirection(new T.Vector3()).distanceTo(axisMG) < 1e-9);
      return tank.pintleMuzzle.getWorldPosition(new T.Vector3());
    };
    const rest = pose(0);
    const cannon = tank.muzzle.getWorldPosition(new T.Vector3());
    const offset = rest.clone().sub(pose(1));
    assert(offset.length() > 1 && offset.normalize().distanceTo(axisMG) < 1e-9);
    assert.deepEqual(tank.muzzle.getWorldPosition(new T.Vector3()), cannon);
    assert.deepEqual(pose(0), rest);
  }
  const shots = new Map();
  const instance = { model: tank };
  const shooter = { ...entity, x: 0, y: 0 };
  const flash = { from: 7, to: 8, weaponKind: WEAPON_KIND.TANK_COAX, createdAt: 100 };
  function depression(kind, range) {
    collectPintleShots(shots, {
      muzzleFlashes: [flash, { ...flash, weaponKind: WEAPON_KIND.TANK_CANNON, to: 9 },
        { ...flash, createdAt: 120, to: 9 }],
      entityById: id => id === 8 ? { kind, x: range, y: 0 } : { x: 500, y: 0 },
    }, 100);
    return pintlePitch(instance, shooter, { now: 100 }, shots.get(7));
  }
  const far = depression(KIND.RIFLEMAN, 190);
  const car = depression(KIND.SCOUT_CAR, 60);
  const close = depression(KIND.RIFLEMAN, 60);
  assert(close > car && car > far && far > 0);
  for (const aim of [-2.3, 0, 1.4]) {
    tank.update({ aim, pintleAim: 1.4, pintlePitch: close });
    const direction = tank.pintleMuzzle.getWorldDirection(new T.Vector3());
    assert(Math.abs(direction.y + Math.sin(close)) < 1e-9);
    assert(direction.clone().setY(0).normalize().distanceTo(axisMG) < 1e-9);
    const rest = tank.pintleMuzzle.getWorldPosition(new T.Vector3());
    const cannon = tank.muzzle.getWorldPosition(new T.Vector3());
    tank.update({ aim, pintleAim: 1.4, pintlePitch: close, pintleFire: 1 });
    assert(rest.sub(tank.pintleMuzzle.getWorldPosition(new T.Vector3())).normalize().distanceTo(direction) < 1e-9);
    assert.deepEqual(tank.muzzle.getWorldPosition(new T.Vector3()), cannon);
  }
  assert.equal(pintlePitch(instance, shooter, { now: 500 }), close);
  assert.equal(pintlePitch(instance, shooter, { now: 700 }), close / 2);
  assert.equal(pintlePitch(instance, shooter, { now: 800 }), 0);
  tank.update({});
  assert.equal(tank.pintleMuzzle.getWorldDirection(new T.Vector3()).y, 0);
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

for (const [kind, weapon] of [
  [KIND.TANK, WEAPON_KIND.TANK_CANNON],
  [KIND.ANTI_TANK_GUN, WEAPON_KIND.ANTI_TANK_GUN],
  [KIND.MORTAR_TEAM, WEAPON_KIND.MORTAR_TEAM_MORTAR],
]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind, mergeGeometries);
  const entity = { kind, id: 1, owner: 1 };
  const instance = {};
  function pose(ms) {
    const cycle = sampleWeaponRecoilCycle(kind, ms, weapon);
    const state = {
      weaponRecoil: () => (ms < 0 ? 0 : cycle.progress),
      weaponRecoilPhase: () => cycle.phase,
      weaponRecoilKind: () => (cycle.active && ms >= 0 ? weapon : undefined),
    };
    const context = createRigRenderContext(entity, {
      state,
      now: 2000 + ms,
      setupVisual: { frameProgress: 1, prongFactor: 1 },
    });
    const motion = modelMotion(instance, entity, context);
    model.update({ ...motion, time: context.now / 1000 });
    model.root.updateMatrixWorld(true);
    return model.muzzle.getWorldPosition(new T.Vector3());
  }
  const rest = pose(-100);
  const first = pose(0);
  if (kind === KIND.TANK) {
    assert.ok(Math.abs(rest.z - first.z - 8) < 1e-5, "barrel retracts before the chassis moves");
    const peak = pose(80);
    assert.ok(peak.z < first.z - 4, "chassis follows the barrel back");
    assert.ok(peak.y > rest.y + 3, "suspension lifts the muzzle");
    assert.ok(pose(280).y < rest.y, "suspension rebounds through neutral");
    assert.ok(pose(650).distanceTo(rest) < 1e-6, "tank settles at the cannon cycle boundary");
  } else if (kind === KIND.ANTI_TANK_GUN) {
    assert.ok(pose(90).y > rest.y + 3);
    assert.ok(pose(300).z < rest.z - 4.5);
    assert.ok(pose(900).z < rest.z);
  } else {
    assert.ok(pose(90).z < rest.z - 3);
  }
  assert.ok(pose(1400).distanceTo(rest) < 1e-6, kind + " returns to rest");
}
// Count the full rig, including all articulated shoes and hidden flash parts.
// Compare only the visible rest pose against the original model-space extents.
for (const [kind, budget, original] of [
  ["tank", 6100, [-20.38, -0.07, -34.66, 20.38, 36.63, 55.56]],
  ["scout_car", 2800, [-10.87, 0, -20.94, 10.87, 20.48, 19.26]],
  ["command_car", 3300, [-9.27, 0, -17.38, 9.27, 36.74, 16.43]],
  ["mortar_team", 3200, [-8.69, -0.03, -18.38, 8.69, 21.64, 8.94]],
  ["anti_tank_gun", 3400, [-17.16, -0.03, -23.76, 17.16, 16, 26.43]],
  ["artillery", 3700, [-27.62, -0.01, -36.41, 27.62, 36.68, 42.46]],
  ["worker", 1700, [-10.45, 0, -18.53, 10.39, 42.08, 12.81]],
  ["scout_plane", 3500, [-36.97, -3.75, -28.45, 36.97, 8.27, 20.25]],
]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind, mergeGeometries);
  model.update({ time: 0, fire: 0, color: 0xffffff });
  model.root.updateMatrixWorld(true);
  let triangles = 0;
  model.root.traverse(node => {
    if (!node.isMesh) return;
    const count = node.geometry.index?.count ?? node.geometry.attributes.position.count;
    triangles += count / 3 * (node.isInstancedMesh ? node.count : 1);
  });
  assert.ok(triangles <= budget, kind + " triangle count: " + triangles);
  const bounds = new T.Box3();
  model.root.traverseVisible(node => {
    if (node.isMesh) bounds.expandByObject(node, true);
  });
  const extents = [...bounds.min.toArray(), ...bounds.max.toArray()];
  assert.ok(extents.every((x, i) => Math.abs(x - original[i]) < 0.25), kind + " changed size at rest");
}
const rack = {};
const launch = (count, now) => modelMotion(rack, { kind: KIND.ROCKET_LAUNCHER, rocketRackCount: count }, { now });
assert.equal(launch(18, 0).fire, 0);
assert.equal(launch(17, 10).fire, 1);
assert.equal(launch(18, 900).fire, 0);
const { build: buildRocketTruck } = await import("../../client/src/renderer/kj_rocket_launcher.js");
const truck = buildRocketTruck(T, KIND.ROCKET_LAUNCHER, mergeGeometries);
const rounds = [];
truck.root.traverse(part => {
  if (part.name === "round") {
    assert.equal(part.children.length, 1);
    assert.ok(part.children[0].isMesh);
    rounds.push(part);
  }
});
assert.equal(rounds.length, 18);
assert.equal(new Set(rounds.map(round => round.children[0].geometry)).size, 1,
  "all loaded rounds share a rigid shape");
const launchOrder = rounds.toSorted((a, b) => b.position.z - a.position.z || a.position.x - b.position.x);
for (let spent = 0; spent <= rounds.length; spent++) {
  truck.update({ rocketRackCount: rounds.length - spent });
  assert.deepEqual(launchOrder.map(round => round.visible),
    launchOrder.map((_, index) => index >= spent),
    `Rocket Truck depletes from the front of the rails after ${spent} launches`);
}
truck.update({ rocketRackCount: 18 });
assert.ok(rounds.every(round => round.visible), "Rocket Truck reload restores every round");
// Preserve the loaded silhouette's extents from before rigid consolidation,
// including the tires on the road, cab mirrors, raised rack and bumper.
truck.root.updateMatrixWorld(true);
const truckBounds = new T.Box3();
truck.root.traverseVisible(part => {
  if (part.isMesh) truckBounds.expandByObject(part, true);
});
assert.ok(truckBounds.min.distanceTo(new T.Vector3(-11.3, 0, -29.04631)) < 0.001);
assert.ok(truckBounds.max.distanceTo(new T.Vector3(11.3, 23.07096, 24.35)) < 0.001);

const { ensureUnitModels } = await import("../../client/src/renderer/unit_model_loader.js");
const calls = [];
const vehicles = async () => ({ createKjExperiment: () => calls.push("vehicles") });
const infantry = async () => ({
  createRifleman3dExperiment: async launcher => calls.push(launcher ? "launcher" : "infantry"),
});
const load = (renderer, surface = "match") =>
  ensureUnitModels(renderer, surface, vehicles, infantry);
const ordinary = {  };
await load(ordinary, "mapEditor");
assert.deepEqual(calls, []);
await load(ordinary);
await load(ordinary);
assert.deepEqual(calls, ["vehicles", "infantry", "launcher"], "default match loads all models once");
const failedImport = async () => { throw new Error("network down"); };
await assert.rejects(ensureUnitModels({}, "match", failedImport, infantry),
  {code: "modelLoadFailed", message: /3D unit and building models.*network down/});
assert.equal(calls.length, 3, "no infantry initialization after a failed model import");
await assert.rejects(ensureUnitModels({}, "match", vehicles, failedImport),
  {code: "modelLoadFailed", message: /3D infantry models.*network down/});
const partial = {};
await assert.rejects(ensureUnitModels(partial, "match", vehicles, async () => ({
  async createRifleman3dExperiment(launcher) {
    if (launcher) throw new Error("decode failed");
    return {};
  },
})), {code: "modelLoadFailed", message: /3D Panzerfaust models.*decode failed/});
assert.ok(partial._rifleman3dExperiment, "the worker still owns loaded models for teardown");

// Height from sole to crown (including headwear, excluding weapons) in the idle rigs.
for (const [kind, height, relative] of [
  [KIND.WARRIOR, 44.69, 1],
  [KIND.BOW_NOVICE, 44.23, 1],
  [KIND.WIND_ADEPT, 44.35, 1.25],
  [KIND.MAGIC_ADEPT, 45.32, 1.35],
  [KIND.WAR_ADEPT, 43.3, 1.5],
]) {
  assert.ok(Math.abs(height * modelScale[kind] - 42.5 * relative) < 0.3);
  const instance = {};
  const entity = { kind, x: 0, y: 0 };
  const context = { frameStripMoving: true, now: 0 };
  assert.equal(modelMotion(instance, entity, context).distance, 0);
  entity.x = 3;
  entity.y = 4;
  const moved = modelMotion(instance, entity, context);
  assert.ok(Math.abs(moved.distance * modelScale[kind] - 5) < 1e-6);
  assert.equal(modelMotion(instance, entity, context).distance, moved.distance);
  context.frameStripMoving = false;
  entity.targetId = 1;
  const aiming = modelMotion(instance, entity, context);
  assert.equal(aiming.distance, moved.distance);
  const settling = modelMotion(instance, entity, { ...context, now: 70 });
  assert.ok(settling.moveBlend > 0 && settling.moveBlend < 1);
  assert.equal(settling.distance, moved.distance);
  const idle = modelMotion(instance, entity, { ...context, now: 150 });
  assert.equal(idle.moveBlend, 0);
  assert.equal(idle.distance, 0);
  const start = { ...context, frameStripMoving: true, now: 210 };
  const first = modelMotion(instance, entity, start);
  assert.ok(first.moveBlend > 0 && first.moveBlend < 1);
  assert.deepEqual(modelMotion(instance, entity, start), first);
  assert.notEqual(modelMotion({}, { ...entity, id: 2 }, start).distance,
    modelMotion({}, { ...entity, id: 3 }, start).distance);
  const pose = modelMotion(instance, entity, { ...context, now: 500, shotElapsedMs: 100 });
  const release = kind === KIND.BOW_NOVICE ? 0.593 : kind === KIND.MAGIC_ADEPT ? 0.46 : 0.1;
  assert.ok(Math.abs(pose.shotAge - release) < 1e-6);
}

// Compare the launch sampler with the actual resting bore around a full turn.
{
  const { mortarFlight } = await import("../../client/src/renderer/mortar_flight.js");
  const { build } = await import("../../client/src/renderer/kj_mortar_team.js");
  const { MODEL_CAMERA_ELEVATION: elevation } = await import("../../client/src/renderer/model_lighting.js");
  const model = build(T, KIND.MORTAR_TEAM, mergeGeometries);
  const scale = createRigRenderContext({ kind: KIND.MORTAR_TEAM, id: 1 }, {}).visualScale;
  model.root.scale.setScalar(scale * modelScale[KIND.MORTAR_TEAM]);
  for (let i = 0; i < 16; i++) {
    const facing = i * Math.PI / 8;
    model.root.rotation.y = Math.PI / 2 - facing;
    const tip = model.muzzle.getWorldPosition(new T.Vector3());
    const { sample } = mortarFlight({}, {
      fromX: 0, fromY: 0, facing, toX: 320 * Math.cos(facing), toY: 320 * Math.sin(facing),
    });
    const p = sample(0);
    assert.ok(Math.abs(p.x - tip.x) < 1e-6);
    assert.ok(Math.abs(p.y - (tip.z * Math.sin(elevation) - tip.y * Math.cos(elevation))) < 1e-6);
  }
}
console.log("Kriegsia Lab weapon motion contracts passed");
