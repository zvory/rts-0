import { jogPhase } from "../../client/src/renderer/infantry_jog.js";
import { frameStripMovementVisual } from "../../client/src/renderer/frame_strip_movement.js";
import { prepareGunnerDeployment } from "../../client/src/renderer/gunner_deployment.js";
import { watchPose, stepProgress, strideAngle, strideTicks } from "../../client/src/renderer/infantry_watch.js";
import { equipGestures } from "../../client/src/renderer/infantry_gestures.js";
import { bakeClips } from "../../client/src/renderer/infantry_clip.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "../../client/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { mergeHuman } from "../../client/src/renderer/merge_infantry.js";
import { equipPanzerfaust } from "../../client/src/renderer/panzerfaust_model.js";

function stats(scene) {
  const bounds = new T.Box3().setFromObject(scene, true);
  let meshes = 0, triangles = 0, cloth = 0;
  scene.traverse(part => {
    if (!part.isMesh) return;
    meshes++;
    triangles += (part.geometry.index ?? part.geometry.attributes.position).count / 3;
    if (part.material.userData.cloth) cloth++;
  });
  return { bounds, meshes, triangles, cloth };
}

// The source rigs include their equipment and hidden flash. Keep the detailed
// bind-pose extents within 1.5 cm (less than a third of a world pixel).
const rigLimits = {
  rifleman: [5000, [-0.5019, 0, -0.2077], [0.2529, 2.1133, 1.2115]],
  "machine-gunner": [7600, [-0.6726, -0.0006, -0.3414], [0.6726, 2.5241, 1.5997]],
  panzerfaust: [6100, [-0.5558, -0.1476, -0.2283], [0.913, 2.1133, 1.2115]],
};

for (const [name, [budget, min, max]] of Object.entries(rigLimits)) {
  const file = name === "panzerfaust" ? "rifleman" : name;
  const url = new URL("../../client/assets/experiments/rifleman-live-3d/" + file + "-animated.glb", import.meta.url);
  const bytes = await readFile(url);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const { scene } = gltf;
  const kit = name === "panzerfaust" ? equipPanzerfaust(T, scene) : null;
  const before = stats(scene);
  assert.ok(before.triangles <= budget, name + " exceeds its triangle budget");
  assert.ok(before.bounds.min.distanceTo(new T.Vector3(...min)) < 0.015, name + " minimum");
  assert.ok(before.bounds.max.distanceTo(new T.Vector3(...max)) < 0.015, name + " maximum");
  const attachments = ["shoe_l", "shoe_r", "MuzzleFire"].map(id => scene.getObjectByName(id));
  mergeHuman(T, scene, gltf, mergeGeometries);
  const after = stats(scene);
  assert.equal(after.triangles, before.triangles, name);
  assert.equal(after.cloth, before.cloth);
  assert.ok(after.meshes < before.meshes / 2, name + " merges rigid parts");
  assert.ok(before.bounds.min.distanceTo(after.bounds.min) < 1e-5);
  assert.ok(before.bounds.max.distanceTo(after.bounds.max) < 1e-5);
  for (const part of attachments) assert.equal(scene.getObjectById(part.id), part);
  if (name === "machine-gunner") prepareGunnerDeployment(T, scene, gltf.animations);
  const props = equipGestures(T, scene);
  const baked = bakeClips(T, scene, gltf.animations, attachments.slice(0, 2), attachments[2],
    kit, name === "machine-gunner", props);
  assert.ok(baked.texture.image.height <= 8192);
  const { actions } = baked;
  const run = actions.get("run");
  assert.equal(run.steps, 52);
  assert.ok([...actions.values()].every(a => a.steps <= Math.round(a.duration * 60)));
  // Follow each planted shoe through fractional samples and speed changes.
  for (const scale of [18, 22.4]) {
    const rig = {}, unit = { id: 0, x: 0, y: 0 };
    let now = 0;
    const phase = () => jogPhase(rig, unit, now, scale);
    assert.equal(phase(), 0);
    for (const foot of [0, 1]) {
      let planted;
      for (let i = 0; i < 13; i++) {
        const t = phase();
        assert.equal(phase(), t, "repeated draw");
        baked.pose(run, t * run.duration);
        const shoe = new T.Vector3().setFromMatrixPosition(attachments[foot].matrixWorld);
        shoe.z += unit.y / scale;
        planted ??= shoe;
        assert.ok(shoe.distanceTo(planted) < 1e-5, name + " planted jog foot");
        now += 20;
        unit.y += i % 2 ? .8 : .6;
      }
      unit.y = (foot + 1) * .81 * scale;
    }
    unit.y += 100;
    assert.equal(phase(), 0, "teleport resets travel");
    unit.x += 2;
    assert.ok(phase() > 0);
    now += 300;
    assert.equal(phase(), 0, "visibility gap resets travel");
  }
  const idle = actions.get("idle");
  const side = kit ? "l" : "r";
  const arm = scene.getObjectByName("arm_" + side), sleeve = scene.getObjectByName("sleeve_" + side);
  assert.equal(actions.get("smoke").duration, 60);
  let exhales = 0, exhaling = false;
  for (let frame = 0; frame <= 1800; frame++) {
    const t = frame / 30;
    idle.sample(t % idle.duration);
    const upper = arm.scale.y, lower = sleeve.scale.y;
    actions.get("smoke").sample(t);
    assert.ok(Math.abs(arm.scale.y - upper) < 1e-5 && Math.abs(sleeve.scale.y - lower) < 1e-5);
    const puff = props.mist.some(p => p.scale.x > .08);
    if (puff && !exhaling) exhales++;
    exhaling = puff;
    if (t >= 1.2 && t <= 58.5) assert.equal(props.paper.scale.x, 1);
    if ([0, 9, 20, 32, 41, 53].some(start => t >= start + 2.14 && t <= start + 3.38)) {
      const head = scene.getObjectByName("Helmet");
      const lips = new T.Vector3(0, 0, .14).multiply(head.scale).applyQuaternion(head.quaternion).add(head.position);
      const filter = new T.Vector3(0, -.075, 0).applyQuaternion(props.paper.quaternion).add(props.paper.position);
      assert.ok(filter.distanceTo(lips) < 1e-5);
    }
  }
  assert.equal(exhales, 6);
  assert.equal(props.paper.scale.x, 0);
  for (const sign of [1, -1]) {
    const step = actions.get(sign > 0 ? "stepRight" : "stepLeft");
    const up = new T.Vector3(0, 1, 0);
    const planted = sign > 0 ? [0, 1] : [1, 0];
    for (const half of [0, 1]) {
      const foot = attachments[planted[half]];
      idle.sample(0);
      const start = foot.position.clone().applyAxisAngle(up, -half * sign * strideAngle);
      for (let i = 0; i <= strideTicks; i++) {
        const u = (half + i / strideTicks) / 2;
        step.sample(u * step.duration);
        const position = foot.position.clone().applyAxisAngle(up, -sign * strideAngle * stepProgress(u));
        assert.ok(position.distanceTo(start) < 1e-5, name + " planted boot");
        if (i === strideTicks / 2) {
          const lift = attachments[planted[1 - half]].position.y - start.y;
          assert.ok(lift > .01 && lift < .035, name + " low pivot");
        }
      }
    }
  }
  actions.get("smoke").sample(4.6);
  assert.ok(props.mist.some(p => p.scale.x > .08));
  if (name === "machine-gunner") {
    assert.ok(!actions.has("cycle"));
    actions.get("setup").sample(1);
    scene.updateMatrixWorld(true);
    const fixed = ["MG42", "Cradle", "Pad0", "Pad1", "Pad2", "hand_l", "shoe_l", "shoe_r"]
      .map(key => scene.getObjectByName(key));
    const reference = fixed.map(part => part.matrixWorld.clone());
    const lengths = [arm.scale.y, sleeve.scale.y];
    for (let i = 0; i <= 900; i++) {
      actions.get("mountedSmoke").sample(i / 15);
      scene.updateMatrixWorld(true);
      assert.ok(fixed.every((part, j) => part.matrixWorld.equals(reference[j])), "gun remains planted");
      assert.ok(Math.abs(arm.scale.y - lengths[0]) < 1e-5 && Math.abs(sleeve.scale.y - lengths[1]) < 1e-5);
    }
  } else {
    const cycle = actions.get("cycle");
    const hand = scene.getObjectByName("hand_r");
    const shoulder = scene.getObjectByName("arm_r"), elbow = scene.getObjectByName("sleeve_r");
    for (let i = 0; i <= cycle.steps; i++) {
      const t = i * cycle.duration / cycle.steps;
      actions.get("shoot").sample(Math.min(.94, .35 + t));
      const lengths = [shoulder.scale.y, elbow.scale.y];
      cycle.sample(t);
      assert.ok(Math.abs(shoulder.scale.y - lengths[0]) < 1e-5 && Math.abs(elbow.scale.y - lengths[1]) < 1e-5,
        name + " bolt reach at " + t);
      if (t >= .31 && t <= .8) {
        const grip = props.handle.getWorldPosition(new T.Vector3());
        assert.ok(hand.getWorldPosition(new T.Vector3()).distanceTo(grip) < 1e-5);
      }
    }
    cycle.sample(0);
    const grip = hand.position.clone();
    cycle.sample(.56);
    assert.ok(props.bolt.position.x < 0 && hand.position.distanceTo(grip) > .16);
    idle.sample(0);
    assert.equal(props.bolt.position.x, .09);
    assert.equal(props.bolt.rotation.x, 0);
    cycle.sample(.95);
    assert.ok(props.bolt.position.x > 0 && hand.position.distanceTo(grip) < .01);
  }
  baked.texture.dispose();
}

// The shared paint uniform changes per player. Local shading stays in the
// vertices, and animation targets must not be folded into a static sibling.
const group = new T.Group();
for (const shade of [0.25, 0.5, 1]) {
  const part = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  part.material.userData.teamPaint = shade;
  part.name = shade === 1 ? "animated" : "fixed";
  part.position.x = shade;
  group.add(part);
}
mergeHuman(T, group, { animations: [{ tracks: [{ name: "animated.position" }] }] }, mergeGeometries);
assert.equal(group.children.length, 2);
assert.ok(group.getObjectByName("animated"));
const merged = group.children.find(child => child.material.vertexColors);
assert.equal(merged.material.userData.teamPaint, 1);
assert.deepEqual(new Set(merged.geometry.attributes.color.array), new Set([0.25, 0.5]));
console.log("Infantry batching preserves geometry, paint and attachments");

// Repeated crowd corrections must leave the first gesture on schedule.
for (const kind of ["rifleman", "panzerfaust", "machine_gunner"]) {
  const unit = { id: 1, kind, owner: 1, state: "idle", x: 100, y: 0 };
  const rig = {}, motion = new Map();
  function sample(tick, x) {
    const previous = { ...unit };
    unit.x = x;
    const state = { tick, units: [unit], _prevById: new Map([[1, previous]]), _curById: new Map([[1, unit]]) };
    const { moving } = frameStripMovementVisual(unit, state, motion, tick * 1000 / 30);
    const pose = watchPose(rig, unit, state, !moving, 0);
    return { moving, pose };
  }
  sample(0, 100);
  const start = rig.watch.start;
  for (let tick = 1; tick < start; tick++) {
    assert.equal(sample(tick, 100 + (tick % 2 ? 2 : -2)).moving, false);
  }
  assert.match(sample(start, 100).pose.clip, /^step/);
  assert.ok(sample(start + 1, 100.01).pose);
  for (let i = 1; i <= 4; i++) sample(start + 1 + i, 100 + i);
  assert.equal(rig.watch, null, "sustained displacement interrupts rest");
  unit.targetId = 2;
  assert.equal(sample(start + 19, 104).moving, false, "acquiring a target while stationary");
  assert.ok(sample(start + 20, 105).moving, "automatic pursuit can run while idle");
  unit.targetId = null;
  unit.state = "move";
  assert.ok(sample(start + 40, 105.5).moving, "orders still animate immediately");
  const speed = kind === "machine_gunner" ? 1.28 : 1.6;
  for (let i = 1; i <= 30; i++) {
    assert.ok(sample(start + 40 + i, 105.5 + i * speed).moving, "normal travel stays animated");
  }
}

// A barracks rally leaves attack-move active after arrival on the road.
{
  const unit = { id: 216, kind: "rifleman", state: "move", owner: 1, x: 624, y: 1424,
    orderPlan: [{ kind: "attackMove", x: 624, y: 1424 }] };
  const rig = {}, motion = new Map();
  function sample(tick, x) {
    const previous = { ...unit };
    unit.x = x;
    const frame = { tick, units: [unit], _curById: new Map([[216, unit]]) };
    if (tick) frame._prevById = new Map([[216, previous]]);
    const { moving } = frameStripMovementVisual(unit, frame, motion, tick * 1000 / 30);
    return { moving, pose: watchPose(rig, unit, frame, !moving, 0) };
  }
  assert.equal(sample(0, 624).moving, false);
  sample(1, 624);
  const start = rig.watch.start;
  assert.equal(sample(90, 624.8).moving, false);
  assert.ok(sample(start, 624).pose);
  assert.equal(sample(start + 1, 626.4).moving, false);
  assert.equal(sample(start + 2, 628.8).moving, true);
  assert.equal(rig.watch, null);
  // Corrections begin immediately on arrival, with no stationary frame
  // between the run and the crowd settling around the rally point.
  for (let i = 1; i <= 10; i++) {
    const { moving } = sample(start + 2 + i, 628.8 + (i % 2 ? 0.8 : -0.8));
    if (i >= 4) assert.equal(moving, false, "corrections cannot prolong a run");
  }
  const next = rig.watch.start;
  assert.ok(next >= start + 1806);
  assert.ok(sample(next, 628.8).pose);
}

// Either source can lead while interpolation catches up.
for (const source of ["render", "snapshot"]) {
  const unit = { id: 1, kind: "rifleman", state: "idle", x: 0, y: 0 };
  const motion = new Map();
  const snapshot = tick => ({ x: source === "snapshot" ? tick : 0, y: 0 });
  for (let tick = 0; tick <= 4; tick++) {
    unit.x = source === "render" ? tick : 0;
    const state = { tick, _prevById: new Map([[1, snapshot(Math.max(0, tick - 1))]]),
      _curById: new Map([[1, snapshot(tick)]]) };
    assert.equal(frameStripMovementVisual(unit, state, motion, tick * 33).moving,
      tick > 3, source + " displacement accumulates beyond the rest radius");
  }
}

let totalWait = 0;
for (let id = 1; id <= 10000; id++) {
  const unit = { id, kind: "rifleman", state: "idle", owner: 1, x: 50, y: 0 };
  const instance = {};
  const units = [unit, { ...unit, x: 0 }, { ...unit, owner: 2, x: 60 }];
  const at = tick => watchPose(instance, unit, { tick, units }, true, Math.PI);
  assert.equal(at(0), null);
  assert.equal(at(1799), null);
  const start = instance.watch.start;
  totalWait += start - 1800;
  assert.equal(at(start - 1), null);
  assert.ok(Math.abs(at(start + 90).yaw) > 3);
  unit.targetId = 7;
  assert.equal(at(start + 91), null);
  unit.targetId = null;
  assert.equal(at(start + 92), null);
  assert.ok(instance.watch.start >= start + 92 + 1800);
}
assert.ok(Math.abs(totalWait / 10000 - 1800) < 60);

// Both gestures occupy their full interval between the outward and return pivots.
for (const [id, clip, ticks] of [[211, "smoke", 1800], [212, "smoke", 1800], [1, "scan", 210]]) {
  const unit = { id, kind: "rifleman", state: "idle", owner: 1, x: 0, y: 0 };
  const instance = {};
  const at = tick => watchPose(instance, unit, { tick, units: [unit] }, true, 0);
  at(id === 1 ? 0 : 120);
  const start = instance.watch.start;
  assert.match(at(start).clip, /^step/);
  const settled = start + 2 * strideTicks;
  assert.equal(at(settled).clip, clip);
  assert.equal(at(settled + ticks - 1).clip, clip);
  assert.match(at(settled + ticks).clip, /^step/);
  assert.equal(at(settled + ticks + 2 * strideTicks), null);
}

const gunner = { id: 211, kind: "machine_gunner", owner: 1, state: "idle", setupState: "packed", x: 0, y: 0 };
const rig = {};
const observe = tick => watchPose(rig, gunner, { tick, units: [gunner] }, true, 0);
assert.equal(observe(120), null);
gunner.setupState = "setting_up";
assert.equal(observe(121), null);
gunner.setupState = "deployed";
assert.equal(observe(152), null);
assert.deepEqual(observe(rig.watch.start), { clip: "mountedSmoke", t: 0, yaw: 0 });
gunner.targetId = 12;
assert.equal(observe(rig.watch.start + 150), null);

// A change of stance interrupts rest, even across skipped setup snapshots.
gunner.targetId = null;
gunner.setupState = "packed";
observe(5000);
const pivot = rig.watch.start;
assert.match(observe(pivot).clip, /^step/);
gunner.setupState = "deployed";
assert.equal(observe(pivot + 90), null);
assert.ok(rig.watch.start >= pivot + 90 + 1800);
const rest = rig.watch.start;
assert.match(observe(rest).clip, /^mounted/);
gunner.setupState = "tearing_down";
assert.equal(observe(rest + 1), null);
assert.equal(rig.watch, null);

// Enemy contact interrupts an active drag on the very same frame, before
// target acquisition. Neither allied troops nor below-fog intel count.
for (const kind of ["rifleman", "machine_gunner", "panzerfaust"]) {
  const unit = { id: 211, kind, owner: 1, teamId: 4, hp: 45, state: "idle", x: 15 * 32, y: 32 };
  if (kind === "machine_gunner") unit.setupState = "deployed";
  const map = { tileSize: 32, width: 40, elevation: new Uint8Array(80) };
  const contact = { ...unit, id: 321, owner: 2, teamId: 2, x: 26 * 32 };
  const current = {};
  const view = (tick, ...contacts) => watchPose(current, unit, { tick, units: [unit, ...contacts], map }, true, 0);
  view(120);
  const drag = current.watch.start + 100;
  assert.ok(view(drag, { ...contact, teamId: 4 }, { ...contact, owner: 0 },
    { ...contact, visionOnly: true }, { ...contact, shotReveal: true },
    { ...contact, aboveFogReveal: true }, { ...contact, x: 27 * 32 }));
  assert.equal(view(drag, contact), null);
  assert.equal(current.watch, null);
  assert.equal(view(drag + 1), null);
  assert.ok(current.watch.start >= drag + 1801);
  map.elevation[55] = 2;
  assert.equal(view(current.watch.start + 100, { ...contact, x: 27 * 32 }), null);
  assert.equal(current.watch, null);
  view(drag + 2);
  const next = current.watch.start + 100;
  assert.ok(view(next));
  unit.hp--;
  assert.equal(view(next + 1), null);
}
