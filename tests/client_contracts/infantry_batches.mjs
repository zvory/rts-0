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
  if (name === "panzerfaust") equipPanzerfaust(T, scene);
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
