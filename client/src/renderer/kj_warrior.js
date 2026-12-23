// Sword Disciple candidate. +Z forward. Dimensions in world pixels.
export function build(THREE, kind) {
  const root = new THREE.Group();
  root.name = kind;
  const vec = (...v) => new THREE.Vector3(...v);
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  };
  const paint = (color, roughness = 0.86, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
  const silk = paint(0x357abe, 0.6), lining = paint(0x20446c), ink = paint(0x302820);
  const leather = paint(0x885234), sole = paint(0x39251d), brass = paint(0xbb8f52, 0.42, 0.4);
  const olive = paint(0x626343);
  const skin = paint(0xbe7e58), hair = paint(0x211b19, 0.55), ivory = paint(0xedd9aa);
  const steel = paint(0x739abd, 0.35, 0.32), edge = paint(0xe6f8ff, 0.25, 0.16);
  const box = new THREE.BoxGeometry();
  const ring = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  function part(parent, geometry, material, x = 0, y = 0, z = 0, w = 1, h = 1, d = 1) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  // Sculpt the figure from oval cross sections [height, width, depth, forward, lateral].
  function loft(parent, material, sections, n = 12) {
    const vertices = [], faces = [];
    for (const [y, w, d, z = 0, x = 0] of sections) {
      const base = vertices.length / 3;
      for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * i / n;
        vertices.push(x + w * Math.sin(a) / 2, y, z + d * Math.cos(a) / 2);
        if (base) {
          const p = base + i, q = base + (i + 1) % n;
          faces.push(p - n, q - n, p, p, q - n, q);
        }
      }
    }
    const last = vertices.length / 3 - n;
    for (let i = 1; i < n - 1; ++i) faces.push(0, i + 1, i, last, last + i, last + i + 1);
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    mesh.setIndex(faces);
    mesh.computeVertexNormals();
    return part(parent, mesh, material);
  }

  const torso = group(root);
  loft(torso, olive, [[-2, 6.4, 4.1], [-0.3, 8, 5.6], [2.4, 7.4, 5.4]]);
  loft(torso, silk, [
    [1, 7.95, 5.75], [3.9, 6.94, 5], [7.8, 8.1, 5.9],
    [10.5, 9.65, 6.35, 0.2], [12.3, 9.7, 5.3], [13.6, 4, 4],
  ]);
  // Tucked wrap tunic and a narrow leather belt.
  part(torso, ring, ivory, 0, 13.6, 0, 4.4, 1.4, 4.1);
  part(torso, ring, lining, 0, 13.2, 0, 5, 1.6, 4.8);
  for (const s of [-1, 1]) {
    const fold = group(torso, s * 1.2, 10.6, 2.98 + 0.16 * s);
    fold.rotation.set(-0.12, s * 0.27, -s * 0.56, "YXZ");
    part(fold, box, lining, 0, -0.6, 0, 1.35, 8.1, 0.48);
    part(fold, box, ivory, -s * 0.54, 1.1, 0.2, 0.38, 5, 0.24);
  }
  part(torso, ring, lining, 0, 3, 0, 8.12, 3.35, 6.1);
  part(torso, ring, leather, 0, 3, 0, 8.42, 1.75, 6.35);
  part(torso, box, brass, 0, 3, 3.21, 1.8, 1.54, 0.36);
  part(torso, box, leather, 0, 3, 3.4, 1.19, 0.96, 0.16);
  part(torso, ring, skin, 0, 14.5, 0, 3, 3, 3.2);

  const head = group(torso, 0, 14.2, 0.4);
  loft(head, skin, [
    [0, 1.45, 1.4, 1.6], [0.65, 3.5, 3.9, 0.55], [2.4, 4.4, 4.9, 0.22],
    [3.5, 4.35, 5, 0.15], [5.1, 3.9, 4.4], [5.6, 2.4, 3],
  ]);
  loft(head, skin, [[1.58, 0.84, 1, 2.6], [2, 0.7, 1.1, 2.7], [3, 0.24, 0.5, 2.52]], 6);
  part(head, box, leather, 0, 1.02, 2.52, 1.28, 0.14, 0.19);
  for (const s of [-1, 1]) {
    const eye = group(head, 0.93 * s, 2.63, 2.44);
    eye.rotation.set(0, s * 0.43, s * 0.18, "YXZ");
    part(eye, box, hair, 0, 0, 0, 0.98, 0.18, 0.24);
    part(eye, box, hair, 0, 0.43, 0, 1.49, 0.28, 0.31).rotation.z = s * 0.13;
    part(head, ring, skin, 2.1 * s, 2.15, 0, 0.68, 1.3, 0.96);
    loft(head, hair, [[1.34, 0.22, 0.25, 1.25, s * 1.97],
      [3.5, 1.1, 2.1, 1.11, s * 1.82], [5, 1.4, 2.1, 1, s * 1.47]], 6);
  }
  loft(head, hair, [
    [0.5, 3.1, 2.4, -1.22], [2.4, 4.65, 4.3, -0.93], [4, 4.9, 5.95, -0.18],
    [5.1, 4.35, 5.5, -0.34], [5.95, 2.7, 3, -0.95], [6.25, 1.45, 2, -1.18],
  ]);
  part(head, ring, brass, 0, 6.2, -1.2, 2.25, 0.95, 2.35);
  loft(head, hair, [[6.5, 1.9, 2.1, -1.2], [7.4, 2.75, 3.5, -1.55], [8.4, 2.2, 2.8, -1.65],
    [8.9, 1.2, 1.9, -2]], 9);
  part(head, ring, brass, 0, 7.1, -1.1, 0.29, 4.6, 0.29).rotation.z = 1.37;
  const tail = group(head, 0, 6.6, -2);
  loft(tail, hair, [[-10, 0.13, 0.24, -2, 1.5], [-7.8, 1.36, 1.15, -2.7, 1],
    [-4.8, 2.25, 1.9, -2.55], [-1.3, 1.88, 1.6, -1.35], [0, 1.29, 1.2]], 8);

  const sword = group(root);
  // A willow-leaf dao with a blued fuller, broad polished bevel and upswept tip.
  function blade(material, shape, depth) {
    const outline = new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(outline,
      { depth, bevelSize: 0.07, bevelThickness: 0.06, bevelSegments: 1 });
    part(sword, geo, material, 0, 0, -depth / 2);
  }
  blade(edge, [[-0.8, 2.4], [-0.96, 13], [-1.43, 19], [-2.86, 24.6],
    [-0.56, 22.52], [0.5, 20.5], [1.22, 16.6], [1.07, 8], [0.84, 2.4]], 0.32);
  blade(steel, [[-0.81, 2.4], [-0.97, 13], [-1.44, 19], [-2.86, 24.6],
    [-0.87, 20.8], [0.06, 16.6], [0.18, 8], [0, 2.4]], 0.53);
  part(sword, ring, ink, 0, -0.45, 0, 1, 5.6, 1);
  part(sword, ring, brass, 0, 2.08, 0, 4, 0.47, 3.4);
  part(sword, ring, brass, 0, 2.65, 0, 2.12, 0.82, 1);
  part(sword, ring, brass, 0, -3.43, 0, 1.65, 0.87, 1.41);
  for (let i = 0; i < 3; i++) {
    part(sword, ring, brass, 0, -1.53 - i * 0.62, 0, 1.07, 0.18, 1.07).rotation.z = 0.26;
  }

  const limbs = [-1, 1].map(s => {
    const thigh = group(root), shin = group(root), boot = group(root);
    const arm = group(root), forearm = group(root), hand = group(root);
    // +Y runs from the proximal joint to the distal joint in bone space.
    loft(thigh, olive, [[-0.1, 3.65, 4.85], [0.25, 4.14, 5.1],
      [0.68, 3.75, 4.3], [0.88, 3.08, 3.48], [1.1, 3.02, 3.3]]);
    loft(shin, leather, [[-0.1, 2.87, 3.14], [0.16, 3.31, 3.42], [0.42, 3.18, 3.55],
      [0.85, 2.31, 2.46], [1.06, 2.35, 2.57]]);
    part(shin, ring, sole, 0, 0.18, 0, 3.48, 0.12, 3.61);
    part(shin, ring, sole, 0, 0.82, 0, 2.51, 0.09, 2.79);
    loft(boot, sole, [[-1.85, 2.62, 5.72, 1.36], [-1.42, 2.73, 5.88, 1.36]]);
    loft(boot, leather, [[-1.48, 2.71, 5.78, 1.4], [-0.74, 2.63, 5.64, 1.4],
      [-0.38, 2.49, 4.27, 0.81], [0.55, 2.32, 2.63]]);
    loft(arm, silk, [[-0.21, 1.95, 2.1], [-0.07, 3.39, 3.73],
      [0.31, 3.5, 3.81], [0.85, 2.85, 3.18], [1.09, 2.54, 2.78]]);
    if (s < 0) {
      loft(arm, leather, [[-0.26, 1.5, 1.8], [-0.13, 3.48, 3.76], [0.2, 3.77, 4.1]]);
      part(arm, ring, sole, 0, 0.2, 0, 3.85, 0.05, 4.19);
    }
    loft(forearm, silk, [[-0.1, 2.58, 2.78], [0.05, 2.98, 3.15], [0.32, 2.72, 2.9]]);
    loft(forearm, leather, [[0.27, 2.92, 3.1], [0.6, 2.46, 2.62], [0.93, 1.88, 2.09]]);
    for (const [y, w] of [[0.32, 3], [0.81, 2.24]]) {
      part(forearm, ring, sole, 0, y, 0, w, 0.06, w + 0.19);
    }
    // Fingers curl around the grip in the sword's local frame.
    part(hand, box, leather, 0, 0, -0.58, 1.84, 2.31, 1.15);
    for (let i = 0; i < 4; ++i) {
      const finger = group(hand, 0, 0.84 - i * 0.55, 0);
      part(finger, box, skin, s * 0.64, 0, 0.13, 0.62, 0.46, 1.22);
      part(finger, box, skin, 0, 0, 0.58, 1.38 - i * 0.09, 0.45, 0.54).rotation.y = s * 0.19;
    }
    part(hand, box, skin, -s * 0.67, 0.45, 0.25, 0.61, 0.64, 1.53).rotation.x = 0.46;
    return { s, thigh, shin, boot, arm, forearm, hand };
  });

  // Keep local Z pointing forward as limbs swing through vertical.
  const down = vec(0, -1, 0);
  const flip = new THREE.Quaternion().setFromAxisAngle(vec(0, 0, 1), Math.PI);
  function span(bone, a, b) {
    const axis = b.clone().sub(a);
    bone.position.copy(a);
    bone.scale.y = axis.length();
    bone.quaternion.setFromUnitVectors(down, axis.normalize()).multiply(flip);
  }
  function bend(upper, lower, from, to, pole, length) {
    const axis = to.clone().sub(from);
    const r = axis.length() / 2;
    axis.normalize();
    const joint = pole.addScaledVector(axis, -pole.dot(axis)).normalize()
      .multiplyScalar(Math.sqrt(Math.max(0, length * length - r * r)))
      .add(from).addScaledVector(axis, r);
    span(upper, from, joint);
    span(lower, joint, to);
  }

  // Time, torso turn, lunge, grip XYZ relative to hips, blade pitch and yaw.
  const guard = [0.22, 0, -6.55, -1.5, 4.45, 2.29, -0.28];
  const slash = [
    [0, ...guard],
    [0.08, -0.54, 0.03, -11, 12.4, 3, 0.8, -1.9],
    [0.13, -0.42, 0.24, -10.6, 16.4, 6, 0.96, -1.74],
    [0.21, 0.44, 0.98, -3, 10.4, 17.4, 1.49, -0.14],
    [0.28, 1.1, 0.86, 9.2, 5.4, 11, 2.03, 1.48],
    [0.37, 1.04, 0.74, 9.1, 4.1, 9, 2.12, 1.66],
    [0.53, 0.62, 0.26, 0.8, 3.1, 11.2, 2.16, 0.39],
    [0.69, ...guard],
    [0.75, ...guard],
  ];
  const curve = new THREE.CubicInterpolant(
    slash.map(row => row[0]), slash.flatMap(row => row.slice(1)), 7, new Float32Array(7),
  );

  const { smoothstep, lerp } = THREE.MathUtils;
  function update({ time = 0, distance = time * 60, moving = false, moveBlend = Number(moving),
    shotAge = Infinity, color }) {
    silk.color.setHex(color ?? 0x357abe);
    lining.color.copy(silk.color).multiplyScalar(0.34);
    const attacking = shotAge >= 0 && shotAge < 0.75;
    const t = attacking ? shotAge : 0;
    const run = attacking ? 0 : moveBlend;
    const slashWeight = smoothstep(t, 0, 0.1) * (1 - smoothstep(t, 0.44, 0.69));
    const idle = 1 - run - slashWeight;
    const [turn, lunge, x, y, z, pitch, yaw] = curve.evaluate(t);

    // Right foot strikes at phase zero. The shoulders turn against the driving hip.
    const cycle = 36;
    const phase = distance / cycle;
    const angle = 2 * Math.PI * (phase - 0.12);
    const drive = Math.sin(angle);
    const compression = Math.cos(2 * angle);
    const breath = idle * Math.sin(time * 2.55);
    const shift = idle * Math.sin(time * 1.43);
    torso.position.set(0.77 * idle + 0.23 * shift - 0.43 * run * Math.cos(angle) - 0.73 * lunge,
      21.65 + 0.11 * breath - run * (2.06 + 0.96 * compression) - 3.1 * lunge,
      -0.8 * idle + 4.4 * lunge);
    torso.rotation.set(0.07 + 0.24 * lunge + run * (0.26 - 0.026 * compression) - 0.012 * breath,
      lerp(turn, 0.26 * drive, run) + 0.025 * shift, 0.05 * idle - 0.07 * lunge + 0.06 * run * drive);
    head.rotation.set(-0.08 - 0.21 * run - 0.22 * lunge, -torso.rotation.y * 0.86, -torso.rotation.z * 0.7);
    tail.rotation.set(0.33 + run * (0.76 + 0.12 * Math.sin(2 * angle)) + 0.43 * lunge + 0.04 * breath,
      0, 0.4 * turn * (1 - run) - 0.21 * run * Math.sin(angle - 0.52));

    // Carry the dao outside the knee. The wrist trails the shoulder through each reversal.
    const swing = Math.sin(angle - 0.23);
    sword.position.set(lerp(x, -7.34 + 0.86 * swing, run), lerp(y, 3.74 + 1.62 * swing, run) + 0.17 * breath,
      lerp(z, 5.61 + 5.87 * swing, run) + 0.23 * shift).add(torso.position);
    sword.rotation.set(lerp(pitch, 1.94 - 0.14 * swing, run) - 0.018 * breath,
      lerp(yaw, -0.35 + 0.12 * swing, run), 0, "YXZ");
    sword.rotateY(-0.35);
    for (const { s, thigh, shin, boot, arm, forearm, hand } of limbs) {
      const foot = boot.position;
      const step = s < 0 ? Math.max(0, Math.min(1, lunge * 1.5)) : 0;
      foot.set(s * lerp(3.02, 3.74, slashWeight), 1.85 + 5 * step * (1 - step),
        -s * lerp(3.15, 4.52, slashWeight) + 6.2 * step);
      const toeOut = s > 0 ? lerp(0.39, 0.63, slashWeight) : -0.06;
      boot.rotation.set(0, toeOut, 0);
      if (run) {
        // Keep the toe planted through push-off. Lift the heel behind the hip
        // before the knee leads the foot forward for the next landing.
        const f = (phase + (s > 0 ? 0.5 : 0)) % 1;
        const roll = run * (smoothstep(f, 0.21, 0.47) - smoothstep(f, 0.52, 0.84));
        const lift = smoothstep(f, 0.35, 0.57) - smoothstep(f, 0.57, 1);
        const forward = 4.65 + cycle * (smoothstep(f, 0.43, 0.94) - f);
        const ankle = 1.85 * Math.cos(roll) + 4.22 * Math.sin(roll);
        const pivot = 4.22 * (1 - Math.cos(roll)) + 1.85 * Math.sin(roll);
        foot.set(lerp(foot.x, s * (1.62 + 0.51 * lift), run), ankle + 6.28 * lift * run,
          lerp(foot.z, forward, run) + pivot);
        boot.rotation.set(roll, lerp(toeOut, s * 0.04, run), 0);
      }
      const hip = vec(s * 1.88, 0, s * 0.76 * drive * run).add(torso.position);
      bend(thigh, shin, hip, foot, vec(s * lerp(0.42, 0.07, run), 0, 1), 10.45);
      const shoulder = vec(s * 4.69, 11.58, 0).applyQuaternion(torso.quaternion).add(torso.position);
      if (s < 0) {
        hand.position.copy(sword.position);
        hand.quaternion.copy(sword.quaternion);
      } else {
        hand.position.set(6.12 + 0.21 * shift, -0.95 + 0.18 * breath, 2.87)
          .lerp(vec(4.9 + lunge * 5.9, 9.8 - lunge * 5.8, 7.4 - 12.2 * lunge), slashWeight)
          .lerp(vec(5.88 + 1.57 * swing, 5.4 - 2.91 * swing + 1.7 * swing * swing, 6.34 - 6.79 * swing), run)
          .add(torso.position);
        hand.rotation.set(-0.21 - 0.61 * idle - 0.38 * swing * run, 0.91, 0.46);
      }
      bend(arm, forearm, shoulder, hand.position, vec(s * 0.52, -1, -0.88 - 0.55 * run), 7.28);
    }
  }
  update({});
  return { body: torso, limbs, weapon: sword, root, update };
}
