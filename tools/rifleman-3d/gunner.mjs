// Carry the human-v1 gunner's Pickelhaube, webbing and short tunic onto the live jog rig.
export function equipGunner({
  T,
  trunk,
  head,
  gun,
  barrel,
  box,
  orb,
  mesh,
  leather,
  brass,
  steel,
  black,
  wood,
}) {
  gun.scale.set(0.83, 0.9, 0.9);
  trunk.scale.set(1.23, 1, 1.16);
  head.scale.setScalar(1.05);
  // Dark leather crown with brass spike, badge and peak.
  for (const child of head.children) {
    if (child.geometry.type !== "LatheGeometry") continue;
    child.material = new T.MeshStandardMaterial({ color: 0x39232a, roughness: 0.48 });
  }
  orb(head, brass, 0, 0.304, 0, 0.082, 0.028, 0.082);
  mesh(head, new T.ConeGeometry(0.048, 0.138, 12), brass, 0, 0.388, 0);
  orb(head, brass, 0, 0.203, 0.18, 0.057, 0.054, 0.016);
  box(head, black, 0, 0.102, 0.155, 0.288, 0.027, 0.158, 0.013);
  // Straps follow the coat surface over both shoulders.
  for (const face of [-1, 1]) {
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const y = 0.04 + t * 0.4;
        const x = side * (t * 0.33 - 0.15);
        const radius = 0.184 + Math.min(t * 0.09, 0.059);
        const z = face * (0.755 * Math.sqrt(radius ** 2 - x ** 2) + (side > 0 ? 0.031 : 0.012));
        const link = box(trunk, leather, x, y, z, 0.082, 0.06, 0.044);
        link.rotation.z = -side * 0.69;
        if (side < 0 && Math.abs(t - 0.5) < 0.1) continue;
        box(trunk, brass, x, y, z + face * 0.026, 0.072, 0.025, 0.024).rotation.z = link.rotation.z;
      }
    }
  }
  // The fixed receiver encloses the sliding jacket even at full travel.
  box(gun, wood, -0.2, -0.018, 0, 0.39, 0.131, 0.088, 0.032).rotation.z = 0.14;
  box(gun, black, -0.393, -0.045, 0, 0.036, 0.15, 0.1);
  box(gun, black, 0, -0.042, 0, 0.066, 0.167, 0.066).rotation.z = -0.19;
  box(gun, steel, 0.135, 0.071, 0, 0.45, 0.166, 0.151, 0.009);
  box(gun, 0x575766, 0.118, 0.142, 0, 0.27, 0.04, 0.156);
  box(barrel, 0x484956, 0.632, 0.078, 0, 0.624, 0.11, 0.105, 0.017);
  for (let i = 0; i < 8; i++) {
    const x = 0.399 + i * 0.068;
    box(barrel, black, x, 0.133, 0, 0.046, 0.009, 0.05);
    box(barrel, black, x, 0.076, 0, 0.046, 0.047, 0.108);
  }
  box(barrel, black, 0.887, 0.142, 0, 0.038, 0.11, 0.036);
  for (const [x, length, radius, color] of [
    [0.966, 0.11, 0.042, black],
    [1.048, 0.095, 0.067, steel],
    [1.097, 0.006, 0.043, black],
  ])
    mesh(barrel, new T.CylinderGeometry(radius, radius, length, 16), color, x, 0.078, 0).rotation.z =
      Math.PI / 2;
  mesh(gun, new T.CylinderGeometry(0.117, 0.117, 0.144, 20), steel, 0.15, 0.023, 0.141).rotation.x =
    Math.PI / 2;
  orb(gun, black, 0.15, 0.023, 0.215, 0.082, 0.082, 0.008);
}

// Bore axis is local +X. Keep the flash and front sight on the rigid sliding section.
export function barrelOffset(T, phase) {
  const stroke = (1.1 - 0.36) / 2;
  const retract = T.MathUtils.smoothstep(phase, 0, 0.25);
  const recover = T.MathUtils.smoothstep(phase, 0.31, 1);
  return -stroke * (retract - recover);
}

export function makeMount({ T, V, part, box, orb, gun, link, steel, black, brass }) {
  const frame = part("Cradle");
  const enamel = 0x555442;
  box(frame, enamel, 0, -0.087, 0, 0.22, 0.102, 0.46, 0.025);
  box(frame, black, 0, -0.157, 0, 0.16, 0.1, 0.21);
  const legs = [];
  box(frame, steel, 0, -0.071, -0.245, 0.398, 0.047, 0.053);
  for (const s of [-1, 1]) {
    box(frame, black, s * 0.18, -0.034, -0.245, 0.054, 0.18, 0.056);
    box(frame, steel, s * 0.101, -0.033, 0, 0.045, 0.132, 0.38);
    orb(frame, brass, s * 0.129, 0, 0, 0.018, 0.049, 0.049);
  }
  for (const s of [-1, 0, 1]) {
    const leg = part("Strut" + (s + 1));
    box(leg, enamel, 0, 0.28, 0, 0.082, 0.56, 0.083);
    box(leg, steel, 0, 0.77, 0, 0.06, 0.46, 0.06);
    box(leg, black, 0, 0.54, 0, 0.094, 0.058, 0.094);
    const foot = part("Pad" + (s + 1));
    box(foot, steel, 0, 0, 0, 0.162, 0.055, 0.15);
    const brace = part("Brace" + (s + 1));
    box(brace, steel, 0, 0.5, 0, 0.039, 1, 0.039);
    legs.push({ s, leg, foot, brace });
  }
  return (progress, phase, trunk, head, trench) => {
    const smooth = (a, b) => T.MathUtils.smoothstep(progress, a, b);
    const aim = smooth(0, 0.68),
      spread = trench ? 0 : smooth(0.21, 0.91);
    const plant = Math.sin(Math.PI * smooth(0.38, 1));
    // The tripod flexes just after the barrel starts retracting. The operator
    // takes up a smaller, delayed impulse through the grips and shoulders.
    const pulse = (start, peak, end) =>
      T.MathUtils.smoothstep(phase, start, peak) * (1 - T.MathUtils.smoothstep(phase, peak, end));
    const rock = pulse(0, 0.29, 0.78) - 0.16 * pulse(0.6, 0.8, 1);
    const shoulder = pulse(0.08, 0.4, 0.95);
    trunk.rotation.x += 0.16 * aim + 0.22 * plant - 0.035 * shoulder;
    head.position.add(V(-0.081 * aim, -0.09 * aim - 0.09 * plant, 0.12 * aim - 0.009 * shoulder));
    head.rotation.x += 0.15 * plant;
    const pivot = V(0, 1.333 - 0.11 * plant - 0.008 * rock, 0.865 - 0.049 * rock);
    // Pull the stock into the shoulder and keep the carry grips on the gun.
    if (trench) pivot.add(V(-0.13, 0.065, -0.265));
    const pitch = -0.026 * rock;
    const swivel = new T.Quaternion().setFromEuler(new T.Euler(pitch, -Math.PI / 2, 0, "XYZ"));
    gun.position.lerp(V(-0.206, 0, 0).applyQuaternion(swivel).add(pivot), aim);
    gun.quaternion.slerp(swivel, aim);
    frame.position.copy(V(0.206, 0, 0).applyQuaternion(gun.quaternion).add(gun.position));
    frame.rotation.set(pitch, (1 - aim) * 1.04, 0);
    const open = trench ? 0 : smooth(0, 0.23);
    frame.scale.setScalar(open);
    const hub = V(0, -0.16 * open, 0)
      .applyQuaternion(frame.quaternion)
      .add(frame.position);
    const tie = hub.clone().lerp(V(0, 0.027, 1.49), 0.45 * spread);
    for (const { s, leg, foot, brace } of legs) {
      foot.position.copy(hub).lerp(V(0.58 * s, 0.027, s ? 0.37 : 1.49), spread);
      foot.scale.setScalar(spread);
      link(leg, hub, foot.position);
      link(brace, s ? tie : hub, hub.clone().lerp(foot.position, 0.56));
      for (const bar of [leg, brace]) bar.scale.x = bar.scale.z = spread;
    }
    if (trench) return;
    return (hand, side) => {
      const grip = V(side * 0.18, -0.034, -0.245)
        .applyQuaternion(frame.quaternion)
        .add(frame.position);
      hand.position.lerp(grip, smooth(0.1, 0.66));
      hand.quaternion.slerp(frame.quaternion, smooth(0.1, 0.66));
    };
  };
}

// The elbow sits on the sphere whose diameter runs from shoulder to grip.
// Solve in the scaled model so the vertical exaggeration preserves the bend.
export function bentElbow(shoulder, hand, side) {
  const scaleY = 1.22 / 0.96;
  const reach = hand.clone().sub(shoulder);
  reach.y *= scaleY;
  const axis = reach.clone().normalize();
  const pole = reach.clone().set(0.54 * side, -1, 0);
  pole.addScaledVector(axis, -axis.dot(pole)).setLength(reach.length() / 2);
  pole.y /= scaleY;
  return shoulder.clone().lerp(hand, 0.5).add(pole);
}
