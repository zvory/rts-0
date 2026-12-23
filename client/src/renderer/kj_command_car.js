import { progress, arc, scorch } from "./kj_car_wreck.js";

// Command car candidate, authored in metres. Each rigid part batches its painted
// and unpainted triangles separately so livery changes need no geometry rebuild.
export function build(T, kind) {
  const scale = 7.210375130066409;
  const root = new T.Group();
  const paints = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.63 });
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const steel = 0x58616a,
    edge = 0x9da6a8,
    black = 0x151a21,
    tire = 0x292831;
  const gold = 0xffb531,
    brass = 0xc2843a;
  const team = "paint",
    shade = "shade",
    rim = "rim";
  const sides = [-1, 1],
    pi = Math.PI;
  const wheels = [],
    whips = [];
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
    for (const s of sides) {
      const part = make(body, s * x, y, z);
      wheels.push({ part, r, s, x, y, z });
      const face = width / 2;
      cyl(part, black, 0, 0, 0, r * 0.94, width, "x", 20);
      cyl(part, tire, 0, 0, 0, r, width * 0.8, "x", 20);
      cyl(part, steel, s * face, 0, 0, r * 0.74, 0.055, "x");
      cyl(part, black, s * (face + 0.03), 0, 0, r * 0.56, 0.02, "x");
      cyl(part, edge, s * (face + 0.05), 0, 0, r * 0.33, 0.06, "x", 8);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * pi) / 5;
        cyl(part, steel, s * (face + 0.05), Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, 0.026, 0.035, "x", 6);
      }
      for (let i = 0; i < 18; i++) {
        const a = (i * pi) / 9;
        box(part, 0x33333a, 0, 0.49 * Math.cos(a), 0.49 * Math.sin(a), width, 0.04, 0.088, a);
      }
    }
  }
  function lamp(x, y, z, r) {
    cyl(hull, black, x, y, z, r, 0.145, "z");
    cyl(hull, edge, x, y, z + 0.077, r * 0.84, 0.04, "z");
    cyl(hull, 0xffedac, x, y, z + 0.1, r * 0.68, 0.04, "z", 12, r * 0.52);
  }
  function antenna(x, y, z, h) {
    cyl(hull, black, x, y, z, 0.112, 0.33);
    for (let i = 0; i < 4; i++) cyl(hull, steel, x, y + i * 0.06, z, 0.13, 0.033);
    const whip = make(hull, x, y + 0.16, z);
    whip.userData.excludeFromPicking = true;
    whips.push(whip);
    cyl(whip, 0x282c37, 0, h / 2, 0, 0.071, h, "y", 8, 0.044);
    cyl(whip, edge, 0, h - 0.12, 0, 0.054, 0.11);
    cyl(whip, black, 0, h, 0, 0.074, 0.14);
  }
  for (const z of [-1.32, 1.34]) axle(z, 0.489, 1, 0.51, 0.411);
  box(chassis, black, 0, 0.548, 0, 1.79, 0.36, 4.13);
  plate(hull, shade, [0.625, 1.779, 4.175, 0.123], [0.839, 1.838, 4.205, 0.097]);
  plate(
    hull,
    team,
    [0.78, 1.75, 1.63, 0.119, 1.297],
    [1.263, 1.677, 1.573, 0.143, 1.297],
    [1.326, 1.51, 1.464, 0.117, 1.297],
  );
  box(hull, black, 0, 0.984, 2.114, 1.56, 0.525, 0.071);
  for (let i = -4; i <= 4; i++) box(hull, steel, i * 0.14, 0.986, 2.158, 0.052, 0.461, 0.052);
  for (const s of sides) {
    box(hull, steel, 0, 0.617, s * 2.207, 2.185, 0.171, 0.143);
    box(hull, team, s * 0.856, 1.067, -0.707, 0.14, 0.548, 2.743);
    box(hull, rim, s * 0.856, 1.339, -0.707, 0.156, 0.058, 2.743);
    box(hull, shade, s * 0.94, 0.734, 0, 0.36, 0.092, 1.33);
    box(hull, steel, s * 0.941, 1.206, -0.266, 0.08, 0.063, 0.32);
    for (const z of [-1.32, 1.34]) {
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
    const seat = gold;
    plate(
      hull,
      seat,
      [0.904, 0.704, 0.696, 0.073, 0.019, s * 0.397],
      [1.091, 0.71, 0.701, 0.07, 0.019, s * 0.397],
      [1.145, 0.628, 0.593, 0.067, 0.019, s * 0.397],
    );
    box(hull, seat, s * 0.397, 1.299, -0.281, 0.697, 0.647, 0.163, -0.117);
    box(hull, brass, s * 0.397, 1.355, -0.38, 0.557, 0.418, 0.036, -0.117);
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
  // Twin field radios and telescoping aerials.
  for (const s of sides) {
    antenna(s * 0.255, 1.619, -1.682, s > 0 ? 2.883 : 3.246);
    box(hull, brass, s * 0.431, 1.236, -1.134, 0.651, 0.619, 1.343);
    box(hull, gold, s * 0.431, 1.554, -1.134, 0.699, 0.13, 1.385);
    for (const z of [-0.75, -1.376]) box(hull, 0x634532, s * 0.431, 1.621, z, 0.702, 0.052, 0.1);
    box(hull, black, s * 0.431, 1.647, -0.962, 0.39, 0.084, 0.25);
    for (let j = -1; j <= 1; j++) cyl(hull, edge, s * 0.431 + j * 0.122, 1.703, -0.962, 0.046, 0.044);
  }
  for (const [x, z] of [
    [0, 1.692],
    [-0.36, 1.116],
    [0.36, 1.116],
  ]) {
    for (const outline of [true, false]) {
      const star = new T.Shape();
      for (let j = 0; j < 10; j++) {
        const a = (j * pi) / 5,
          r = (j % 2 ? 0.138 : 0.315) * (outline ? 1.145 : 1);
        star[j ? "lineTo" : "moveTo"](r * Math.sin(a), -r * Math.cos(a));
      }
      add(
        hull,
        outline ? 0x593926 : 0xffc637,
        new T.ExtrudeGeometry(star, { depth: 0.015, bevelEnabled: false }),
        x,
        outline ? 1.325 : 1.339,
        z,
        -pi / 2,
      );
    }
  }
  // Rear-mounted spare and its clamp.
  cyl(hull, black, 0, 1.122, -2.18, 0.48, 0.26, "z", 20);
  cyl(hull, tire, 0, 1.122, -2.18, 0.51, 0.2, "z", 20);
  cyl(hull, steel, 0, 1.122, -2.31, 0.304, 0.07, "z");
  cyl(hull, black, 0, 1.122, -2.35, 0.226, 0.03, "z");
  cyl(hull, edge, 0, 1.122, -2.38, 0.11, 0.062, "z", 6);
  for (const s of sides) {
    // Hood latches, grab handles and mirror stalks.
    box(hull, steel, s * 0.821, 1.194, 0.816, 0.091, 0.189, 0.072);
    box(hull, black, s * 0.941, 1.224, -1.753, 0.09, 0.08, 0.353);
    cyl(hull, steel, s * 0.951, 1.646, 0.495, 0.029, 0.29, "x", 8);
    cyl(hull, black, s * 1.095, 1.654, 0.495, 0.119, 0.071, "z", 10);
    cyl(hull, 0x9fcad9, s * 1.095, 1.654, 0.454, 0.093, 0.02, "z", 10);
  }

  for (const [part, materials] of batches) {
    for (const [material, { positions, colors }] of materials) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      part.add(mesh);
    }
  }
  batches.clear();
  // This support vehicle is unarmed. The mast tips trail when moving.
  const local = {};
  function update({ wreckMs, time = 0, moving = false, color = 0xffffff, wheelsState = wreckMs == null ? local : {} }) {
    const ms = wreckMs ?? 0;
    fixed.color.setScalar(scorch(paints, color, ms));
    const dt = Math.max(0, time - (wheelsState.previous ?? 0));
    wheelsState.previous = time;
    wheelsState.distance ??= 0;
    if (moving) wheelsState.distance += (dt * 30 * 2.35) / scale;
    // Rear axle fails, pitching the radio deck down onto the road.
    const fall = progress(ms, 360);
    const kick = 0.66 * arc(fall) + 0.11 * arc(progress(ms, 145, 360));
    chassis.position.y = kick - 0.16 * fall;
    chassis.rotation.x = 0.25 * arc(fall) - 0.11 * fall;
    for (const { part, r, s, x, y, z } of wheels) {
      const duration = s > 0 ? 560 : 410;
      const toss = z < 0 ? progress(ms, duration) : 0;
      const drift = z < 0 ? progress(ms, duration + 330) : 0;
      const hop = arc(toss) + 0.18 * arc(progress(ms, 200, duration));
      part.position.set(s * (x + (2 + s * 0.6) * drift),
        y + (1.25 + s * 0.4) * hop - 0.3 * drift ** 4, z + s * 2.4 * drift);
      part.rotation.set(wheelsState.distance / (r + 0.021) + s * 7 * drift,
        0.6 * drift, s * pi / 2 * drift ** 4, "YZX");
    }
    hull.position.y = moving ? 0.022 * Math.sin(time * 18) : 0;
    hull.rotation.x = moving ? 0.011 * Math.sin(time * 13) : 0;
    whips.forEach((whip, i) => {
      whip.rotation.x = moving ? -0.114 + 0.041 * Math.sin(time * 11 + i) : 0;
      const fold = progress(ms, 285, 55 + i * 125);
      whip.rotation.x -= (1.7 + 0.12 * i) * fold;
      whip.rotation.z = (i ? 1 : -1) * (0.047 - 0.78 * fold);
    });
  }
  return { root, update };
}
