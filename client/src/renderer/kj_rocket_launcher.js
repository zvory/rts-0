import { hullCoordinates } from "./vehicle_damage.js";
import { frontWheelYaw } from "./wheel_steering.js";
import { progress, arc, scorch } from "./kj_car_wreck.js";

// Kriegsia rocket truck candidate. Y is height, +Z is forward. All distances are world pixels.
export function build(T, kind, mergeGeometries) {
  const root = new T.Group();
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
  const metal = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.35 });
  const windows = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });
  const paint = new T.MeshStandardMaterial({ roughness: 0.68 });
  paint.userData.teamPaint = true;
  const black = 0x17191c,
    rubber = 0x24272a,
    steel = 0x505961,
    edge = 0x98a1a1,
    ivory = 0xf4e8c8,
    amber = 0xffb635,
    glass = 0x244356,
    sides = [-1, 1],
    half = Math.PI / 2;
  function add(parent, object, x, y, z) {
    parent.add(object);
    object.position.set(x, y, z);
    return object;
  }
  function group(p, x = 0, y = 0, z = 0) {
    return add(p, new T.Group(), x, y, z);
  }
  // Bake only rigid neighbors. Paint stays independent so the scratch rig
  // can change team and scorch state without touching vertex colors.
  function mesh(parent, color, geometry, x, y, z) {
    const material = color === paint ? paint : color === glass ? windows
      : color === edge || color === steel ? metal : fixed;
    if (material.vertexColors) {
      const rgb = new T.Color(color);
      const colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
      geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    }
    return add(parent, new T.Mesh(geometry, material), x, y, z);
  }
  function consolidate(parent) {
    const sets = new Map();
    for (const part of [...parent.children]) {
      if (!part.isMesh) continue;
      part.updateMatrix();
      const g = part.geometry.applyMatrix4(part.matrix);
      // Beveled panels are triangle lists. Keep indexed primitives compact.
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      if (!sets.has(part.material)) sets.set(part.material, []);
      sets.get(part.material).push(g);
      parent.remove(part);
    }
    for (const [material, parts] of sets) {
      parent.add(new T.Mesh(mergeGeometries(parts), material));
      for (const geometry of parts) geometry.dispose();
    }
  }
  // Repeated assemblies use one shared shape per finish, with a separate
  // pose and visibility for every wheel and round.
  let nextShape = 0;
  function repeated(parent) {
    consolidate(parent);
    return parent.children.map(part => {
      const shape = { id: nextShape++, copies: 0 };
      return target => {
        const copy = new T.Mesh(part.geometry, part.material);
        copy.userData.batchPart = shape;
        shape.copies++;
        target.add(copy);
      };
    });
  }
  function box(p, c, x, y, z, w, h, d, r = 0) {
    if (!r) return mesh(p, c, new T.BoxGeometry(w, h, d), x, y, z);
    const a = w / 2 - r,
      b = h / 2 - r;
    return polygon(
      p,
      c,
      x,
      y,
      z,
      [
        [-a, -b],
        [a, -b],
        [a, b],
        [-a, b],
      ],
      d,
      r,
    );
  }
  function polygon(p, c, x, y, z, points, d, r) {
    const shape = new T.Shape(points.map(([u, v]) => new T.Vector2(u, v)));
    const g = new T.ExtrudeGeometry(shape, {
      depth: d - 2 * r,
      bevelSize: r,
      bevelThickness: r,
      bevelSegments: 2,
    });
    g.translate(0, 0, r - d / 2);
    return mesh(p, c, g, x, y, z);
  }
  function tube(p, c, x, y, z, r, h, axis = "y", top = r, n = 16) {
    const m = mesh(p, c, new T.CylinderGeometry(top, r, h, n), x, y, z);
    if (axis === "x") m.rotation.z = -half;
    if (axis === "z") m.rotation.x = half;
    return m;
  }
  // The cab and rack ride together until the rack detaches in a wreck.
  const body = group(root),
    chassis = group(body),
    wheels = [],
    rounds = [];
  box(chassis, black, 0, 5, 0, 12, 3.6, 46, 0.4);
  box(chassis, steel, 0, 9, -9, 18, 1.3, 30, 0.3);
  box(chassis, paint, 0, 10, 9, 16, 8, 9, 0.8);
  box(chassis, glass, 0, 15.2, 8.8, 15.5, 5.4, 8.6, 0.95);
  box(chassis, black, 0, 17.3, 8.8, 16.3, 0.7, 9.6, 0.2);
  box(chassis, paint, 0, 18, 8.8, 16.8, 1.3, 10.2, 0.55);
  box(chassis, steel, 0, 18.68, 8.8, 7, 0.5, 5, 0.2);
  box(chassis, paint, 0, 19, 8.8, 6.4, 0.5, 4.4, 0.2);
  // Divided windshield, bonnet and vertical radiator grille.
  box(chassis, paint, 0, 15.2, 13.1, 0.55, 4.6, 0.45);
  box(chassis, paint, 0, 10, 18, 10.6, 6.5, 10.5, 1.2);
  box(chassis, steel, 0, 9.7, 23, 9, 6, 0.85, 0.35);
  box(chassis, black, 0, 9.7, 23.46, 8, 5, 0.2);
  for (const x of [-2.5, 0, 2.5]) box(chassis, edge, x, 9.7, 23.62, 0.7, 4.9, 0.23);
  box(chassis, steel, 0, 5.1, 23.6, 19, 1.5, 1.5, 0.3);
  for (const s of sides) {
    for (const z of [5.2, 12.4]) box(chassis, paint, s * 7.35, 15, z, 1, 5, 1.3, 0.25);
    box(chassis, paint, s * 7.85, 15, 8, 0.45, 5, 0.5);
    box(chassis, steel, s * 8, 4.8, 8, 3, 0.6, 7, 0.2);
    box(chassis, steel, s * 9, 13, 12, 3, 0.35, 0.4);
    box(chassis, black, s * 10.5, 14, 12, 1.6, 2.7, 0.85, 0.28);
    box(chassis, paint, s * 7.35, 9.4, 17.8, 5, 1.6, 11, 0.62);
    box(chassis, paint, s * 8, 9.5, -13, 3.6, 1.5, 20, 0.4);
    box(chassis, paint, s * 7.5, 6, -0.5, 3.4, 4, 7, 0.5);
    tube(chassis, black, s * 7.1, 11, 21.6, 1.25, 2.3, "z");
    tube(chassis, ivory, s * 7.1, 11, 22.8, 1, 0.3, "z");
    box(chassis, 0xb13219, s * 7, 8, -24, 0.95, 1, 0.5);
    const wheel = new T.Group();
    tube(wheel, black, 0, 0, 0, 4.2, 3.8, "x");
    tube(wheel, rubber, s * 1.98, 0, 0, 2.55, 0.35, "x", 2.55, 10);
    tube(wheel, paint, s * 2.25, 0, 0, 1.28, 0.6, "x", 1.28, 8);
    const wheelParts = repeated(wheel);
    for (const z of [-18, -8.6, 17.8]) {
      const w = group(root, s * 7.75, 4.2, z);
      wheels.push({ w, s, z });
      for (const attach of wheelParts) attach(w);
    }
  }
  // Spare tire secured behind the cab.
  tube(chassis, black, 0, 10.95, 0.5, 3.5, 2.6);
  tube(chassis, steel, 0, 12.3, 0.5, 2, 0.25);
  tube(chassis, paint, 0, 12.55, 0.5, 0.8, 0.32);
  for (const s of sides) {
    box(chassis, steel, s * 7, 5.7, -23.5, 4.4, 4, 0.5);
    box(chassis, amber, s * 8.7, 9.4, 22.9, 1, 0.85, 0.65, 0.15);
  }
  tube(chassis, rubber, 0, 10.6, -14.2, 7, 2);
  const turn = group(chassis, 0, 11, -14.2);
  for (const s of sides) {
    polygon(
      turn,
      steel,
      s * 5,
      0,
      0,
      [
        [-5, -0.3],
        [-1, 5],
        [1, 5],
        [5, -0.3],
      ],
      1.4,
      0.25,
    ).rotation.y = half;
    tube(turn, edge, s * 5, 5, 0, 1.35, 2, "x");
  }
  const rack = group(body, 0, 16, -14.2);
  for (const s of sides) {
    box(rack, paint, s * 8.75, 0.65, 0, 0.7, 1.65, 29.8, 0.2);
  }
  rack.rotation.x = -0.31;
  for (const z of [-13, -5, 5, 13]) box(rack, steel, 0, 0, z, 18, 1, 1.3, 0.15);
  const round = new T.Group();
  tube(round, 0x666b4b, 0, 0, -0.8, 1.08, 7, "z", 1.08, 8);
  tube(round, amber, 0, 0, 2.12, 1.11, 0.64, "z", 1.11, 8);
  tube(round, 0x343834, 0, 0, 3.65, 1.09, 1.92, "z", 0.13, 8);
  tube(round, black, 0, 0, -4.28, 0.95, 0.6, "z", 0.71, 8);
  box(round, 0x343834, 0, 0, -3.5, 0.2, 2.68, 1.45);
  const rocketParts = repeated(round);
  for (let i = 0; i < 6; i++) {
    const x = 2.85 * (i - 2.5);
    box(rack, black, x, 0.9, 0, 2.6, 0.8, 30);
    for (const s of sides) box(rack, edge, x + s * 1.13, 1.55, 0, 0.33, 0.58, 30);
    for (let j = 0; j < 3; j++) {
      // Match the sprite rack: the six rounds nearest the cab launch first.
      const rocket = group(rack, x, 2.35, 9.75 * (1 - j));
      rounds[j * 6 + i] = rocket;
      rocket.name = "round";
      for (const attach of rocketParts) attach(rocket);
    }
  }
  consolidate(chassis);
  // Only the cab and chassis carry impacts. Shared wheels, launcher rails
  // and ammunition retain their compact indexed geometry and firing poses.
  let windshield;
  for (const part of chassis.children) {
    if (!part.isMesh) continue;
    if (part.material === windows) windshield = part;
    const source = part.geometry;
    part.geometry = source.toNonIndexed();
    source.dispose();
    hullCoordinates(T, part.geometry, chassis, chassis, 10, 24, 9.5);
  }
  consolidate(turn);
  consolidate(rack);
  const flash = group(rack, 0, 2.35, 15);
  const flame = new T.MeshStandardMaterial({ color: 0xff801b, emissive: 0xff7510 });
  const core = new T.MeshStandardMaterial({ color: 0xffefbf, emissive: 0xffefbf });
  add(flash, new T.Mesh(new T.CylinderGeometry(0.08, 1.62, 7, 10), flame), 0, 0, 3).rotation.x = half;
  add(flash, new T.Mesh(new T.CylinderGeometry(0.18, 1.78, 4, 10), core), 0, 0, 1.5).rotation.x = half;
  flash.visible = false;
  function update({
    wreckMs, wheelTravel = 0, curvature = 0, ridePitch = 0, rideRoll = 0,
    aim = 0, fire = 0, color = 0x6d89b8, rocketRackCount, wear = 0, hitSide = 1,
  }) {
    const ms = wreckMs ?? 0;
    windshield.visible = wear < 2;
    const brightness = scorch(paint, color, ms);
    fixed.color.setScalar(brightness);
    metal.color.setScalar(brightness);
    windows.color.setScalar(brightness);
    // Pivot at axle height and ease out the last lean as the wreck takes over.
    const ride = 1 - progress(ms, 100);
    body.rotation.set(-ridePitch * ride, 0, -rideRoll * ride);
    body.position.set(0, -4.2, 0).applyQuaternion(body.quaternion);
    body.position.y += 4.2;
    const buck = progress(ms, 395);
    chassis.position.y = 5 * arc(buck) - 1.4 * buck;
    chassis.rotation.x = 0.24 * arc(buck) - 0.073 * buck;
    for (const { w, s, z } of wheels) {
      const t = z === -18 ? progress(ms, 540 + 80 * s) : 0;
      w.position.set(s * (7.75 + 18 * t), 4.2 + 12 * arc(t) - 2.3 * t, z - (8 + 6 * s) * t);
      // Use the midpoint of the tandem rear axles as the steering reference.
      const yaw = z > 0 ? frontWheelYaw(curvature, w.position.x, z + 13.3) : 0;
      const bend = s === hitSide && z > 0 ? Math.max(0, wear - 1) * .23 : 0;
      w.rotation.set(wheelTravel / 4.2 - 6 * t, yaw + s * t, s * (half * t + bend), "YZX");
    }
    turn.rotation.y = aim;
    // The entire rack tumbles clear of the cradle and slams down inverted.
    const toss = progress(ms, 735, 40);
    const bounce = arc(progress(ms, 215, 775));
    rack.position.set(24 * toss - 0.72 * fire * Math.sin(aim), 16 + chassis.position.y * (1 - toss) + 26 * arc(toss)
      - (rocketRackCount === 0 ? 14.15 : 12.4) * toss + 3 * bounce, -14.2 - 6 * toss - 0.72 * fire * Math.cos(aim));
    rack.rotation.set(-0.31 * (1 - toss) + 0.53 * arc(toss),
      aim * (1 - toss) + 0.22 * toss, Math.PI * toss + 0.21 * bounce, "YXZ");
    const spent = 18 - Math.max(0, Math.min(18, Math.round(rocketRackCount ?? 18)));
    rounds.forEach((r, i) => (r.visible = i >= spent));
    flash.visible = wreckMs == null && fire > 0.84;
    flash.position.x = rounds[Math.max(0, spent - 1)].position.x;
  }
  return { root, lights: [chassis, 7.1, 11, 23], update };
}
