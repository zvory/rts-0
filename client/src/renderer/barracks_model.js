import { fieldBuilding } from "./field_building.js";
export function build(T, stage) {
  const pi = Math.PI,
    root = new T.Group();
  const { mats, mesh, box, rod, post, combine, rand, texture, finish } =
    fieldBuilding(T, root, 942);
  finish("roof", 0x979891);
  finish("wall", 0xbcb59e, 32);
  finish("steel", 0x9c9e99);
  finish("dark", 0x414344);
  finish("blue", 0x2885c9);
  finish("wood", 0xaf9071, 128);
  finish("door", 0x494944, 32);
  finish("glass", 0x97adb1, 128);
  finish("gold", 0xc0a364);
  finish("trim", 0xd2cfbd);
  mats.lamp = new T.MeshBasicMaterial({ color: 0xd8ceac });
  // Three Nissen huts, following military-buildings-v1/references/barracks-model.json.
  // Each hoop is a closed section, with end faces for the raised seam highlights.
  function arch(x, z, depth, rise, material, inner = 0, arc = pi / 2) {
    const section = new T.Shape();
    const point = (a, k) => [
      Math.sin(a) * (1.5 + rise) * k,
      Math.cos(a) * (2.5 + rise) * k,
    ];
    section.moveTo(...point(-arc, 1));
    for (let i = 1; i <= 32; i++)
      section.lineTo(...point((i / 16 - 1) * arc, 1));
    if (inner) {
      for (let i = 32; i >= 0; i--)
        section.lineTo(...point((i / 16 - 1) * arc, inner));
    } else section.lineTo(0, 0);
    section.closePath();
    const geo = new T.ExtrudeGeometry(section, { depth, bevelEnabled: false });
    const pos = geo.attributes.position,
      uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i),
        v = pos.getY(i);
      if (Math.abs(geo.attributes.normal.getZ(i)) > 0.5)
        uv.setXY(i, 0.5 + u / 3, v / 2.5);
      else
        uv.setXY(
          i,
          0.5 + Math.atan2(u / 1.5, v / 2.5) / (arc * 2),
          1 - pos.getZ(i) / depth,
        );
    }
    mesh(geo, material, x, 0.28, z - depth / 2);
  }

  function door(x, z) {
    box(x, 1.14, z, 1.04, 1.96, 0.12, "dark");
    box(x, 1.14, z + 0.066, 0.83, 1.8, 0.07, "wood");
    for (const i of [-1, 1]) {
      box(x + i * 0.46, 1.14, z + 0.09, 0.088, 1.94, 0.08, "steel");
      box(x - 0.27, 1.14 + i * 0.54, z + 0.125, 0.31, 0.075, 0.048, "dark");
      box(x + i * 0.14, 1.14, z + 0.11, 0.022, 1.78, 0.018, "door");
    }
    box(x + 0.26, 1.08, z + 0.143, 0.083, 0.22, 0.056, "gold");
    box(x, 2.11, z + 0.1, 1.1, 0.095, 0.17, "trim");
    box(x, 0.075, z + 0.51, 1.37, 0.15, 0.83, "wall");
    box(x, 0.21, z + 0.33, 1.35, 0.13, 0.52, "trim");
  }

  for (const i of [-1, 0, 1]) {
    const x = 3.4 * i;
    box(x, 0.14, -0.15, 3.11, 0.28, 7.5, "wall");
    arch(x, -0.2, 7.2, -0.01, "wall");
    arch(x, -0.2, 7.34, 0, "roof", 0.97);
    for (let j = 0; j <= 10; j++) {
      const z = -3.86 + j * 0.733;
      arch(x, z, 0.064, 0.046, "steel", 0.971);
      arch(x, z + 0.038, 0.018, 0.024, "dark", 0.984);
    }
    arch(x, 3.49, 0.13, 0.06, "steel", 0.93);
    for (let n = -4; n <= 4; n++) {
      const a = (n * pi) / 10;
      rod(
        [x + 1.5 * Math.sin(a), 0.28 + 2.48 * Math.cos(a), 3.55],
        [x + 1.5 * Math.sin(a), 0.28 + 2.48 * Math.cos(a), 3.59],
        0.035,
        "trim",
      );
    }
    // Painted company stripe and weathered individual billet numbers
    arch(x, 2.37, 0.62, 0.019, "blue", 0.99);
    const code = texture((g, n) => {
      g.fillStyle = "#e1dfca";
      g.textAlign = "center";
      g.font = "900 355px Arial";
      g.fillText("0" + (i + 2), n / 2, 390);
      g.globalCompositeOperation = "destination-out";
      g.fillRect(142, 0, 13, n);
      for (let k = 0; k < 850; k++)
        g.fillRect(rand() * n, rand() * n, rand() * 10, rand() * 9);
    });
    const stencil = new T.MeshBasicMaterial({ map: code, alphaTest: 0.5 });
    arch(x, 1.57, 0.75, 0.016, stencil, 0.997, 0.32);
    // Flashed chimney and spark cap
    box(x, 2.775, -1.32, 0.61, 0.085, 0.66, "dark");
    post(x, -1.32, 2.8, 0.12, 0.237, "steel");
    post(x, -1.32, 2.88, 0.72, 0.145, "door");
    for (const y of [2.95, 3.44]) post(x, -1.32, y, 0.06, 0.176, "steel");
    post(x, -1.32, 3.61, 0.115, 0.245, "steel", root, 0.067);
    if (i === 0) continue;
    door(x, 3.49);
    box(x, 2.33, 3.48, 1.5, 0.31, 0.12, "blue");
    for (const s of [-1, 1]) {
      const c = x + 0.923 * s;
      box(c, 1.35, 3.43, 0.61, 0.88, 0.12, "dark");
      box(c, 1.35, 3.51, 0.46, 0.69, 0.053, "glass");
      box(c, 1.35, 3.55, 0.036, 0.67, 0.046, "trim");
      box(c, 1.35, 3.55, 0.46, 0.045, 0.045, "trim");
      for (const q of [-1, 1])
        box(c, 1.35 + 0.416 * q, 3.54, 0.65, 0.07, 0.19, "trim");
    }
  }
  // Central reception hut with brick quoins, steel canopy, flanking timber benches
  box(0, 1.17, 4.03, 2.21, 2.34, 1.44, "wall");
  door(0, 4.76);
  box(0, 2.35, 4.09, 2.58, 0.18, 1.79, "dark");
  box(0, 2.48, 4.09, 2.54, 0.105, 1.78, "steel");
  box(0, 2.3, 4.987, 2.55, 0.24, 0.06, "blue");
  for (const j of [-2, -1, 0, 1, 2])
    box(j * 0.61, 2.55, 4.09, 0.035, 0.05, 1.76, "trim");
  for (const s of [-1, 1]) {
    for (let j = 0; j < 8; j++)
      box(
        s * 1.02,
        0.14 + j * 0.27,
        4.68,
        j % 2 ? 0.25 : 0.2,
        0.24,
        0.233,
        "steel",
      );
    box(s * 0.811, 1.67, 4.78, 0.38, 0.49, 0.084, "dark");
    box(s * 0.811, 1.67, 4.835, 0.29, 0.37, 0.043, "lamp");
    for (const i of [-1, 1]) {
      box(s * 2.32 + i * 0.54, 0.27, 4.6, 0.13, 0.54, 0.49, "door");
      box(s * 2.32, 0.57, 4.6 + i * 0.15, 1.45, 0.115, 0.264, "wood");
      for (const j of [-1, 1])
        post(s * 2.32 + i * 0.54, 4.6 + j * 0.15, 0.62, 0.027, 0.041, "steel");
    }
    box(s * 2.32, 0.24, 4.6, 1.18, 0.12, 0.11, "dark");
  }
  if (!stage) combine(root);
  const assemble = stage?.(root, combine);
  root.scale.setScalar(7.45);
  return {
    root,
    assemble,
    update(time, color) {
      mats.blue.color.setHex(color);
    },
  };
}
