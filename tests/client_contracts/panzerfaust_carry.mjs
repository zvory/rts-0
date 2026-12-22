import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as T from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "../../client/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { mergeGeometries } from "../../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { equipPanzerfaust } from "../../client/src/renderer/panzerfaust_model.js";
import { mergeHuman } from "../../client/src/renderer/merge_infantry.js";

const url = new URL("../../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb", import.meta.url);
const bytes = await readFile(url);
const { scene, animations } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "",
);
const kit = equipPanzerfaust(T, scene);
mergeHuman(T, scene, { animations }, mergeGeometries);
const mixer = new T.AnimationMixer(scene);
const part = (name) => scene.getObjectByName(name);
const rifle = part("Rifle");
const travel = [];
const pitch = [];
for (const clip of animations) {
  mixer.stopAllAction();
  mixer.clipAction(clip).reset().play();
  for (let i = 0; i < 60; i++) {
    const phase = i / 60;
    mixer.setTime(phase * clip.duration);
    const original = rifle.position.clone();
    kit.pose(0, false, true, clip.name, phase);
    if (clip.name === "shoot") {
      assert.ok(rifle.position.equals(original), "preserve two-handed firing");
      continue;
    }
    const grip = new T.Vector3(0.145, -0.015, 0).applyQuaternion(rifle.quaternion).add(rifle.position);
    assert.ok(grip.distanceTo(part("hand_r").position) < 1e-6);
    assert.ok(grip.distanceTo(part("hand_l").position) > 0.45);
    const barrel = new T.Vector3(1, 0, 0).applyQuaternion(rifle.quaternion);
    if (clip.name === "idle") {
      assert.ok(part("shoe_l").position.distanceTo(part("shoe_r").position) < 0.35);
      assert.ok(barrel.y < -0.5 && barrel.z > 0.5);
    } else {
      travel.push(grip.z);
      pitch.push(Math.asin(barrel.y));
      for (const name of ["arm_r", "sleeve_r"]) assert.ok(Math.abs(part(name).scale.y - 0.34) < 0.001);
    }
  }
}
const range = (values) => Math.max(...values) - Math.min(...values);
assert.ok(range(travel) > 0.1 && range(travel) < 0.25);
assert.ok(range(pitch) < T.MathUtils.degToRad(5));
console.log("Panzerfaust idle, run and rifle fire passed");
