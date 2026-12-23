// Brush 店 into the lathe UVs. The rind leans as it narrows, so measure
// the downstroke along the actual shoulder at 45° to the right of front.
export function signShop(T, shell, material, depth, center, size) {
  const width = 512,
    height = 256;
  const pixels = new Uint8Array(width * height * 4).fill(255);
  const { points } = shell.parameters;
  const azimuth = Math.PI / 4;
  const pitch = (55 * Math.PI) / 180;
  const rows = points.map(({ x: r, y: h }, i) => ({
    r,
    h,
    z: shell.attributes.position.getZ(i) - r,
    distance: 0,
  }));
  for (let i = rows.length - 2; i >= 0; i--) {
    const a = rows[i],
      b = rows[i + 1],
      dr = b.r - a.r;
    a.distance =
      b.distance +
      Math.hypot(dr * Math.sin(azimuth), b.h - a.h, depth * (b.z - a.z + dr * Math.cos(azimuth)));
  }
  // Connected round brush segments with a slight taper at the ends.
  const strokes = [
    [
      [46, 7, 5],
      [56, 14, 6],
      [58, 18, 4],
    ],
    [
      [22, 26, 5],
      [65, 24, 5],
      [85, 21, 6],
    ],
    [
      [23, 26, 6],
      [22, 45, 6],
      [19, 63, 5],
      [14, 77, 4],
      [6, 89, 2],
    ],
    [
      [54, 34, 6],
      [53, 61, 5],
    ],
    [
      [54, 46, 4],
      [77, 43, 5],
      [83, 42, 5],
    ],
    [
      [36, 62, 5],
      [39, 92, 5],
    ],
    [
      [36, 64, 4],
      [79, 60, 6],
      [76, 91, 5],
    ],
    [
      [39, 87, 5],
      [76, 85, 5],
    ],
  ];
  function ink(u, v) {
    for (const path of strokes) {
      for (let i = 1; i < path.length; i++) {
        const [x, y, r] = path[i - 1],
          [xx, yy, rr] = path[i];
        const dx = xx - x,
          dy = yy - y;
        const t = Math.max(0, Math.min(1, ((u - x) * dx + (v - y) * dy) / (dx * dx + dy * dy)));
        if ((u - x - t * dx) ** 2 + (v - y - t * dy) ** 2 <= (r + t * (rr - r)) ** 2) return true;
      }
    }
    return false;
  }
  let seed = 517;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  // Thin scuffs expose pale fibres along one side of a darker groove.
  const marks = [
    [-26, -33, 8, -4],
    [-24, -30, 4, -2],
    [13, -38, 4, 2],
    [18, -12, 7, -6],
    [20, -10, 4, -3],
    [-19, -6, 8, 3],
    [25, 17, 9, -4],
    [25, 19, 6, -2],
    [-34, 13, 6, 4],
    [-31, 17, 3, 2],
    [-24, 27, 5, -3],
    [10, 1, 5, -1],
  ];
  for (let y = 0; y < height; y++) {
    const row = ((y + 0.5) / height) * (rows.length - 1);
    const j = Math.floor(row),
      f = row - j;
    const interp = (key) => rows[j][key] * (1 - f) + rows[j + 1][key] * f;
    const r = interp("r"),
      h = interp("h"),
      z = interp("z");
    const v = 100 * ((interp("distance") + center) / size + 0.5);
    for (let x = 0; x < width; x++) {
      const phi = ((x + 0.5) / width) * 2 * Math.PI;
      // Blend the local radius with the mid-shoulder radius to keep the
      // crown of the character from pinching against the neck.
      const u = 100 * (((phi - azimuth) * (0.55 * r + 0.45 * 28)) / size + 0.5);
      const a = r * Math.sin(phi),
        b = depth * (z + r * Math.cos(phi)) * Math.sin(pitch) - h * Math.cos(pitch);
      const k = 4 * (x + y * width);
      const grain = random() - 0.5;
      const fiber = Math.sin(2.7 * a + 0.013 * b * b + 0.5 * Math.sin(0.7 * a));
      let wear = 224 + grain * 35 + fiber * 6 + 6 * Math.sin(0.32 * a + 0.12 * b) * Math.cos(b * 0.38);
      if (random() < 0.009) wear -= 55;
      for (const [sx, sy, dx, dy] of marks) {
        const t = (a - sx) / dx;
        if (t < 0 || t > 1) continue;
        const d = b - sy - t * dy + 0.28 * Math.sin(4 * t);
        const w = Math.sin(t * Math.PI) ** 0.5;
        if (Math.abs(d) < 0.57 * w) wear -= 144 * w;
        else if (d > 0 && d < 1.4 * w) wear += 85 * w;
      }
      pixels[k] = Math.min(255, wear);
      pixels[k + 1] = Math.min(255, wear * 0.98);
      pixels[k + 2] = Math.min(255, wear * 0.92);
      if (u >= 0 && u <= 100 && v >= 0 && v <= 100 && ink(u, v)) {
        pixels[k] = 10;
        pixels[k + 1] = 6;
        pixels[k + 2] = 7;
      }
    }
  }
  const map = new T.DataTexture(pixels, width, height);
  map.wrapS = T.RepeatWrapping;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  material.map = map;
}
