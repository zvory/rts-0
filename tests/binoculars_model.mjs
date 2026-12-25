import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as T from "../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "../client/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { mergeGeometries } from "../client/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { binocularsPose, equipBinoculars, equipRiflemanBinoculars } from "../client/src/renderer/binoculars_model.js";
import { mergeHuman } from "../client/src/renderer/merge_infantry.js";
import { bakeClips } from "../client/src/renderer/infantry_clip.js";

const file = new URL("../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb", import.meta.url);
const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(await readFile(file)).buffer, "");
const human = gltf.scene;
const node = name => human.getObjectByName(name);
const pose = equipBinoculars(T, human);
node("Rifle").traverse(part => assert.ok(!part.isMesh, "No rifle or flash geometry"));
node("Helmet").traverse(part => assert.ok(!part.material?.userData.teamPaint, "No painted helmet shell"));
// Only webbing and optics take team paint. Check before batching combines meshes.
const painted = [];
human.traverse(part => {
  if (part.material?.userData.teamPaint) painted.push(part);
});
assert.ok(painted.some(part => part.parent === node("Coat")));
assert.equal(painted.filter(part => part.geometry.type === "CylinderGeometry").length, 4);
assert.ok(painted.every(part => ["BoxGeometry", "CylinderGeometry"].includes(part.geometry.type)));
assert.equal(node("Skirt").children.length, 1, "Only the waistband remains on the coat-tail joint");
for (const side of ["l", "r"]) {
  const [shorts, hem, leg] = node("leg_" + side).children;
  assert.equal(shorts.scale.y, hem.scale.y);
  assert.ok(hem.scale.y < leg.scale.y);
}
mergeHuman(T, human, gltf, mergeGeometries);
const baked = bakeClips(T, human, gltf.animations, [node("shoe_l"), node("shoe_r")],
  node("MuzzleFire"), null, false, null, pose);
assert.deepEqual([...baked.actions.keys()], ["run", "focus"]);
assert.ok(baked.texture.image.data.every(Number.isFinite));
const focus = baked.actions.get("focus");
focus.sample(0);
const feet = node("shoe_l").position.clone();
const grip = node("hand_l").position.clone();
focus.sample(1);
assert.deepEqual(node("shoe_l").position, feet);
assert.ok(node("hand_l").position.y > grip.y + .2);
for (const side of ["l","r"]) {
  assert.ok(Math.abs(node("Helmet").position.y - node("hand_" + side).position.y) < .06);
}
baked.texture.dispose();

const instance = {};
const entity = { id: 1, facing: .3 };
const sample = (now, moving, prongFactor) =>
  binocularsPose(instance, entity, {setupVisual: {prongFactor}}, moving, now, entity.facing);
assert.deepEqual(sample(100, true), {facing: .3, lift: 0});
assert.deepEqual(sample(100, false), {facing: .3, lift: 0});
const held = {facing: .3, lift: 1};
assert.deepEqual(sample(1100, false), held);
assert.deepEqual(sample(20100, false), held);
const scan = sample(22850, false);
assert.equal(scan.facing, .3 + Math.PI);
assert.deepEqual(sample(25350, false), held);
assert.deepEqual(sample(42850, false), scan);

entity.setupState = "setting_up";
entity.setupFacing = 1.8;
assert.deepEqual(sample(42850, false, 0), scan);
entity.setupState = "deployed";
assert.deepEqual(sample(43850, false, 1), {facing: 1.8, lift: 1});
assert.deepEqual(sample(62850, false, 1), {facing: 1.8, lift: 1});
entity.setupState = "packed";
sample(63000, false);
assert.deepEqual(sample(64000, false), held);
sample(82000, true);
sample(82100, false);
assert.deepEqual(sample(85000, false), held);


const rifleman = await new GLTFLoader().parseAsync(Uint8Array.from(await readFile(file)).buffer, "");
const rifleNode = name => rifleman.scene.getObjectByName(name);
const optics = equipRiflemanBinoculars(T, rifleman.scene);
mergeHuman(T, rifleman.scene, rifleman, mergeGeometries);
const rifleClips = bakeClips(T, rifleman.scene, rifleman.animations, [rifleNode("shoe_l"), rifleNode("shoe_r")],
  rifleNode("MuzzleFire"), null, false, null, null, optics);
let rifleMeshes = 0;
rifleNode("Rifle").traverse(part => { if (part.isMesh) rifleMeshes++; });
assert.ok(rifleMeshes > 0);
rifleClips.actions.get("idle").sample(.1);
const stableJoints = ["Rifle", "arm_r", "sleeve_r", "hand_r", "shoe_l", "shoe_r"].map(rifleNode);
const matrices = () => stableJoints.map(node => {
  node.updateMatrix();
  return node.matrix.toArray();
});
const rightSide = matrices();
rifleClips.actions.get("riflemanFocus").sample(0);
const low = rifleNode("hand_l").position.y;
rifleClips.actions.get("riflemanFocus").sample(1);
assert.deepEqual(matrices(), rightSide, "the right arm keeps its grip on the rifle");
assert.ok(rifleNode("hand_l").position.y > low + .2);
assert.ok(Math.abs(rifleNode("Helmet").position.y - rifleNode("hand_l").position.y) < .06);
assert.ok(rifleClips.texture.image.data.every(Number.isFinite));
rifleClips.texture.dispose();
