import { hullCoordinates } from "./vehicle_damage.js";
import { unitTeamColor } from "./rigs/unit_team_color.js";
import { carWheels, poseCar } from "./kj_car_suspension.js";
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
  const whips = [];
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
  function cyl(part, c, x, y, z, r, h, axis = "y", n = 8, rTop = r) {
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
  const lampX = 0.725, lampY = 1.148, lampZ = 2.124;
  const lensZ = lampZ + 0.1, lensDepth = 0.04;
  function lamp(side) {
    const x = side * lampX;
    const r = 0.178;
    cyl(hull, black, x, lampY, lampZ, r, 0.145, "z");
    cyl(hull, edge, x, lampY, lampZ + 0.077, r * 0.84, 0.04, "z");
    cyl(hull, 0xffedac, x, lampY, lensZ, r * 0.68, lensDepth, "z", 12, r * 0.52);
  }
  function antenna(x, y, z, h) {
    cyl(hull, black, x, y, z, 0.112, 0.33);
    cyl(hull, steel, x, y + 0.09, z, 0.13, 0.18);
    const whip = make(hull, x, y + 0.16, z);
    const tip = make(whip, 0, h / 2, 0);
    whips.push({ whip, tip });
    cyl(whip, 0x282c37, 0, h / 4, 0, 0.071, h / 2, "y", 8, 0.0575);
    cyl(tip, 0x282c37, 0, h / 4, 0, 0.0575, h / 2, "y", 8, 0.044);
    cyl(tip, edge, 0, h / 2 - 0.12, 0, 0.054, 0.11);
    cyl(tip, black, 0, h / 2, 0, 0.074, 0.14);
  }
  const wheels = carWheels(body, { make, cyl, black, tire, steel, edge });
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
  for (let i = -2; i <= 2; i++) box(hull, steel, i * 0.28, 0.986, 2.158, 0.09, 0.461, 0.052);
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
    lamp(s);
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
  add(hull, black, new T.TorusGeometry(0.225, 0.038, 4, 10), -0.39, 1.328, 0.274, 0.77);
  box(hull, black, -0.39, 1.328, 0.274, 0.464, 0.037, 0.035);
  cyl(hull, steel, -0.39, 1.328, 0.408, 0.043, 0.344, "z");
  // Twin field radios and telescoping aerials.
  for (const s of sides) {
    antenna(s * 0.255, 1.619, -1.682, s > 0 ? 2.883 : 3.246);
    box(hull, brass, s * 0.431, 1.236, -1.134, 0.651, 0.619, 1.343);
    box(hull, gold, s * 0.431, 1.554, -1.134, 0.699, 0.13, 1.385);
    for (const z of [-0.75, -1.376]) box(hull, 0x634532, s * 0.431, 1.621, z, 0.702, 0.052, 0.1);
    box(hull, black, s * 0.431, 1.647, -0.962, 0.39, 0.084, 0.25);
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
  cyl(hull, black, 0, 1.122, -2.18, 0.48, 0.26, "z", 12);
  cyl(hull, tire, 0, 1.122, -2.18, 0.51, 0.2, "z", 12);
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
      hullCoordinates(T, geometry, part, hull, 1.18, 2.2, 1.02);
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      part.add(mesh);
    }
  }
  batches.clear();
  function update(params) {
    const { wreckMs, whipPitch = 0, whipRoll = 0, color = 0xffffff } = params;
    const ms = wreckMs ?? 0;
    fixed.color.setScalar(scorch(paints, unitTeamColor(color, kind), ms));
    const live = poseCar(hull, wheels, scale, params);
    // Rear axle fails, pitching the radio deck down onto the road.
    const fall = progress(ms, 360);
    const kick = 0.66 * arc(fall) + 0.11 * arc(progress(ms, 145, 360));
    chassis.position.y = kick - 0.16 * fall;
    chassis.rotation.x = 0.25 * arc(fall) - 0.11 * fall;
    if (ms > 0) for (const { part, s, z } of wheels) {
      if (z > 0) continue;
      const duration = s > 0 ? 560 : 410;
      const toss = progress(ms, duration);
      const drift = progress(ms, duration + 330);
      const hop = arc(toss) + 0.18 * arc(progress(ms, 200, duration));
      part.position.x += s * (2 + s * 0.6) * drift;
      part.position.y += (1.25 + s * 0.4) * hop - 0.3 * drift ** 4;
      part.position.z += s * 2.4 * drift;
      part.rotation.set(part.rotation.x + s * 7 * drift, 0.6 * drift, s * pi / 2 * drift ** 4, "YZX");
    }
    whips.forEach(({ whip, tip }, i) => {
      const bent = params.hitSide === (i ? 1 : -1) && params.wear >= 2;
      const fold = bent ? (params.wear === 3 ? .83 : .45) : progress(ms, 285, 55 + i * 125);
      tip.visible = !bent || params.wear < 3;
      // The taller mast flexes further. Concentrate the bend above the spring base.
      const flex = live * (i ? 0.82 : 1);
      whip.rotation.x = -0.6 * flex * whipPitch - (1.7 + 0.12 * i) * fold;
      whip.rotation.z = -0.6 * flex * whipRoll + (i ? 1 : -1) * (0.047 - 0.78 * fold);
      tip.rotation.set(-0.8 * flex * whipPitch, 0, -0.8 * flex * whipRoll);
    });
  }
  return { root, lights: [hull, lampX, lampY, lensZ + lensDepth / 2], update };
}
