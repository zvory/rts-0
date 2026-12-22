import assert from "node:assert/strict";
import fs from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const bytes = fs.readFileSync("../../client/assets/experiments/rifleman-live-3d/machine-gunner-animated.glb");
const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
assert.deepEqual(
  animations.map((c) => c.name),
  ["idle", "run", "setup", "trench", "shoot"],
);
const mixer = new T.AnimationMixer(scene);
const point = (name) => scene.getObjectByName(name).getWorldPosition(new T.Vector3());
const gun = scene.getObjectByName("MG42");
const mount = scene.getObjectByName("Cradle");
const fixed = ["shoe_l", "shoe_r", "Pad0", "Pad1", "Pad2"].map((name) => scene.getObjectByName(name));
const motion = new Map(["Cradle", "hand_l", "hand_r", "arm_l", "arm_r"].map((name) => [name, new T.Box3()]));
const barrel = scene.getObjectByName("Barrel");
assert.equal(barrel.parent, gun);
assert.equal(scene.getObjectByName("MuzzleFire").parent, barrel);

const jacket = new T.Box3();
for (const mesh of barrel.children.filter((child) => child.isMesh)) {
  mesh.geometry.computeBoundingBox();
  mesh.updateMatrix();
  jacket.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix));
}
let deployed;
for (const clip of animations) {
  mixer.stopAllAction();
  const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const angles = [],
    muzzle = new T.Box3();
  for (let i = 0; i <= 120; i++) {
    mixer.setTime((clip.duration * i) / 120);
    scene.updateMatrixWorld(true);
    const firing = clip.name === "shoot";
    const packed = clip.name === "run" || clip.name === "idle";
    const held = packed || clip.name === "trench";
    if (held) {
      assert.equal(mount.scale.x, 0);
      for (const node of fixed.slice(2)) assert.equal(node.scale.x, 0);
    }
    if (clip.name === "trench") {
      assert.ok(point("MuzzleFire").y > 1.21);
      assert.ok(point("MuzzleFire").z > point("hand_l").z);
      muzzle.expandByPoint(point("MuzzleFire"));
    }
    if (clip.name === "setup" && i === 120) deployed = fixed.map((node) => node.matrixWorld.clone());
    if (firing) {
      fixed.forEach((node, j) =>
        assert.ok(
          node.matrixWorld.elements.every((v, k) => Math.abs(v - deployed[j].elements[k]) < 1e-5),
          node.name,
        ),
      );
      for (const [name, bounds] of motion) bounds.expandByPoint(point(name));
      const tip = gun.worldToLocal(point("MuzzleFire"));
      muzzle.expandByPoint(tip);
      assert.ok(Math.abs(tip.x - jacket.max.x - barrel.position.x) < 1e-5);
      assert.ok(jacket.min.x + barrel.position.x > -0.09, "jacket exits rear of receiver");
      if (i === 0 || i === 120) assert.ok(Math.abs(tip.x - 1.1) < 1e-5);
    }
    for (const side of ["l", "r"]) {
      const elbow = point("sleeve_" + side),
        hand = point("hand_" + side);
      const angle =
        (point("arm_" + side)
          .sub(elbow)
          .angleTo(hand.clone().sub(elbow)) *
          180) /
        Math.PI;
      angles.push(angle);
      assert.ok(Math.abs(angle - 90) < 2, String(angle));
      if (held || firing) {
        const grip = held
          ? new T.Vector3(side === "l" ? 0.378 : 0, -0.02, 0)
          : new T.Vector3(side === "l" ? 0.18 : -0.18, -0.034, -0.245);
        assert.ok((held ? gun : mount).localToWorld(grip).distanceTo(hand) < 0.002);
      }
    }
  }
  console.log(clip.name, "elbows", Math.min(...angles).toFixed(2), Math.max(...angles).toFixed(2));
  if (clip.name === "trench") assert.ok(muzzle.getSize(new T.Vector3()).z > 0.3);
  if (clip.name === "shoot") {
    const distance = (name) => motion.get(name).getSize(new T.Vector3()).length();
    const rock = distance("Cradle");
    console.log("mount, hand and shoulder travel", rock, distance("hand_l"), distance("arm_l"));
    assert.ok(rock > 0.04 && rock < 0.07);
    for (const side of ["l", "r"]) {
      const hand = distance("hand_" + side),
        shoulder = distance("arm_" + side);
      assert.ok(Math.abs(hand - rock) < 0.01);
      assert.ok(shoulder > 0.005 && shoulder < hand * 0.4);
    }
    const travel = muzzle.getSize(new T.Vector3());
    console.log("muzzle travel", travel.toArray());
    assert.ok(Math.abs(travel.x - (1.1 - 0.36) / 2) < 1e-5);
    assert.ok(travel.y < 1e-5 && travel.z < 1e-5);
  }
}
