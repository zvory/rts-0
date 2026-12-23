import { build as tank } from "./kj_tank.js";
import { build as scoutCar } from "./kj_scout_car.js";
// Geometry from industrial-buildings-v1/references, rounded to millimetres.
const gun = [
  ["actual-at-gun.fixed-carriage.axle-frame", "b", [-0.1, 3, 0.57], [0.62, 1.2, 0.23], 0],
  ["actual-at-gun.fixed-carriage.axle", "r", [-0.1, 2.13, 0.52], [-0.1, 3.87, 0.52], 0.095],
  ["actual-at-gun.fixed-carriage.tire--1", "r", [-0.1, 2.11, 0.52], [-0.1, 2.37, 0.52], 0.52],
  ["actual-at-gun.fixed-carriage.rim--1", "r", [-0.1, 2.095, 0.52], [-0.1, 2.385, 0.52], 0.32],
  ["actual-at-gun.fixed-carriage.hub--1", "r", [-0.1, 2.07, 0.52], [-0.1, 2.41, 0.52], 0.14],
  ["actual-at-gun.fixed-carriage.cradle-upright--1", "b", [-0.18, 2.71, 0.88], [0.4, 0.16, 0.56], 0],
  ["actual-at-gun.fixed-carriage.trunnion--1", "r", [-0.12, 2.74, 1.05], [-0.12, 2.57, 1.05], 0.14],
  ["actual-at-gun.fixed-carriage.tire-1", "r", [-0.1, 3.63, 0.52], [-0.1, 3.89, 0.52], 0.52],
  ["actual-at-gun.fixed-carriage.rim-1", "r", [-0.1, 3.615, 0.52], [-0.1, 3.905, 0.52], 0.32],
  ["actual-at-gun.fixed-carriage.hub-1", "r", [-0.1, 3.59, 0.52], [-0.1, 3.93, 0.52], 0.14],
  ["actual-at-gun.fixed-carriage.cradle-upright-1", "b", [-0.18, 3.29, 0.88], [0.4, 0.16, 0.56], 0],
  ["actual-at-gun.fixed-carriage.trunnion-1", "r", [-0.12, 3.26, 1.05], [-0.12, 3.43, 1.05], 0.14],
  ["actual-at-gun.fixed-carriage.elevation-handwheel", "r", [-0.38, 3.44, 0.91], [-0.38, 3.5, 0.91], 0.17],
  ["actual-at-gun.fixed-carriage.left-hinge", "r", [-0.34, 2.69, 0.46], [-0.34, 2.69, 0.72], 0.13],
  ["actual-at-gun.fixed-carriage.left-beam", "b", [-1.258, 2.16, 0.4], [2.12, 0.16, 0.2], 0.524],
  ["actual-at-gun.fixed-carriage.left-spade", "b", [-2.193, 1.62, 0.11], [0.3, 0.48, 0.11], 0.524],
  ["actual-at-gun.fixed-carriage.left-spade-upright", "b", [-2.141, 1.65, 0.25], [0.12, 0.34, 0.31], 0.524],
  ["actual-at-gun.fixed-carriage.left-handle-a", "r", [-1.557, 1.918, 0.51], [-1.557, 1.918, 0.62], 0.025],
  ["actual-at-gun.fixed-carriage.left-handle-b", "r", [-1.315, 2.058, 0.51], [-1.315, 2.058, 0.62], 0.025],
  ["actual-at-gun.fixed-carriage.left-handle", "r", [-1.557, 1.918, 0.62], [-1.315, 2.058, 0.62], 0.025],
  ["actual-at-gun.fixed-carriage.right-hinge", "r", [-0.34, 3.31, 0.46], [-0.34, 3.31, 0.72], 0.13],
  ["actual-at-gun.fixed-carriage.right-beam", "b", [-1.258, 3.84, 0.4], [2.12, 0.16, 0.2], -0.524],
  ["actual-at-gun.fixed-carriage.right-spade", "b", [-2.193, 4.38, 0.11], [0.3, 0.48, 0.11], -0.524],
  ["actual-at-gun.fixed-carriage.right-spade-upright", "b", [-2.141, 4.35, 0.25], [0.12, 0.34, 0.31], -0.524],
  ["actual-at-gun.fixed-carriage.right-handle-a", "r", [-1.617, 3.978, 0.51], [-1.617, 3.978, 0.62], 0.025],
  ["actual-at-gun.fixed-carriage.right-handle-b", "r", [-1.375, 3.838, 0.51], [-1.375, 3.838, 0.62], 0.025],
  ["actual-at-gun.fixed-carriage.right-handle", "r", [-1.617, 3.978, 0.62], [-1.375, 3.838, 0.62], 0.025],
  ["actual-at-gun.lifted-upper.breech", "b", [-0.51, 3, 2.5], [0.72, 0.5, 0.46], 0],
  ["actual-at-gun.lifted-upper.breech-block", "b", [-0.91, 3, 2.5], [0.08, 0.34, 0.31], 0],
  ["actual-at-gun.lifted-upper.barrel", "r", [-0.14, 3, 2.52], [2.4, 3, 2.52], 0.085],
  ["actual-at-gun.lifted-upper.barrel-root", "r", [-0.12, 3, 2.52], [0.82, 3, 2.52], 0.15],
  ["actual-at-gun.lifted-upper.recoil-cylinder--1", "r", [-0.48, 2.81, 2.56], [0.85, 2.81, 2.56], 0.09],
  ["actual-at-gun.lifted-upper.recoil-cylinder-1", "r", [-0.48, 3.19, 2.56], [0.85, 3.19, 2.56], 0.09],
  ["actual-at-gun.lifted-upper.brake-top", "b", [2.46, 3, 2.63], [0.35, 0.25, 0.05], 0],
  ["actual-at-gun.lifted-upper.brake-bottom", "b", [2.46, 3, 2.41], [0.35, 0.25, 0.05], 0],
  ["actual-at-gun.lifted-upper.brake-side--1", "b", [2.46, 2.89, 2.52], [0.35, 0.035, 0.2], 0],
  ["actual-at-gun.lifted-upper.brake-side-1", "b", [2.46, 3.11, 2.52], [0.35, 0.035, 0.2], 0],
  ["actual-at-gun.lifted-upper.muzzle-interior", "b", [2.3, 3, 2.52], [0.015, 0.18, 0.17], 0],
  ["lifting-frame-foot", "b", [-2, 3, 0.12], [0.7, 0.7, 0.24], 0],
  ["lifting-frame-post", "b", [-2, 3, 2.15], [0.22, 0.25, 4.3], 0],
  ["lifting-frame-foot", "b", [3.3, 3, 0.12], [0.7, 0.7, 0.24], 0],
  ["lifting-frame-post", "b", [3.3, 3, 2.15], [0.22, 0.25, 4.3], 0],
  ["lifting-frame-team-crossbar", "b", [0.65, 3, 4.3], [5.6, 0.35, 0.4], 0],
  ["upper-assembly-lifting-chain", "r", [0, 3, 4.1], [0, 3, 2.7], 0.035],
  ["upper-assembly-lifting-chain", "r", [1.5, 3, 4.1], [1.5, 3, 2.7], 0.035],
];
const vehicle = [
  ["local-service-pad", "b", [0, 0, 0.1], [14.8, 11.5, 0.2], 0],
  ["rear-brick-wall", "b", [0, -5.55, 2.8], [14.4, 0.25, 5.6], 0],
];
export const factory = (T) => build(T, vehicle, 6.55),
  steelworks = (T) => build(T, gun, 7.95);
function build(T, parts, scale) {
  const pi = Math.PI,
    V = T.Vector3,
    root = new T.Group();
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
        g.fillRect(x, y, name === "wood" ? rand() * 50 : rand() * 4, rand() * 3);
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
        const x = spacing ? Math.floor((rand() * n) / spacing) * spacing : rand() * n;
        const y = rand() * n;
        for (let k = 0; k < 35; k++) {
          const u = x + (rand() - 0.5) * 28,
            v = y + rand() * 24;
          g.fillStyle = k % 5 === 0 ? "#fff7d487" : k % 2 ? "#5029104d" : "#18161245";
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
      if (name === "pane" || name === "reflection") {
        const glare = g.createLinearGradient(0, 0, n, n);
        for (const [u, c] of [
          [0, "#243d5960"],
          [0.4, "#37546730"],
          [0.41, "#fffffb55"],
          [0.58, "#fffffb55"],
          [0.59, "#ffffff0a"],
          [1, "#17212d68"],
        ])
          glare.addColorStop(u, c);
        g.fillStyle = glare;
        g.fillRect(0, 0, n, n);
      }
      if (name === "firebrick") {
        g.fillStyle = "#31282466";
        for (let j = 0; j < 16; j++) {
          g.fillRect(0, j * 32, n, 3);
          for (let i = 0; i < 8; i++) g.fillRect(64 * i + (j % 2) * 32, j * 32, 3, 32);
        }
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
  finish("roof", parts === vehicle ? 0x798382 : 0x92644c, 64);

  finish("soot", 0x49443f, 64);
  finish("firebrick", 0x9d6548);
  finish("pane", 0x94bfcc);
  finish("reflection", 0xb1cdd2);
  finish("floor", 0xb2a68e, 128);

  finish("wall", 0xbcb59e, 32);
  finish("steel", 0x9c9e99);
  finish("dark", 0x414344);
  finish("blue", 0x2885c9);
  finish("wood", 0xaf9071, 128);
  finish("door", 0x363737);
  finish("glass", 0x87a6aa);
  finish("gold", 0xc0a364);
  finish("trim", 0xd2cfbd);
  mats.lamp = new T.MeshBasicMaterial({ color: 0xd8ceac });
  const unit = new T.BoxGeometry();
  function mesh(geo, m, x, y, z, p = root) {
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
    const o = mesh(new T.CylinderGeometry(rTop, r, v.length(), r > 0.25 ? 24 : 8), m, ...mid.toArray(), p);
    o.quaternion.setFromUnitVectors(new V(0, 1, 0), v.normalize());
    return o;
  }
  function post(x, z, y, h, r, m, p, rt) {
    return rod([x, y, z], [x, y + h, z], r, m, p, rt);
  }
  function combine(parent) {
    const batches = new Map();
    for (const o of parent.children.slice()) {
      if (!o.isMesh || o.material.transparent) continue;
      const mat = o.material;
      if (!batches.has(mat)) batches.set(mat, { position: [], normal: [], uv: [] });
      const batch = batches.get(mat);
      o.updateMatrix();
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry).applyMatrix4(o.matrix);
      for (const name in batch) batch[name].push(...g.attributes[name].array);
      parent.remove(o);
    }
    for (const [material, attrs] of batches) {
      const geometry = new T.BufferGeometry();
      for (const k in attrs) geometry.setAttribute(k, new T.Float32BufferAttribute(attrs[k], k === "uv" ? 2 : 3));
      mesh(geometry, material, 0, 0, 0, parent);
    }
  }

  finish("brick", 0xa67155);
  finish("olive", 0x787963);
  finish("hazard", 0xc7aa64);
  for (const m of Object.values(mats)) m.side = T.DoubleSide;

  function finishFor(id) {
    if (/team|lifting-frame-post/.test(id)) return "blue";
    if (/rim/.test(id)) return "trim";
    if (/brick/.test(id)) return "brick";
    if (/tire|chain|handle/.test(id)) return "door";
    if (/breech/.test(id)) return "olive";
    if (/axle|barrel|brake|beam|ram/.test(id)) return "dark";
    if (/pad/.test(id)) return "wall";
    return "steel";
  }
  function group() {
    const g = new T.Group();
    root.add(g);
    return g;
  }
  const up = group(),
    chains = group(),
    rotors = [];
  const xyz = ([x, z, y]) => [x, y, z];
  // Move the gun and its gantry forward together to leave space for the workbenches.
  const pos = ([x, z, y]) => [x, y, z + (parts === gun ? 1.48 : 0)];
  for (const [id, type, a, b, c] of parts) {
    const m = finishFor(id);
    const parent = id.includes("lifted-upper") ? up : id.includes("lifting-chain") ? chains : root;
    if (type === "b") {
      box(...pos(a), ...xyz(b), m, parent).rotation.y = -c;
    } else {
      rod(pos(a), pos(b), c, m, parent);
    }
  }
  function fan(x, y, z, r) {
    const rotor = group();
    rotor.position.set(x, y, z);
    rotors.push(rotor);
    post(x, z, y - 0.1, 0.08, r, "door");
    for (let i = 0; i < 5; i++) {
      const angle = (i * 2 * pi) / 5;
      box(
        Math.cos(angle) * r * 0.45,
        0,
        Math.sin(angle) * r * 0.45,
        r * 0.8,
        0.04,
        r * 0.31,
        "trim",
        rotor,
      ).rotation.y = -angle;
    }
    post(x, z, y, 0.085, r * 0.2, "gold");
    for (let j = -2; j <= 2; j++)
      box(x + j * r * 0.32, y + 0.09, z, 0.032, 0.036, r * 2 * Math.sqrt(1 - (j * 0.32) ** 2), "dark");
  }
  function stack(x, z, y) {
    post(x, z, y - 0.28, 0.22, 0.39, "dark");
    post(x, z, y - 0.08, 0.105, 0.43, "steel");
    post(x, z, y + 0.026, 0.015, 0.31, "door");
    post(x, z, y - 0.94, 0.13, 0.39, "steel");
  }
  function roofSheet(x, y, z, w, d, angle) {
    box(x, y, z, w, 0.095, d, "roof").rotation.z = angle;
    for (const i of [-1, 1]) box(x, y + 0.063, z + (i * d) / 2, w, 0.12, 0.12, "steel").rotation.z = angle;
    const count = Math.ceil(w / 1.3);
    for (let i = 0; i <= count; i++) {
      const delta = (i / count - 0.5) * w;
      box(x + Math.cos(angle) * delta, y + 0.07 + Math.sin(angle) * delta, z, 0.07, 0.075, d, "steel");
    }
  }
  function litBay(x, y, z) {
    box(x, y, z, 1.55, 0.16, 0.45, "dark");
    box(x, y - 0.095, z, 1.42, 0.067, 0.4, "lamp");
  }
  if (parts === vehicle) {
    for (const s of [-1, 1]) {
      stack(s * 6.3, -4.5, 7.1);
      post(s * 6.3, -4.5, 5.76, 1.14, 0.34, "dark");
      box(s * 7.17, 2.92, -0.61, 0.29, 5.5, 10.18, "brick");
      box(s * 7.17, 0.59, 3, 0.31, 0.8, 5, "brick");
      box(s * 7.17, 1.01, 3, 0.35, 0.13, 5, "trim");
    }
    for (const x of [3.19, 6.41]) {
      const tire = mesh(new T.TorusGeometry(0.363, 0.119, 8, 24), "door", x, 0.393, 5.88);
      tire.rotation.x = Math.PI / 2;
      post(x, 5.88, 0.24, 0.21, 0.279, "steel");
      post(x, 5.88, 0.45, 0.055, 0.181, "dark");
      post(x, 5.88, 0.5, 0.07, 0.081, "trim");
    }
    box(0, 0.09, 6.24, 14.8, 0.18, 1.01, "floor");
    for (const x of [-4.8, 0, 4.8]) {
      roofSheet(x - 0.25, 6.129, -0.625, 4.395, 10.24, 0.2063);
      box(x + 2.14, 6.07, -0.625, 0.88, 0.11, 10.24, "steel").rotation.z = -1.08;
      const strip = (u, h, z, w, t, d, m) => {
        const a = 0.2063;
        box(
          x - 0.25 + u * Math.cos(a) - h * Math.sin(a),
          6.129 + u * Math.sin(a) + h * Math.cos(a),
          z,
          w,
          t,
          d,
          m,
        ).rotation.z = a;
      };
      strip(0, 0.19, 0.89, 2.66, 0.35, 5.94, "dark");
      for (let j = 0; j < 5; j++) {
        const z = -1.45 + j * 1.17;
        for (let k of [-1, 1]) strip(k * 0.61, 0.395, z, 1.14, 0.08, 1.05, j === 1 && k < 0 ? "reflection" : "pane");
        strip(0, 0.46, z - 0.56, 2.52, 0.09, 0.08, "steel");
      }
      for (const side of [-1, 1]) {
        strip(side * 1.28, 0.43, 0.89, 0.12, 0.16, 6, "trim");
        strip(0, 0.44, 0.89 + side * 2.95, 2.63, 0.13, 0.14, "trim");
      }
      strip(0, 0.445, 0.89, 0.09, 0.1, 5.94, "steel");
      strip(0, 0.12, 4.13, 4.23, 0.075, 0.34, "blue");
      box(x, 5.57, 4.42, 4.78, 0.19, 0.27, "blue");
      for (let k = 0; k < 8; k++) box(x - 2.13 + k * 0.535, 5.65 + 0.05 * k, 4.47, 0.545, 0.1 + 0.1 * k, 0.15, "wall");
      litBay(x, 5.4, 4.41);
      for (const i of [-1, 1]) {
        box(x + i * 1.9, 0.22, 2.07, 0.115, 0.035, 7.16, "gold");
        box(x + i * 1.17, 0.235, 2.07, 0.49, 0.05, 7.16, "door");
      }
      box(x, 0.23, 6.54, 3.9, 0.05, 0.29, "hazard");
    }
    for (const x of [-7.15, -2.4, 2.4, 7.15]) {
      box(x, 2.68, 4.29, 0.28, 5.36, 0.42, "steel");
      box(x, 0.55, 4.29, 0.55, 0.88, 0.61, "dark");
      box(x, 1.36, 4.52, 0.3, 0.88, 0.056, "hazard");
      box(x, 4.53, 4.32, 0.42, 0.11, 0.45, "blue");
    }
    for (const x of [-0.4, 4.4]) {
      box(x, 6.62, -4.15, 1.29, 0.24, 1.36, "dark").rotation.z = 0.206;
      box(x, 6.76, -4.15, 1.28, 0.18, 1.33, "steel");
      fan(x, 6.96, -4.15, 0.57);
      box(x, 6.33, -4.15, 0.97, 0.62, 0.97, "door");
    }
  }
  if (parts === gun) {
    // Recess the casting yard into a short transverse hall and a deep west wing.
    box(0, 0.08, 0.23, 11.65, 0.16, 10.28, "floor");
    box(-4.15, 0.12, 4.52, 3.5, 0.16, 1.95, "wall");
    box(-4.17, 2.39, -0.69, 3.43, 4.72, 8.36, "brick");
    box(1.67, 2.34, -4.66, 8.26, 4.64, 0.32, "brick");
    box(5.7, 2.34, -3.19, 0.26, 4.64, 3.36, "brick");
    for (const side of [-1, 1]) {
      roofSheet(-4.17 + side * 0.97, 5.1, -0.65, 2.13, 8.76, -side * 0.365);
      box(-4.17, 4.4, side > 0 ? 3.54 : -4.9, 3.55, 0.51, 0.16, "blue");
      box(1.7, 5.05, -3.22 + side * 0.927, 8.44, 0.16, 2.05, "roof").rotation.x = side * 0.38;
      for (let i = 0; i < 11; i++)
        box(-2.26 + i * 0.79, 5.16, -3.22 + side * 0.927, 0.055, 0.067, 2.03, "dark").rotation.x = side * 0.38;
    }
    box(1.71, 5.48, -3.22, 8.54, 0.17, 0.21, "dark");
    box(-4.17, 5.54, -0.65, 0.21, 0.15, 8.82, "dark");
    for (const [x, z, height] of [[-4.36, 0.81, 9.45]]) {
      post(x, z, 4.65, height - 4.65, 1, "firebrick", root, 0.65);
      for (const u of [0.14, 0.56, 0.83, 0.97]) post(x, z, 4.65 + u * (height - 4.65), 0.145, 1.06 - u * 0.35, "dark");
      post(x, z, height - 0.99, 0.45, 0.714, "trim");
      post(x, z, height - 0.2, 0.28, 0.79, "soot");
      const lip = mesh(new T.TorusGeometry(0.67, 0.105, 8, 32), "steel", x, height + 0.1, z);
      lip.rotation.x = Math.PI / 2;
      post(x, z, height + 0.08, 0.014, 0.588, new T.MeshBasicMaterial({ color: 0x191715 }));
    }
    // Open forge and an overhead travelling rail running out into the yard.
    box(1.69, 3.97, -1.46, 8.26, 0.59, 0.17, "blue");
    for (const x of [-2.32, 0.33, 3.0, 5.68]) {
      box(x, 2, -1.59, 0.22, 4, 0.32, "brick");
      box(x, 0.48, -1.5, 0.31, 0.72, 0.35, "steel");
    }
    for (const x of [-1, 1.66, 4.32]) {
      box(x, 2.17, -3.89, 2.42, 3.94, 0.1, "wall");
      box(x, 3.49, -1.49, 2.4, 0.33, 0.41, "steel");
      box(x, 3.24, -1.38, 1.46, 0.14, 0.3, "lamp");
      box(x, 0.92, -1.37, 2.22, 0.17, 1.36, "wood");
      for (const s of [-1, 1]) box(x + s * 0.9, 0.52, -1.14, 0.16, 0.83, 0.62, "steel");
      for (let j = 0; j < 3; j++)
        rod([x - 0.74, 1.13, -1.7 + 0.32 * j], [x + 0.63, 1.13, -1.7 + 0.32 * j], 0.12, j === 1 ? "steel" : "dark");
      box(x + 0.61, 1.25, -1.18, 0.44, 0.39, 0.49, "olive");
      box(x - 0.45, 1.31, -1.21, 0.65, 0.33, 0.48, "gold");
      box(x - 0.45, 1.51, -1.21, 0.19, 0.12, 0.44, "steel");
    }
    box(-4.17, 2, 3.54, 2.63, 3.6, 0.15, "wall");
    box(-4.17, 3.64, 3.68, 2.81, 0.27, 0.34, "hazard");
    for (let j = 0; j < 4; j++) box(-4.17, 2.55 + j * 0.3, 3.65, 2.51, 0.235, 0.12, "steel");
    // Loose wheels, hubs, spare recoil cylinders, and a breech on timber blocks.
    function wheel(x, z, r) {
      const tire = mesh(new T.TorusGeometry(r * 0.83, r * 0.17, 8, 24), "door", x, 0.2 + r * 0.17, z);
      tire.rotation.x = Math.PI / 2;
      post(x, z, 0.2, 0.18, r * 0.72, "olive");
      for (let i = 0; i < 4; i++) box(x, 0.345, z, r * 1.44, 0.1, 0.08, "steel").rotation.y = (i * Math.PI) / 4;
      post(x, z, 0.35, 0.14, r * 0.25, "dark");
      post(x, z, 0.49, 0.06, r * 0.13, "trim");
    }
    wheel(-1.12, 0.42, 0.77);
    wheel(-0.26, 1.54, 0.62);
    wheel(-3.61, 4.54, 0.78);
    wheel(-5.03, 4.18, 0.57);
    for (const i of [-1, 1]) box(1.77 + i * 0.59, 0.29, 0.86, 0.23, 0.27, 1.79, "wood");
    for (let i = 0; i < 3; i++) {
      const z = 0.31 + i * 0.49;
      rod([0.49, 0.62, z], [2.92, 0.62, z + 0.27], 0.16, "steel");
      rod([0.81, 0.62, z + 0.04], [1.45, 0.62, z + 0.11], 0.215, "olive");
      rod([2.79, 0.62, z + 0.25], [2.95, 0.62, z + 0.27], 0.19, "dark");
    }
    box(-4.22, 0.49, 3.77, 1.58, 0.7, 0.49, "olive");
    box(-4.22, 0.52, 4.05, 0.51, 0.62, 0.24, "steel");
    for (const x of [-2, 3.3]) {
      box(x, 4.3, 1.44, 0.28, 0.34, 6.56, "dark");
      box(x, 4.51, 1.44, 0.16, 0.085, 6.56, "steel");
      box(x, 4.58, 4.38, 0.53, 0.23, 0.67, "gold");
    }
    for (let j = 0; j < 4; j++) {
      const x = 3.97 + j * 0.57;
      rod([x, 0.63, 0.46], [x, 0.63, 4.91], 0.225, "dark");
      rod([x, 0.63, 4.73], [x, 0.63, 4.95], 0.261, "steel");
      rod([x, 0.63, 4.94], [x, 0.63, 4.97], 0.172, "door");
    }
    for (const z of [1.53, 3.98]) {
      box(4.84, 0.25, z, 2.42, 0.35, 0.38, "wood");
      box(4.84, 0.9, z, 2.42, 0.1, 0.24, "steel");
    }
    box(0.45, 0.045, 4.44, 5.81, 0.09, 3.24, "wall");
    box(0.65, 4.56, 4.48, 5.71, 0.12, 0.41, "steel");
    box(0.65, 4.04, 4.48, 5.71, 0.12, 0.41, "dark");
    for (const x of [0, 1.5]) box(x, 4.29, 4.48, 0.354, 0.69, 0.59, "gold");
    for (const x of [-2, 3.3]) box(x, 1.32, 4.48, 0.29, 1.41, 0.28, "dark");
  }
  for (const g of [root, up, chains, ...rotors]) combine(g);
  const parked = [];
  if (parts === vehicle) {
    for (const x of [-4.8, 0, 4.8]) {
      const model = x === 0 ? tank(T, "assembly") : scoutCar(T, x < 0 ? "engine" : "stands");
      model.root.scale.setScalar(x === 0 ? 0.081 : 0.118);
      model.root.position.set(x, x > 0 ? 0.59 : 0.265, x === 0 ? 3.6 : 4.14);
      model.root.rotation.y = 0;
      root.add(model.root);
      parked.push({ model, aim: x === 0 ? -0.26 : -x * 0.095 });
    }
  }
  root.scale.setScalar(scale);
  let lastPaint;
  return {
    root,
    update(time, color) {
      mats.blue.color.setHex(color);
      if (color !== lastPaint) {
        for (const { model, aim } of parked) model.update({ color, aim });
        lastPaint = color;
      }
      for (const rotor of rotors) rotor.rotation.y = time * 3.6;
      if (parts === gun) {
        up.position.y = 0.51 * Math.sin(time * 1.22) - 0.23;
        chains.scale.y = 1 - up.position.y / 1.4;
        chains.position.y = 4.1 * (1 - chains.scale.y);
      }
    },
  };
}
