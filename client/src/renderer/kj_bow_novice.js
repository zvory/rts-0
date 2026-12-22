// Bow Novice candidate. +Z forward, dimensions in world pixels.
// Shares the Sword Disciple's cross-section and two-bone construction.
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
  const silk = paint(0xfff3d4, 0.62), ivory = paint(0xcbb99a);
  const team = paint(0xb82958, 0.56), lining = paint(0x761339), ink = paint(0x1d1c2d);
  const leather = paint(0x513028), sole = paint(0x24171b), brass = paint(0xe6b55f, 0.38, 0.45);
  const skin = paint(0xd7956c), hair = paint(0x211823, 0.58);
  const cedar = paint(0xb54729), string = paint(0xffdda2);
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
  function loft(parent, material, sections, n = 12, pleat = 0) {
    const vertices = [], faces = [];
    for (const [y, w, d, z = 0, x = 0] of sections) {
      const base = vertices.length / 3;
      for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * i / n;
        const r = (i % 2 ? 1 - pleat : 1) / 2;
        vertices.push(x + w * Math.sin(a) * r, y, z + d * Math.cos(a) * r);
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
  loft(torso, silk, [
    [-1, 8.5, 5.9], [1, 8.25, 5.85], [4, 6.42, 4.65], [7, 7.3, 5.2],
    [9.6, 9, 6.28, 0.25], [11.8, 9.65, 5.5], [13.24, 3.3, 3.5],
  ]);
  part(torso, ring, skin, 0, 14.4, 0, 2.64, 3.2, 2.94);
  part(torso, ring, ink, 0, 13.3, 0, 4.4, 1.56, 4.35);
  part(torso, ring, ivory, 0, 13.93, 0, 4.52, 0.48, 4.46);
  for (const s of [-1, 1]) {
    const lapel = group(torso, s * 1.3, 10.58, 2.99 + 0.22 * s);
    lapel.rotation.set(-0.16, s * 0.36, -s * 0.56, "YXZ");
    part(lapel, box, leather, 0, -0.4, 0, 1.42, 7.7, 0.68);
    part(lapel, box, brass, -s * 0.54, -0.4, 0.34, 0.24, 7.66, 0.12);
    part(lapel, box, ivory, -s * 0.97, 1.1, 0, 0.64, 4.76, 0.43);
  }
  // Pleated split skirt gathered into a wide silk obi.
  loft(torso, team, [[-2, 9.4, 7.4], [1, 8.7, 6.5], [3, 7.8, 6]], 24, 0.1);
  part(torso, ring, lining, 0, 3, 0, 8.26, 4.56, 6.42);
  part(torso, ring, ink, 0, 3, 0, 8.4, 3.91, 6.54);
  part(torso, ring, leather, 0, 3, 0, 8.55, 1.14, 6.64);
  part(torso, box, brass, 0, 3, 3.46, 1.48, 1.48, 0.44).rotation.z = Math.PI / 4;
  part(torso, box, ink, 0, 3, 3.7, 0.88, 0.88, 0.22).rotation.z = Math.PI / 4;
  const head = group(torso, 0, 14.2, 0.4);
  head.scale.set(0.94, 0.96, 0.97);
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
    loft(head, hair, [[-1.23, 0.12, 0.14, 1.18, s * 2.28],
      [3.5, 1.1, 2.1, 1.11, s * 1.82], [5, 1.4, 2.1, 1, s * 1.47]], 6);
  }
  loft(head, hair, [
    [0.5, 3.1, 2.4, -1.22], [2.4, 4.65, 4.3, -0.93], [4, 4.9, 5.95, -0.18],
    [5.1, 4.35, 5.5, -0.34], [5.95, 2.7, 3, -0.95], [6.25, 1.45, 2, -1.18],
  ]);
  // High archer's knot and two narrow silk streamers.
  const tail = group(head, 0, 5.52, -2.42);
  part(tail, ring, brass, 0, 0.25, -0.1, 1.83, 1.95, 1.93).rotation.x = -1.16;
  loft(tail, hair, [[-13.8, 0.23, 0.21, -1.68, -1.45], [-9, 1.9, 1.67, -3.58, -0.8],
    [-5, 2.5, 2.23, -3.65], [-1, 2.8, 2.58, -2.82], [1, 2.65, 3.42, -1.87],
    [1.68, 1.7, 1.32, -1.38]], 10);
  const ribbons = [-1, 1].map(s => {
    const knot = group(tail, 0, 0.96, -1.1);
    loft(knot, team, [[-11 + 2 * s, 0.76, 0.26, -4.4, s * 0.42],
      [-5, 1.81, 0.41, -3.5, s * 0.99], [-1, 1.56, 0.48, -1.86, s * 1.41],
      [0, 2.32, 1.9, 0, s * 0.33], [0.9, 1.68, 1.56, 0, s * 1.36],
      [1.45, 0.8, 0.82, 0, s * 1.99]], 8);
    return { knot, s };
  });
  const limbs = [-1, 1].map(s => {
    const thigh = group(root), shin = group(root), boot = group(root);
    const arm = group(root), forearm = group(root), hand = group(root);
    // Gather the pleated trousers at the knee to keep the feet separated in profile.
    loft(thigh, team, [[-0.13, 4.26, 5.39], [0.18, 4.91, 5.95],
      [0.68, 5.44, 6.19], [0.96, 5.12, 5.52], [1.1, 3.91, 4.28]], 24, 0.09);
    loft(thigh, lining, [[1.06, 4.6, 4.89], [1.16, 3.74, 4.02]], 16);
    loft(shin, leather, [[-0.06, 3.16, 3.5], [0.22, 3.3, 3.63], [0.45, 3.08, 3.4],
      [0.88, 2.17, 2.32], [1.07, 2.3, 2.49]]);
    part(shin, ring, sole, 0, 0.33, 0, 3.46, 0.17, 3.74);
    part(shin, ring, brass, 0, 0.39, 0, 3.49, 0.032, 3.77);
    part(shin, ring, ink, 0, 0.86, 0, 2.48, 0.14, 2.69);
    loft(boot, sole, [[-1.64, 2.48, 5.48, 1.3], [-1.31, 2.6, 5.56, 1.3]]);
    loft(boot, leather, [[-1.32, 2.58, 5.49, 1.29], [-0.68, 2.48, 5.37, 1.27],
      [-0.37, 2.47, 4.41, 0.91], [0.42, 2.3, 2.61]]);
    arm.scale.set(0.86, 1, 0.86);
    loft(arm, silk, [[-0.26, 1.78, 2.17], [-0.07, 3.74, 4.35],
      [0.28, 4.23, 4.45], [0.85, 4.72, 5.08], [1.08, 3.47, 3.53]], 16, 0.08);
    part(arm, ring, ivory, 0, 0.82, 0, 4.76, 0.094, 5.1);
    part(arm, ring, leather, 0, 0.9, 0, 4.5, 0.07, 4.75);
    loft(forearm, silk, [[-0.13, 3, 3.2], [0.05, 3.37, 3.59], [0.32, 2.93, 3.11]]);
    loft(forearm, leather, [[0.22, 3.2, 3.39], [0.6, 2.51, 2.65], [0.95, 1.9, 2.03]]);
    for (const [y, w] of [[0.26, 3.26], [0.83, 2.22]]) {
      part(forearm, ring, brass, 0, y, 0, w, 0.056, w + 0.13);
    }
    // Fingers curl around the grip in the bow's local frame.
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

  // The asymmetric yumi bends in its local YZ plane. Each limb retains its
  // length while the tips sweep back with the draw. The last section recurves.
  const bow = group(root);
  part(bow, ring, leather, 0, 0, 0, 1.05, 5, 1.05);
  const stave = [-1, 1].map(s => {
    part(bow, ring, brass, 0, s * 2.12, 0, 1.26, 0.81, 1.26);
    const sections = [0.04, 0.14, 0.26, 0.36, 0.45, -0.14].map((angle, i) => {
      const width = 1.22 - i * 0.1;
      const rod = part(bow, ring, i === 5 ? ink : cedar, 0, 0, 0, width, 1, width);
      return { angle, rod };
    });
    const cap = part(bow, ring, brass, 0, 0, 0, 0.87, 0.97, 0.87);
    const line = part(bow, ring, string, 0, 0, 0, 0.15, 1, 0.15);
    return { s, sections, cap, line };
  });
  const arrow = group(bow);
  part(arrow, ring, leather, 0, 0, 10.8, 0.33, 21.6, 0.33).rotation.x = Math.PI / 2;
  part(arrow, new THREE.ConeGeometry(0.66, 2.1, 5), brass, 0, 0, 22.2).rotation.x = Math.PI / 2;
  part(arrow, box, ivory, 0, 0, 2.49, 0.11, 1.03, 3.48);
  part(arrow, box, team, 0, 0, 2.49, 1.03, 0.11, 3.48);

  // Time, shoulder turn, grip XYZ above hips, bow pitch and yaw, draw.
  const rest = [-0.21, 7.95, 3.35, 7.45, 0.24, 0.08, 0];
  const shots = [
    [0, ...rest],
    [0.12, -0.6, 4.5, 5.1, 9, 0.39, 0.18, 0],
    [0.22, -0.89, 0.4, 8.4, 12.6, 0.31, 0.3, 0],
    [0.36, -1.22, -1.5, 14.8, 16, -0.08, 0.1, 0.59],
    [0.49, -1.43, -2.2, 14.7, 18.55, 0, 0, 1],
    [0.55, -1.43, -2.2, 14.7, 18.55, 0, 0, 1],
    [0.63, -1.51, -2.28, 14.9, 18.74, -0.04, -0.03, 0],
    [0.76, -0.84, 2.7, 9.4, 12.3, 0.32, 0.17, 0],
    [0.9, ...rest],
  ];
  const curve = new THREE.CubicInterpolant(
    shots.map(row => row[0]), shots.flatMap(row => row.slice(1)), 7, new Float32Array(7),
  );
  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  function update({ time = 0, distance = time * 60, moving = false, moveBlend = Number(moving),
    shotAge = Infinity, color }) {
    team.color.setHex(color ?? 0xb82958);
    lining.color.copy(team.color).multiplyScalar(0.36);
    const shooting = shotAge >= 0 && shotAge < 0.9;
    const t = shooting ? shotAge : 0;
    // The bow hand stays high while the free arm drives the quicker, uneven steps.
    const run = moveBlend * (1 - smooth(t, 0, 0.12) + smooth(t, 0.76, 0.9));
    const cycle = 29;
    const phase = distance / cycle + 0.33;
    const angle = 2 * Math.PI * phase;
    const stride = Math.sin(angle), weight = Math.cos(angle);
    const bounce = -Math.cos(angle * 2) * (0.93 + 0.21 * stride);
    const [turn, x, y, z, pitch, yaw, tension] = curve.evaluate(t);
    const breath = 0.16 * Math.sin(time * 3.35) * (1 - run);
    torso.position.set(-0.63 * weight * run, 21.69 + breath + run * (bounce - 0.87), 0);
    torso.rotation.set(0.055 + run * (0.08 - 0.024 * bounce),
      lerp(turn, -0.13 + 0.18 * stride, run), run * (0.035 * weight - 0.025));
    head.rotation.set(-0.055 - 0.07 * run, -torso.rotation.y * 0.94, -torso.rotation.z * 0.8);
    tail.rotation.set(0.14 + run * (0.56 + 0.14 * Math.sin(angle * 2)) + breath * 0.17,
      0, 0.12 * turn + 0.16 * run * weight);
    for (const { knot, s } of ribbons) {
      knot.rotation.set(run * (0.26 + 0.13 * Math.sin(2 * angle - s * 0.42)),
        0, s * 0.28 + 0.1 * run * stride + breath * 0.16);
    }

    bow.position.set(lerp(x, 8.65 - 0.42 * weight, run), lerp(y, 5.68 - 0.64 * stride, run),
      lerp(z, 8.12 - 2.84 * stride, run)).add(torso.position);
    bow.rotation.set(lerp(pitch, 0.38 - 0.085 * stride, run), yaw,
      -0.15 * (1 - smooth(t, 0, 0.22) + smooth(t, 0.64, 0.9)) - 0.04 * run * weight, "YXZ");
    // The string snaps back ahead of the right hand on release.
    const pull = t < 0.22 ? 0 : t < 0.49 ? Math.min(1, tension) : 1;
    const draw = pull * (1 - smooth(t, 0.55, 0.593));
    const nock = vec(0, 1.33, -4.94 - 13.23 * draw);
    arrow.visible = t >= 0.22 && t < 0.593;
    arrow.position.copy(nock);
    arrow.position.x -= 0.61;
    for (const { s, sections, cap, line } of stave) {
      const tip = vec(0, s * 2.26, 0);
      const length = s > 0 ? 4.93 : 2.85;
      for (const { angle, rod } of sections) {
        const a = angle * (s > 0 ? 0.93 : 1.63) + draw * (0.105 + 0.57 * angle);
        const delta = vec(0, s * Math.cos(a), -Math.sin(a));
        rod.position.copy(tip).addScaledVector(delta, length / 2);
        rod.scale.y = length + 0.14;
        rod.rotation.x = -s * a;
        tip.addScaledVector(delta, length);
      }
      cap.position.copy(tip);
      line.position.lerpVectors(tip, nock, 0.5);
      line.scale.y = tip.distanceTo(nock);
      line.quaternion.setFromUnitVectors(down, tip.sub(nock).normalize());
    }

    const aim = smooth(t, 0.07, 0.22) * (1 - smooth(t, 0.64, 0.9));
    const follow = smooth(t, 0.55, 0.64);
    const anchor = vec(-0.61, 1.33, -4.94 - 13.23 * pull)
      .applyQuaternion(bow.quaternion).add(bow.position);
    anchor.lerp(vec(-3.84, 15.42, -3.56).add(torso.position), follow);
    for (const { s, thigh, shin, boot, arm, forearm, hand } of limbs) {
      const foot = boot.position;
      // The stronger push has less time on the ground. Each planted boot
      // moves back by exactly the distance travelled until it leaves the ground.
      const contact = s > 0 ? 0.37 : 0.31;
      const step = (phase + contact / 2 + (s > 0 ? 0.5 : 0)) % 1;
      const u = Math.max(0, (step - contact) / (1 - contact));
      const lift = Math.sin(Math.PI * u), swing = Math.cos(Math.PI * u);
      const forward = cycle * (contact / 2 - step + u * u * (3 - 2 * u));
      foot.set(s * lerp(3.17, 1.56 + 0.54 * lift, run),
        1.64 + run * lift * (5.46 - 0.64 * s + 2.53 * swing), lerp(s * 4.66, forward, run));
      boot.rotation.set(run * lift * (0.52 + 0.92 * swing), lerp(s > 0 ? -0.12 : -0.88, s * 0.06, run), 0);
      const hip = vec(s * 1.91, 0, 0).applyQuaternion(torso.quaternion).add(torso.position);
      bend(thigh, shin, hip, foot, vec(s * lerp(0.57, 0.09, run), 0, 1), 10.44);
      const shoulder = vec(s * 4.55, 11.58, 0).applyQuaternion(torso.quaternion).add(torso.position);
      const pole = vec(s * 0.52, -1, -0.88);
      if (s > 0) {
        hand.position.copy(bow.position);
        hand.quaternion.copy(bow.quaternion);
      } else {
        hand.position.set(lerp(-5.9, -6.08 + 1.48 * stride, run),
          lerp(2.91, 6.23 + 3.62 * stride, run), lerp(4.28, 5.45 + 6.58 * stride, run))
          .add(torso.position).lerp(anchor, aim);
        hand.rotation.set(-0.16 + 0.43 * run * stride, -0.74 + 0.62 * aim, 0.26 * aim);
        pole.lerp(vec(-1, 0.54, -1.35), aim);
      }
      bend(arm, forearm, shoulder, hand.position, pole, 7.32);
    }
  }
  update({});
  return { root, update, muzzle: bow };
}
