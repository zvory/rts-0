import { machineGun } from "./kj_machine_gun.js";
import { progress, arc, scorch } from "./kj_car_wreck.js";

// Scout car candidate, authored in metres. Each rigid part batches its painted
// and unpainted triangles separately so livery changes need no geometry rebuild.
export function build(T, kind) {
  const assembly = kind === "engine" || kind === "stands";
  const scale = 8.453543;
  const root = new T.Group();
  const paints = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.63 });
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const steel = 0x58616a,
    edge = 0x9da6a8,
    black = 0x151a21,
    tire = 0x292831;
  const leather = 0x854529;
  const team = "paint",
    shade = "shade",
    rim = "rim";
  const sides = [-1, 1],
    pi = Math.PI;
  const wheels = [];
  const make = (parent, x = 0, y = 0, z = 0) => {
    const part = new T.Group();
    parent.add(part);
    part.position.set(x, y, z);
    return part;
  };
  const body = make(root);
  body.scale.setScalar(scale);
  const chassis = make(body);
  const hull = make(chassis);
  const mount = make(body);
  mount.visible = !assembly;
  const turret = make(mount, 0, 2.12, -1.2);
  const batches = new Map();
  function add(part, c, geo, x, y, z, rx = 0, ry = 0, rz = 0) {
    if (!batches.has(part)) batches.set(part, new Map());
    const group = batches.get(part);
    const material = typeof c === "number" ? fixed : paints;
    if (!group.has(material)) group.set(material, { positions: [], colors: [] });
    const { positions, colors } = group.get(material);
    const color = new T.Color(material === fixed ? c : 0xffffff);
    if (c === shade) color.multiplyScalar(0.49);
    if (c === rim) color.multiplyScalar(1.26);
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const attr = geo.attributes.position;
    for (let i = 0; i < (geo.index?.count ?? attr.count); i++) {
      const n = geo.index ? geo.index.getX(i) : i;
      positions.push(attr.getX(n), attr.getY(n), attr.getZ(n));
      colors.push(color.r, color.g, color.b);
    }
    geo.dispose();
  }
  const box = (part, c, x, y, z, w, h, d, ...angles) =>
    add(part, c, new T.BoxGeometry(w, h, d), x, y, z, ...angles);
  function cyl(part, c, x, y, z, r, h, axis = "y", n = 14, rTop = r) {
    add(
      part,
      c,
      new T.CylinderGeometry(rTop, r, h, n),
      x,
      y,
      z,
      axis === "z" ? pi / 2 : 0,
      0,
      axis === "x" ? pi / 2 : 0,
    );
  }
  // Stacked octagonal cross sections form clipped corners, sloped armor and rolled edges.
  function plate(part, c, ...levels) {
    const points = [];
    let last;
    for (const [y, w, d, b, z = 0, x = 0] of levels) {
      const a = w / 2,
        f = d / 2;
      const loop = [
        [-a + b, f],
        [a - b, f],
        [a, f - b],
        [a, -f + b],
        [a - b, -f],
        [-a + b, -f],
        [-a, -f + b],
        [-a, f - b],
      ].map(([u, v]) => [u + x, y, v + z]);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        if (last) points.push(...last[i], ...last[j], ...loop[j], ...last[i], ...loop[j], ...loop[i]);
        else points.push(x, y, z, ...loop[j], ...loop[i]);
        if (y === levels.at(-1)[0]) points.push(x, y, z, ...loop[i], ...loop[j]);
      }
      last = loop;
    }
    add(
      part,
      c,
      new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(points, 3)),
      0,
      0,
      0,
    );
  }
  function axle(z, r, x, y, width) {
    const part = make(chassis, 0, y, z);
    wheels.push({ part, r });
    for (const s of sides) {
      const face = x + width / 2;
      cyl(part, black, s * x, 0, 0, r * 0.94, width, "x", 20);
      cyl(part, tire, s * x, 0, 0, r, width * 0.8, "x", 20);
      cyl(part, steel, s * face, 0, 0, r * 0.74, 0.055, "x");
      cyl(part, black, s * (face + 0.03), 0, 0, r * 0.56, 0.02, "x");
      cyl(part, edge, s * (face + 0.05), 0, 0, r * 0.33, 0.06, "x", 8);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * pi) / 5;
        cyl(part, steel, s * (face + 0.05), Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, 0.026, 0.035, "x", 6);
      }
      for (let i = 0; i < 18; i++) {
        const a = (i * pi) / 9;
        box(part, 0x33333a, x * s, 0.49 * Math.cos(a), 0.49 * Math.sin(a), width, 0.04, 0.088, a);
      }
    }
  }
  function lamp(x, y, z, r) {
    cyl(hull, black, x, y, z, r, 0.145, "z");
    cyl(hull, edge, x, y, z + 0.077, r * 0.84, 0.04, "z");
    cyl(hull, 0xffedac, x, y, z + 0.1, r * 0.68, 0.04, "z", 12, r * 0.52);
  }
  for (const z of [-1.32, 1.34]) axle(z, 0.489, 1, 0.51, 0.411);
  box(chassis, black, 0, 0.548, 0, 1.79, 0.36, 4.13);
  plate(hull, shade, [0.625, 1.779, 4.175, 0.123], [0.839, 1.838, 4.205, 0.097]);
  if (!assembly) plate(
    hull,
    team,
    [0.78, 1.75, 1.63, 0.119, 1.297],
    [1.263, 1.677, 1.573, 0.143, 1.297],
    [1.326, 1.51, 1.464, 0.117, 1.297],
  );
  if (assembly) {
    box(hull, black, 0, 0.85, 1.3, 1.62, 0.08, 1.49);
    for (const side of [-1, 1]) {
      box(hull, team, side * 0.79, 1, 1.29, 0.12, 0.43, 1.58);
      box(hull, steel, side * 0.79, 1.24, 1.29, 0.12, 0.05, 1.58);
    }
    if (kind === "engine") {
      box(hull, steel, 0, 1.12, 1.32, 0.89, 0.55, 1.13);
      for (let i = 0; i < 5; i++) box(hull, black, 0, 1.412, 0.91 + i * 0.205, 0.76, 0.06, 0.08);
      cyl(hull, 0x936039, 0.53, 1.24, 1.5, 0.15, 0.62, "z");
      box(hull, edge, -0.48, 1.36, 1.31, 0.12, 0.09, 1.02);
    } else {
      wheels[1].part.visible = false;
      for (const z of [0.85, 1.72]) box(hull, steel, 0, 0.95, z, 1.38, 0.16, 0.14);
      for (const side of sides) {
        box(hull, edge, side * 0.48, 1.05, 1.32, 0.15, 0.18, 1.48);
        box(chassis, 0xb08c42, side * 0.82, 0.04, -1.32, 0.28, 0.57, 0.31);
        box(chassis, black, side * 0.82, -0.23, -1.32, 0.47, 0.1, 0.52);
      }
      cyl(hull, 0x967750, 0, 1.12, 1.32, 0.13, 1.26, "z");
      cyl(chassis, steel, 0, 0.51, 1.34, 0.106, 2.27, "x");
      for (const side of [-1, 1]) {
        cyl(chassis, 0x94643e, side * 1.08, 0.51, 1.34, 0.253, 0.14, "x");
        box(chassis, 0xb08c42, side * 0.82, 0.04, 1.36, 0.28, 0.57, 0.31);
        box(chassis, black, side * 0.82, -0.23, 1.36, 0.47, 0.1, 0.52);
      }
    }
  }
  box(hull, black, 0, 0.984, 2.114, 1.56, 0.525, 0.071);
  for (let i = -4; i <= 4; i++) box(hull, steel, i * 0.14, 0.986, 2.158, 0.052, 0.461, 0.052);
  for (const s of sides) {
    box(hull, steel, 0, 0.617, s * 2.207, 2.185, 0.171, 0.143);
    box(hull, team, s * 0.856, 1.067, -0.707, 0.14, 0.548, 2.743);
    box(hull, rim, s * 0.856, 1.339, -0.707, 0.156, 0.058, 2.743);
    box(hull, shade, s * 0.94, 0.734, 0, 0.36, 0.092, 1.33);
    box(hull, steel, s * 0.941, 1.206, -0.266, 0.08, 0.063, 0.32);
    for (const z of [-1.32, 1.34]) {
      if (kind === "stands" && z > 0) continue;
      for (let i = -3; i <= 3; i++) {
        const a = i * 0.349;
        box(hull, team, s * 0.997, 0.51 + 0.643 * Math.cos(a), z + 0.643 * Math.sin(a), 0.521, 0.103, 0.239, a);
      }
    }
    lamp(s * 0.725, 1.148, 2.124, 0.178);
    box(hull, 0xee4432, s * 0.742, 0.981, -2.126, 0.193, 0.143, 0.092);
  }
  box(hull, team, 0, 1.063, -2.034, 1.768, 0.568, 0.143);
  for (let j = -3; j <= 3; j++)
    box(hull, j % 2 ? 0x925331 : 0x754124, j * 0.223, 0.868, -0.686, 0.216, 0.081, 2.565);
  for (const s of sides) {
    const seat = leather;
    plate(
      hull,
      seat,
      [0.904, 0.704, 0.696, 0.073, 0.019, s * 0.397],
      [1.091, 0.71, 0.701, 0.07, 0.019, s * 0.397],
      [1.145, 0.628, 0.593, 0.067, 0.019, s * 0.397],
    );
    box(hull, seat, s * 0.397, 1.299, -0.281, 0.697, 0.647, 0.163, -0.117);
    box(hull, 0x563022, s * 0.397, 1.355, -0.38, 0.557, 0.418, 0.036, -0.117);
    box(hull, 0x37505f, s * 0.398, 1.622, 0.506, 0.759, 0.582, 0.045, -0.19);
    box(hull, 0x7895a1, s * 0.398, 1.724, 0.509, 0.735, 0.313, 0.035, -0.19);
    box(hull, 0xcde6e9, s * 0.398, 1.842, 0.49, 0.735, 0.05, 0.042, -0.19);
    box(hull, steel, s * 0.817, 1.619, 0.506, 0.072, 0.733, 0.097, -0.19);
  }
  box(hull, steel, 0, 1.619, 0.506, 0.055, 0.698, 0.086, -0.19);
  box(hull, steel, 0, 1.945, 0.445, 1.729, 0.086, 0.092);
  box(hull, steel, 0, 1.33, 0.575, 1.72, 0.098, 0.122);
  add(hull, black, new T.TorusGeometry(0.225, 0.038, 6, 16), -0.39, 1.328, 0.274, 0.77);
  box(hull, black, -0.39, 1.328, 0.274, 0.464, 0.037, 0.035);
  cyl(hull, steel, -0.39, 1.328, 0.408, 0.043, 0.344, "z");
  box(hull, black, 0, 0.96, -1.2, 0.8, 0.098, 0.8);
  cyl(hull, steel, 0, 1.091, -1.2, 0.274, 0.172);
  if (!assembly) cyl(hull, black, 0, 1.57, -1.2, 0.101, 0.975);
  const { gun, flash } = machineGun(T, turret, { make, box, cyl, black, steel });

  // Hood recognition mark, bonnet catches and canvas rolls.
  for (const s of sides) {
    if (!assembly) box(hull, 0xfff2ce, s * 0.201, 1.337, 1.49, 0.531, 0.018, 0.109, 0, s * 0.64);
    if (!assembly) box(hull, steel, s * 0.671, 1.339, 1.042, 0.078, 0.03, 0.254);
    cyl(hull, 0x887555, s * 0.563, 1.093, -1.57, 0.192, 0.708, "z");
    for (const z of [-1.79, -1.35]) cyl(hull, 0x423427, s * 0.563, 1.093, z, 0.201, 0.068, "z");
  }
  // Spare tyre on the tailgate.
  cyl(hull, tire, 0, 1.126, -2.236, 0.462, 0.289, "z", 20);
  cyl(hull, black, 0, 1.126, -2.385, 0.319, 0.03, "z", 20);
  cyl(hull, team, 0, 1.126, -2.406, 0.253, 0.053, "z", 12);
  cyl(hull, steel, 0, 1.126, -2.446, 0.108, 0.061, "z", 8);
  for (const [part, materials] of batches) {
    for (const [material, { positions, colors }] of materials) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      part.add(new T.Mesh(geometry, material));
    }
  }
  batches.clear();
  const local = {};
  function update({ wreckMs, time = 0, moving = false, fire = 0, aim = 0, color = 0x497bad, wheelsState = wreckMs == null ? local : {} }) {
    const ms = wreckMs ?? 0;
    fixed.color.setScalar(scorch(paints, color, ms));
    const dt = Math.max(0, time - (wheelsState.previous ?? time));
    wheelsState.previous = time;
    const angles = wheelsState.angles ??= new Float64Array(wheels.length);
    for (let i = 0; i < wheels.length; i++) {
      const { part, r } = wheels[i];
      if (moving) angles[i] = (angles[i] + (dt * 8) / r) % (2 * pi);
      part.rotation.x = angles[i];
    }
    hull.position.y = moving ? 0.022 * Math.sin(time * 18) : 0;
    hull.rotation.x = (moving ? 0.014 * Math.sin(time * 13) : 0) - 0.009 * fire;
    // Roll onto the left fenders while the gun tears off to the right.
    const roll = progress(ms, 485);
    const bounce = arc(progress(ms, 175, 485));
    chassis.position.set(-0.48 * roll, 1.26 * roll + 1.05 * arc(roll) + 0.17 * bounce, 0);
    chassis.rotation.set(0.17 * arc(roll), -0.32 * roll, pi / 2 * roll - 0.14 * bounce);
    mount.position.y = hull.position.y;
    mount.rotation.x = hull.rotation.x;
    const toss = progress(ms, 645);
    turret.position.set(2.6 * toss, 2.12 - 1.70 * toss + 1.74 * arc(toss) +
      0.24 * arc(progress(ms, 210, 645)), -1.2 - 0.55 * toss);
    turret.rotation.set(2 * pi * toss, aim * (1 - toss) + 0.4 * toss, pi / 2 * toss, "YXZ");
    gun.position.z = -0.106 * fire;
    flash.visible = wreckMs == null && fire > 0.84;
    flash.rotation.z = time * 28;
  }
  return { root, update, muzzle: flash };
}
