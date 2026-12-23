import { carriageReset, progress, bounce, breakCarriage } from "./kj_carriage_wreck.js";
import { antiTankTrailAngle } from "./rigs/anti_tank_trails.js";

// Carriages use a right-handed +Z bore axis. Dimensions in world pixels.
export function build(T, kind, mergeGeometries) {
  if (kind !== "anti_tank_gun") throw new Error("Expected anti_tank_gun");
  const R = 5.46,
    track = 7.98,
    height = 11.55;
  const length = 26.25,
    r = 1.03,
    trailLength = 23,
    w = 2.18;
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
  const frame = group(root);
  const turn = group(frame, 0, height, 0);
  const cradle = group(turn),
    slide = group(cradle);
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
    arms.push({ s, arm });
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
    // Trail handles and gussets behind the spade.
    for (const z of [-13, -17]) bar(arm, steel, [s * 0.86, 0, z], [s * 1.97, 0.17, z], 0.19);
    bar(arm, edge, [s * 1.97, 0.17, -13], [s * 1.97, 0.17, -17], 0.21);
    for (const side of [-1, 1]) {
      bar(arm, steel, [side * 0.85, 0.42, -19], [side * 1.83, 0.16, -L], 0.26);
      cyl(arm, edge, side * 1.61, 1.27, -L, 0.21, 0.19, "y", 0.21, 6);
    }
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

  // Breech lever rides with the recoiling block.
  cyl(slide, oil, 0, 0.7, -4.5, 0.49, 4.2, "x");
  bar(slide, steel, [2, 0.7, -4.5], [2, 2.45, -6.25], 0.24);
  cyl(slide, brass, 2, 2.45, -6.25, 0.36, 1.35, "x");
  const sleeve = 9;
  box(cradle, team, 0, -r * 1.42, 1, r * 3.7, r * 1.03, sleeve + R);
  cyl(slide, steel, 0, 0, (length - 4.7) / 2, r * 1.14, length - 4.7, "z", r * 0.87, 24);
  cyl(slide, oil, 0, 0, sleeve * 0.35, r * 1.54, sleeve * 1.3, "z", r * 1.3);
  for (const z of [sleeve * 0.47, sleeve * 0.93]) cyl(slide, steel, 0, 0, z, r * 1.55, r * 0.84, "z");
  cyl(slide, edge, 0, 0, sleeve, r * 1.31, 0.23, "z");
  const back = -5.8;
  box(slide, steel, 0, 0, back * 0.6, r * 3.52, r * 3.32, -back);
  box(slide, oil, 0, 0, back * 1.11, r * 3.18, r * 2.94, r * 1.2);
  cyl(slide, black, 0, 0, back * 1.11 - r * 0.61, r * 1.1, 0.23, "z");
  for (const s of [-1, 1]) {
    const x = s * r * 1.57,
      y = -0.82 * r;
    cyl(cradle, edge, x, y, 0, r * 0.37, sleeve * 1.64, "z");
    cyl(cradle, team, x, y, -0.17 * sleeve, r * 0.75, sleeve * 1.06, "z");
    for (const z of [-0.68 * sleeve, 0.36 * sleeve]) cyl(cradle, steel, x, y, z, r * 0.81, r * 0.56, "z");
    cyl(cradle, oil, x, y, 0.79 * sleeve, r * 0.59, r * 0.67, "z");
    box(cradle, team, x * 0.8, y - r * 0.42, 0.79 * sleeve, r, r * 1.47, r * 0.62);
  }
  // Twin baffles with open side ports and full-length top and bottom straps.
  const end = r * 1.46;
  for (const z of [length - 4.35, length - 2.34, length - 0.42]) {
    cyl(slide, steel, 0, 0, z, end, 0.72, "z", end, 24);
    cyl(slide, black, 0, 0, z, end * 0.62, 0.75, "z");
  }
  for (const s of [-1, 1]) box(slide, steel, 0, s * 1.19, length - 2.36, 1.69, 0.58, 4.56);
  ring(slide, edge, 0, 0, length, end * 0.89, end * 0.115, "z");
  cyl(slide, oil, 0, 0, length - 4.82, 1.22, 0.46, "z");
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

  function update({
    wreckMs,
    time = 0,
    moving = false,
    setupProgress = moving ? 0 : 1,
    fire = 0,
    shotAge,
    aim = 0,
    color = 0x3869a1,
  }) {
    reset(wreckMs);
    paint.color.setHex(color);
    turn.rotation.y = aim;
    // The breech recoils first. Let the carriage tip up and land on its
    // tires, then ease the gun back into battery after the short skid.
    const age = shotAge >= 0 ? shotAge : Infinity;
    const ease = T.MathUtils.smoothstep;
    const bore = shotAge === undefined ? fire : ease(age, 0, 0.045) * (1 - ease(age, 0.055, 0.4));
    const rock =
      shotAge === undefined
        ? fire
        : ease(age, 0, 0.09) * (1 - ease(age, 0.09, 0.25)) +
          0.16 * ease(age, 0.25, 0.3) * (1 - ease(age, 0.3, 0.39));
    const rollback = -4.6 * (shotAge === undefined ? fire : ease(age, 0.065, 0.275) * (1 - ease(age, 0.35, 1.05)));
    cradle.rotation.x = -0.032;
    slide.position.z = -bore * 2.75;
    flash.visible = shotAge === undefined ? fire > 0.84 : age < 0.075;
    flash.scale.setScalar(0.7 + 0.3 * Math.sin(time * 83));
    // Map the sprite's swing, pause and latch to the model's two authored poses.
    const spread = 1 - antiTankTrailAngle(setupProgress) / antiTankTrailAngle(0);
    const yaw = -0.042 + (0.524 + 0.042) * spread;
    const pitch = -0.025 + (0.025 - Math.asin((R - 0.68 * w) / trailLength)) * spread;
    // Rotate the entire frame around the ground line through the two spades.
    const support = 0.42 * R + trailLength * Math.cos(pitch) * Math.cos(yaw);
    const lift = 0.112 * rock;
    frame.rotation.x = -lift;
    frame.position.set(0, support * Math.sin(lift), rollback + support * (Math.cos(lift) - 1));
    for (const wheel of wheels) {
      wheel.rotation.x = (moving ? (time * 42) / R : 0) + rollback / R + lift;
    }
    for (const { arm, s } of arms) {
      arm.rotation.order = "YXZ";
      arm.rotation.y = -s * yaw;
      arm.rotation.x = pitch;
    }
    if (wreckMs === undefined) return;
    breakCarriage(wreckMs, fixed, paint, flash, frame, wheels, arms, R);
    // Barrel jumps the rails and skids nose-first past the buckling mount.
    const t = progress(wreckMs, 480);
    cradle.rotation.x *= 1 - t;
    slide.position.x = -12 * t;
    slide.position.y = 12 * bounce(wreckMs, 480) - 5.7 * t;
    slide.position.z += 18 * (1 - (1 - progress(wreckMs, 690)) ** 2);
    slide.rotation.set(0, -0.71 * t, 3.1 * t, "YXZ");
    turn.rotation.y += 0.32 * progress(wreckMs, 400);
  }
  update({});
  return { root, update, muzzle: flash };
}
