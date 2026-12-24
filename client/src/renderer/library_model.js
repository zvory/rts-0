import { wornMaterial } from "./palace_finish.js";
import { shingleMaterial } from "./palace_finish.js";
import { combineBuildingParts } from "./building_geometry.js";

export function build(T) {
  const tiles = shingleMaterial(T);
  const root = new T.Group();
  const paint = wornMaterial(T);
  const team = new T.MeshStandardMaterial();
  const stone = 0x998979,
    cream = 0xdec494,
    wood = 0x782f21;
  const gold = 0xbc8a45,
    dark = 0x452129,
    terracotta = 0xbd6040;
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
  function drum(x, y, z, r, h, c, top = r) {
    part(new T.CylinderGeometry(top, r, h, 8), c, x, y, z);
  }
  box(0, 2, -2, 86, 4, 80, stone);
  box(0, 5, -2, 82, 2, 78, cream);
  for (let i = 0; i < 3; i++) box(0, 2.5 - i, 38 + i * 4, 34, 5 - i * 2, 5, stone);
  box(0, 23, -23, 75, 34, 28, wood);
  box(0, 23, -8, 58, 32, 5, dark);
  for (const s of [-1, 1]) {
    box(s * 32, 22, -9, 11, 32, 20, cream);
    box(s * 32, 23, 2, 9, 23, 2, null);
    for (const x of [25, 38]) {
      drum(s * x, 24, 2, 2.6, 36, wood, 2);
      drum(s * x, 9, 2, 4.2, 6, stone, 3.3);
      box(s * x, 37, 2, 7, 5, 8, gold);
    }
  }
  for (const y of [16, 29]) {
    box(0, y, -3, 51, 2, 10, wood);
    for (let i = -3; i <= 3; i++) {
      const m = part(new T.CylinderGeometry(2.6, 2.6, 9, 4), i % 3 ? cream : gold, i * 6, y + 4, -2);
      m.rotation.x = Math.PI / 2;
    }
  }
  // Three tilted lecterns. Lay the ink and seals on the parchment plane.
  const angle = 0.51,
    sn = Math.sin(angle),
    cs = Math.cos(angle);
  const ink = 0x241912;
  for (let i = 0; i < 3; i++) {
    const x = 26 * (i - 1),
      y = 26,
      depth = i === 1 ? 16 : 23;
    const yaw = (1 - i) * 0.34,
      scale = 0.62;
    // A forward-set foot leaves the support visible below the lower roller.
    const first = root.children.length;
    for (const side of [-1, 1]) box(side * 4, 7.2, 3, 3, 2.4, 14, wood);
    box(0, 9.5, 4, 12, 2.4, 7, gold);
    box(0, 16, 4, 5, 11, 4, wood);
    box(0, 20.5, 4, 8, 2, 5, gold);
    function sheet(geometry, c, dx, z, lift) {
      const m = part(geometry, c, scale * dx, y + scale * (lift * cs - z * sn), scale * (z * cs + lift * sn));
      m.scale.setScalar(scale);
      m.rotation.x = angle;
      return m;
    }
    sheet(new T.BoxGeometry(24, 3, 27), gold, 0, 0, -2);
    sheet(new T.BoxGeometry(22, 1, 26), 0xffefbb, 0, 0, 0);
    for (const s of [-1, 1]) {
      sheet(new T.CylinderGeometry(2.5, 2.5, 23, 7), 0xffdc93, 0, s * 13, 1).rotation.z = Math.PI / 2;
      sheet(new T.CylinderGeometry(1.5, 1.5, 26, 5), wood, 0, s * 13, 1).rotation.z = Math.PI / 2;
    }
    function brush(dx, z, w, h, turn = 0, c = ink) {
      const m = sheet(new T.PlaneGeometry(w, h), c, dx, z, 0.66);
      m.rotation.x -= Math.PI / 2;
      m.rotation.z = turn;
    }
    // Heaven, water and earth. Keep the red seal clear of the ink.
    brush(-7, 8, 3, 3, 0, 0xc42614);
    for (let row = 0; row < 3; row++) {
      const z = row * 4.8 - 6;
      if (i === 0 || (i === 1 && row === 1)) brush(0, z, 15, 2.3);
      else for (const side of [-1, 1]) brush(side * 4.6, z, 5.8, 2.3);
    }
    const axis = new T.Vector3(0, 1, 0);
    for (const m of root.children.slice(first)) {
      m.position.applyAxisAngle(axis, yaw);
      m.position.x += x;
      m.position.z += depth;
      m.rotateOnWorldAxis(axis, yaw);
    }
  }
  // Narrow ridge over a flared hip, with raised bronze seams at each corner.
  const rim = 0x82754a;
  function seam(a, b, r) {
    const d = b.clone().sub(a);
    const m = a.clone().lerp(b, 0.5);
    const bar = part(new T.CylinderGeometry(r, r, d.length() + 0.65, 5, 1, true), rim, m.x, m.y, m.z);
    bar.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  }
  for (let side = 0; side < 4; side++) {
    const pos = [],
      uv = [],
      idx = [];
    let prev;
    for (const [row, [w, d, h, lift, v]] of [
      [43, 24, 36, 8, 0],
      [44, 25, 39, 8, 0],
      [36, 20, 40, 5, 0.22],
      [26, 16, 43, 3, 0.45],
      [16, 12, 50, 2, 0.76],
      [2, 9, 65, 2, 1.32],
    ].entries()) {
      for (let i = 0; i <= 6; i++) {
        const t = i / 3 - 1;
        const x = [w * t, w, -w * t, -w][side];
        const z = [d, -d * t, -d, d * t][side];
        const y = h + lift * t ** 4;
        const k = pos.length / 3;
        pos.push(x, y, z - 19);
        uv.push((side % 2 ? z : x) / 36, v);
        if (row && i) idx.push(k - 8, k - 7, k, k - 8, k, k - 1);
        if (i === 0) {
          const cur = new T.Vector3(x, y, z - 19);
          if (prev) seam(prev, cur, 1.35);
          prev = cur;
        }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const surface = part(g, terracotta, 0, 0, 0);
    surface.material = tiles;
    const colors = g.attributes.color;
    for (let i = 0; i < 7; i++) {
      const c = new T.Color(gold);
      colors.setXYZ(i, c.r, c.g, c.b);
    }
  }
  box(0, 65, -19, 4.2, 5, 19, rim);
  for (const s of [-1, 1]) {
    seam(new T.Vector3(0, 66, -19 + s * 8), new T.Vector3(0, 72, -19 + s * 13), 2);
  }
  drum(0, 68, -19, 6, 4, gold, 4);
  drum(0, 73, -19, 3, 6, rim, 5);
  drum(0, 79, -19, 5, 6, gold, 0);
  combineBuildingParts(T, root);
  return {
    root,
    update(time, color) {
      team.color.setHex(color);
    },
  };
}
