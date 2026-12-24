// The shared rig has a fixed hierarchy. Keep references to its joints,
// never the mutable transforms sampled for an individual soldier.
const jointsByRig = new WeakMap();

export function fallJoints(human) {
  const known = jointsByRig.get(human);
  if (known) return known;
  const node = (name) => human.getObjectByName(name);
  const joints = {
    muzzle: node("MuzzleFire"),
    body: node("Coat"),
    helmet: node("Helmet"),
    skirt: node("Skirt"),
    rifle: node("Rifle"),
    gun: node("MG42"),
    limbs: ["l", "r"].map((side, i) => ({
      s: i ? -1 : 1,
      thigh: node("leg_" + side),
      shin: node("boot_" + side),
      boot: node("shoe_" + side),
      arm: node("arm_" + side),
      forearm: node("sleeve_" + side),
      hand: node("hand_" + side),
    })),
  };
  jointsByRig.set(human, joints);
  return joints;
}

// The live model has rigid segments in model space.
// Re-sample the last live clip on each frame so no transform accumulates.
export function fallPose(T, human, ms) {
  const V = T.Vector3,
    Q = T.Quaternion;
  const { muzzle, body, helmet, skirt, rifle, limbs } = fallJoints(human);
  muzzle.visible = false;
  // Reconnecting the limbs can slightly change interpolated bone lengths.
  // Preserve the sampled pose exactly on the handoff frame.
  if (ms === 0) return;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const smooth = (x) => {
    const u = clamp(x);
    return u * u * (3 - 2 * u);
  };
  const pitch = (a) => new Q().setFromAxisAngle(new V(1, 0, 0), a);
  const recoil = smooth(ms / 100);
  const drop = clamp(ms / 330) ** 1.85;
  const settle = smooth((ms - 270) / 150);
  const release = smooth((ms - 93) / 330);
  const lean = 0.19 * recoil + 1.43 * clamp(ms / 390) ** 2 - 0.068 * Math.sin(Math.PI * clamp((ms - 390) / 78));
  const rotation = pitch(-lean);
  const origin = body.position.clone();
  const hip = origin.clone().lerp(new V(0, 0.192, -0.64), drop);
  const torso = (p) => p.sub(origin).applyQuaternion(rotation).add(hip);
  for (const node of [body, helmet]) {
    torso(node.position);
    node.quaternion.premultiply(rotation);
  }
  skirt.position.copy(hip);
  skirt.quaternion.slerp(pitch(-1.68), smooth(ms / 350));
  helmet.rotateY(-0.43 * settle);
  // Each long bone runs along its own positive Y axis, from joint to joint.
  function connect(node, start, end) {
    const axis = new V(0, 1, 0).applyQuaternion(node.quaternion);
    const delta = end.clone().sub(start);
    node.position.copy(start);
    node.scale.y = delta.length();
    node.quaternion.premultiply(new Q().setFromUnitVectors(axis, delta.normalize()));
  }
  for (const { s, thigh, shin, boot, arm, forearm, hand } of limbs) {
    const hipJoint = thigh.position.clone().sub(origin).applyQuaternion(rotation).add(hip);
    const ankle = boot.position.clone().lerp(new V(0.25 * s, 0.102, s === 1 ? 0.235 : 0.086), settle);
    const delta = ankle.clone().sub(hipJoint);
    const knee = hipJoint.clone().lerp(ankle, 0.5);
    const bend = Math.sqrt(Math.max(0, 0.434 ** 2 - delta.lengthSq() / 4));
    knee.addScaledVector(new V(0.18 * s, delta.z, -delta.y).normalize(), bend);
    knee.lerp(shin.position, 1 - smooth(ms / 165));
    connect(thigh, hipJoint, knee);
    connect(shin, knee, ankle);
    boot.position.copy(ankle);
    boot.quaternion.premultiply(pitch(-1.25 * settle));
    const shoulder = torso(arm.position.clone());
    const upper = forearm.position.clone().sub(arm.position).applyQuaternion(rotation);
    const lower = hand.position.clone().sub(forearm.position).applyQuaternion(rotation);
    function swing(link, target) {
      const length = link.length();
      const arc = new Q().setFromUnitVectors(link.clone().normalize(), target.normalize());
      return link.applyQuaternion(new Q().slerp(arc, release)).setLength(length);
    }
    const elbow = shoulder.clone().add(swing(upper, new V(0.18 * s, -0.105, 0.29)));
    const wrist = elbow.clone().add(swing(lower, new V(0.25 * s, -0.015, s === 1 ? 0.27 : -0.16)));
    connect(arm, shoulder, elbow);
    connect(forearm, elbow, wrist);
    hand.position.copy(wrist);
    hand.quaternion.premultiply(rotation);
  }
  const free = clamp((ms - 105) / 340);
  const carried = pitch(-Math.min(lean, 0.3));
  rifle.position.sub(origin).applyQuaternion(carried).add(hip.clone().lerp(origin, free));
  rifle.position.x += (-0.8 - rifle.position.x) * free;
  rifle.position.z += (-0.46 - rifle.position.z) * free;
  rifle.position.y += (0.064 - rifle.position.y) * free ** 2 + 0.049 * Math.sin(Math.PI * clamp((ms - 445) / 64));
  rifle.quaternion
    .premultiply(carried)
    .slerp(new Q().setFromEuler(new T.Euler(1.48, -1.48, 0, "YXZ")), smooth(free));
}
