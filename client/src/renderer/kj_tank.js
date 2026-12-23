import { tankBelt } from "./tank_tracks.js";

// A shot supplies the initial velocity. Gravity pulls the nose back down
// immediately, then a fifth of the impact speed survives the first landing.
function hullSlope(age) {
  const flight = 0.36;
  const t = age < flight ? age : age - flight;
  const duration = age < flight ? flight : flight * 0.2;
  return t < duration ? (4 * 0.14 * t * (duration - t)) / (flight * flight) : 0;
}
// Tank candidate, authored in metres. Each rigid part batches its painted
// and unpainted triangles separately so livery changes need no geometry rebuild.
export function build(T, kind) {
  const scale = 11;
  const root = new T.Group();
  const paints = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.63 });
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const steel = 0x58616a,
    edge = 0x9da6a8,
    black = 0x151a21,
    tire = 0x292831;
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
  const chassis = make(root);
  chassis.scale.setScalar(scale);
  const hull = make(chassis);
  const turret = make(hull, 0, 1.56, 0.25);
  turret.userData.excludeFromPicking = true;
  const gun = make(turret);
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
    }
  }
  function lamp(x, y, z, r) {
    cyl(hull, black, x, y, z, r, 0.145, "z");
    cyl(hull, edge, x, y, z + 0.077, r * 0.84, 0.04, "z");
    cyl(hull, 0xffedac, x, y, z + 0.1, r * 0.68, 0.04, "z", 12, r * 0.52);
  }
  for (let j = -3; j <= 3; j++) axle(j * 0.786, 0.382, 1.411, 0.481, 0.56);
  box(chassis, black, 0, 0.642, 0, 2.82, 0.73, 5.12);
  // Pairs of track shoes share a transform across the drive axles.
  const shoe = new T.Group();
  // Retain each pad's cross section to find the actual point of contact
  // as the tread rolls and the gun traverses.
  const pads = [
    [0.7, 0, 0.09, 0.211, 0x383943],
    [0.646, 0.059, 0.046, 0.064, steel],
    [0.44, 0.064, 0.04, 0.13, 0x30303a],
  ];
  for (const s of sides) {
    for (const [width, y, height, depth, color] of pads) box(shoe, color, s * 1.426, y, 0, width, height, depth);
  }

  // Tiger I candidate. Keep the running gear, ring and bore on the original rig.
  plate(hull, shade, [0.59, 2.27, 5.12, 0.08], [1.04, 2.39, 5.87, 0.08]);
  plate(hull, team, [0.99, 3.32, 5.78, 0.055], [1.49, 3.32, 5.65, 0.055, -0.045]);
  for (const s of sides) {
    // Four skirt panels and separate front mudguards.
    for (let i = 0; i < 4; i++)
      box(hull, team, s * 1.74, 1.14, (i - 1.5) * 1.24, 0.09, 0.39, 1.21, 0, 0, -s * 0.37);
    box(hull, shade, s * 1.43, 1.03, 2.72, 0.78, 0.12, 0.66, 0.21);
    box(hull, team, s * 1.43, 1.095, 2.72, 0.76, 0.05, 0.64, 0.21);
    lamp(s * 1.36, 1.32, 2.79, 0.124);
    // Paired radiator grilles flanking a central engine cover.
    for (const z of [-2.42, -1.63]) {
      box(hull, black, s * 1.055, 1.5, z, 0.96, 0.05, 0.71);
      for (let i = -2; i <= 2; i++)
        box(hull, steel, s * 1.055, 1.535, z + i * 0.129, 0.87, 0.045, 0.066, -0.3);
    }
    cyl(hull, shade, s * 0.83, 1.51, 2.09, 0.355, 0.06);
    cyl(hull, team, s * 0.83, 1.55, 2.09, 0.31, 0.05);
    box(hull, black, s * 0.83, 1.605, 2.21, 0.29, 0.085, 0.12);
    cyl(hull, shade, s * 0.67, 1.01, -2.94, 0.211, 0.92);
    cyl(hull, steel, s * 0.67, 1.49, -2.94, 0.15, 0.16);
    cyl(hull, black, s * 0.67, 1.575, -2.94, 0.105, 0.02);
    box(hull, 0xad3328, s * 1.41, 1.25, -2.88, 0.21, 0.1, 0.05);
  }
  box(hull, shade, 0, 1.5, -2.31, 0.91, 0.04, 0.94);
  box(hull, team, 0, 1.53, -2.31, 0.84, 0.04, 0.88);
  box(hull, black, -0.69, 1.3, 2.83, 0.53, 0.13, 0.09);
  box(hull, steel, -0.69, 1.39, 2.85, 0.58, 0.07, 0.15);
  cyl(hull, shade, 0.69, 1.27, 2.82, 0.206, 0.19, "z");
  cyl(hull, black, 0.69, 1.27, 3, 0.055, 0.33, "z");

  // Curved turret shell with a flat front, rear bustle bin and drum cupola.
  cyl(hull, black, 0, 1.513, 0.25, 1.225, 0.104, "y", 24);
  cyl(turret, shade, 0, 0.051, 0, 1.2, 0.127, "y", 24);
  cyl(turret, team, 0, 0.475, -0.095, 1.25, 0.77, "y", 24);
  plate(turret, team, [0.095, 2.36, 1.42, 0.26, 0.53], [0.864, 2.36, 1.42, 0.26, 0.53]);
  plate(turret, shade, [0.22, 1.94, 0.68, 0.15, -1.33], [0.72, 1.94, 0.68, 0.15, -1.33]);
  plate(turret, team, [0.72, 1.99, 0.72, 0.15, -1.33], [0.8, 1.99, 0.72, 0.15, -1.33]);
  cyl(turret, shade, -0.51, 0.96, -0.39, 0.443, 0.24);
  cyl(turret, black, -0.51, 1.081, -0.39, 0.425, 0.09);
  cyl(turret, team, -0.51, 1.158, -0.39, 0.445, 0.092);
  cyl(turret, rim, -0.51, 1.22, -0.39, 0.33, 0.045);
  box(turret, steel, -0.51, 1.26, -0.39, 0.24, 0.05, 0.065);
  cyl(turret, shade, 0.545, 0.89, -0.23, 0.367, 0.075);
  cyl(turret, team, 0.545, 0.946, -0.23, 0.321, 0.055);
  box(turret, steel, 0.545, 0.988, -0.23, 0.23, 0.05, 0.065);
  for (const s of sides) {
    box(turret, black, s * 0.56, 0.9, 0.71, 0.35, 0.096, 0.15);
    box(turret, edge, s * 0.56, 0.96, 0.71, 0.36, 0.034, 0.16);
  }
  // Wide cast mantlet, stepped sleeve and twin baffles at the original muzzle.
  box(turret, shade, 0, 0.45, 1.27, 1.95, 0.79, 0.32);
  cyl(turret, team, 0, 0.45, 1.33, 0.386, 1.86, "x", 12);
  cyl(turret, shade, 0, 0.39, 1.746, 0.276, 0.34, "z");
  cyl(gun, steel, 0, 0.39, 2.14, 0.195, 0.65, "z", 16, 0.153);
  cyl(gun, 0x404852, 0, 0.39, 3.45, 0.131, 2.1, "z", 16, 0.099);
  cyl(gun, edge, 0, 0.39, 2.433, 0.166, 0.09, "z");
  cyl(gun, black, 0, 0.39, 4.53, 0.135, 0.49, "z");
  for (const z of [4.33, 4.54, 4.735])
    cyl(gun, steel, 0, 0.39, z, 0.184, 0.098, "z", 12);
  box(gun, steel, 0, 0.39, 4.53, 0.144, 0.345, 0.42);
  cyl(gun, black, 0, 0.39, 4.79, 0.113, 0.021, "z");
  for (const [part, group] of batches) {
    for (const [mat, { positions, colors }] of group) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      part.add(new T.Mesh(geo, mat));
    }
  }

  // One instance carries both tracks' shoes, linked by the same axle.
  const { count, straight, radius } = tankBelt;
  const half = straight + pi * radius;
  const tracks = new T.InstancedMesh(shoe.children[0].geometry, fixed, count);
  chassis.add(tracks);
  const step = new T.Matrix4();
  tracks.boundary = new Uint8Array(count);
  function moveTracks(distance, boundaryOnly = false) {
    tracks.travel = distance % (2 * half);
    for (let i = 0; i < count; i++) {
      const d = (distance + (i * 2 * half) / count) % (2 * half);
      const side = d < half ? 1 : -1;
      const u = d % half;
      // Straight shoes have identical rotations. Only the two end shoes
      // can contribute to a linear support or recoil pivot extremum.
      const gap = 2 * half / count;
      tracks.boundary[i] = u <= gap || u >= straight - gap;
      if (boundaryOnly && !tracks.boundary[i]) continue;
      const angle = Math.max(0, u - straight) / radius;
      // Keep the edge of each rigid pad above ground as it rounds the wheel.
      const contact = 0.084 * Math.abs(Math.cos(angle)) + 0.065 * Math.sin(angle);
      const y = Math.max(contact, 0.481 + side * radius * Math.cos(angle));
      const z = side * (Math.min(u, straight) - straight / 2 + radius * Math.sin(angle));
      step.makeRotationX(angle + (side < 0 ? pi : 0)).setPosition(0, y, z);
      tracks.setMatrixAt(i, step);
    }
    tracks.instanceMatrix.needsUpdate = true;
    for (const { part, r } of wheels) part.rotation.x = distance / r;
  }
  // Project all shoes onto world up. The lowest corner on either track
  // becomes the pivot, including when firing broadside or diagonally.
  function pivotDistance(x, z, slope) {
    let distance = 0;
    const m = tracks.instanceMatrix.array;
    for (let i = 0; i < count * 16; i += 16) {
      if (!tracks.boundary[i/16]) continue;
      const up = m[i + 5] + slope * z * m[i + 6];
      const forward = m[i + 9] + slope * z * m[i + 10];
      for (const [width, y, height, depth] of pads) {
        const extent = Math.abs(x) * (1.426 + width / 2) - z * m[i + 14];
        const bottom = m[i + 13] + up * y - (Math.abs(up) * height + Math.abs(forward) * depth) / 2;
        distance = Math.max(distance, extent - bottom / slope);
      }
    }
    return distance * scale;
  }
  moveTracks(0);
  const flash = make(gun, 0, 0.39, 4.79);
  function flame(color, r, h, z) {
    const mesh = new T.Mesh(new T.ConeGeometry(r, h, 8), new T.MeshBasicMaterial({ color }));
    mesh.rotation.x = pi / 2;
    mesh.position.z = z;
    flash.add(mesh);
    return mesh;
  }
  flame(0xffaa24, 0.35, 1.35, 0.74);
  flame(0xfffcd6, 0.293, 1.73, 0.865);
  for (const s of sides) {
    const jet = flame(0xffdf57, 0.18, 0.95, 0.33);
    jet.rotation.y = s * 0.94;
    jet.position.x = s * 0.35;
  }
  flash.visible = false;
  const axis = new T.Vector3();
  const local = {};
  function update({
    time = 0,
    wheelsState = local,
    gpuTracks = false,
    moving = false,
    fire = 0,
    shotAge = Infinity,
    turretKick = 0,
    aim = 0,
    color = 0xffffff,
  }) {
    paints.color.setHex(color);
    turret.rotation.y = aim;
    const age = shotAge >= 0 ? shotAge : Infinity;
    const kick = (3 / scale) * turretKick;
    const x = Math.sin(aim),
      z = Math.cos(aim);
    turret.position.set(-x * kick, 1.56, 0.25 - z * kick);
    flash.visible = fire > 0.84;
    flash.scale.setScalar(0.55 + Math.max(0, fire - 0.84) * 4);
    const dt = Math.max(0, time - (wheelsState.lastTime ?? 0));
    wheelsState.lastTime = time;
    wheelsState.travel ??= 0;
    if (moving) wheelsState.travel += dt * 4.8;
    moveTracks(wheelsState.travel, gpuTracks);
    const slope = hullSlope(age);
    const pitch = Math.atan(slope);
    chassis.quaternion.setFromAxisAngle(axis.set(-z, 0, x), pitch);
    const pivot = slope > 1e-8 ? pivotDistance(x, z, slope) : 0;
    const shift = pivot * (Math.cos(pitch) - 1);
    chassis.position.set(x * shift, pivot * Math.sin(pitch), z * shift);
    hull.position.y = moving ? 0.016 * Math.sin(time * 25) : 0;
    hull.rotation.x = moving ? 0.009 * Math.cos(time * 17) : 0;
  }
  return { root, update, muzzle: flash };
}
