// Each scratch rig owns its materials, geometry and animated roof fans.
export function createIndustrialModel(T, roofColor, { works = false } = {}) {
  const pi = Math.PI,
    V = T.Vector3,
    root = new T.Group();
  // Finish order determines the seeded weathering on each surface.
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
  finish("roof", roofColor, 64);

  if (works) {
    finish("soot", 0x49443f, 64);
    finish("firebrick", 0x9d6548);
    finish("pane", 0x94bfcc);
    finish("reflection", 0xb1cdd2);
    finish("floor", 0xb2a68e, 128);
  }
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
  finish("brick", 0xa67155);
  finish("olive", 0x787963);
  if (works) finish("hazard", 0xc7aa64);
  for (const m of Object.values(mats)) m.side = T.DoubleSide;

  const unit = new T.BoxGeometry();
  function primitives(parent) {
    function mesh(geo, m, x, y, z, p = parent) {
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
    return { mesh, box, rod, post };
  }
  const { mesh, box, rod, post } = primitives(root);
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

  function group() {
    const g = new T.Group();
    root.add(g);
    return g;
  }
  const rotors = [];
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
  function litBay(x, y, z) {
    box(x, y, z, 1.55, 0.16, 0.45, "dark");
    box(x, y - 0.095, z, 1.42, 0.067, 0.4, "lamp");
  }
  function update(time, color) {
    mats.blue.color.setHex(color);
    for (const rotor of rotors) rotor.rotation.y = time * 3.6;
  }
  return { root, mats, texture, primitives, mesh, box, rod, post, combine, group, rotors, fan, litBay, update };
}
