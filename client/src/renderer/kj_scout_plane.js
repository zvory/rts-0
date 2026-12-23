// Twin-boom scout plane candidate. Y is height, +Z is forward. All distances are world pixels.
export function build(T, kind) {
  const root = new T.Group();
  const materials = new Map();
  const shapes = new Map();
  const paint = new T.MeshStandardMaterial({ roughness: 0.68 });
  paint.userData.teamPaint = true;
  const black = 0x17191c,
    rubber = 0x24272a,
    steel = 0x505961,
    edge = 0x98a1a1,
    ivory = 0xf4e8c8,
    amber = 0xffb635,
    glass = 0x396483,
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
  function mesh(p, c, g, x, y, z) {
    if (!materials.has(c))
      materials.set(
        c,
        c === paint
          ? c
          : new T.MeshStandardMaterial({
              color: c,
              roughness: c === glass ? 0.15 : 0.72,
              metalness: [edge, steel].includes(c) ? 0.35 : 0,
            }),
      );
    const part = add(p, new T.Mesh(g, materials.get(c)), x, y, z);
    // Primitive geometry is unmodified. Extrusions include baked translations.
    if (g.type === "BoxGeometry" || g.type === "CylinderGeometry" || g.type === "SphereGeometry") {
      const key = JSON.stringify([part.material.id, g.type, g.parameters]);
      let shape = shapes.get(key);
      if (!shape) shapes.set(key, shape = { id: shapes.size, copies: 0 });
      shape.copies++;
      part.userData.batchPart = shape;
    }
    return part;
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
  function oval(p, c, x, y, z, a, b, d) {
    const m = mesh(p, c, new T.SphereGeometry(1, 16, 12), x, y, z);
    m.scale.set(a, b, d);
    return m;
  }
  function plane() {
    const frame = group(root),
      props = [];
    function wing(c, y, p, d = 0.34, r = 0.12) {
      polygon(frame, c, 0, y, 0, p, d, r).rotation.x = half;
    }
    wing(
      paint,
      0,
      [
        [-36, -5],
        [-6, -9],
        [6, -9],
        [36, -5],
        [36, 0],
        [35, 1],
        [8, 3],
        [-8, 3],
        [-35, 1],
        [-36, 0],
      ],
      1.65,
      0.7,
    );
    wing(
      paint,
      1,
      [
        [-12, -28],
        [12, -28],
        [12, -23],
        [-12, -23],
      ],
      1,
      0.4,
    );
    for (const s of sides) {
      const x = s * 10.5;
      wing(steel, 0.7, [
        [s * 12, 2.1],
        [s * 35, 0.45],
        [s * 35, 1],
        [s * 12, 2.67],
      ]);
      wing(rubber, 0.74, [
        [s * 15, -6.1],
        [s * 34, -3.6],
        [s * 34, -3.32],
        [s * 15, -5.82],
      ]);
      wing(ivory, 0.8, [
        [s * 30, -5.85],
        [s * 31.8, -5.62],
        [s * 31.8, 1.33],
        [s * 30, 1.46],
      ]);
      tube(frame, rubber, s * 23, 0.85, -1.7, 2.38, 0.18);
      tube(frame, ivory, s * 23, 0.98, -1.7, 2.08, 0.15);
      tube(frame, paint, s * 23, 1.08, -1.7, 1.29, 0.13);
      oval(frame, s > 0 ? 0xf04123 : 0x34c597, s * 36.6, 0.06, -1, 0.37, 0.42, 0.82);
      tube(frame, paint, x, 0, -14, 0.86, 26, "z", 2.52);
      tube(frame, paint, x, 0, 4, 2.58, 10, "z", 2.8);
      tube(frame, steel, x, 0, 9.3, 2.86, 0.85, "z");
      tube(frame, paint, x, 0, 11, 2.8, 2.8, "z", 2.35);
      tube(frame, black, x, 0, 12.5, 2.38, 0.65, "z");
      for (const z of [-18, -12, -6]) {
        const r = 0.95 + (z + 27) * 0.064;
        tube(frame, steel, x, 0, z, r, 0.27, "z");
      }
      for (let i = 0; i < 5; i++) box(frame, black, x, 2.67, 5 + i * 0.63, 2, 0.32, 0.3);
      polygon(
        frame,
        paint,
        x,
        0,
        0,
        [
          [22, 0],
          [24, 6.5],
          [27.4, 7],
          [28.2, 5],
          [28, -2],
          [25, -2],
        ],
        1.12,
        0.4,
      ).rotation.y = half;
      box(frame, ivory, x, 4.7, -26, 1.19, 1.17, 4.52);
      // Prop shaft joins the spinner to the cowling.
      tube(frame, steel, x, 0, 13, 0.84, 1.28, "z");
      for (const side of sides) {
        for (const z of [6, 7.5, 9]) {
          tube(frame, steel, x + side * 2.65, 0.41, z, 0.43, 1.3, "z", 0.31, 8);
          tube(frame, black, x + side * 2.65, 0.41, z - 0.66, 0.32, 0.09, "z", 0.32, 8);
        }
      }
      const hub = group(frame, x, 0, 13.4);
      props.push(hub);
      tube(hub, edge, 0, 0, 0.56, 1.38, 2.5, "z", 0.24);
      for (let j = 0; j < 3; j++) {
        const blade = group(hub);
        blade.rotation.z = (j * Math.PI * 2) / 3;
        oval(blade, rubber, 0, 3.2, 0, 0.68, 3, 0.24).rotation.y = 0.37;
        box(blade, amber, 0, 5.7, 0, 0.77, 0.65, 0.35, 0.1).rotation.y = 0.37;
      }
    }
    // Framed glass observation pod runs forward of the two propellers.
    oval(frame, paint, 0, 0.1, 3, 4.2, 3.7, 16);
    oval(frame, rubber, 0, 2.1, 5, 3.76, 3.36, 9.9);
    oval(frame, glass, 0, 2.25, 5, 3.6, 3.46, 9.6);
    for (const z of [-2, 1.5, 5, 8.5, 12]) {
      const factor = Math.sqrt(1 - ((z - 5) / 9.6) ** 2);
      oval(frame, steel, 0, 2.25, z, 3.82 * factor, 3.72 * factor, 0.32);
    }
    oval(frame, steel, 0, 2.25, 5, 0.27, 3.63, 9.78);
    // Forward observation lens and its mounting collar.
    tube(frame, steel, 0, 0, 17.1, 2.27, 1.25, "z", 1.97);
    tube(frame, glass, 0, 0, 18.04, 1.97, 0.8, "z", 1.56);
    tube(frame, edge, 0, 0, 19, 1.2, 2.5, "z", 0.3);
    return ({ time, moving }) => {
      props.forEach((p, i) => (p.rotation.z = time * 43 * sides[i]));
      frame.rotation.z = moving ? 0.09 * Math.sin(time * 1.6) : 0;
      frame.rotation.x = 0.03 * Math.cos(time * 2.1);
      frame.position.y = 0.62 * Math.sin(time * 2.1);
    };
  }

  const animate = plane();
  root.name = kind;
  return {
    root,
    update(state) {
      paint.color.setHex(state.color);
      animate(state);
    },
  };
}
