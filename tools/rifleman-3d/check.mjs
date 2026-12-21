import assert from "node:assert/strict";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import fs from "node:fs";
const data = fs.readFileSync("../../client/assets/experiments/rifleman-live-3d/rifleman-animated.glb");
const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, "");
assert.deepEqual(
  animations.map((a) => a.name),
  ["idle", "run", "shoot"],
);
const flare = scene.getObjectByName("MuzzleFire");
assert.equal(flare.parent.name, "Rifle");
let paint = new Set();
scene.traverse((o) => {
  if (!o.isMesh) return;
  if (o.material.userData.teamPaint) paint.add(o.material.name);
});
assert.equal(paint.size, 6);
const mixer = new T.AnimationMixer(scene);
for (let clip of animations) {
  mixer.stopAllAction();
  mixer.clipAction(clip).reset().play();
  let visible = [];
  for (let i = 0; i < clip.duration * 60; i++) {
    mixer.setTime(i / 60);
    scene.updateMatrixWorld(true);
    if (flare.scale.x > 0.01) visible.push(i);
    for (let p of ["hand_l", "hand_r"]) {
      let h = scene.getObjectByName(p),
        g = flare.parent;
      let grip = g.worldToLocal(h.getWorldPosition(new T.Vector3()));
      assert.ok(grip.distanceTo(new T.Vector3(p === "hand_l" ? 0.378 : 0, -0.02, 0)) < 0.001);
    }
  }
  console.log(clip.name, visible);
  if (clip.name === "shoot") {
    assert.equal(visible[0], 21);
    assert.ok(visible.at(-1) <= 30);
  } else assert.equal(visible.length, 0);
}
const pose = (t) => {
  mixer.setTime(t);
  scene.updateMatrixWorld(true);
  return Object.fromEntries(
    ["Helmet", "Skirt", "shoe_l", "shoe_r", "Rifle", "MuzzleFire"].map((n) => [
      n,
      scene.getObjectByName(n).getWorldPosition(new T.Vector3()),
    ]),
  );
};
const base = pose(0.35),
  peak = pose(0.45),
  end = pose(0.938);
for (const name in base) {
  const d = peak[name].clone().sub(base[name]);
  console.log(
    name,
    d.toArray().map((x) => x.toFixed(3)),
  );
  assert.ok(end[name].distanceTo(base[name]) < 0.001);
  if (name.startsWith("shoe")) assert.ok(d.length() < 0.001);
}
assert.ok(peak.Helmet.z < base.Helmet.z - 0.2);
assert.ok(peak.Skirt.z < base.Skirt.z - 0.075);
assert.ok(peak.MuzzleFire.y > base.MuzzleFire.y + 0.22);
