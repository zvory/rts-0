import { collapse } from "./articulated_fall.js";
import { fallJoints, fallPose } from "./rifleman_fall.js";
import { gunnerShiftSampler } from "./gunner_deployment.js";

// Keep the same three independent leg poses as the GPU palette. The tripod
// stays planted at its own heading while the gun and shoulders track a target.
export function gunnerStances(T, human, clips) {
  const sample = gunnerShiftSampler(
    T,
    human,
    clips.find((c) => c.name === "setup"),
  );
  const parts = human.getObjectByName("Coat").parent.children;
  const legs = parts.filter((n) => /^(leg|boot|shoe)_[lr]$/.test(n.name));
  const tripod = parts.filter((n) => /^(Cradle|Strut|Pad|Brace)/.test(n.name));
  const poses = ["l", null, "r"].map((side) => {
    sample(side);
    return new Map([...legs, ...tripod].map((n) => [n, n.clone(false)]));
  });
  return (turn, shooting) => {
    if (!turn) return;
    if (turn.shift)
      for (const n of legs) {
        const a = poses[1].get(n),
          b = poses[turn.shift < 0 ? 0 : 2].get(n),
          t = Math.abs(turn.shift);
        n.position.lerpVectors(a.position, b.position, t);
        n.scale.lerpVectors(a.scale, b.scale, t);
        n.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t);
      }
    const pivot = shooting ? new T.Vector3() : human.getObjectByName("Cradle").position.clone();
    const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn.yaw - human.rotation.y);
    for (const n of tripod) {
      const source = shooting ? poses[1].get(n) : n;
      n.position.copy(source.position).sub(pivot).applyQuaternion(q).add(pivot);
      n.quaternion.copy(source.quaternion).premultiply(q);
      n.scale.copy(source.scale);
    }
  };
}

export function drawInfantryPose(T, { human, actions, kit, stances }, pose, age) {
  human.rotation.y = Math.PI / 2 - pose.facing;
  actions.get(pose.clip).sample(pose.t);
  if (!pose.gunner && !kit) {
    fallPose(T, human, age);
    return;
  }
  const { muzzle, body, limbs, gun, rifle } = fallJoints(human);
  muzzle.visible = false;
  if (kit) kit.tube.visible = pose.loaded;
  stances?.(pose.turn, pose.clip === "shoot");
  collapse(
    T,
    pose.gunner ? "machine_gunner" : "panzerfaust",
    {
      body,
      root: body.parent,
      limbs,
      weapon: pose.gunner ? gun : rifle,
      kit: kit?.tube,
      mounted: pose.mounted,
    },
    age,
  );
}
