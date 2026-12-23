import { signShop } from "./shop_ink.js";
import { combineBuildingParts } from "./building_geometry.js";

// The lower lobe is sunk into the earth. The upper one leans away from
// the counter so both lobes and the broad waist read from above.
export function build(T) {
  const root = new T.Group();
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const team = new T.MeshStandardMaterial();
  function part(geometry, color, x = 0, y = 0, z = 0) {
    if (color !== team) {
      const rgb = new T.Color(color);
      const data = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < data.length; i += 3) rgb.toArray(data, i);
      geometry.setAttribute("color", new T.BufferAttribute(data, 3));
    }
    const mesh = new T.Mesh(geometry, color === team ? team : paint);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  const box = (color, x, y, z, w, h, d) => part(new T.BoxGeometry(w, h, d), color, x, y, z);

  // Radius, height, depth, and the local value of the ochre skin.
  const profile = [
    [42, 0, 8, 0.54],
    [41, 5, 8, 0.75],
    [38, 10, 7, 0.93],
    [34, 14, 5, 1],
    [30, 17, 2, 0.97],
    [28, 20, -1, 0.89],
    [27, 23, -4, 0.84],
    [28, 26, -6, 0.88],
    [31, 30, -8, 0.94],
    [33, 35, -10, 0.99],
    [33, 40, -11, 1],
    [31, 45, -12, 1.03],
    [27, 50, -13, 1.06],
    [21, 54, -14, 1.08],
    [14, 57, -15, 1.06],
    [9, 59, -15, 0.95],
    [8, 61, -15, 0.86],
  ];
  const segments = 28;
  const shell = new T.LatheGeometry(
    profile.map(([r, h]) => new T.Vector2(r, h)),
    segments,
  );
  const rind = part(shell, 0xe7a444);
  rind.material = paint.clone();
  const { position, color } = shell.attributes;
  const amber = new T.Color(0xc36421),
    honey = new T.Color(0xf4b957);
  for (let j = 0; j < profile.length; j++) {
    const [, h, z, v] = profile[j];
    const tone = amber
      .clone()
      .lerp(honey, Math.min(1, h / 52))
      .multiplyScalar(v);
    for (let i = 0; i <= segments; i++) {
      const k = i * profile.length + j;
      position.setZ(k, position.getZ(k) + z);
      color.setXYZ(k, tone.r, tone.g, tone.b);
    }
  }
  shell.computeVertexNormals();
  signShop(T, shell, rind.material, 1, -21, 30);
  // Share normals across the lathe seam at the centre of the front.
  const { normal } = shell.attributes;
  for (let j = 0; j < profile.length; j++) {
    const k = segments * profile.length + j;
    const n = new T.Vector3()
      .fromBufferAttribute(normal, j)
      .add(new T.Vector3().fromBufferAttribute(normal, k))
      .normalize();
    normal.setXYZ(j, n.x, n.y, n.z);
    normal.setXYZ(k, n.x, n.y, n.z);
  }

  function ring(color, profile, z, lean = 0, sides = 12, x = 0) {
    const geo = new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r, h)),
      sides,
    );
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + lean * (p.getY(i) - 23));
    geo.computeVertexNormals();
    part(geo, color, x, 0, z);
  }
  ring(
    team,
    [
      [26, 20],
      [29, 21],
      [29, 25],
      [26, 26],
    ],
    -3.7,
    -0.83,
    20,
  );
  ring(
    0xe7bd73,
    [
      [8, 58],
      [10, 59],
      [10, 61],
      [7, 62],
    ],
    -15,
  );
  ring(
    0x90532b,
    [
      [7, 61],
      [8, 65],
      [7, 66],
      [0, 66],
    ],
    -15,
  );

  // Set the window into the sloping shoulder above the sill.
  const frame = 0x69311c;
  box(0x311815, 0, 14, 41, 30, 17, 6).rotation.x = -0.62;
  for (const x of [-15, 15]) {
    box(frame, x, 15, 43, 2.6, 20, 5).rotation.x = -0.62;
    box(frame, x, 6, 51, 3, 7, 4).rotation.x = 0.4;
  }
  box(frame, 0, 8, 50, 35, 2.5, 13);
  box(0xe49a47, 0, 9.4, 50, 36, 1, 14);
  box(frame, 0, 21, 34, 36, 2, 2);
  for (let i = -2; i <= 2; i++) {
    const fabric = i % 2 ? 0xffe6ae : 0xb4402b;
    box(fabric, i * 7, 23, 38, 7, 1.1, 12).rotation.x = 0.22;
    box(fabric, i * 7, 21, 44, 7, 2.5, 0.8);
  }

  // Broad glass shoulders, narrow gold stoppers.
  for (const [x, tint, height] of [
    [-11, 0x20aa89, 6],
    [-4, 0xe83436, 4],
    [4, 0x459bea, 7],
    [11, 0x92ca44, 5],
  ]) {
    ring(
      tint,
      [
        [2, 10],
        [3, 12],
        [2.5, 10 + height],
        [1.2, 11 + height],
      ],
      53,
      0,
      7,
      x,
    );
    box(0xffce6b, x, 11.5 + height, 53, 2.6, 1.8, 2.6);
  }
  // Earth pushed up along the buried shoulder, broken away at the stall.
  // Each tapered ridge has an open base flush with the ground.
  function clod(angle, radius, length, depth, height, tint) {
    const a = (angle * Math.PI) / 180;
    const geo = new T.BufferGeometry();
    geo.setAttribute(
      "position",
      new T.Float32BufferAttribute(
        [
          -0.55, 0, -0.34, 0.44, 0, -0.5, 0.52, 0, 0.23, 0.08, 0, 0.55, -0.42, 0, 0.32, -0.23, 0.73, 0.04,
          0.18, 1, -0.13,
        ],
        3,
      ),
    );
    geo.setAttribute(
      "uv",
      new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0.5, 1, 0, 1, 0.3, 0.5, 0.7, 0.4], 2),
    );
    geo.setIndex([0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 3, 3, 6, 5, 3, 5, 4, 4, 5, 0]);
    geo.scale(length, height, depth);
    geo.computeVertexNormals();
    part(geo, tint, radius * Math.sin(a), 0, 8 + radius * Math.cos(a)).rotation.y = a;
  }
  clod(-45, 43, 15, 9, 3.3, 0x825436);
  clod(-62, 43, 14, 10, 5, 0x70452c);
  clod(-85, 43, 11, 7, 2.7, 0x906145);
  clod(-109, 42, 16, 8, 4, 0x67422b);
  clod(39, 43, 10, 8, 3, 0x704629);
  clod(58, 43, 18, 10, 4.5, 0x8b5833);
  clod(77, 42, 12, 7, 3, 0x63402a);
  clod(105, 43, 14, 8, 3.8, 0x795032);
  clod(-54, 50, 5, 4, 2, 0x805332);
  clod(-72, 48, 3, 3, 1.5, 0x66432a);
  clod(46, 50, 4, 3, 1.7, 0x67422b);
  clod(66, 49, 5, 3, 2, 0x89593b);
  combineBuildingParts(T, root);
  return {
    root,
    update(time, color) {
      team.color.setHex(color);
    },
  };
}
