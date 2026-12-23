const unit = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => unit(x) ** 2 * (3 - 2 * unit(x));

// Angles measured in the unit's facing plane. The equipment has an independent release.
const profiles = {
  machine_gunner: [390, -0.63, -0.86, 0.24],
  panzerfaust: [420, 0.92, 0.45, -0.54],
  warrior: [390, 0.98, -0.19, 0.18],
  bow_novice: [425, -0.88, 0.49, -0.42],
  war_adept: [465, 0.54, 0.86, 0.13],
  wind_adept: [355, -0.51, -0.87, 1.02],
  magic_adept: [450, -0.83, 0.56, -0.62],
  worker: [412, 0.76, -0.65, -0.29],
};
export function collapse(T, kind, model, ms) {
  if (ms === 0) return;
  const { root, body, limbs, weapon, kit } = model;
  const V = T.Vector3,
    Q = T.Quaternion;
  const [duration, fwd, side, twist] = profiles[kind];
  const armored = kind === "war_adept",
    mage = kind === "magic_adept",
    mg = kind === "machine_gunner";
  const t = unit(ms / duration),
    land = ease((t - 0.58) / 0.44);
  const heavy = armored || mg;
  const hip = body.position.clone(),
    h = hip.y;
  const forward = new V(side, 0, fwd).normalize(),
    up = new V(0, 1, 0),
    right = up.clone().cross(forward);
  const drop = heavy ? ease(t * 1.31) : unit(t * 1.13) ** 1.72;
  const knee = heavy ? 0.44 : 0.14;
  const travel = heavy ? 0.5 : 0.77;
  const center = hip.clone().addScaledVector(forward, h * travel * drop);
  center.y = h * (1 - (mage ? 0.68 : 0.8) * drop);
  const arc = heavy
    ? 1.56 * t ** 2 + 0.31 * Math.sin(t * Math.PI)
    : 1.56 * t ** 1.65 + 0.14 * Math.sin(t * Math.PI);
  const pitch = arc - 0.09 * Math.sin(Math.PI * unit((ms - duration) / 78));
  const q = new Q().setFromAxisAngle(right, pitch).multiply(new Q().setFromAxisAngle(up, twist * ease(t)));
  function carry(node) {
    node.position.sub(hip).applyQuaternion(q).add(center);
    node.quaternion.premultiply(q);
  }
  const legs = new Set(limbs.flatMap((l) => [l.thigh, l.shin, l.boot]));
  const arms = new Set(limbs.flatMap((l) => [l.arm, l.forearm, l.hand]));
  for (const node of root.children) {
    if (legs.has(node) || arms.has(node) || node === weapon || node === kit) continue;
    if (mg && /^(Cradle|Strut|Pad|Brace)/.test(node.name)) continue;
    carry(node);
  }
  if (mage) {
    model.skirt.rotation.x += 0.68 * Math.sin(t * Math.PI);
    model.head.rotation.x += 0.57 * ease(t * 1.6);
    model.mantle.rotation.x += 0.72 * Math.sin(Math.PI * t);
    for (const { s, arm, forearm, hand } of limbs) {
      const a = new Q().setFromAxisAngle(new V(0, 0, 1), s * 1.16 * ease(t));
      for (const n of [forearm, hand]) n.position.sub(arm.position).applyQuaternion(a).add(arm.position);
      for (const n of [arm, forearm, hand]) n.quaternion.premultiply(a);
    }
    return;
  }
  function connect(n, a, b) {
    const axis = new V(0, armored ? -1 : 1, 0).applyQuaternion(n.quaternion);
    const d = b.clone().sub(a);
    n.position.copy(a);
    n.scale.y = d.length();
    n.quaternion.premultiply(new Q().setFromUnitVectors(axis, d.normalize()));
  }
  const grips = [];
  for (const { s, thigh, shin, boot, arm, forearm, hand } of limbs) {
    const start = thigh.position.clone().sub(hip).applyQuaternion(q).add(center);
    const foot = boot.position.clone();
    const heel = hip
      .clone()
      .addScaledVector(forward, -h * (heavy ? 0.12 : 0.17))
      .addScaledVector(right, s * 0.24 * h);
    heel.y = 0.1 * h;
    foot.lerp(heel, land);
    const mid = start.clone().lerp(foot, 0.5);
    const axis = foot.clone().sub(start).normalize();
    const pole = new V(0.33 * s, 0.03, 1).lerp(right.clone().multiplyScalar(s).addScaledVector(up, 0.19), land);
    pole.addScaledVector(axis, -axis.dot(pole)).normalize();
    mid.addScaledVector(pole, Math.sqrt(Math.max(0, (h * 0.456) ** 2 - start.distanceToSquared(foot) / 4)));
    mid.lerp(shin.position, 1 - ease(t * 2.3));
    mid.y = Math.max(mid.y, 0.095 * h);
    connect(thigh, start, mid);
    connect(shin, mid, foot);
    boot.position.copy(foot);
    boot.rotateX((fwd > 0 ? 1 : -1) * 1.15 * land);
    const a = arm.position.clone().sub(hip).applyQuaternion(q).add(center);
    const l = forearm.position.clone().sub(arm.position).applyQuaternion(q);
    const b =
      hand.parent === root
        ? hand.position.clone().sub(forearm.position).applyQuaternion(q)
        : new V(0, 1, 0).applyQuaternion(forearm.quaternion).multiplyScalar(forearm.scale.y).applyQuaternion(q);
    function swing(vec, x, y, z) {
      const dest = right
        .clone()
        .multiplyScalar(s * x)
        .addScaledVector(up, y)
        .addScaledVector(forward, z)
        .normalize();
      const turn = new Q().setFromUnitVectors(vec.clone().normalize(), dest);
      return vec.applyQuaternion(new Q().slerp(turn, ease((t - knee) * 1.75)));
    }
    const elbow = a.clone().add(swing(l, 0.7, -0.25, heavy ? -0.6 : -0.44));
    const wrist = elbow.clone().add(swing(b, 0.26, -0.13, s === 1 ? -0.94 : 0.92));
    elbow.y = Math.max(0.08 * h, elbow.y);
    wrist.y = Math.max(0.07 * h, wrist.y);
    connect(arm, a, elbow);
    connect(forearm, elbow, wrist);
    if (hand.parent === root) {
      hand.position.copy(wrist);
      hand.quaternion.premultiply(q);
    } else
      grips.push({ hand, wrist, orientation: weapon.quaternion.clone().multiply(hand.quaternion).premultiply(q) });
  }
  if (kit) carry(kit);
  if (weapon && !(mg && model.mounted)) {
    const initial = mg ? weapon.position.clone() : null;
    const initialQ = mg ? weapon.quaternion.clone() : null;
    const release = unit((t - 0.1) / 0.94);
    const dest = hip
      .clone()
      .addScaledVector(right, h * (kind === "bow_novice" ? 1 : -0.85))
      .addScaledVector(forward, h * 0.48);
    dest.y = h * 0.08;
    const y = weapon.position.y;
    weapon.position.lerp(dest, release);
    weapon.position.y =
      y + (dest.y - y) * release ** 2 + 0.06 * h * Math.sin(Math.PI * unit((ms - duration * 1.04) / 80));
    const axis = kind === "machine_gunner" || kind === "panzerfaust" ? new V(1, 0, 0) : up;
    const end = new Q().setFromUnitVectors(axis, forward);
    if (kind === "bow_novice") end.multiply(new Q().setFromAxisAngle(up, 1.57));
    weapon.quaternion.slerp(end, ease(release));
    if (mg) {
      const rotation = weapon.quaternion.clone().multiply(initialQ.invert());
      for (const part of root.children) {
        if (!/^(Cradle|Strut|Pad|Brace)/.test(part.name)) continue;
        part.position.sub(initial).applyQuaternion(rotation).add(weapon.position);
        part.quaternion.premultiply(rotation);
      }
    }
    // Wind's hands are normally children of the sword. Release the grip in world space.
    for (const { hand, wrist, orientation } of grips) {
      const inverse = weapon.quaternion.clone().invert();
      hand.position.copy(wrist).sub(weapon.position).applyQuaternion(inverse);
      hand.quaternion.copy(inverse).multiply(orientation);
    }
  }
}

// The builders share mutable poses. Restore all changed joints after the atlas reads them.
export function savePose(root) {
  const entries = [];
  root.traverse((n) => {
    if (!n.isMesh) entries.push([n, n.position.clone(), n.quaternion.clone(), n.scale.clone(), n.visible]);
  });
  return () => {
    for (const [n, p, q, s, v] of entries) {
      n.position.copy(p);
      n.quaternion.copy(q);
      n.scale.copy(s);
      n.visible = v;
    }
  };
}
