import { productionActive } from "./production_activity.js";
import { parts, tower } from "./resource_depot_geometry.js";
export function build(T, lookout = false, stage) {
  const pi = Math.PI,
    V = T.Vector3,
    depot = new T.Group();
  let seed = 942;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function texture(fn, n = 512) {
    const c = new OffscreenCanvas(n, n);
    c.width = c.height = n;
    fn(c.getContext("2d"), n);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const mats = {};
  function finish(name, color, spacing = 0) {
    const map = texture((g, n) => {
      g.fillStyle = name === "blue" ? "#ffffff" : "#e4e4e4";
      g.fillRect(0, 0, n, n);
      for (let k = 0; k < 35000; k++) {
        const x = rand() * n,
          y = rand() * n;
        g.fillStyle = rand() < 0.5 ? "#180e0620" : "#ffffff34";
        g.fillRect(
          x,
          y,
          name === "wood" ? rand() * 50 : rand() * 4,
          rand() * 3,
        );
      }
      for (let k = 0; k < 240; k++) {
        g.fillStyle = rand() < 0.6 ? "#4c2b1320" : "#ffffff21";
        g.fillRect(rand() * n, rand() * n, rand() * 5, rand() * 80);
      }
      g.globalAlpha = name === "blue" ? 0.16 : name === "roof" ? 0.77 : 0.49;
      // Soot, oxidized joints and rain-carried dirt beneath chipped edges.
      for (let i = 0; i < 55; i++) {
        const x = rand() * n,
          y = rand() * n,
          r = 12 + rand() * 110;
        const haze = g.createRadialGradient(x, y, 0, x, y, r);
        haze.addColorStop(0, i % 3 === 0 ? "#fffbe778" : "#26261e60");
        haze.addColorStop(1, "#42362400");
        g.fillStyle = haze;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 52; i++) {
        const x = spacing
          ? Math.floor((rand() * n) / spacing) * spacing
          : rand() * n;
        const y = rand() * n;
        for (let k = 0; k < 35; k++) {
          const u = x + (rand() - 0.5) * 28,
            v = y + rand() * 24;
          g.fillStyle =
            k % 5 === 0 ? "#fff7d487" : k % 2 ? "#5029104d" : "#18161245";
          g.fillRect(u, v, rand() * 8, rand() * 8);
          if (k % 8 === 0) {
            g.fillStyle = "#49240b32";
            g.fillRect(u, v, 2 + rand() * 5, rand() * 100);
          }
        }
      }
      g.globalAlpha = 1;
      if (spacing)
        for (let j = 0; j < n; j += spacing) {
          const vert = name !== "wood" && name !== "door";
          g.save();
          if (vert) g.transform(0, 1, 1, 0, 0, 0);
          g.fillStyle = "#171615aa";
          g.fillRect(0, j, n, 5);
          g.fillStyle = "#fff";
          g.fillRect(0, j + 5, n, 3);
          for (let x of [16, 492]) {
            g.fillStyle = "#52483e";
            g.fillRect(x, j + 12, 6, 6);
          }
          g.restore();
        }
      if (name === "hazard")
        for (let j = -512; j < 550; j += 85) {
          g.fillStyle = "#252629";
          g.beginPath();
          g.moveTo(j, 0);
          g.lineTo(j + 42, 0);
          g.lineTo(j + 110, 512);
          g.lineTo(j + 68, 512);
          g.fill();
        }
      const gr = g.createLinearGradient(0, 0, 0, n);
      gr.addColorStop(0, "#38271544");
      gr.addColorStop(0.08, "#0000");
      gr.addColorStop(0.8, "#0000");
      gr.addColorStop(1, "#301e1288");
      g.fillStyle = gr;
      g.fillRect(0, 0, n, n);
    });
    mats[name] = new T.MeshStandardMaterial({
      color,
      map,
      roughness: 0.72,
      bumpMap: map,
      bumpScale: 0.016,
    });
  }
  finish("roof", 0x74776f, 64);
  finish("wall", 0xbcb59e, 32);
  finish("steel", 0x9c9e99);
  finish("dark", 0x414344);
  finish("blue", 0x2885c9);
  finish("wood", 0xaf9071, 128);
  finish("door", 0x494944, 32);
  finish("glass", 0x97adb1, 128);
  finish("hazard", 0xb8a26e);
  finish("gold", 0xc0a364);
  finish("trim", 0xd2cfbd);
  finish("rust", 0x855847);
  mats.lamp = new T.MeshBasicMaterial({ color: 0xd8ceac });
  const unit = new T.BoxGeometry();
  function mesh(geo, m, x, y, z, p = depot) {
    const o = new T.Mesh(geo, mats[m] || m);
    o.position.set(x, y, z);
    p.add(o);
    o.castShadow = o.receiveShadow = true;
    return o;
  }
  function box(x, y, z, w, h, d, m, p) {
    const o = mesh(unit, m, x, y, z, p);
    o.scale.set(w, h, d);
    return o;
  }
  function rod(a, b, r, m, p, rTop = r) {
    const v = new V(...b).sub(new V(...a)),
      mid = new V(...a).addScaledVector(v, 0.5);
    const o = mesh(
      new T.CylinderGeometry(rTop, r, v.length(), r > 0.25 ? 40 : 10),
      m,
      ...mid.toArray(),
      p,
    );
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), v.normalize());
    return o;
  }
  function post(x, z, y, h, r, m, p, rt) {
    return rod([x, y, z], [x, y + h, z], r, m, p, rt);
  }
  function crate(x, y, z, w, h, d, p) {
    box(x, y, z, w, h, d, "wood", p);
    for (let i of [-1, 1]) {
      box(x + i * w * 0.37, y, z, 0.071, h + 0.038, d + 0.036, "dark", p);
      box(x, y + h * 0.5 + 0.018, z + i * d * 0.43, w, 0.045, 0.063, "wood", p);
    }
    box(x, y, z + d * 0.5 + 0.008, w * 0.24, h * 0.31, 0.018, "trim", p);
  }
  const pt = ([x, y, h]) => [-x, h - 0.24, -y];
  for (const a of parts) {
    const id = a.id;
    if (["hoist", "hoist-block", "crane-beam", "cap"].includes(id)) continue;
    const m =
      {
        hall: "wall",
        roof: "roof",
        "loading-door": "door",
        "skylight-pane": "glass",
        "crane-base": "dark",
        "oil-drum": "rust",
        "drum-rim": "dark",
        "steel-bundle": "steel",
        "door-canopy": "roof",
        "crane-post": "gold",
        "entrance-bollard": "gold",
      }[id] ||
      (id.startsWith("team")
        ? "blue"
        : id.startsWith("seat")
          ? "trim"
          : id === "silo"
            ? "steel"
            : "dark");
    if (a.shape === "box") {
      const [x, y, z] = pt(a.center),
        [w, d, h] = a.size;
      if (id === "supply-crate") crate(x, y, z, w, h, d);
      else box(x, y, z, w, h, d, m);
    } else {
      const [x, y, z] = pt(a.start);
      rod(pt(a.start), pt(a.end), a.radius, m);
      if (id === "silo") {
        const r = a.radius,
          top = a.end[2] - 0.24;
        for (const h of [0.09, 0.35, top - 0.46, top])
          post(x, z, h, 0.072, r + 0.048, "dark");
        post(x, z, top + 0.07, 0.35, r + 0.03, "steel", depot, 0.24);
        post(x, z, top + 0.42, 0.11, 0.25, "dark");
        post(x, z, top + 0.53, 0.025, 0.18, "trim");
        for (let i = 0; i < 10; i++) {
          const dx = Math.cos((i * pi) / 5),
            dz = Math.sin((i * pi) / 5);
          rod(
            [x + dx * r, top + 0.09, z + dz * r],
            [x + dx * 0.24, top + 0.44, z + dz * 0.24],
            0.022,
            "dark",
          );
        }
      }
    }
  }
  // Warehouse flashing, stencilled bay number and roof exhaust
  for (let i of [-1, 1]) {
    box(1.6 + i * 2.26, 3.15, -1.6, 0.09, 0.15, 4.64, "trim");
    box(1.6, 3.14, -1.6 + i * 2.29, 4.61, 0.12, 0.09, "dark");
    box(1.6 + i * 2.2, 1.46, 0.68, 0.155, 2.92, 0.13, "dark");
    box(1.6 + i * 0.82, 1, 0.75, 0.14, 2, 0.15, "dark");
    box(1.6 + i * 2.26, 2.41, -1.6, 0.07, 0.5, 4.5, "blue");
    box(1.6 + i * 0.9, 0.016, 3.05, 0.065, 0.02, 4.55, "trim");
    box(1.6 + i * 0.59, 1.99, 1.39, 0.54, 0.075, 0.06, "lamp");
  }
  for (let i = 0; i < 5; i++)
    box(0.5, 3.39, -2.52 + i * 0.51, 0.68, 0.045, 0.035, "dark");
  box(1.6, 2.12, 1.43, 2.05, 0.14, 0.05, "hazard");
  if (!lookout) {
    const number = texture((g) => {
      g.fillStyle = "#f3eed7";
      g.font = "900 320px Arial";
      g.textAlign = "center";
      g.fillText("07", 256, 370);
      g.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 900; i++)
        g.fillRect(rand() * 512, rand() * 512, rand() * 10, rand() * 9);
    });
    const label = mesh(
      new T.PlaneGeometry(1.2, 1.3),
      new T.MeshBasicMaterial({
        map: number,
        alphaTest: 0.5,
        transparent: true,
        depthWrite: false,
      }),
      2.72,
      3.146,
      -1.16,
    );
    label.rotation.x = -pi / 2;
    label.castShadow = false;
  }
  const fan = new T.Group();
  depot.add(fan);
  fan.position.set(1.58, 3.32, -2.94);
  post(1.58, -2.94, 3.14, 0.15, 0.51, "dark");
  for (let i = 0; i < 6; i++) {
    const a = (i * pi) / 3;
    box(
      0.23 * Math.cos(a),
      0,
      0.23 * Math.sin(a),
      0.37,
      0.048,
      0.14,
      "trim",
      fan,
    ).rotation.y = -a;
  }
  post(1.58, -2.94, 3.31, 0.075, 0.12, "gold");
  for (let i = -3; i <= 3; i++)
    box(
      1.58 + i * 0.12,
      3.41,
      -2.94,
      0.02,
      0.025,
      2 * Math.sqrt(0.25 - (i * 0.12) ** 2),
      "dark",
    );
  for (const [x, z] of [
    [3.1, 2.7],
    [-2.2, 3.3],
  ])
    for (let i of [-1, 1])
      box(x, 0.415, z + i * 0.58, 1.19, 0.8, 0.075, "rust");
  // Fixed jib above the travelling trolley.
  box(-2.05, 2.84, 2.6, 3.48, 0.3, 0.34, "blue");
  box(-2.05, 3.01, 2.6, 3.55, 0.055, 0.4, "trim");
  box(-2.05, 2.85, 2.78, 3.44, 0.155, 0.025, "hazard");
  post(-1, 2.6, 2.98, 0.69, 0.112, "dark");
  rod([-1, 2.6 + 1, 2.6], [-3.68, 3.04, 2.6], 0.037, "dark");
  rod([-1, 1.95, 2.6], [-1.47, 2.69, 2.6], 0.08, "gold");
  post(-1, 2.6, 3.65, 0.155, 0.094, "lamp");

  for (const [x, z] of [
    [-3.85, 0.7],
    [-3.85, 1.5],
    [-3.05, 1.3],
  ]) {
    for (const y of [0.04, 0.29, 0.63, 0.88])
      post(x, z, y, 0.034, 0.335, "dark");
    post(x + 0.17, z, 0.94, 0.024, 0.052, "trim");
  }
  for (const x of [0.15, 2.95]) {
    post(x, 4.55, 0.41, 0.099, 0.116, "dark");
    post(x, 4.55, 0.57, 0.045, 0.115, "trim");
  }
  for (const x of [-2.82, -2.28])
    rod([x, 0.08, 0.48], [x, 3.02, 0.48], 0.036, "dark");
  for (let i = 0; i < 11; i++)
    rod(
      [-2.82, 0.19 + i * 0.27, 0.48],
      [-2.28, 0.19 + i * 0.27, 0.48],
      0.025,
      "trim",
    );
  for (const [x, z] of [
    [-2.2, 3.3],
    [3.1, 2.7],
  ]) {
    for (let i = -1; i <= 1; i++) {
      for (let j = 0; j < 3; j++)
        box(x + i * 0.4, 0.16 + j * 0.25, z + 0.85, 0.235, 0.13, 0.012, "dark");
    }
    for (let i of [-1, 1])
      box(x, 0.035, z + i * 0.58, 1.23, 0.07, 0.16, "wood");
  }
  for (const z of [-2.5, -0.4]) {
    rod([-2.5, 0.54, z], [-1.14, 0.54, z], 0.115, "rust");
    for (const x of [-1.5, -1.26])
      rod([x, 0.54, z], [x + 0.062, 0.54, z], 0.16, "dark");
  }
  rod([-1.14, 0.54, -2.5], [-1.14, 0.54, -0.4], 0.115, "rust");
  for (let i = 0; i < 8; i++)
    box(-3.7, 0.92, -4.1 + i * 0.067, 0.68, 0.06, 0.028, "trim");
  const trolley = new T.Group(),
    load = new T.Group();
  depot.add(trolley);
  trolley.add(load);
  box(0, 2.645, 0, 0.43, 0.21, 0.48, "gold", trolley);
  const ropes = [-0.15, 0.15].map((x) =>
    box(x, 0, 0, 0.032, 1, 0.032, "dark", trolley),
  );
  crate(0, 0, 0, 0.89, 0.62, 0.79, load);
  box(0, 0.386, 0, 0.95, 0.093, 0.18, "gold", load);
  function moveCrane(time) {
    // Lift before traversing, then lower at each end of the rail.
    const travel = (1 - Math.cos(time * Math.PI / 3)) / 2;
    trolley.position.set(-2.2 - 1.26 * travel, 0, 2.6);
    load.position.y = 1.48 + 0.46 * Math.sin(time * Math.PI / 3) ** 2;
    const hook = load.position.y + 0.4;
    for (const rope of ropes) {
      rope.scale.y = 2.645 - hook;
      rope.position.y = (2.645 + hook) / 2;
    }
  }
  moveCrane(0);
  function combine(parent) {
    const batches = new Map();
    for (const o of parent.children.slice()) {
      if (!o.isMesh || o.material.transparent) continue;
      const mat = o.material;
      if (!batches.has(mat))
        batches.set(mat, { position: [], normal: [], uv: [] });
      const batch = batches.get(mat);
      o.updateMatrix();
      const g = o.geometry.toNonIndexed().applyMatrix4(o.matrix);
      for (const name in batch) batch[name].push(...g.attributes[name].array);
      parent.remove(o);
    }
    for (const [material, attrs] of batches) {
      const geometry = new T.BufferGeometry();
      for (const k in attrs)
        geometry.setAttribute(
          k,
          new T.Float32BufferAttribute(attrs[k], k === "uv" ? 2 : 3),
        );
      mesh(geometry, material, 0, 0, 0, parent);
    }
  }

  if (lookout) {
    for (const a of tower) {
      const id = a.id;
      const m = id.includes("team")
        ? "blue"
        : id.includes("window")
          ? "glass"
          : /sill|wall|deck|front-door/.test(id)
            ? "wood"
            : /diagonal|frame|eave|mullion|tie/.test(id)
              ? "dark"
              : /roof-panel/.test(id)
                ? "roof"
                : /rung|ridge|corner/.test(id)
                  ? "trim"
                  : "steel";
      if (a.shape === "box") {
        const [x, y, z] = pt(a.center),
          [w, d, h] = a.size;
        const part = box(x, y, z, w, id.includes("team") ? 0.2 : h, d, m);
        if (id.includes("roof-panel")) {
          part.rotation.z = x > 2.65 ? -0.17 : 0.17;
          for (const i of [-1, 0, 1])
            box(
              x + i * 0.32,
              y + h / 2 + 0.008 + i * 0.32 * part.rotation.z,
              z,
              0.025,
              0.04,
              d,
              "steel",
            );
        }
      } else rod(pt(a.start), pt(a.end), a.radius, m);
    }
    post(3.33, -1.93, 7.42, 0.22, 0.075, "dark");
    rod([3.33, 7.58, -1.93], [3.33, 8.73, -1.93], 0.024, "dark", depot, 0.012);
  }
  if (!stage) combine(depot);
  combine(fan);
  combine(load);
  const assemble = stage?.(depot, combine);
  depot.scale.setScalar(12.8);
  return {
    root: depot,
    assemble,
    update(time, color, entity) {
      moveCrane(productionActive(entity) ? time : 0);
      fan.rotation.y = time * 3.8;
      mats.blue.color.setHex(color);
    },
  };
}
