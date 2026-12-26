import { createBuildingInterior } from "./building_interior.js";
import { trainingPaint } from "./building_palettes.js";
import { productionActive } from "./production_activity.js";
import { fieldBuilding } from "./field_building.js";
export function build(T, stage, surfaces) {
  const school = new T.Group();
  const interior = stage ? null : createBuildingInterior(T, school);
  const { mats, mesh, box, rod, combine, rand, texture, finish } =
    fieldBuilding(T, school, trainingPaint.seed, surfaces);
  for (const args of trainingPaint.finishes) finish(...args);
  mats.paper = new T.MeshStandardMaterial({ color: 0xe9dfbd });
  function crate(x, y, z, w, h, d, p) {
    box(x, y, z, w, h, d, "wood", p);
    for (let i of [-1, 1]) {
      box(x + i * w * 0.37, y, z, 0.071, h + 0.038, d + 0.036, "dark", p);
      box(x, y + h * 0.5 + 0.018, z + i * d * 0.43, w, 0.045, 0.063, "wood", p);
    }
    box(x, y, z + d * 0.5 + 0.008, w * 0.24, h * 0.31, 0.018, "trim", p);
  }
  // The firing range shares a low partition with the cutaway classroom.
  box(-2.4, 0.015, 0, 6.68, 0.12, 9.52, "sand");
  box(-2.4, 1.03, -4.56, 6.68, 2.06, 0.57, "wood");
  box(-2.4, 2.12, -4.56, 6.74, 0.16, 0.66, "wall");
  for (let i = 0; i <= 4; i++) {
    const x = -5.6 + 1.6 * i;
    box(x, 0.22, -0.18, 0.105, 0.36, 8.2, "wood");
    box(x, 0.42, -0.18, 0.12, 0.055, 8.2, "wall");
    box(x, 1.07, -4.22, 0.14, 2.08, 0.13, "dark");
    box(x, 1.25, 3.84, 0.17, 2.5, 0.17, "blue");
    box(x, 0.25, 3.84, 0.34, 0.5, 0.34, "wall");
    box(x, 2.21, 3.84, 0.24, 0.27, 0.23, "dark");
    box(x, 2.35, 3.14, 0.13, 0.16, 1.76, "wood");
    rod([x, 1.76, 3.82], [x, 2.4, 3.18], 0.064, "steel");
  }
  box(-2.4, 2.51, 3.14, 6.86, 0.17, 1.78, "roof").rotation.x = 0.11;
  box(-2.4, 2.33, 4.04, 6.85, 0.32, 0.12, "blue");
  box(-2.4, 2.51, 4.04, 6.94, 0.072, 0.19, "steel");
  for (let i = 0; i <= 8; i++)
    box(
      -5.78 + i * 0.845,
      2.607,
      3.14,
      0.046,
      0.068,
      1.82,
      "steel",
    ).rotation.x = 0.11;

  const targets = [];
  for (let i = 0; i < 4; i++) {
    const x = -4.8 + 1.6 * i;
    box(x, 0.09, -0.02, 1.46, 0.055, 8.35, i % 2 ? "sand" : "wall");
    box(x, 0.14, 1.82, 1.4, 0.03, 0.09, "trim");
    box(x, 0.21, -3.34, 0.71, 0.2, 0.6, "dark");
    const target = new T.Group();
    targets.push(target);
    school.add(target);
    target.position.set(x, 0.29, -3.34);
    box(0, 0.76, 0, 0.13, 1.53, 0.16, "wood", target);
    box(0, 1.55, 0, 1.03, 1.38, 0.14, "dark", target);
    box(0, 1.55, 0.087, 0.93, 1.27, 0.052, "paper", target);
    box(0, 1.386, 0.122, 0.48, 0.62, 0.04, "ink", target);
    rod([0, 1.895, 0.119], [0, 1.895, 0.16], 0.19, "ink", target);
    box(0, 1.695, 0.14, 0.19, 0.23, 0.033, "ink", target);
    combine(target);
    box(x, 0.93, 3.21, 1.28, 0.13, 0.78, "wood");
    for (const sign of [-1, 1])
      box(x + sign * 0.45, 0.51, 3.21, 0.11, 0.83, 0.61, "dark");
    if (i === 1 || i === 3) crate(x + 0.24, 1.14, 3.29, 0.48, 0.28, 0.38);
  }

  // Preserve the chalk flecks and desk layouts after removing the tiny
  // bullet-hole meshes (three random coordinate pairs per target).
  for (let i = 0; i < targets.length * 6; i++) rand();

  // Open classroom. Lower the front wall enough to see all six desks.
  box(3.12, 0.14, 0.01, 4.54, 0.28, 9.66, "wall");
  for (let j = 0; j < 10; j++)
    box(3.12, 0.297, -4.27 + j * 0.95, 4.36, 0.052, 0.936, "trim");
  box(3.12, 1.49, -4.66, 4.54, 2.48, 0.34, "brick");
  box(3.12, 2.78, -4.66, 4.62, 0.12, 0.41, "wood");
  for (const x of [1, 5.25]) {
    box(x, 1.13, 0, 0.29, 1.91, 9.32, "brick");
    box(x, 2.12, 0, 0.34, 0.105, 9.4, "wood");
    for (const z of [-3, -1, 1, 3]) {
      box(x + 0.15, 0.99, z, 0.052, 1.21, 1.21, "dark");
      box(x + 0.19, 1.15, z, 0.042, 0.85, 0.98, "glass");
      if (interior) {
        box(x + 0.211, 1.15, z, 0.014, 0.84, 0.97, interior.softGlass, interior.group);
        if (x > 1) {
          interior.fan(x + 0.211, 1.57, z, 0.97, 4.1, -z * 0.32, true).rotation.y = Math.PI / 2;
          interior.spills.push([6.1, z, 3.1, 0.42]);
        }
      }
      box(x + 0.22, 1.15, z, 0.046, 0.88, 0.067, "dark");
      box(x + 0.22, 1.15, z, 0.046, 0.067, 1.09, "dark");
      box(x + 0.22, 0.69, z, 0.18, 0.085, 1.21, "trim");
    }
  }
  // Tilt the chalkboard toward the overhead camera.
  const chalk = texture((g, n) => {
    g.fillStyle = "#253831";
    g.fillRect(0, 0, n, n);
    g.fillStyle = "#fff5da";
    g.textAlign = "center";
    g.font = "bold 196px Arial";
    g.fillText("SHOOT", n / 2, 224, 474);
    g.fillText("ENEMY", n / 2, 449, 470);
    g.fillStyle = "#25383180";
    for (let j = 0; j < 2000; j++)
      g.fillRect(rand() * n, rand() * n, rand() * 4, rand() * 4);
  });
  const board = new T.Group();
  board.position.set(3.12, 1.77, -3.97);
  board.rotation.x = -0.55;
  school.add(board);
  box(0, 0, 0, 3.62, 1.93, 0.16, "wood", board);
  mesh(
    new T.PlaneGeometry(3.38, 1.71),
    new T.MeshBasicMaterial({ map: chalk }),
    0,
    0,
    0.086,
    board,
  );
  box(0, -0.93, 0.11, 3.58, 0.1, 0.31, "wood", board);
  box(1.19, -0.82, 0.14, 0.46, 0.1, 0.16, "trim", board);
  combine(board);
  for (const x of [2.15, 4.1])
    for (const z of [-2.51, -0.35, 1.81]) {
      box(x, 1.11, z, 1.32, 0.14, 0.76, "wood");
      box(x, 0.92, z, 1.21, 0.26, 0.64, "wood");
      for (const dx of [-0.52, 0.52])
        box(x + dx, 0.61, z, 0.11, 0.65, 0.59, "dark");
      box(x, 0.74, z + 0.73, 0.64, 0.12, 0.57, "wood");
      box(x, 0.55, z + 0.73, 0.49, 0.41, 0.45, "dark");
      box(x, 0.99, z + 0.99, 0.66, 0.56, 0.1, "wood");
      if (z < 0) {
        box(x - 0.23, 1.204, z, 0.37, 0.032, 0.47, "paper").rotation.y =
          (rand() - 0.5) * 0.6;
        box(x + 0.34, 1.224, z, 0.32, 0.085, 0.42, "board");
      }
    }
  for (const sign of [-1, 1]) {
    box(3.12 + sign * 1.44, 1.04, 4.61, 1.67, 1.62, 0.39, "blue");
    box(3.12 + sign * 0.64, 1.03, 4.83, 0.17, 1.79, 0.22, "wood");
    box(3.12 + sign * 0.64, 0.28, 4.83, 0.28, 0.56, 0.27, "wall");
  }
  box(3.12, 1.95, 4.61, 4.59, 0.24, 0.5, "blue");
  box(3.12, 2.1, 4.61, 4.68, 0.09, 0.56, "steel");
  box(3.12, 1.02, 4.6, 1.23, 1.72, 0.21, "dark");
  box(3.12, 0.14, 4.98, 1.44, 0.26, 0.5, "wall");
  if (interior) {
    // The open classroom exposes the floor between the desks.
    const floorGlow = new T.MeshBasicMaterial({ color: 0xffad4d, transparent: true, opacity: 0.53, depthWrite: false });
    mesh(new T.PlaneGeometry(3.93, 8.85), floorGlow, 3.12, 0.328, 0, interior.group).rotation.x = -Math.PI / 2;
    for (const z of [-2.1, 1.9]) {
      interior.pool(3.12, 0.33, z, 5.1, 6.5, 0.32);
      interior.spills.push([3.12, z, 4.3, 0.52]);
    }
    for (const dx of [-0.24, 0.24])
      box(3.12 + dx, 1.29, 4.71, 0.42, 0.72, 0.024, interior.warmGlass, interior.group);
    interior.fan(3.12, 1.65, 4.71, 0.9, 4.4, 0, true);
    interior.spills.push([3.12, 5.4, 3.3, 0.52]);
  }
  if (!stage) combine(school);
  const assemble = stage?.(school, combine);
  school.scale.setScalar(6.18);
  return {
    root: school,
    assemble,
    interior,
    update(time, color, entity) {
      mats.blue.color.setHex(color);
      // Counterweighted targets fold down and spring back one at a time.
      for (let i = 0; i < 4; i++) {
        const phase = (time + i * 1.5) % 6;
        const t = productionActive(entity) ? Math.max(0, Math.min(1, phase / 0.3, (1.38 - phase) / 0.49)) : 0;
        targets[i].rotation.x = -0.25 + 1.72 * t * t * (3 - 2 * t);
      }
    },
  };
}
