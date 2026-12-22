import { SETUP } from "../protocol.js";
import { infantryGroundAnchor } from "./rigs/infantry_ground_alignment.js";

// The GLB faces +Z. Its cradle ends at 0.865 and the three pads average
// 0.745. Finish between them, before the pads touch down.
const STEP = 0.78;

function gunnerStep(T, progress) {
  const left = T.MathUtils.smoothstep(progress, 0.06, 0.46);
  const right = T.MathUtils.smoothstep(progress, 0.42, 0.82);
  return { left, right, body: (left + right) / 2 };
}

// Live shoes already include yaw. The packed reference is captured at zero
// yaw so it can be reused at any heading throughout setup and teardown.
export function infantrySoleBase(matrices, camera, sole, yaw) {
  let bottom = -Infinity;
  for (const matrix of matrices) {
    for (const z of [-0.106, 0.21]) {
      sole.set(0, -0.082, z).applyMatrix4(matrix);
      if (yaw) sole.applyMatrix4(yaw);
      bottom = Math.max(bottom, (1 - sole.project(camera).y) / 2);
    }
  }
  return bottom;
}

// A standing model never switches to the sprite's prone registration.
export function gunnerDeploymentAnchor(T, entity, context, progress, packedBase, groundBase) {
  const weight = gunnerStep(T, progress).body;
  if (weight === 1) return { x: entity.x, y: entity.y, base: groundBase };
  const anchor = infantryGroundAnchor({ ...entity, setupState: SETUP.PACKED }, context);
  anchor.y += (entity.y - anchor.y) * weight;
  return { ...anchor, base: T.MathUtils.lerp(packedBase, groundBase, weight) };
}

// Retarget the synchronized GLB keys once before baking. All rigid joints
// except the barrel and flash are siblings in the scaled model root.
export function prepareGunnerDeployment(T, human, clips) {
  const root = human.getObjectByName("Coat").parent;
  for (const clip of clips) {
    if (clip.name !== "setup" && clip.name !== "shoot") continue;
    const tracks = new Map(clip.tracks.map(track => [track.name, track.values]));
    const positions = clip.tracks.filter(track => track.name.endsWith(".position")
      && human.getObjectByName(track.name.split(".")[0]).parent === root);
    clip.tracks[0].times.forEach((time, i) => {
      const { left, right, body } = gunnerStep(T, clip.name === "shoot" ? 1 : time / clip.duration);
      for (const track of positions) track.values[3 * i + 2] -= STEP * body;
      if (left !== right) {
        stepLeg(T, tracks, i, "l", left, body);
        stepLeg(T, tracks, i, "r", right, body);
      }
    });
  }
}

function stepLeg(T, tracks, i, side, phase, body) {
  const read = joint => new T.Vector3().fromArray(tracks.get(joint + "_" + side + ".position"), 3 * i);
  const hip = read("leg"), knee = read("boot"), foot = read("shoe");
  const lift = 0.095 * Math.sin(Math.PI * phase);
  const delta = new T.Vector3(0, lift, STEP * (body - phase));
  const ankle = foot.clone().add(delta);
  const bend = knee.clone().addScaledVector(delta, 0.5);
  bend.z += lift;
  bend.toArray(tracks.get("boot_" + side + ".position"), 3 * i);
  ankle.toArray(tracks.get("shoe_" + side + ".position"), 3 * i);

  // The local +Y axis spans each segment. Keep its original twist.
  function aim(joint, from, to) {
    const name = joint + "_" + side;
    const rotation = tracks.get(name + ".quaternion");
    const q = new T.Quaternion().fromArray(rotation, 4 * i);
    const axis = new T.Vector3(0, 1, 0).applyQuaternion(q);
    const span = to.clone().sub(from);
    tracks.get(name + ".scale")[3 * i + 1] = span.length();
    q.premultiply(new T.Quaternion().setFromUnitVectors(axis, span.normalize())).toArray(rotation, 4 * i);
  }
  aim("leg", hip, bend);
  aim("boot", bend, ankle);
}
