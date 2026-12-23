import { SETUP } from "../protocol.js";
import { infantryGroundAnchor } from "./rigs/infantry_ground_alignment.js";

// The GLB faces +Z. Put the deployed cradle on the model's yaw axis.
const STEP = 0.865;

// Keep the heading on the unit instance. The rig is shared across soldiers.
export function gunnerTurn(T, instance, yaw, progress, now) {
  if (progress <= 0.5) {
    instance.tripod = null;
    return null;
  }
  const state = instance.tripod ??= { relative: 0, previous: yaw, travel: 0, lastTurn: now };
  const delta = yaw - state.previous;
  const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
  state.previous = yaw;
  if (Math.abs(arc) > 0.0001) {
    state.travel += arc;
    state.lastTurn = now;
  }
  // Recover the carry heading only after the pads lift clear of the ground.
  const planted = T.MathUtils.smoothstep(progress, 0.5, 0.88);
  // Choose the short way back while planted, then keep that arc through
  // teardown even if the gun crosses the opposite heading mid-fold.
  state.relative -= arc;
  if (planted === 1) state.relative = Math.atan2(Math.sin(state.relative), Math.cos(state.relative));
  state.yaw = yaw + planted * state.relative;
  const settle = 1 - T.MathUtils.smoothstep(now - state.lastTurn, 40, 180);
  state.shift = Math.sin(6 * state.travel) * settle * T.MathUtils.smoothstep(progress, .86, 1);
  return state;
}

// Three extra palette rows let either knee bend independently of recoil.
// Only the legs use these rows. The middle pose is the planted stance.
export function gunnerShiftSampler(T, human, setup) {
  const tracks = new Map(setup.tracks.map(track => [
    track.name, track.values.slice(-track.getValueSize()),
  ]));
  return side => {
    const raised = new Map([...tracks].map(([name, value]) => [name, value.slice()]));
    if (side) stepLeg(T, raised, 0, side, 0.5, 0.6);
    for (const [name, value] of raised) {
      const [joint, field] = name.split(".");
      human.getObjectByName(joint)[field].fromArray(value);
    }
  };
}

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
