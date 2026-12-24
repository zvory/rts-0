import { wornMaterial } from "./palace_finish.js";
import { combineBuildingParts } from "./building_geometry.js";

import { shingleMaterial } from "./palace_finish.js";

export function build(T) {
  const root = new T.Group();
  const paint = wornMaterial(T);
  const team = new T.MeshStandardMaterial({ color: 0x2275ac });
  const ivory = 0xbab197,
    stone = 0x756e61,
    gold = 0xb58443;
  const lacquer = 0x863628,
    dark = 0x293435;

  function part(geometry, color, x, y, z) {
    if (color !== team) {
      const tint = new T.Color(color);
      const rgb = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
      geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
    }
    const mesh = new T.Mesh(geometry, color === team ? team : paint);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  const box = (x, y, z, w, h, d, c) => part(new T.BoxGeometry(w, h, d), c, x, y, z);

  // Raised courtyard with a broad processional stair.
  box(0, 3, -5, 88, 6, 66, stone);
  box(0, 7, -5, 90, 3, 68, ivory);
  box(0, 8.6, -5, 66, 0.5, 60, 0x535454);
  box(0, 9, 0, 42, 0.6, 48, 0x344547);
  for (let i = 0; i < 4; i++) {
    const h = 2 + 2 * i;
    box(0, h / 2, 44 - i * 4.5, 38, h, 4.5, ivory);
  }
  for (const s of [-1, 1]) {
    const x = s * 35;
    box(s * 21, 5, 37, 4, 6, 21, stone).rotation.x = 0.4;
    box(s * 32, 12, 25, 19, 7, 4, lacquer);
    box(s * 32, 16, 25, 21, 2, 5, gold);
    for (const dx of [23, 41]) {
      box(s * dx, 14, 25, 4, 11, 5, ivory);
      box(s * dx, 20, 25, 5, 2, 6, gold);
    }
    box(x, 12, -6, 18, 7, 20, stone);
    box(x, 17, -6, 15, 4, 17, ivory);
    part(new T.CylinderGeometry(4.7, 6, 54, 8, 1, true), lacquer, x, 44, -6);
    box(x, 44, 0, 6, 44, 2, team);
    for (const y of [20, 62, 68]) part(new T.CylinderGeometry(6.8, 7, 3, 8), gold, x, y, -6);
    box(x, 65, -6, 17, 4, 19, dark);
    box(x, 71, -10, 13, 5, 20, lacquer);
    box(x, 75, -13, 19, 4, 24, dark);
    box(x, 78, -12, 3, 5, 23, gold);
  }
  box(0, 71, -9, 74, 9, 10, lacquer);
  box(0, 76, -10, 81, 3, 14, dark);
  box(0, 71, -3, 16, 9, 3, gold);
  box(0, 71, -1, 13, 6, 2, team);

  // A shallow swept canopy, set back to leave the opening unobstructed.
  const tiles = shingleMaterial(T);
  for (const side of [-1, 1]) {
    const positions = [],
      uv = [],
      indices = [];
    const columns = [-1, -0.88, -0.68, 0, 0.68, 0.88, 1];
    const rows = [0, 0.36, 0.72, 1];
    for (const [j, v] of rows.entries()) {
      for (const [i, u] of columns.entries()) {
        const tip = u ** 6;
        const x = side * u * (48 - 9 * v);
        const y = 79 + 15 * v * v + (8 - 4 * v) * tip;
        const z = -18 + side * (1 - v) * (16 + 4 * tip);
        positions.push(x, y, z);
        uv.push(x / 36, 0.88 * v);
        if (i && j) {
          const k = j * columns.length + i,
            m = k - columns.length;
          indices.push(m - 1, m, k, k, m - 1 + columns.length, m - 1);
        }
      }
    }
    const surface = new T.BufferGeometry();
    surface.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    surface.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    surface.setIndex(indices);
    surface.computeVertexNormals();
    part(surface, 0xbd6040, 0, 0, 0).material = tiles;
    // Copper lip follows the flared corners.
    for (let i = 3; i < columns.length * 3; i += 3) {
      const dx = positions[i] - positions[i - 3];
      const dy = positions[i + 1] - positions[i - 2];
      const dz = positions[i + 2] - positions[i - 1];
      const dir = new T.Vector3(dx, dy, dz);
      const trim = box(
        positions[i] - dx / 2,
        positions[i + 1] - dy / 2 - 0.9,
        positions[i + 2] - dz / 2,
        dir.length() + 0.4,
        2.2,
        2,
        gold,
      );
      trim.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.normalize());
    }
    box(side * 34, 96, -18, 15, 3, 4, dark).rotation.z = side * 0.32;
    part(new T.OctahedronGeometry(3), gold, side * 41, 100, -18).scale.y = 1.65;
  }
  box(0, 94.5, -18, 56, 3, 4, dark);

  combineBuildingParts(T, root);

  // Each stream curls from a wandering outer tail into a tight central coil.
  // Cross-sections carry soft violet edges, a dense shadow and a thin lit rim.
  const vapor = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  vapor.forceSinglePass = true;
  function stream(seed, turns, depth, width) {
    const vertices = [],
      colors = [],
      indices = [];
    const sections = 32;
    const offsets = [-1, -0.4, 0.1, 0.35, 1];
    const tints = [0x5931bd, 0x1b0d45, 0x4721a0, 0x98deff, 0x653bea].map((hex) => new T.Color(hex));
    for (let i = 0; i <= sections; i++) {
      const t = i / sections;
      const a = seed + turns * t + 0.19 * Math.sin(11 * t + seed);
      const r = 2 + 26 * (1 - t) ** 1.39;
      const z = depth * Math.sin(1.4 * a + seed) * (1 - t) + 5 * Math.cos(6 * t + seed);
      const envelope = Math.sin(Math.PI * t) ** 0.65;
      const span = width * envelope * (1.15 - 0.6 * t + 0.16 * Math.sin(13 * t + seed));
      const twist = 0.8 * Math.sin(1.7 * a);
      const glint = Math.max(0, Math.cos(19 * t + seed)) ** 3;
      for (const [j, offset] of offsets.entries()) {
        const radius = r + offset * span * Math.cos(twist);
        vertices.push(radius * Math.cos(a), radius * Math.sin(a), z + offset * span * Math.sin(twist));
        const tint = tints[j];
        const light = j === 3 ? (0.28 + 0.96 * glint) * (1 - 0.83 * t) : 0;
        const alpha = j === 3 ? 0.78 : j === 1 || j === 2 ? 0.93 : 0;
        colors.push(
          tint.r * (j === 3 ? light : 1),
          tint.g * (j === 3 ? light : 1),
          tint.b * (j === 3 ? 0.35 + light * 0.65 : 1),
          alpha * Math.min(1, 2 * envelope),
        );
        if (i && j) {
          const k = vertices.length / 3 - 1,
            p = k - offsets.length;
          indices.push(p - 1, p, k, p - 1, k, k - 1);
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, vapor);
    mesh.position.y = 34;
    root.add(mesh);
    return mesh;
  }
  const streams = [stream(0, 9.8, 11, 8.5), stream(2.1, 8.7, -13, 7), stream(4.2, 11.1, 9, 6)];
  return {
    root,
    update(time, color, entity, constructing = false) {
      team.color.setHex(color);
      for (let i = 0; i < streams.length; i++) {
        const mesh = streams[i];
        mesh.visible = !constructing;
        if (constructing) continue;
        const phase = time * (0.92 + i * 0.19) + i * 2.1;
        mesh.rotation.set(
          -0.83 + 0.43 * Math.sin(phase),
          0.55 * Math.cos(phase * 1.3),
          time * (0.94 + 0.13 * i) + 0.31 * Math.sin(1.7 * phase),
        );
        mesh.position.z = 2.2 * Math.sin(phase * 1.4);
        mesh.scale.set(
          0.96 + 0.08 * Math.cos(phase),
          0.96 + 0.08 * Math.sin(phase),
          0.94 + 0.22 * Math.cos(phase * 2),
        );
      }
    },
  };
}
