import { wornMaterial } from "./palace_finish.js";
import { shingleMaterial } from "./palace_finish.js";
import { combineBuildingParts } from "./building_geometry.js";

// An eight-sided lotus hall. Bake the stone and timber into one mesh and
// leave the silk and the inset tiles together for player tinting.
export function build(T) {
  const root = new T.Group();
  const paint = wornMaterial(T);
  const tiles = shingleMaterial(T);
  const team = new T.MeshStandardMaterial();
  const stone = 0x938774,
    cream = 0xcab99a,
    wood = 0x743c31;
  const gold = 0xb78b52,
    dark = 0x392c2a,
    clay = 0xbd6040;
  const half = Math.PI / 8;
  function part(geometry, color, x, y, z, angle = 0) {
    if (color != null) {
      const c = new T.Color(color);
      const data = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
      geometry.setAttribute("color", new T.BufferAttribute(data, 3));
    }
    const mesh = new T.Mesh(geometry, color == null ? team : paint);
    mesh.position.set(x, y, z);
    mesh.rotation.y = angle;
    root.add(mesh);
    return mesh;
  }
  function box(x, y, z, w, h, d, color, angle = 0) {
    part(new T.BoxGeometry(w, h, d), color, x, y, z, angle);
  }
  function drum(radius, base, height, color, top = radius) {
    part(new T.CylinderGeometry(top, radius, height, 8), color, 0, base + height / 2, 0, half);
  }

  // Swept tiles rise both towards the crown and the tips of each eave.
  function canopy(radius, base, rise) {
    const positions = [],
      indices = [],
      uv = [];
    const rim = [],
      edges = [];
    for (let i = 0; i < 8; i++) {
      const angle = i * half * 2;
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      const first = positions.length / 3;
      for (const [r, h, lift] of [
        [0.3, 1, 0],
        [0.54, 0.37, 0.04],
        [0.83, 0.04, 0.19],
        [1, 0, 0.57],
      ]) {
        for (let j = -2; j <= 2; j++) {
          const x = (radius * r * Math.sin(half) * j) / 2;
          const z = radius * r * Math.cos(half);
          const tip = (i + (j > 0 ? 1 : 0)) % 8;
          const sag = 0.92 + Math.sin(tip * 11 + base) * 0.09;
          const y = base + rise * (h + lift * (j / 2) ** 3 * Math.sign(j) * sag);
          uv.push((j + 2) / 4, (1 - r) / 0.7);
          const k = positions.length / 3;
          positions.push(cos * x + sin * z, y, cos * z - sin * x);
          if (k >= first + 5 && j > -2) indices.push(k - 6, k - 1, k, k - 6, k, k - 5);
        }
      }
      for (const j of [0, 5, 10]) {
        const a = new T.Vector3().fromArray(positions, (first + j) * 3);
        const b = new T.Vector3().fromArray(positions, (first + j + 5) * 3);
        beam(a, b, radius / 52, j === 10 ? gold : 0x8e805f);
      }
      // A slender bronze fascia follows the uneven outer lip.
      for (let j = 15; j < 20; j++) {
        const [x, y, z] = positions.slice((first + j) * 3, (first + j) * 3 + 3);
        const n = rim.length / 3;
        rim.push(x, y + 0.4, z, x, y - 1.5, z);
        if (j > 15) edges.push(n - 2, n - 1, n, n, n - 1, n + 1);
      }
    }
    const fascia = new T.BufferGeometry();
    fascia.setAttribute("position", new T.Float32BufferAttribute(rim, 3));
    fascia.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((rim.length / 3) * 2), 2));
    fascia.setIndex(edges);
    fascia.computeVertexNormals();
    part(fascia, gold, 0, 0, 0);
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    part(geo, clay, 0, 0, 0).material = tiles;
  }
  function beam(a, b, width, color) {
    const mid = a.clone().lerp(b, 0.5);
    const shaft = part(
      new T.CylinderGeometry(width, width, a.distanceTo(b) + 1, 4, 1, true),
      color,
      mid.x,
      mid.y,
      mid.z,
    );
    shaft.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
  }

  drum(58, 0, 5, stone, 55);
  drum(56, 5, 2, cream);
  drum(47, 7, 25, cream);
  drum(47, 29, 5, wood, 53);
  drum(53, 33, 1, dark);
  for (let i = 0; i < 8; i++) {
    const a = i * 2 * half;
    const x = 46 * Math.sin(a + half),
      z = 46 * Math.cos(a + half);
    part(new T.CylinderGeometry(2.1, 2.9, 26, 6, 1, true), wood, x, 19, z);
    box(x, 9, z, 6, 5, 6, stone, a);
    if (i) box(44 * Math.sin(a), 19, 44 * Math.cos(a), 22, 14, 2, dark, a);
  }
  box(0, 18, 44, 22, 22, 3, dark);
  box(0, 18, 46, 1.4, 22, 1, gold);
  for (let i = 0; i < 3; i++) box(0, 1 + i, 59 - i * 3, 31, 2 + i * 2, 5, stone);
  for (const s of [-1, 1]) {
    box(s * 18, 21, 47, 9, 19, 2, null);
    box(s * 18, 13, 47, 10, 2, 3, gold);
  }
  canopy(62, 34, 20);
  drum(28, 49, 14, dark);
  drum(29, 52, 5, null);
  drum(28, 58, 4, wood, 33);
  canopy(43, 62, 15);
  drum(13, 76, 4, gold, 10);

  // A jade bud nested inside pointed ivory petals.
  for (let i = 0; i < 8; i++) {
    const a = half * 2 * i;
    const p = part(new T.OctahedronGeometry(1), cream, 8 * Math.sin(a), 85, 8 * Math.cos(a), a);
    p.scale.set(4.5, 8, 3);
    p.rotateX(0.55);
  }
  const bud = part(new T.OctahedronGeometry(1), 0x6dcbb3, 0, 89, 0);
  bud.scale.set(8, 13, 8);
  combineBuildingParts(T, root);
  return {
    root,
    update(time, color) {
      team.color.setHex(color);
    },
  };
}
