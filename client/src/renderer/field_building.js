export function fieldBuilding(T, root, seed, brickPaint = false) {
  const V = T.Vector3;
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
      if (name === "brick" || (brickPaint && name === "blue"))
        for (let j = 0; j < n; j += 52) {
          g.fillStyle = "#21180e96";
          g.fillRect(0, j, n, 5);
          g.fillStyle = "#ffebbf73";
          g.fillRect(0, j + 5, n, 3);
          for (let x = j % 104 === 0 ? 0 : 38; x < n; x += 76) {
            g.fillStyle = "#291e16a6";
            g.fillRect(x, j, 4, 52);
            g.fillStyle = rand() < 0.5 ? "#40271223" : "#f7e6c61f";
            g.fillRect(x + 4, j + 8, 72, 44);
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
  function combine(parent) {
    const batches = new Map();
    for (const o of parent.children.slice()) {
      if (!o.isMesh || o.material.transparent) continue;
      const mat = o.material;
      if (!batches.has(mat))
        batches.set(mat, { position: [], normal: [], uv: [] });
      const batch = batches.get(mat);
      o.updateMatrix();
      const g = (
        o.geometry.index ? o.geometry.toNonIndexed() : o.geometry
      ).applyMatrix4(o.matrix);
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

  return { mats, mesh, box, rod, post, combine, rand, texture, finish };
}
