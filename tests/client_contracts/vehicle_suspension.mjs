import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import assert from "node:assert/strict";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { KIND } from "../../client/src/protocol.js";
import { modelMotion } from "../../client/src/renderer/kj_motion.js";
import { modelScale } from "../../client/src/renderer/lab_model_render.js";

function driver(kind, fps = 30, start = 0) {
  const instance = {};
  const entity = { kind, x: 0, y: 0 };
  const context = { now: 0, carriageVisualFacing: start, visualScale: 1.25 };
  const sample = () => modelMotion(instance, entity, context);
  sample();
  return (frames, speed, yaw = 0) => {
    for (let i = 0; i < frames; i++) {
      const heading = context.carriageVisualFacing + yaw / fps / 2;
      entity.x += speed / fps * Math.cos(heading);
      entity.y += speed / fps * Math.sin(heading);
      context.now += 1000 / fps;
      context.carriageVisualFacing += yaw / fps;
      if (context.carriageVisualFacing > Math.PI) context.carriageVisualFacing -= 2 * Math.PI;
      sample();
    }
    return sample();
  };
}

for (const kind of [KIND.SCOUT_CAR, KIND.COMMAND_CAR, KIND.ROCKET_LAUNCHER, KIND.TANK]) {
  const drive = driver(kind);
  const start = drive(4, 60);
  assert.ok(start.ridePitch > 0.045, kind + " lifts on launch");
  assert.equal(start.whipPitch > 0.2, kind === KIND.COMMAND_CAR);
  assert.deepEqual(drive(0), start, "a second render pass cannot advance the pose");
  const cruise = drive(26, 60);
  assert.ok(Math.abs(cruise.ridePitch) < 0.001);
  assert.ok(Math.abs(cruise.wheelTravel * modelScale[kind] * 1.25 - 60) < 1e-6);
  const stop = drive(4, 0);
  assert.ok(stop.ridePitch < -0.045, kind + " dips under braking");
  assert.equal(stop.wheelTravel, cruise.wheelTravel);
  assert.equal(stop.whipPitch < -0.2, kind === KIND.COMMAND_CAR);
  const settled = drive(56, 0);
  assert.ok(Math.abs(settled.ridePitch) < 0.001 && Math.abs(settled.whipPitch) < 0.001);

  // Cross the +/- pi wrap while turning. Reversing the drive direction
  // reverses the steering lock and shifts the load to the other side.
  for (const sign of [-1, 1]) {
    const corner = driver(kind, 30, Math.PI - 0.01)(10, sign * 60, 1.5);
    assert.ok(corner.rideRoll * sign > 0.04);
    assert.ok(corner.wheelTravel * sign > 0);
    if (kind === KIND.TANK) assert.equal(corner.curvature, 0);
    else {
      // A 40 px turn radius grows slightly with the low-speed steering fade.
      const radius = -sign * modelScale[kind] * 1.25 / corner.curvature;
      assert.ok(radius > 40 && radius < 42);
    }
    assert.equal(corner.whipRoll * sign > 0.1, kind === KIND.COMMAND_CAR);
    const fast = driver(kind, 120)(40, sign * 60, 1.5);
    assert.ok(Math.abs(fast.rideRoll - corner.rideRoll) < 0.005);
  }
}

// Both front wheel axes should point at the same turn centre in model pixels,
// even though each builder uses a different wheelbase and internal scale.
for (const kind of [KIND.SCOUT_CAR, KIND.COMMAND_CAR, KIND.ROCKET_LAUNCHER]) {
  const { build } = await import("../../client/src/renderer/kj_" + kind + ".js");
  const model = build(T, kind, mergeGeometries);
  for (const radius of [-100, 100]) {
    model.update({ curvature: 1 / radius, wheelTravel: -7, ridePitch: 0.06, rideRoll: -0.09 });
    model.root.updateMatrixWorld(true);
    const hubs = [];
    model.root.traverse(node => {
      if (node.rotation.order === "YZX") {
        hubs.push({ centre: node.getWorldPosition(new T.Vector3()), node });
      }
    });
    const front = hubs.filter(hub => hub.centre.z > 0);
    const rear = hubs.filter(hub => hub.centre.z < 0);
    assert.equal(front.length, 2);
    assert.equal(rear.length, kind === KIND.ROCKET_LAUNCHER ? 4 : 2);
    const rearZ = rear.reduce((sum, hub) => sum + hub.centre.z, 0) / rear.length;
    for (const { centre, node } of hubs) {
      assert.ok(Math.abs(node.rotation.x * centre.y + 7) < 1e-8, "reverse spin matches planted radius");
      const axis = new T.Vector3(1, 0, 0).transformDirection(node.matrixWorld);
      if (centre.z < 0) assert.equal(axis.z, 0);
      else {
        const wheelbase = centre.z - rearZ;
        assert.ok(Math.abs(centre.x - wheelbase * axis.x / axis.z - radius) < 1e-8, kind);
      }
    }
  }
}

for (const [x, now] of [[100, 120], [6, 400], [6, 80]]) {
  const instance = {};
  const pose = (x, now) => modelMotion(instance, { kind: KIND.TANK, x, y: 0 },
    { now, carriageVisualFacing: 0 });
  const rest = pose(0, 0);
  assert.ok(pose(6, 100).ridePitch > 0);
  assert.deepEqual(pose(x, now), rest, "teleport, gap or seek resets motion");
}
console.log("Vehicle suspension contracts passed");
