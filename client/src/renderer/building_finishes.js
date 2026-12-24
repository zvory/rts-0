// Each rig has a disposable texture wrapper. Three shares immutable GPU storage
// for wrappers with the same source and sampler settings.
export function buildingFinishes(T, surfaces, seed = 942) {
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function texture(fn, n = 512) {
    const c = new OffscreenCanvas(n, n);
    c.width = c.height = n;
    fn(c.getContext("2d"), n);
    return canvasTexture(c);
  }
  function canvasTexture(c) {
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const mats = {};
  function* weathering(name, spacing, brick, speculative = false) {
    // Tint belongs to the material. Only the grain and overlays affect the canvas.
    const key = `${seed}:${name}:${spacing}:${brick}`;
    const cached = surfaces?.get(key);
    if (cached) {
      // Later model details consume the same random stream as the paint.
      seed = cached.nextSeed;
      if (speculative) return;
      const map = canvasTexture(cached.source.data);
      map.source = cached.source;
      return map;
    }
    const n = 512;
    const canvas = new OffscreenCanvas(n, n);
    const g = canvas.getContext("2d");
    {
      g.fillStyle = name === "blue" ? "#ffffff" : "#e4e4e4";
      g.fillRect(0, 0, n, n);
      for (let k = 0; k < 35000; k++) {
        if (speculative && k && k % 5000 === 0) {
          yield;
          // A visible rig may have painted this surface between slices.
          const ready = surfaces?.get(key);
          if (ready) {
            seed = ready.nextSeed;
            return;
          }
        }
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
      if (brick)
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
    }
    const map = canvasTexture(canvas);
    surfaces?.set(key, { source: map.source, nextSeed: seed });
    return map;
  }
  function finish(name, color, spacing = 0, brick = false) {
    // Rendering never waits for a future frame or uses partial paint.
    const map = weathering(name, spacing, brick).next().value;
    mats[name] = new T.MeshStandardMaterial({
      color,
      map,
      roughness: 0.72,
      bumpMap: map,
      bumpScale: 0.016,
    });
  }
  function* preload(finishes) {
    for (const [name, , spacing = 0, brick = false] of finishes) {
      const map = yield* weathering(name, spacing, brick, true);
      if (map) yield map;
    }
  }
  return { mats, finish, texture, rand, preload };
}
