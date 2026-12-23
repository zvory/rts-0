import { carriageReset, progress, bounce, breakCarriage } from "./kj_carriage_wreck.js";
import { MORTAR_PITCH, MORTAR_PIVOT, MORTAR_REST, MORTAR_LENGTH } from "./mortar_geometry.js";

// Match the game's 520 ms mortar cycle. Hold the kick through the flash.
function mortarKick(age) {
  if (!(age >= 0 && age < 0.52)) return 0;
  const t = Math.max(0, (age - 0.09) / 0.43);
  return 1 - t * t * (3 - 2 * t);
}

// Carriages use a right-handed +Z bore axis. Dimensions in world pixels.
export function build(T, kind, mergeGeometries) {
  if (kind !== "mortar_team") throw new Error("Expected mortar_team");
  const R = 3.86,
    track = 6.92,
    height = MORTAR_PIVOT;
  const length = MORTAR_LENGTH,
    caliber = 2.22,
    trailLength = 14;
  const steel = 0x49515a,
    edge = 0x89919b,
    black = 0x161922;
  const oil = 0x2c323c,
    rubber = 0x23242a,
    brass = 0xc69b56;
  const team = Symbol("team");
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.15 });
  const paint = new T.MeshStandardMaterial({ roughness: 0.6, metalness: 0.14 });
  const root = new T.Group();
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  };

  // Batch each moving assembly into one fixed-color mesh and one paint mesh.
  const batches = new Map();
  function add(parent, geometry, color, x, y, z, rx = 0, ry = 0, rz = 0) {
    if (!batches.has(parent)) batches.set(parent, [[], []]);
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    if (color !== team) {
      const rgb = new T.Color(color),
        n = geometry.attributes.position.count;
      const colors = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) rgb.toArray(colors, i * 3);
      geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    }
    batches.get(parent)[Number(color === team)].push(geometry);
  }
  const box = (p, c, x, y, z, w, h, d, ...a) => add(p, new T.BoxGeometry(w, h, d), c, x, y, z, ...a);
  const cyl = (p, c, x, y, z, r, h, axis = "y", r2 = r, n = 16) =>
    add(
      p,
      new T.CylinderGeometry(r2, r, h, n),
      c,
      x,
      y,
      z,
      axis === "z" ? Math.PI / 2 : 0,
      0,
      axis === "x" ? -Math.PI / 2 : 0,
    );
  const ring = (p, c, x, y, z, r, t, axis = "x") =>
    add(
      p,
      new T.TorusGeometry(r, t, 6, 24),
      c,
      x,
      y,
      z,
      axis === "y" ? Math.PI / 2 : 0,
      axis === "x" ? Math.PI / 2 : 0,
    );
  function bar(p, c, a, b, r) {
    const delta = new T.Vector3(...b).sub(new T.Vector3(...a));
    const midpoint = new T.Vector3(...a).addScaledVector(delta, 0.5);
    const g = new T.CylinderGeometry(r, r, delta.length(), 10);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()));
    add(p, g, c, ...midpoint.toArray());
  }
  const restZ = MORTAR_REST;
  const frame = group(root, 0, 0, restZ);
  const turn = group(frame, 0, height, 0);
  const cradle = group(turn),
    slide = group(cradle);
  cradle.rotation.x = -MORTAR_PITCH; // Fixed elevation. Only the tube translates along the bore.
  const wheels = [],
    arms = [];
  cyl(frame, steel, 0, R, 0, 0.2 * R, 2 * track, "x");
  box(frame, oil, 0, R + 0.15 * R, 0, track * 1.55, 0.48 * R, R);
  cyl(frame, team, 0, 1.45 * R, 0, 0.91 * R, 0.46 * R);
  cyl(frame, oil, 0, 1.7 * R, 0, 0.82 * R, 0.13 * R);
  cyl(turn, team, 0, -0.31 * R, 0, 0.78 * R, 0.29 * R);
  cyl(turn, steel, 0, 0, 0, 0.25 * R, 1.85 * R, "x");

  for (const s of [-1, 1]) {
    const wheel = group(frame, s * track, R);
    wheels.push(wheel);
    wheel.scale.setScalar(R);
    const width = 0.48;
    cyl(wheel, rubber, 0, 0, 0, 0.965, width, "x", 0.965, 32);
    for (const face of [-1, 1]) {
      const x = (face * width) / 2;
      ring(wheel, rubber, x * 0.85, 0, 0, 0.795, 0.14);
      cyl(wheel, steel, x, 0, 0, 0.65, 0.055, "x");
      cyl(wheel, oil, x * 1.09, 0, 0, 0.57, 0.04, "x");
      ring(wheel, edge, x * 1.16, 0, 0, 0.575, 0.029);
    }
    for (let i = 0; i < 26; i++) {
      const a = (i * Math.PI) / 13;
      box(wheel, 0x35353a, 0, 0.97 * Math.cos(a), 0.97 * Math.sin(a), width * 0.97, 0.06, 0.151, a, 0, 0.0);
    }
    const lip = s * width * 0.6;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      box(wheel, steel, lip, 0.4 * Math.cos(a), 0.4 * Math.sin(a), 0.055, 0.33, 0.093, a);
      cyl(wheel, edge, lip + s * 0.07, 0.21 * Math.cos(a), 0.21 * Math.sin(a), 0.038, 0.09, "x", 0.038, 6);
    }
    cyl(wheel, team, lip, 0, 0, 0.305, 0.15, "x");
    cyl(wheel, steel, lip + s * 0.095, 0, 0, 0.14, 0.095, "x");
    cyl(wheel, edge, lip + s * 0.15, 0, 0, 0.075, 0.04, "x", 0.075, 6);

    const x = s * 0.63 * R;
    box(turn, team, x, -0.18 * R, 0, 0.33 * R, 0.84 * R, 0.87 * R);
    cyl(turn, oil, s * 0.83 * R, 0, 0, 0.32 * R, 0.15 * R, "x");
    cyl(turn, edge, s * 0.93 * R, 0, 0, 0.18 * R, 0.12 * R, "x", 0.18 * R, 8);
    const arm = group(frame, x, R, -0.42 * R);
    const w = 1.5;
    const L = trailLength;
    box(arm, team, 0, 0, -0.5 * L, w, w * 0.84, L);
    box(arm, oil, 0, w * 0.425, -0.48 * L, w * 0.6, 0.09, L * 0.67);
    box(arm, team, 0, w * 0.45, -0.48 * L, w * 0.38, 0.11, L * 0.65);
    for (const z of [-0.15 * L, -0.81 * L]) {
      box(arm, steel, 0, 0, z, w * 1.08, w * 0.95, w * 0.27);
      cyl(arm, edge, 0, 0.51 * w, z, w * 0.1, w * 0.08, "y", w * 0.1, 6);
    }
    cyl(arm, team, 0, 0, 0, w * 0.73, w * 1.16);
    cyl(arm, steel, 0, 0.63 * w, 0, w * 0.39, w * 0.15);
    cyl(arm, edge, 0, 0.72 * w, 0, w * 0.2, w * 0.1, "y", w * 0.2, 6);
    box(arm, steel, 0, 0, -L, w * 1.85, w * 1.16, w * 0.62);
    box(arm, oil, 0, -0.43 * w, -L, w * 2.1, w * 0.4, w * 0.84);
    box(arm, team, 0, 0.43 * w, -L + 0.35 * w, w * 1.1, w * 0.41, w, 0.32);
    // Two low ammunition panniers with recessed lids and folded carrying handles.
    const rack = group(arm, s * 0.75, 1.67, -7.9);
    arms.push({ s, arm, rack });
    box(rack, oil, 0, 0, 0, 3.55, 2.26, 6.36);
    box(rack, team, 0, 1.08, 0, 3.72, 0.49, 6.51);
    box(rack, steel, 0, 1.34, 0, 2.82, 0.12, 5.17);
    for (const side of [-1, 1]) {
      const z = side * 2;
      box(rack, black, 0, 0.24, z, 3.78, 2.45, 0.42);
      box(rack, brass, s * 1.92, 0.64, z, 0.17, 0.73, 0.61);
      arms.push({ s, arm, rack });
    box(rack, oil, 0, 1.5, side * 0.93, 0.58, 0.36, 0.34);
    }
    bar(rack, edge, [0, 1.7, -1], [0, 1.7, 1], 0.14);
    for (const z of [-0.5, 0.5]) box(rack, brass, s * 1.79, 0, z, 0.1, 1.24, 0.37);
  }

  // Sight and traverse crank.
  const sight = -0.885 * R;
  box(turn, steel, sight, 0.29 * R, -0.22 * R, 0.19 * R, 0.67 * R, 0.22 * R);
  cyl(turn, oil, sight, 0.64 * R, -0.19 * R, 0.136 * R, 0.7 * R, "z");
  cyl(turn, brass, sight, 0.64 * R, 0.17 * R, 0.124 * R, 0.04 * R, "z");
  cyl(turn, black, sight, 0.64 * R, -0.55 * R, 0.175 * R, 0.12 * R, "z");
  ring(turn, oil, sight, -0.26 * R, -0.58 * R, 0.31 * R, 0.052 * R);
  cyl(turn, edge, sight, -0.26 * R, -0.58 * R, 0.034 * R, 0.62 * R);
  cyl(turn, steel, sight, -0.26 * R, -0.58 * R, 0.06 * R, 0.71 * R, "z");
  cyl(turn, brass, sight - 0.065 * R, 0.05 * R, -0.58 * R, 0.065 * R, 0.24 * R, "x");

  const r = caliber;
  cyl(slide, oil, 0, 0, 5.25, r, 13.5, "z", r, 24);
  // The tube slides through the yoke while the bipod stays attached to the cradle.
  cyl(cradle, team, 0, 0, 8, r * 1.16, 2.7, "z", r * 1.16, 24);
  for (const z of [6.63, 9.37]) cyl(cradle, steel, 0, 0, z, r * 1.2, 0.31, "z", r * 1.2, 24);
  for (const z of [1, 13]) cyl(slide, steel, 0, 0, z, r * 1.1, 0.61, "z");
  for (const s of [-1, 1]) {
    cyl(cradle, oil, s * 2.53, 0, 8, 0.95, 0.76, "x");
    cyl(cradle, brass, s * 2.99, 0, 8, 0.53, 0.23, "x", 0.53, 6);
    const foot = [s * 4.4, -5.6, 1.6];
    bar(cradle, edge, [s * 2.5, 0, 8], foot, 0.38);
    bar(cradle, steel, [s * 3.26, -2.24, 5.44], foot, 0.62);
    bar(cradle, team, foot, [s * 2.65, 0, 0], 0.6);
    cyl(cradle, steel, ...foot, 0.84, 1.39, "x");
  }
  bar(cradle, oil, [-4.4, -5.6, 1.6], [4.4, -5.6, 1.6], 0.41);
  // Stepped muzzle and dark recessed bore.
  const end = r * 1.19;
  const tube = (radius, depth) => new T.CylinderGeometry(radius, radius, depth, 24, 1, true);
  add(slide, tube(r, 3), oil, 0, 0, 13.5, Math.PI / 2);
  add(slide, tube(end, 1.5), steel, 0, 0, 14.25, Math.PI / 2);
  cyl(slide, oil, 0, 0, 13.5, end * 1.04, 0.38, "z", end * 1.04, 24);
  const bore = tube(end * 0.78, 1.5);
  const index = bore.index.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  bore.computeVertexNormals();
  add(slide, bore, black, 0, 0, 14.25, Math.PI / 2);
  cyl(slide, 0x05060a, 0, 0, 13.71, end * 0.79, 0.04, "z", end * 0.79, 24);
  ring(slide, edge, 0, 0, length, end * 0.89, end * 0.115, "z");
  const flash = group(slide, 0, 0, length);
  for (const sign of [-1, 0, 1]) {
    const flame = new T.Mesh(
      new T.OctahedronGeometry(1),
      new T.MeshBasicMaterial({ color: sign ? 0xff9428 : 0xfff8ba }),
    );
    flame.scale.set(r * 1.48, r * 1.53, r * (sign ? 3 : 6));
    flame.rotation.y = sign * 0.63;
    flame.position.set(sign * 1.65 * r, 0, (sign ? 2 : 4.8) * r);
    flash.add(flame);
  }
  for (const [parent, sets] of batches) {
    sets.forEach((geometries, i) => {
      if (!geometries.length) return;
      parent.add(new T.Mesh(mergeGeometries(geometries), i ? paint : fixed));
      for (const g of geometries) g.dispose();
    });
  }
  batches.clear();
  const reset = carriageReset(root, fixed);

  function update({ wreckMs, time = 0, moving = false, fire = 0, shotAge, color = 0x3869a1 }) {
    reset(wreckMs);
    paint.color.setHex(color);
    const recoil = shotAge === undefined ? fire : mortarKick(shotAge);
    // Leave clearance between the muzzle collar and the stationary yoke at full travel.
    slide.position.z = -3 * recoil;
    flash.visible = shotAge === undefined ? fire > 0.84 : shotAge >= 0 && shotAge < 0.075;
    flash.scale.setScalar(0.7 + 0.3 * Math.sin(time * 83));
    // Roll back through the flash, then return with the tube by the next shot.
    const kick = shotAge >= 0 && shotAge < 0.09 ? 1 - (1 - shotAge / 0.09) ** 2 : recoil;
    const travel = -1.8 * kick;
    frame.position.z = restZ + travel;
    for (const wheel of wheels) wheel.rotation.x = ((moving ? time * 42 : 0) + travel) / R;
    for (const { arm, s } of arms) {
      arm.rotation.order = "YXZ";
      arm.rotation.y = -s * (moving ? -0.042 : 0.18);
      const w = 1.5;
      arm.rotation.x = moving ? -0.025 : -Math.asin((R - 0.68 * w) / trailLength);
    }
    if (wreckMs === undefined) return;
    breakCarriage(wreckMs, fixed, paint, flash, frame, wheels, arms, R);
    // The panniers burst apart as the tube pitches forward out of its yoke.
    const t = progress(wreckMs, 660);
    cradle.rotation.x *= 1 - t;
    slide.position.set(10 * t, 17 * bounce(wreckMs, 660) - 2.9 * t, 8 * t + slide.position.z);
    slide.rotation.y = 1.12 * t;
    for (const { s, rack } of arms) {
      const duration = s < 0 ? 520 : 390;
      const flight = progress(wreckMs, duration);
      rack.position.x += s * 13 * flight;
      rack.position.y += 12 * bounce(wreckMs, duration) - 1.35 * flight;
      rack.position.z -= (s < 0 ? 5 : 11) * flight;
      rack.rotation.set(0, s * flight, s * Math.PI * flight);
    }
  }
  update({});
  return { root, update, muzzle: flash };
}
