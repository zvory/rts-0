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

for (const name of ["rifleman", "machine-gunner", "panzerfaust"]) {
  const file = name === "panzerfaust" ? "rifleman" : name;
  const url = new URL("../../client/assets/experiments/rifleman-live-3d/" + file + "-animated.glb", import.meta.url);
  const bytes = await readFile(url);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const { scene } = gltf;
  const kit = name === "panzerfaust" ? equipPanzerfaust(T, scene) : null;
  const before = stats(scene);
  const attachments = ["shoe_l", "shoe_r", "MuzzleFire"].map(id => scene.getObjectByName(id));
  mergeHuman(T, scene, gltf, mergeGeometries);
  const after = stats(scene);
  assert.equal(after.triangles, before.triangles, name);
  assert.equal(after.cloth, before.cloth);
  assert.ok(after.meshes < before.meshes / 2, name + " merges rigid parts");
  assert.ok(before.bounds.min.distanceTo(after.bounds.min) < 1e-5);
  assert.ok(before.bounds.max.distanceTo(after.bounds.max) < 1e-5);
  for (const part of attachments) assert.equal(scene.getObjectById(part.id), part);
  const props = equipGestures(T, scene);
  const baked = bakeClips(T, scene, gltf.animations, attachments.slice(0, 2), attachments[2],
    kit, name === "machine-gunner", props);
  assert.ok(baked.texture.image.height <= 8192);
  const { actions } = baked;
  const idle = actions.get("idle");
  const side = kit ? "l" : "r";
  const arm = scene.getObjectByName("arm_" + side), sleeve = scene.getObjectByName("sleeve_" + side);
  for (let frame = 0; frame <= 210; frame++) {
    const t = frame / 30;
    idle.sample(t % idle.duration);
    const upper = arm.scale.y, lower = sleeve.scale.y;
    actions.get("smoke").sample(t);
    assert.ok(Math.abs(arm.scale.y - upper) < 1e-5 && Math.abs(sleeve.scale.y - lower) < 1e-5);
    if (t >= 2.14 && t <= 3.38) {
      const head = scene.getObjectByName("Helmet");
      const lips = new T.Vector3(0, 0, .14).multiply(head.scale).applyQuaternion(head.quaternion).add(head.position);
      const filter = new T.Vector3(0, -.075, 0).applyQuaternion(props.paper.quaternion).add(props.paper.position);
      assert.ok(filter.distanceTo(lips) < 1e-5);
    }
  }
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
        if (i === strideTicks / 2) assert.ok(attachments[planted[1 - half]].position.y > start.y + .08);
      }
    }
  }
  actions.get("smoke").sample(4.6);
  assert.ok(props.mist.some(p => p.scale.x > .08));
  if (name === "machine-gunner") assert.ok(!actions.has("cycle"));
  else {
    const cycle = actions.get("cycle");
    const hand = scene.getObjectByName("hand_r");
    cycle.sample(0);
    const grip = hand.position.clone();
    cycle.sample(.56);
    assert.ok(props.bolt.position.x < 0 && hand.position.distanceTo(grip) > .16);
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
