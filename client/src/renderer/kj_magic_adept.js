// Magic Adept. Local +Z faces the target. One rig is reused for every atlas slot.
export function build(T, kind) {
  const root = new T.Group();
  root.name = kind;
  const v = (...args) => new T.Vector3(...args);
  const down = v(0, -1, 0);
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  };
  const paint = (color) => new T.MeshStandardMaterial({ color, flatShading: true, side: T.DoubleSide });
  const team = paint(0x357abe), shade = paint(0x235479);
  const robe = paint(0x562396), ink = paint(0x210e42);
  const jade = paint(0x38ffe2);
  jade.emissive.setHex(0x148678);
  const hair = paint(0x16131c), skin = paint(0xd79b74), gold = paint(0xe5b46c);
  const sphere = new T.SphereGeometry(0.5, 8, 6);
  const cube = new T.BoxGeometry();
  function part(parent, geo, mat, x, y, z, w, h, d) {
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  // Each row describes a horizontal section [height, half-width, half-depth,
  // forward offset, lateral offset, front drop]. Offset the rings to drape cloth.
  function profile(parent, mat, rows, pleat = 0) {
    const points = [], faces = [];
    const count = pleat ? 16 : 8;
    rows.forEach(([y, w, d, z = 0, x = 0, drop = 0], row) => {
      for (let i = 0; i < count; i++) {
        const a = (2 * Math.PI * i) / count;
        const r = 1 + (i % 2) * pleat;
        points.push(x + w * r * Math.sin(a), y - drop * Math.cos(a), z + d * r * Math.cos(a));
        const index = row * count + i;
        const next = row * count + ((i + 1) % count);
        if (row) faces.push(index - count, next - count, index, index, next - count, next);
        if (i > 0 && i < count - 1) {
          if (!row) faces.push(0, next, index);
          if (row === rows.length - 1) faces.push(row * count, index, next);
        }
      }
    });
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geo.setIndex(faces);
    geo.computeVertexNormals();
    return part(parent, geo, mat, 0, 0, 0, 1, 1, 1);
  }

  const torso = group(root);
  profile(torso, robe, [
    [-1, 4.6, 3], [4, 3.4, 2.4], [10, 4.7, 3.1, 0.25],
    [12.9, 5.2, 2.6], [14.4, 2.2, 1.8],
  ]);
  profile(torso, ink, [[2.5, 4.1, 2.9], [5, 3.9, 2.8]]);
  profile(torso, gold, [[3.5, 4.14, 2.94], [3.8, 4.13, 2.93]]);
  part(torso, cube, gold, 0, 3.8, 3, 1.5, 1.5, 0.45).rotation.z = Math.PI / 4;
  part(torso, cube, jade, 0, 3.8, 3.26, 1, 1, 0.35).rotation.z = Math.PI / 4;

  // Folded hood rises behind the head and dips under the chin.
  profile(torso, robe, [[11, 3.9, 3.1, -0.7, 0, 1.5], [15, 4.6, 4.1, -1.2, 0, 3]]);
  profile(torso, jade, [
    [14.6, 4.66, 4.2, -1.2, 0, 3], [15.65, 4.5, 4.2, -1.2, 0, 3.1],
    [15.7, 3.9, 3.6, -1.2, 0, 3.1],
  ]);
  profile(torso, ink, [[15.6, 3.97, 3.68, -1.2, 0, 3.1], [15.75, 3.91, 3.61, -1.2, 0, 3.1]]);
  profile(torso, skin, [[13.3, 1.47, 1.4], [17.2, 1.2, 1.2, 0.55]]);
  const head = group(torso, 0, 15.7, 0.67);
  profile(head, skin, [
    [0, 0.84, 0.83, 1.19], [0.9, 1.72, 1.86, 0.51], [2.5, 2.08, 2.16, 0.21],
    [4.5, 2.05, 2.06], [5.4, 1.4, 1.56],
  ]);
  profile(head, skin, [[1.53, 0.42, 0.44, 2.27], [2.96, 0.23, 0.21, 2.23]], 0);
  profile(head, hair, [
    [2.15, 2.34, 2.55, -0.45, 0, -1.7], [4.5, 2.36, 2.64, -0.3, 0, -0.32],
    [5.6, 1.55, 1.9, -0.6], [6, 0.7, 0.85, -1],
  ], 0.045);
  profile(head, gold, [[5.64, 1.23, 1.2, -1.1], [6.2, 1.32, 1.27, -1.1]]);
  part(head, sphere, hair, 0, 6.61, -1.2, 2.8, 2.2, 2.7);
  part(head, cube, gold, 0, 6.2, -1.05, 6.5, 0.24, 0.26).rotation.z = 0.11;
  part(head, cube, jade, 3, 6.54, -1.05, 0.85, 0.85, 0.7).rotation.z = 0.78;

  // A continuous pleated skirt hangs from the belt and covers both feet.
  // Rotate the whole skirt about the waist as the caster rises into flight.
  const skirt = group(torso, 0, 2.6);
  profile(skirt, robe, [
    [-22.8, 6.3, 5.75, -1.1, 0, -0.65], [-18, 5.6, 4.95, -0.7],
    [-9, 4.55, 3.6, -0.24], [0, 3.92, 2.75],
  ], 0.105);
  profile(skirt, jade, [
    [-22.1, 6.22, 5.67, -1, 0, -0.52], [-21.2, 6.1, 5.55, -0.93, 0, -0.41],
  ], 0.105);
  profile(skirt, gold, [
    [-20.6, 6, 5.42, -0.9, 0, -0.35], [-20.3, 5.96, 5.37, -0.86, 0, -0.31],
  ], 0.105);

  // One folded mantle. The two halves share a straight hinge at the waist,
  // so the hem can lag the shoulders without gaps or per-frame mesh edits.
  const mantle = group(torso, 0, 13.6, -2.65);
  const hem = group(mantle, 0, -12, -1.1);
  function drape(parent, rows) {
    const panels = new Map();
    const columns = [0, 0.19, 0.37, 0.43, 0.49, 0.66, 0.8, 0.91, 1];
    // [drop, half-width, billow, fold depth, swept hem]
    function point([drop, width, z, fold, sweep], u) {
      const a = Math.abs(u);
      const ridge = Math.cos(a * Math.PI * 3) - 0.8 * a * a;
      const cut = Math.abs(a - 0.66) * 1.4;
      return [u * width, -drop + sweep * cut, z - fold * ridge];
    }
    for (const side of [-1, 1]) {
      for (let i = 1; i < rows.length; i++) {
        for (let j = 1; j < columns.length; j++) {
          const u = columns[j - 1] * side, w = columns[j] * side;
          const a = point(rows[i - 1], u), b = point(rows[i - 1], w);
          const c = point(rows[i], u), d = point(rows[i], w);
          const border = parent === hem && i === rows.length - 2;
          const mat = border || j === 4 ? jade : j < 4 ? robe : j < 8 ? team : shade;
          if (!panels.has(mat)) panels.set(mat, []);
          panels.get(mat).push(...a, ...b, ...c, ...b, ...d, ...c);
        }
      }
    }
    for (const [mat, points] of panels) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
      geo.computeVertexNormals();
      parent.add(new T.Mesh(geo, mat));
    }
  }
  drape(mantle, [
    [0, 5.65, 0, 0.3, 0], [3, 6.6, -1.7, 0.82, 0],
    [7, 6.9, -2.4, 1.2, 0], [10, 6.83, -1.7, 0.7, 0],
    [12, 6.8, -1.1, 0, 0],
  ]);
  drape(hem, [
    [0, 6.8, 0, 0, 0], [5, 6.96, 0.12, 0.85, 0],
    [11, 7.12, -0.68, 1.2, 1.2], [15, 7.24, -1.45, 1.25, 3.1],
    [18.6, 7.4, -2.85, 1.1, 4.3], [19.4, 7.44, -3.06, 1.06, 4.43],
    [21, 7.55, -3.75, 1, 5.45],
  ]);

  const pearl = part(torso, sphere, new T.MeshBasicMaterial({ color: 0xb3fff5 }), 0, 0, 0, 1, 1, 1);
  const limbs = [-1, 1].map((s) => {
    part(head, sphere, skin, s * 2, 1.94, 0.18, 0.74, 1.23, 0.72);
    part(head, cube, hair, s * 0.91, 2.65, 2.09, 1.25, 0.18, 0.26).rotation.set(0, s * 0.45, s * 0.18);
    part(head, cube, ink, s * 0.88, 2.31, 2.15, 0.82, 0.14, 0.24).rotation.y = s * 0.43;
    part(head, sphere, hair, s * 1.97, 2.38, 1.04, 0.57, 4.67, 0.9).rotation.x = -0.17;
    const lapel = group(torso, s * 0.91, 9.26, 2.78 + s * 0.23);
    lapel.rotation.z = -s * 0.45;
    part(lapel, cube, ink, 0, 0, 0, 2.05, 9.7, 0.81);
    part(lapel, cube, jade, -s * 0.76, 0, 0.44, 0.6, 9.6, 0.16);

    profile(torso, team, [
      [11.56, 4.14, 3.65, -0.32, s * 3.61, 0.25],
      [13.45, 3.58, 3.32, -0.28, s * 3.28],
      [14.5, 2.13, 2.87, -0.76, s * 2.28],
    ]);
    profile(torso, gold, [
      [11.46, 4.17, 3.68, -0.32, s * 3.61, 0.25],
      [11.77, 4.17, 3.68, -0.32, s * 3.61, 0.25],
    ]);

    const arm = group(torso), forearm = group(torso), hand = group(torso);
    profile(arm, robe, [[-7.9, 2.16, 2.32], [-5.6, 2.43, 2.48], [0.73, 2.27, 2.43]], 0.065);
    profile(forearm, robe, [[-4.2, 2.76, 2.76], [-1.1, 2.37, 2.35], [1, 2.02, 2.06]], 0.08);
    profile(forearm, team, [[-5, 2.95, 2.95], [-3.26, 2.88, 2.88]], 0.05);
    profile(forearm, jade, [[-5.17, 2.96, 2.96], [-4.86, 2.97, 2.97]], 0.05);
    profile(forearm, ink, [[-5.28, 2.79, 2.79], [-5.11, 2.8, 2.8]]);
    profile(forearm, skin, [[-6.55, 0.84, 0.78], [-4.97, 1, 1]]);
    part(hand, sphere, skin, 0, 0, 0.9, 1.03, 2.14, 2.54);
    part(hand, sphere, skin, -s * 0.43, 0.91, 1.25, 0.67, 0.67, 2.06).rotation.set(-0.48, -s * 0.4, 0);
    for (let i = 0; i < 4; i++) {
      const h = 1.5 - i;
      part(hand, sphere, skin, -s * 0.12, h * 0.54, 2.37 - Math.abs(h - 0.28) * 0.23,
        0.5, 0.5, 2.15 - 0.36 * Math.abs(h - 0.28)).rotation.set(-0.13 * h, -s * 0.21, 0);
    }
    return { s, arm, forearm, hand };
  });

  // Fixed-length two-bone solve. Local -Y follows the limb, keeping the
  // shoulder's resting orientation away from the antipodal quaternion flip.
  function bend(upper, lower, from, to, pole, a, b) {
    const axis = to.clone().sub(from);
    const distance = axis.length();
    axis.normalize();
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const joint = lower.position;
    joint.copy(pole).addScaledVector(axis, -pole.dot(axis)).normalize()
      .multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along)))
      .addScaledVector(axis, along).add(from);
    upper.position.copy(from);
    upper.quaternion.setFromUnitVectors(down, axis.subVectors(joint, from).normalize());
    lower.quaternion.setFromUnitVectors(down, axis.subVectors(to, joint).normalize());
  }

  function update({ time = 0, moving = false, moveBlend = Number(moving), color = 0x357abe, shotAge = Infinity }) {
    team.color.setHex(color);
    shade.color.copy(team.color).multiplyScalar(0.39);
    const glide = T.MathUtils.smoothstep(moveBlend, 0, 1);
    const ease = (start, end) => T.MathUtils.smoothstep(shotAge, start, end);
    const gather = ease(0, 0.27) - ease(0.27, 0.47);
    const release = ease(0.27, 0.47) - ease(0.55, 0.9);
    const trail = ease(0.34, 0.56) - ease(0.59, 0.9);
    // Float as one, settling into the cast to keep the low hem off the ground.
    const phase = time * 1.85;
    const rise = (0.64 + 0.35 * glide) * Math.sin(phase) * (1 - gather - release);
    torso.position.set(0, 21.9 + 4.3 * glide + rise - 0.53 * gather - 0.86 * release,
      0.89 * release - 0.54 * gather);
    torso.rotation.set(-0.075 * gather + 0.1 * release, -0.23 * gather + 0.25 * release, 0, "YXZ");
    head.rotation.set(-torso.rotation.x * 0.79, -torso.rotation.y * 0.85, 0);

    const charge = ease(0.04, 0.26) - ease(0.36, 0.46);
    pearl.visible = charge > 0;
    pearl.scale.setScalar(2.95 * charge);
    pearl.position.set(-1.2 * release, 11.6 + 2.4 * gather + 1.8 * release, 9.8 + 7.8 * release);

    skirt.rotation.x = 0.32 * glide - torso.rotation.x;
    mantle.rotation.set(0.25 + 0.47 * glide + 0.15 * release,
      -0.55 * torso.rotation.y, 0.024 * Math.sin(phase - 0.55), "YXZ");
    hem.rotation.x = 0.06 + 0.24 * glide + 0.2 * trail + 0.068 * Math.sin(phase - 1.15);
    for (const { s, arm, forearm, hand } of limbs) {
      // From the prayer pose both palms open around the charge. Reach through
      // it with the lead hand, folding the other back to the sternum.
      const lead = s < 0;
      hand.position.set(
        s * (2.05 + 2.16 * gather - (lead ? 1.3 : 0.08) * release),
        9.25 + 2.48 * gather + (lead ? 3.95 : 0.3) * release,
        7.12 + 0.91 * gather + (lead ? 5.32 : -1.21) * release,
      );
      hand.rotation.set(
        -1.04 + 0.39 * gather + (lead ? 0.44 : -0.05) * release,
        -s * (0.38 - 0.05 * gather - (lead ? 0.22 : -0.46) * release),
        -s * (0.46 + 0.39 * gather - 0.32 * release), "YXZ",
      );
      bend(arm, forearm, v(s * 4.67, 12.89, 0), hand.position,
        v(s * 0.65, -1, -0.64), 7.04, 6.45);
    }
  }
  update({});
  return { body: torso, limbs, weapon: null, head, mantle, skirt, root, update };
}
