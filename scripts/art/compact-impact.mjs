// Run with node scripts/art/compact-impact.mjs to bake the low-poly impact.
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";
const W = 96,
  H = 96,
  rgba = new Uint32Array(W * H),
  depth = new Float32Array(W * H);
const palette = [
  "211c23",
  "3c3136",
  "5b4842",
  "806553",
  "aa8c6b",
  "daae78",
  "822425",
  "c33717",
  "ef5114",
  "ff8421",
  "ffbc32",
  "ffe451",
  "fff793",
  "ffffd6",
].map((h) => parseInt(h + "ff", 16));
const { min, max, sin, cos, sqrt, exp, floor, round } = Math;
const verts = [
    [0, 0, 1],
    [0, 0, -1],
  ],
  faces = [];
for (let i = 0; i < 10; i++) {
  const a = (i * Math.PI) / 5;
  verts.push([0.894 * cos(a), 0.894 * sin(a), i % 2 ? -0.447 : 0.447]);
  faces.push([i % 2, i + 2, ((i + 2) % 10) + 2], [i + 2, ((i + 1) % 10) + 2, ((i + 2) % 10) + 2]);
}
const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function tri([x, y, z], [a, b, c], [u, v, w], base, fade) {
  a -= x;
  b -= y;
  c -= z;
  u -= x;
  v -= y;
  w -= z;
  const area = a * v - b * u;
  if (Math.abs(area) < 0.01) return;
  const nx = b * w - c * v,
    ny = c * u - a * w;
  const shade =
    ((-0.53 * nx - 0.74 * ny + 0.42 * area) * Math.sign(area)) / sqrt(nx * nx + ny * ny + area * area);
  const color = palette[min(13, max(base >= 6 ? 6 : 0, min(base >= 6 ? 13 : 5, round(base + shade * 2.1))))];
  const l = max(0, Math.ceil(x + min(0, a, u))),
    r = min(W - 1, floor(x + max(0, a, u))),
    end = min(H - 1, floor(y + max(0, b, v)));
  for (let j = max(0, Math.ceil(y + min(0, b, v))); j <= end; j++)
    for (let i = l; i <= r; i++) {
      const s = ((i - x) * v - (j - y) * u) / area,
        t = ((j - y) * a - (i - x) * b) / area;
      if (s < 0 || t < 0 || s + t > 1 || dither[(i & 3) + 4 * (j & 3)] >= fade * 16) continue;
      const k = i + j * W,
        h = z + s * c + t * w;
      if (h > depth[k]) {
        depth[k] = h;
        rgba[k] = color;
      }
    }
}
function compact(cx, cy, r, time, id, wall = false) {
  r *= 0.5;
  let seed = 125 + id * 321,
    rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const q = time / 500,
    grow = 1 - exp(-17 * q),
    spread = 1 - exp(-7 * q);
  function chunk(x, y, z, wide, long, high, angle, spin, base, alpha) {
    if (alpha <= 0 || high < 0.005) return;
    const A = cos(angle),
      B = sin(angle),
      C = cos(spin),
      D = sin(spin);
    const pts = verts.map(([i, j, k]) => {
      const a = (i * C - k * D) * long,
        b = j * wide,
        h = z + (k * C + i * D) * high;
      const X = x + a * A - b * B,
        Y = y + a * B + b * A;
      return [cx + r * X, cy + r * (0.864 * Y - 0.504 * h), r * (0.504 * Y + 0.864 * h)];
    });
    for (const [a, b, c] of faces) tri(pts[a], pts[b], pts[c], base, alpha);
  }

  // Short-lived dust and cooling fire
  for (let i = 0; i < 9; i++) {
    const angle = wall ? 1.35 * Math.sin(i * 2.4) : i * 2.4,
      d = (0.55 + 0.35 * rnd()) * spread,
      s = (0.1 + 0.15 * rnd()) * grow;
    chunk(cos(angle) * d, sin(angle) * d, 0.05, s, s, s * 0.65, angle, q, 3, 0.65 - 1.3 * q);
  }
  for (let i = 0; i < 10; i++) {
    const angle = wall ? 0.97 * Math.sin(i * 2.4) : i * 2.4 + q * 0.5,
      d = i === 0 ? 0 : (0.27 + 0.33 * rnd()) * spread;
    const size = (wall ? 0.65 : 1) *
      (i === 0 ? 0.58 : 0.25 + 0.21 * rnd()) * (0.42 + 0.58 * grow) * max(0, 1 - 1.68 * max(0, q - 0.19));
    const h = 0.09 + q * (0.4 + 0.85 * rnd()),
      heat = 1 - 2.95 * q + 0.22 * rnd() - 0.65 * d;
    chunk(
      cos(angle) * d,
      sin(angle) * d,
      h,
      size,
      size * 1.04,
      size * 0.97,
      angle,
      rnd() * 5 + q * 2,
      heat > 0.08 ? 6 + 6.7 * heat : 2 + q,
      1.68 - 3.2 * q,
    );
  }
  const core = (wall ? 0.3 : 0.48) * max(0, 1 - q * 3.2);
  chunk(0, 0.09, 0.45, core, core * 1.22, core, 0.1, 3 * q, 14 - 9 * q, 1);
  // Slim tapered streaks break up into tumbling flecks
  for (let i = 0; i < (wall ? 11 : 48); i++) {
    const angle = wall ? (rnd() - 0.5) * 2.25 : i * 2.4 + 0.27 * rnd(),
      life = 0.44 + 0.56 * rnd(),
      u = q / life;
    const reach = wall ? 0.85 + 1.1 * rnd() : 1.08 + 0.78 * rnd(),
      height = 0.09 + 0.51 * rnd(),
      width = 0.041 + 0.042 * rnd(),
      spin = rnd() * 10;
    if (u >= 1) continue;
    const d = reach * (1 - exp(-5.8 * u)),
      z = 4 * height * u * (1 - u);
    const len = (0.23 + 0.25 * width * 10) * exp(-3.5 * u) * grow;
    const dir = angle + spin * u * u,
      x = cos(angle) * d,
      y = sin(angle) * d;
    const col = i % 3 === 0 && u < 0.54 ? 13 : i % 4 === 0 ? 5 : 0;
    const fade = min(1, 2.3 * (1 - u));
    const X = cx + r * x,
      Y = cy + r * (0.864 * y - 0.504 * z),
      Z = r * (0.504 * y + 0.864 * z);
    const dx = cos(dir),
      dy = sin(dir),
      w = width * r,
      L = (len + width) * r;
    tri(
      [X + dy * w, Y - dx * w, Z],
      [X - dy * w, Y + dx * w, Z + 0.2],
      [X - dx * L * 2, Y - dy * L * 2, Z - 0.2],
      col,
      fade,
    );
    if (i % 3 === 0) chunk(x, y, z, width, width * 1.45, width, dir, u * 9, col, fade);
  }
}
// The prototype sampled a 64-world-pixel mortar radius at 1.237x zoom
// and half resolution. Keep this projection fixed for all weapon profiles.
const sheet = new PNG({ width: 10 * W, height: 13 * H });
sheet.data.fill(0);
function stamp(cell) {
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const offset = (floor(cell / 10) * H + y) * sheet.width + (cell % 10) * W + x;
      sheet.data.writeUInt32BE(rgba[y * W + x], offset * 4);
    }
}
for (let cell = 0; cell < 90; cell++) {
  depth.fill(-Infinity);
  rgba.fill(0);
  compact(W / 2, H / 2, 39.552, ((cell % 30) * 500) / 30, floor(cell / 30));
  stamp(cell);
}
// One separate warm screen-blend mask with the prototype's falloff.
const stops = [
  [0, 255, 255, 180, 255],
  [0.25, 255, 237, 99, 255],
  [0.51, 255, 197, 26, 205],
  [0.76, 255, 160, 6, 85],
  [1, 255, 146, 0, 0],
];
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const r = min(1, Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2) / (W / 2));
    const i = stops.findIndex((stop) => stop[0] >= r);
    const a = stops[i - 1],
      b = stops[i],
      t = (r - a[0]) / (b[0] - a[0]);
    rgba[y * W + x] = a
      .slice(1)
      .reduce((value, start, k) => value * 256 + round(start * (1 - t) + b[k + 1] * t), 0);
  }
stamp(90);
// One-sided ejecta, pointing out of the hull along local +X.
for (let i = 0; i < 30; i++) {
  depth.fill(-Infinity);
  rgba.fill(0);
  compact(22, H / 2, 39.552, i * 500 / 30, 3, true);
  stamp(100 + i);
}
writeFileSync(
  new URL("../../client/assets/effects/compact-impact.png", import.meta.url),
  PNG.sync.write(sheet),
);
