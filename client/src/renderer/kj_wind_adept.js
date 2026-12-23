// Wind Adept candidate, based on the Sword Disciple rig. +Z forward. Dimensions in world pixels.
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
  const silk = paint(0x357abe, 0.6), lining = paint(0x20446c);
  const jade = paint(0x008b62), pine = paint(0x054a45), ink = paint(0x122f30);
  const leather = paint(0x23413e), sole = paint(0x141e22), silver = paint(0xd3edee, 0.32, 0.5);
  const skin = paint(0xbe7e58), hair = paint(0x151323, 0.55), teal = paint(0x22b89a);
  const steel = paint(0x71999e, 0.35, 0.32), edge = paint(0xe6f8ff, 0.25, 0.16);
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
  torso.scale.set(0.77, 1.1, 0.8);
  // Shoulder joints and scarf follow the same scaled frame as the tunic.
  const onTorso = (x, y, z) => vec(x, y, z).multiply(torso.scale)
    .applyQuaternion(torso.quaternion).add(torso.position);
  loft(torso, jade, [
    [-1.6, 9, 6], [1, 8.3, 5.8], [4, 7.4, 5], [7.8, 9, 6.1],
    [10.5, 10.6, 6.8, 0.2], [12.3, 11, 5.6], [13.6, 4, 4],
  ]);
  // Overlapping lapels, raised collar, waist cincher and silver clasp.
  part(torso, ring, teal, 0, 13.6, 0, 4.8, 1.7, 4.4);
  part(torso, ring, ink, 0, 13.2, 0, 5.7, 1.7, 5.2);
  for (const s of [-1, 1]) {
    const fold = group(torso, s * 1.2, 10.6, 3.08 + 0.21 * s);
    fold.rotation.set(-0.12, s * 0.27, -s * 0.56, "YXZ");
    part(fold, box, pine, 0, -0.6, 0, 1.8, 8.1, 0.55);
    part(fold, box, silver, -s * 0.62, -0.55, 0.3, 0.32, 8.1, 0.14);
    part(fold, box, teal, -s * 1, 1.1, 0, 0.6, 5, 0.4);
  }
  part(torso, ring, pine, 0, 3, 0, 8.8, 3.6, 6.4);
  part(torso, ring, leather, 0, 3, 0, 9, 2, 6.7);
  for (const y of [2.2, 3.8]) part(torso, ring, silver, 0, y, 0, 9.15, 0.24, 6.9);
  part(torso, box, silver, 0, 3, 3.5, 1.7, 1.7, 0.38).rotation.z = Math.PI / 4;
  part(torso, box, ink, 0, 3, 3.72, 1, 1, 0.3).rotation.z = Math.PI / 4;
  part(torso, ring, skin, 0, 14.5, 0, 3, 3, 3.2);

  const head = group(root);
  loft(head, skin, [
    [0, 1.45, 1.4, 1.6], [0.65, 3.5, 3.9, 0.55], [2.4, 4.4, 4.9, 0.22],
    [3.5, 4.35, 5, 0.15], [5.1, 3.9, 4.4], [5.6, 2.4, 3],
  ]);
  loft(head, skin, [[1.58, 0.84, 1, 2.6], [2, 0.7, 1.1, 2.7], [3, 0.24, 0.5, 2.52]], 6);
  part(head, box, hair, 0, 1.02, 2.52, 1.28, 0.14, 0.19);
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
  part(head, ring, silver, 0, 6.2, -1.2, 2.25, 0.95, 2.35);
  loft(head, hair, [[6.5, 1.9, 2.1, -1.2], [7.4, 2.75, 3.5, -1.55], [8.4, 2.2, 2.8, -1.65],
    [8.9, 1.2, 1.9, -2]], 9);
  part(head, ring, silver, 0, 7.1, -1.1, 0.29, 4.6, 0.29).rotation.z = 1.37;
  // Team-colored neck wrap and a single scalloped, windblown silk train.
  loft(torso, lining, [[10.8, 8, 8.1], [12, 11.8, 8.6], [14.5, 6.1, 6.1]]);
  loft(torso, silk, [[11.4, 8.5, 8.7], [12.4, 11.9, 9], [13.8, 8, 7.9],
    [14.8, 5.6, 6.5]]).rotation.z = 0.11;
  loft(torso, silk, [[12.8, 8.8, 8.7], [14.3, 7, 7.65], [15.3, 5.8, 6.4]])
    .rotation.z = -0.13;
  // Static, overlapping sections let the model atlas instance the fabric.
  const scarf = Array.from({ length: 16 }, (_, i) => {
    const panel = group(root);
    const width = t => 4.7 - 4.5 * t ** 3;
    const fabric = loft(panel, silk, [
      [-0.42, width(i / 16), 0.32],
      [0.86, width((i + 0.5) / 16), 0.46],
      [2.21, width((i + 1) / 16), 0.26],
    ], 8);
    fabric.rotation.x = -Math.PI / 2;
    return panel;
  });
  function stream(time, run, turn, lunge) {
    const center = onTorso(-1.1, 13.4, -3.4);
    for (let i = 0; i < scarf.length; ++i) {
      const panel = scarf[i];
      const t = i / scarf.length;
      // Increase tension in motion without changing the wave clock during transitions.
      const phase = time * 4.6 - t * 8;
      const yaw = 0.36 + turn * (1 - t) + (0.19 + 0.21 * t) * Math.sin(phase);
      const pitch = -0.16 - 0.72 * t + 0.27 * Math.cos(phase)
        + (0.26 + 0.69 * t) * run + 0.48 * lunge * t;
      panel.position.copy(center);
      panel.rotation.set(pitch, yaw, 0.54 * Math.cos(phase + 1), "YXZ");
      center.add(vec(0, 0, -1.8).applyQuaternion(panel.quaternion));
    }
  }

  const sword = group(root);
  // Long katana with a bright edge, shallow curve and a wrapped two-hand grip.
  function blade(material, shape, depth) {
    const outline = new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(outline,
      { depth, bevelSize: 0.07, bevelThickness: 0.06, bevelSegments: 1 });
    part(sword, geo, material, 0, 0, -depth / 2);
  }
  const spine = [[-0.64, 4.78], [-0.74, 14], [-1.12, 21], [-1.82, 27], [-2.68, 31]];
  blade(edge, [...spine, [-1, 28.6], [0.06, 21], [0.61, 14], [0.74, 4.78]], 0.22);
  blade(steel, [...spine, [-1.64, 28.6], [-0.45, 21], [0.04, 14], [0.1, 4.78]], 0.37);
  part(sword, ring, ink, 0, 0.33, 0, 0.96, 9.46, 0.96);
  part(sword, ring, ink, 0, 4.72, 0, 3.66, 0.46, 3.26);
  part(sword, ring, silver, 0, 4.9, 0, 3.7, 0.18, 3.3);
  part(sword, ring, silver, 0, 5.44, 0, 1.7, 1, 0.91);
  part(sword, ring, silver, 0, -4.37, 0, 1.41, 0.61, 1.3);
  for (let i = -2; i <= 2; i++) {
    part(sword, ring, silver, 0, i * 0.39, 0, 1, 0.1, 1).rotation.z = 0.32;
  }

  const limbs = [-1, 1].map(s => {
    const thigh = group(root), shin = group(root), boot = group(root);
    const arm = group(root), forearm = group(root), hand = group(sword, 0, s * 2.27);
    for (const bone of [thigh, shin, arm, forearm]) bone.scale.set(0.76, 1, 0.78);
    boot.scale.set(0.83, 1, 0.95);
    // +Y runs from the proximal joint to the distal joint in bone space.
    loft(thigh, ink, [[-0.1, 4, 4.2], [0.3, 4.6, 5.2], [0.78, 4, 4.4], [1.08, 3.25, 3.46]]);
    loft(thigh, jade, [[-0.12, 4.1, 4.8], [0.34, 5, 5.8], [0.65, 5.3, 6.04]]);
    part(thigh, ring, pine, 0, 0.66, 0, 5.4, 0.09, 6.17);
    part(thigh, ring, silver, 0, 0.6, 0, 5.4, 0.032, 6.12);
    loft(shin, leather, [[-0.1, 3.1, 3.3], [0.16, 3.62, 3.72], [0.42, 3.5, 3.71],
      [0.85, 2.5, 2.6], [1.06, 2.52, 2.75]]);
    part(shin, ring, sole, 0, 0.2, 0, 3.76, 0.16, 3.92);
    part(shin, ring, silver, 0, 0.17, 0, 3.81, 0.033, 3.99);
    part(shin, ring, sole, 0, 0.82, 0, 2.82, 0.12, 3.07);
    loft(boot, sole, [[-1.85, 2.78, 5.82, 1.42], [-1.37, 2.95, 5.95, 1.42]]);
    loft(boot, leather, [[-1.45, 2.89, 5.88, 1.41], [-0.74, 2.85, 5.72, 1.4],
      [-0.38, 2.7, 4.32, 0.81], [0.55, 2.48, 2.76]]);
    loft(arm, jade, [[-0.21, 2.14, 2.31], [-0.07, 4.18, 4.52],
      [0.31, 4.43, 4.65], [0.85, 3.78, 4.03], [1.09, 3, 3.3]]);
    loft(arm, jade, [[-0.27, 1.9, 2.2], [-0.13, 4.55, 4.84], [0.26, 5.06, 5.4]]);
    part(arm, ring, teal, 0, 0.26, 0, 5.11, 0.09, 5.44);
    loft(forearm, teal, [[-0.1, 3, 3.2], [0.05, 3.95, 4.08], [0.32, 3.29, 3.43]]);
    loft(forearm, pine, [[0.27, 3.48, 3.6], [0.6, 2.85, 3], [0.92, 2.17, 2.33]]);
    for (const [y, w] of [[0.3, 3.56], [0.8, 2.58]]) {
      part(forearm, ring, silver, 0, y, 0, w, 0.065, w + 0.1);
    }
    for (let i = 0; i < 4; ++i) {
      const w = 3.38 - 0.23 * i;
      part(forearm, ring, teal, 0, 0.39 + i * 0.11, 0, w, 0.082, w + 0.16).rotation.z = 0.042;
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
  const guard = [-0.47, 0, 1.8, 4.65, 11.5, 1.93, 1.27];
  const slash = [
    [0, ...guard],
    [0.1, 0.34, 0.06, 5.45, 10.6, 7.6, 1.26, 1.48],
    [0.17, 0.47, 0.24, 6.65, 13.2, 7.8, 0.92, 1.68],
    [0.25, -0.46, 1, 0, 8.5, 15.7, 1.65, 0],
    [0.33, -1, 0.91, -6.6, 5, 7.9, 2.03, -1.02],
    [0.43, -0.94, 0.78, -6.5, 4.7, 7.6, 2.05, -1.03],
    [0.6, -0.45, 0.19, -1.9, 4.9, 11, 1.9, -0.17],
    [0.75, ...guard],
    [0.8, ...guard],
  ];
  const curve = new THREE.CubicInterpolant(
    slash.map(row => row[0]), slash.flatMap(row => row.slice(1)), 7, new Float32Array(7),
  );

  function update({
    time = 0, distance = time * 81, moving = false, moveBlend = Number(moving), shotAge = Infinity, color,
  }) {
    silk.color.setHex(color ?? 0x357abe);
    lining.color.copy(silk.color).multiplyScalar(0.34);
    const attacking = shotAge >= 0 && shotAge < 0.8;
    const run = attacking ? 0 : moveBlend;
    const blend = (rest, stride) => rest + run * (stride - rest);
    const [turn, lunge, x, y, z, pitch, yaw] = curve.evaluate(attacking ? shotAge : 0.8);
    const cycle = 55, contact = 0.23;
    const phase = distance / cycle;
    const angle = 2 * Math.PI * (phase - contact / 2);
    const rise = Math.sin(angle) ** 2;
    const twist = -Math.sin(angle - 0.17);
    const breath = Math.sin(time * 2.85);
    const shift = (1 - lunge) * Math.sin(time * 1.8);
    // Rise between strides while travelling straight through the hips.
    torso.position.set(blend(0.45 + 0.36 * shift + 0.73 * lunge, 0.23 * Math.cos(angle)),
      blend(20.55 + 0.16 * breath - 2.35 * lunge, 20.7 + 1.95 * rise),
      blend(0.7 + 0.55 * shift + 3.7 * lunge, -0.65));
    torso.rotation.set(blend(0.33 - 0.02 * breath + 0.07 * lunge, 0.52 - 0.036 * rise),
      blend(turn + 0.042 * shift, -0.26 - 0.105 * twist), blend(0.05 + 0.07 * lunge, 0.012 * twist), "YXZ");
    head.position.copy(onTorso(0, 14.2, 0.4));
    head.rotation.set(0.09 + 0.035 * run - 0.013 * breath, torso.rotation.y * 0.12, torso.rotation.z * 0.21);
    stream(time, run, torso.rotation.y, lunge);
    sword.position.set(blend(x + 0.25 * shift, 2.1 - 0.63 * Math.cos(angle)),
      blend(y + 0.19 * breath, 5.35 + 0.62 * twist), blend(z, 12.65 - 0.68 * twist));
    sword.rotation.set(blend(pitch - 0.016 * breath, 1.97 + 0.045 * twist),
      blend(yaw + 0.026 * shift, 1.92 + 0.11 * twist), 0, "YXZ");
    sword.rotateY(-2.55);
    sword.position.add(torso.position);
    for (const { s, thigh, shin, boot, arm, forearm, hand } of limbs) {
      const step = s > 0 ? Math.max(0, Math.min(1, lunge * 1.5)) : 0;
      // Skim just above the ground at travel speed. A short support phase
      // leaves both boots airborne, with a high heel recovery and a soft reach.
      const t = (phase + (s > 0 ? 0 : 0.5)) % 1;
      const swing = Math.max(0, (t - contact) / (1 - contact));
      const forward = cycle * (contact / 2 - t + swing * swing * (3 - 2 * swing));
      const lift = Math.sin(Math.PI * swing) ** 2;
      const heel = Math.cos(Math.PI * swing);
      const foot = boot.position;
      foot.set(s * blend(3.45, 1.5),
        1.85 + blend(5 * step * (1 - step), 1.2 + rise + lift * (8.2 + 4.6 * heel)),
        blend(s * 7.05 + 4.1 * step, forward - 0.65));
      boot.rotation.set(run * lift * (0.36 + 1.02 * heel), blend(s < 0 ? -0.55 : 0.09, 0), 0);
      const hip = vec(s * 1.62, 0, 0).add(torso.position);
      bend(thigh, shin, hip, foot, vec(s * blend(0.4, 0.065), 0, 1), 11.1);
      const shoulder = onTorso(s * 5.1, 11.58, 0);
      const grip = hand.position.clone().applyQuaternion(sword.quaternion).add(sword.position);
      bend(arm, forearm, shoulder, grip, vec(s * 0.76, -1, 0.15).applyQuaternion(torso.quaternion), 7.65);
    }
  }
  update({});
  return { body: torso, limbs, weapon: sword, root, update };
}
