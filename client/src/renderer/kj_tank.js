import { hullCoordinates } from "./vehicle_damage.js";
import { machineGun } from "./kj_machine_gun.js";
import { tankShadowMesh } from "./tank_shadow_mesh.js";
import { tankBelt } from "./tank_tracks.js";
import { tankRockAngle } from "./tank_recoil.js";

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
  const skirts = [];
  const radiators = [];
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
  turret.visible = kind !== "assembly";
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
  function axle(z, r, x, y, width) {
    const part = make(chassis, 0, y, z);
    wheels.push({ part, r, y, z });
    for (const s of sides) {
      const face = x + width / 2;
      cyl(part, tire, s * x, 0, 0, r, width, "x", 12);
      cyl(part, steel, s * face, 0, 0, r * 0.74, 0.055, "x");
      cyl(part, black, s * (face + 0.03), 0, 0, r * 0.56, 0.02, "x");
      cyl(part, edge, s * (face + 0.05), 0, 0, r * 0.33, 0.06, "x");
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
  // One solid pad spans the former tread and raised strips. Keep the
  // outer contact surface and the articulated belt's original pitch.
  for (const s of sides) {
    box(shoe, 0x383943, s * 1.426, 0.0195, 0, 0.7, 0.129, 2 * tankBelt.halfDepth);
  }

  // Tiger I candidate. Keep the running gear, ring and bore on the original rig.
  plate(hull, shade, [0.59, 2.27, 5.12, 0.08], [1.04, 2.39, 5.87, 0.08]);
  plate(hull, team, [0.99, 3.32, 5.78, 0.055], [1.49, 3.32, 5.65, 0.055, -0.045]);
  for (const s of sides) {
    // Four skirt panels and separate front mudguards.
    for (let i = 0; i < 4; i++) {
      const panel = make(hull, s * 1.74, 1.14, (i - 1.5) * 1.24);
      panel.userData.hullPanel = true;
      skirts.push({ panel, rest: panel.position.clone(), s, i });
      box(panel, team, 0, 0, 0, 0.09, 0.39, 1.21, 0, 0, -s * 0.37);
    }
    box(hull, shade, s * 1.43, 1.03, 2.72, 0.78, 0.12, 0.66, 0.21);
    box(hull, team, s * 1.43, 1.095, 2.72, 0.76, 0.05, 0.64, 0.21);
    lamp(s * 1.36, 1.32, 2.79, 0.124);
    // Paired radiator grilles flanking a central engine cover.
    for (const z of [-2.42, -1.63]) {
      const grille = make(hull, s * 1.055, 1.5, z);
      grille.userData.hullPanel = true;
      radiators.push({ grille, s, z });
      box(hull, black, s * 1.055, 1.5, z, 0.96, 0.05, 0.71);
      for (let i = -2; i <= 2; i++)
        box(grille, steel, 0, 0.035, i * 0.129, 0.87, 0.045, 0.066, -0.3);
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
  if (kind === "assembly") {
    cyl(hull, steel, 0, 1.57, 0.25, 1.17, 0.08, "y", 32);
    cyl(hull, black, 0, 1.616, 0.25, 0.95, 0.025, "y", 32);
    box(hull, steel, 0, 1.645, 0.25, 0.12, 0.055, 1.86);
  }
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
  // A fixed post on the cupola carries the freely rotating fork.
  cyl(turret, black, -0.51, 1.38, -0.39, 0.082, 0.32);
  const pintle = make(turret, -0.51, 1.57, -0.39);
  pintle.scale.setScalar(0.66);
  const mg = machineGun(T, pintle, { make, box, cyl, black, steel });

  for (const [part, group] of batches) {
    for (const [mat, { positions, colors }] of group) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      if (part === turret) hullCoordinates(T, geo, part, turret, 1.25, 1.45, .51, true);
      else if (part !== shoe) hullCoordinates(T, geo, part, hull, 1.8, 3, 1.18);
      part.add(new T.Mesh(geo, mat));
    }
  }

  // One instance carries both tracks' shoes, linked by the same axle.
  const { count, straight, radius } = tankBelt;
  const half = straight + pi * radius;
  const tracks = new T.InstancedMesh(shoe.children[0].geometry, fixed, count);
  const belts = make(chassis);
  belts.add(tracks);
  const step = new T.Matrix4();
  tracks.boundary = new Uint8Array(count);
  function moveTracks(distance, boundaryOnly = false) {
    // Wrap reverse travel like GLSL mod so CPU contacts match the rendered belt.
    tracks.travel = distance % (2 * half);
    if (tracks.travel < 0) tracks.travel += 2 * half;
    for (let i = 0; i < count; i++) {
      const d = (tracks.travel + (i * 2 * half) / count) % (2 * half);
      const side = d < half ? 1 : -1;
      const u = d % half;
      // Straight shoes have identical rotations. Only the two end shoes
      // can contribute to a linear picking extremum.
      const gap = 2 * half / count;
      tracks.boundary[i] = u <= gap || u >= straight - gap;
      if (boundaryOnly && !tracks.boundary[i]) continue;
      const angle = Math.max(0, u - straight) / radius;
      // Keep the edge of each rigid pad above ground as it rounds the wheel.
      const contact = 0.084 * Math.abs(Math.cos(angle)) + tankBelt.halfDepth * Math.sin(angle);
      const y = Math.max(contact, 0.481 + side * radius * Math.cos(angle));
      const z = side * (Math.min(u, straight) - straight / 2 + radius * Math.sin(angle));
      step.makeRotationX(angle + (side < 0 ? pi : 0)).setPosition(0, y, z);
      tracks.setMatrixAt(i, step);
    }
    tracks.instanceMatrix.needsUpdate = true;
    for (const { part, r } of wheels) part.rotation.x = distance / r;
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
  // A single rig feeds many palette rows. Sample from rest even when time
  // jumps backwards or two consecutive rows use different wreck variants.
  let wrecked = false;
  function resetWreck() {
    fixed.color.setScalar(1);
    hull.position.set(0, 0, 0);
    turret.position.set(0, 1.56, 0.25);
    turret.rotation.set(0, 0, 0);
    gun.rotation.set(0, 0, 0);
    gun.position.set(0, 0, 0);
    belts.position.set(0, 0, 0);
    belts.rotation.set(0, 0, 0);
    belts.scale.setScalar(1);
    for (const { part, y, z } of wheels) part.position.set(0, y, z);
    for (const { panel, rest } of skirts) {
      panel.position.copy(rest);
      panel.rotation.set(0, 0, 0);
    }
  }
  const phase = t => Math.min(1, Math.max(0, t));
  const arc = t => 4 * t * (1 - t);
  function dipBarrel(pitch) {
    gun.rotation.x = pitch;
    gun.position.y = 0.39 * (1 - Math.cos(pitch)) + 1.82 * Math.sin(pitch);
    gun.position.z = 1.82 * (1 - Math.cos(pitch)) - 0.39 * Math.sin(pitch);
  }
  function settle(ms, variant) {
    // The running gear stays planted. Both springs give way together,
    // the nose goes first, or one side sags before the other catches up.
    const nose = variant === 1;
    const lean = variant === 2;
    const duration = nose ? 230 : lean ? 340 : 420;
    const fall = phase(ms / duration);
    const rebound = arc(phase((ms - duration) / 165));
    const drop = fall * fall - 0.14 * rebound;
    hull.position.y = -(nose ? 0.26 : lean ? 0.29 : 0.38) * drop;
    hull.rotation.x = (nose ? 0.095 : 0.025) * drop;
    hull.rotation.z = lean ? -0.13 * drop : 0;
    const delay = nose ? 210 : lean ? 70 : 310;
    const dip = phase((ms - delay) / 380);
    dipBarrel((nose ? 0.19 : lean ? 0.26 : 0.23) * dip * dip
      - 0.026 * arc(phase((ms - delay - 380) / 130)));
    paints.color.multiplyScalar(1 - 0.55 * phase(ms / 710));
    fixed.color.setScalar(1 - 0.35 * phase(ms / 710));
  }
  function wreck(ms, variant, aim) {
    const burn = phase((ms - 40) / (variant === 0 ? 430 : 650));
    paints.color.lerp({ r: 0.024, g: 0.022, b: 0.023 }, burn * (variant ? 0.94 : 1));
    fixed.color.setScalar(1 - 0.72 * burn);
    flash.visible = false;
    chassis.position.set(0, 0, 0);
    hull.quaternion.identity();
    gun.position.z = 0;
    if (variant === 0) {
      // Magazine blast lifts the entire armored body off the running gear.
      // The ring shears and the turret keeps climbing after the hull drops.
      const lift = phase(ms / 600);
      const toss = phase(ms / 890);
      const bounce = arc(phase((ms - 600) / 205));
      hull.position.set(-0.69 * lift, 2.15 * arc(lift) + 0.32 * bounce - 0.22 * lift, -0.55 * lift);
      hull.rotation.set(0.23 * arc(lift), -0.36 * lift, 0.19 * lift);
      turret.position.set(1.26 * toss, 1.56 + 4.3 * arc(toss) - hull.position.y, 0.25 + 0.63 * toss);
      turret.rotation.set(-0.24 * arc(toss), aim + 2.37 * toss, -0.52 * toss);
    } else if (variant === 1) {
      // The thrown belts slew sideways. Axles walk out in sequence from
      // front to rear and the unsupported hull digs into the ground.
      const skid = phase(ms / 620);
      const drop = phase((ms - 100) / 360);
      belts.position.set(0.88 * skid, 0.54 * arc(skid), 0.83 * skid);
      belts.rotation.y = -0.49 * skid;
      belts.scale.set(1 + 0.34 * skid, 1 - 0.72 * skid, 1);
      for (const { part, z } of wheels) {
        const roll = phase((ms - (2.36 - z) * 65) / 630);
        part.position.set(-roll * (0.9 + z * 0.44), 0.481 + 0.63 * arc(roll) - 0.09 * roll, z + roll * z * 0.62);
        part.rotation.x += roll * z * 1.62;
      }
      hull.position.set(-0.31 * skid, -0.47 * drop * drop + 0.12 * arc(phase((ms - 460) / 170)), -0.38 * skid);
      hull.rotation.set(0.12 * drop, 0.25 * skid, -0.23 * drop);
      turret.rotation.y += 0.78 * skid;
    } else {
      // Turret tips over the side of its ring. Hinge the broken barrel
      // around its sleeve, keeping the breech in place as the muzzle falls.
      const slip = phase(ms / 710);
      const buckle = phase((ms - 170) / 510);
      const pitch = 0.46 * buckle * buckle - 0.09 * arc(phase((ms - 680) / 235));
      turret.position.set(-1.48 * slip, 1.56 + 0.57 * arc(slip) - 0.59 * slip * slip, 0.25 - 0.71 * slip);
      turret.rotation.set(0, aim - 1.25 * slip, 0.83 * slip * slip);
      dipBarrel(pitch);
    }
    // Detached skirts fly in chassis space, independent of hull pitch.
    inverseHull.copy(hull.quaternion).invert();
    for (const { panel, rest, s, i } of skirts) {
      if (variant === 2 && s > 0) continue;
      const delay = variant === 0 ? 0 : variant === 1 ? (3 - i) * 65 : 220 + i * 55;
      const t = phase((ms - delay) / (580 + i * 61 + s * 42));
      if (!t) continue;
      panel.position.set(rest.x + s * (1.3 + i * 0.44) * t,
        rest.y + (1.12 + i * 0.38) * arc(t) - 1.04 * t, rest.z * (1 + 0.77 * t));
      panel.position.sub(hull.position).applyQuaternion(inverseHull);
      panel.rotation.set(2 * pi * t, s * (i - 1.4) * t, s * (pi * 1.5 + 0.37) * t);
      panel.quaternion.premultiply(inverseHull);
    }
  }
  const inverseHull = new T.Quaternion();
  // The shared rig is posed repeatedly. Adjacent rows with the same
  // damage reuse the panel pose, including the common intact case.
  let lastDamage = null;
  function posePanels(wear, hitSide) {
    for (const { panel, s, i } of skirts) {
      const severity = s === hitSide ? wear : 0;
      panel.visible = !(severity >= 2 && i === 1 || severity >= 3 && i === 3);
      panel.rotation.x = severity >= 2 && i === 0 ? -.25 : 0;
      panel.rotation.z = severity >= 3 && i === 2 ? s * .82 : 0;
    }
    for (const { grille, s, z } of radiators) {
      const bend = s === hitSide && z < -2 ? Math.max(0, wear - 1) : 0;
      grille.position.y = 1.5 + bend * .19;
      grille.rotation.set(bend * .37, s * bend * .21, s * bend * .14);
    }
  }
  function update({
    time = 0,
    wheelTravel = 0,
    ridePitch = 0,
    rideRoll = 0,
    gpuTracks = false,
    moving = false,
    fire = 0,
    shotAge = Infinity,
    turretKick = 0,
    aim = 0,
    pintleAim = aim,
    pintlePitch = 0,
    pintleFire = 0,
    color = 0xffffff,
    wreckMs,
    wreckVariant = 0,
    quietWreck = false,
    wear = 0, hitSide = 1,
  }) {
    if (wrecked) {
      resetWreck();
      lastDamage = null;
    }
    const damage = wear < 2 ? 0 : hitSide * wear;
    if (damage !== lastDamage) {
      posePanels(wear, hitSide);
      lastDamage = damage;
    }
    wrecked = Number.isFinite(wreckMs);
    paints.color.setHex(color);
    turret.rotation.y = aim;
    // Both angles are hull-relative. Cancel the parent turret's yaw.
    // Tilt around the fork's local axle so recoil stays on the bore.
    pintle.rotation.set(pintlePitch, pintleAim - aim, 0, "YXZ");
    mg.gun.position.z = -0.21 * pintleFire;
    mg.flash.visible = pintleFire > 0.65;
    mg.flash.rotation.z = time * 28;
    const age = shotAge >= 0 ? shotAge : Infinity;
    // The barrel slides through the mantlet. Keep the turret on its ring.
    gun.position.z = -(8 / scale) * turretKick;
    const x = Math.sin(aim),
      z = Math.cos(aim);
    // Let the barrel lead by two ticks, then recover on the same clock.
    // Chassis translation is in world pixels, outside its model scale.
    const impulse = Math.min(1, age / 0.065);
    const rollback = 4.5 * impulse * (2 - impulse) * turretKick;
    chassis.position.set(-x * rollback, 0, -z * rollback);
    flash.visible = fire > 0.84;
    flash.scale.setScalar(0.55 + Math.max(0, fire - 0.84) * 4);
    moveTracks(wheelTravel / scale, gpuTracks);
    // Rotate only the sprung body, leaving both belts and wheels grounded.
    hull.position.y = moving ? 0.016 * Math.sin(time * 25) : 0;
    hull.quaternion.setFromAxisAngle(axis.set(-z, 0, x), tankRockAngle(age));
    if (!wrecked) {
      if (ridePitch) hull.rotateX(-ridePitch);
      if (rideRoll) hull.rotateZ(-rideRoll);
    }
    if (wrecked && quietWreck) settle(wreckMs, wreckVariant);
    else if (wrecked) wreck(wreckMs, wreckVariant, aim);
  }
  const projectedCasters = () => tankShadowMesh(T, chassis, hull, turret, gun);
  const pintleHeight = scale * (turret.position.y + pintle.position.y + mg.flash.position.y * pintle.scale.y);
  return { root, lights: [hull, 1.36, 1.32, 2.90], update, projectedCasters, muzzle: flash, pintleMuzzle: mg.flash, pintleHeight };
}
