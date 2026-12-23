import {
  CLIFF_FIELD_STEP as step,
  MESA_HEIGHT,
  cliffNoise,
} from "./cliff_field.js";
import { hash2 } from "./shared.js";

// Chipped sandstone column. Rings run from the flared foot to the overhanging caprock.
// Each vertex is (east, south, height) in local model coordinates.
const rings = [
  [
    [-12, -6, 0],
    [3, -12, 0],
    [12, -4, 0],
    [13, 6, 0],
    [5, 11, 0],
    [-6, 13, 0],
    [-14, 4, 0],
  ],
  [
    [-10, -5, 16],
    [3, -10, 18],
    [9, -4, 17],
    [10, 5, 15],
    [4, 9, 17],
    [-5, 10, 18],
    [-11, 4, 16],
  ],
  [
    [-11, -6, 19],
    [4, -11, 20],
    [11, -4, 19],
    [11, 6, 18],
    [4, 11, 19],
    [-6, 11, 20],
    [-12, 5, 19],
  ],
  [
    [-9, -7, 38],
    [3, -10, 37],
    [10, -4, 36],
    [8, 6, 39],
    [3, 8, 37],
    [-5, 9, 36],
    [-10, 3, 38],
  ],
  [
    [-11, -8, 44],
    [4, -12, 44],
    [12, -5, 44],
    [10, 7, 44],
    [4, 10, 44],
    [-6, 11, 44],
    [-12, 4, 44],
  ],
];
const slope = 1.22077459;
const caprock = [184, 128, 83];
const rim = [219, 162, 103];
// Unequal sediment beds run across facets and neighboring rock columns.
const foot = [152, 89, 60];
const sandstone = [178, 94, 61];
const seam = [145, 71, 45];
const ledge = [204, 123, 76];

function bedColor(height) {
  if (height < 10) return foot;
  if (height < 14) return ledge;
  if (height < 21) return seam;
  if (height < 37) return sandstone;
  if (height < 40) return ledge;
  if (height < 48) return seam;
  return sandstone;
}

export function bakeCliffModel(
  field,
  sun,
  left,
  top,
  width,
  height,
  pixel,
  tileSize,
) {
  const w = width / pixel,
    h = height / pixel;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const depth = new Float32Array(w * h);
  const lightLength = Math.hypot(sun.directionX, sun.directionY, sun.slope);

  // Orthographic z-buffer. At fixed projected Y the highest surface is closest.
  function face(a, b, c, tone) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const det = ux * vy - uy * vx;
    if (det <= 0) return;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = det - slope * ny;
    const light = Math.max(
      0,
      (nx * sun.directionX + ny * sun.directionY + nz * sun.slope) /
        (Math.hypot(nx, ny, nz) * lightLength),
    );
    const brightness = tone * (0.71 + 0.46 * light);

    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) / pixel - 0.5));
    const x1 = Math.min(
      w - 1,
      Math.floor(Math.max(a[0], b[0], c[0]) / pixel - 0.5),
    );
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) / pixel - 0.5));
    const y1 = Math.min(
      h - 1,
      Math.floor(Math.max(a[1], b[1], c[1]) / pixel - 0.5),
    );
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5) * pixel - a[0],
          dy = (y + 0.5) * pixel - a[1];
        const u = (dx * vy - dy * vx) / det,
          v = (dy * ux - dx * uy) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = a[2] + u * uz + v * vz,
          i = y * w + x;
        if (z <= depth[i]) continue;
        depth[i] = z;
        const grain = hash2(left + x * pixel, top + y * pixel);
        const layer = z + 2.4 * Math.sin((left + x * pixel) / 59) + grain * 0.8;
        const base = bedColor(layer);
        const shade =
          brightness * (0.91 + grain * 0.18) * Math.min(1, 0.63 + z * 0.026);
        for (let k = 0; k < 3; k++)
          pixels[4 * i + k] = Math.round((base[k] * shade) / 4) * 4;
        pixels[4 * i + 3] = 255;
      }
  }

  // Anchor the staggered rows in world space, including models projecting
  // into this chunk from the south and across either side.
  for (
    let row = Math.floor((top - 24) / 12);
    row * 12 < top + height + 120;
    row++
  ) {
    for (
      let col = Math.floor((left - 32) / 15);
      col * 15 < left + width + 24;
      col++
    ) {
      const seed = hash2(col, row),
        turn = hash2(row + 91, col) * 6.28;
      const x = col * 15 + (row & 1) * 7 + seed * 5,
        y = row * 12 + hash2(col + 13, row) * 5;
      const z = field.heightAt(x, y);
      if (z < 1) continue;
      const scale = 0.94 + hash2(col, row + 71) * 0.4;
      const cos = Math.cos(turn) * scale,
        sin = Math.sin(turn) * scale;
      const project = ([u, v, t]) => {
        const height = (t * z) / 44;
        return [
          x - left + u * cos - v * sin,
          y - top + u * sin + v * cos - height * slope,
          height,
        ];
      };
      const layers = rings.map((r) => r.map(project)),
        center = project([0, 0, 44]);
      const tone = 0.9 + seed * 0.2;
      for (let i = 0; i < 7; i++) {
        const j = (i + 1) % 7;
        for (let k = 0; k < 4; k++) {
          const low = layers[k],
            high = layers[k + 1];
          face(low[i], low[j], high[i], tone);
          face(high[i], low[j], high[j], tone);
        }
        face(layers[4][i], layers[4][j], center, tone);
      }
    }
  }
  // A flat sandstone shelf covers the crowns, leaving the broken stone
  // exposed along the escarpment. Erode the silhouette inside ROCK cells.
  for (let i = 0; i < depth.length; i++) {
    const z = depth[i];
    if (!z) continue;
    const x = left + ((i % w) + 0.5) * pixel,
      y = top + (Math.floor(i / w) + 0.5) * pixel;
    // Outside the footprint depth samples are zero. Extend the last
    // interior sample instead of interpolating back up to zero.
    const edge = field.depthAt(
      field.rock(Math.floor((x + step) / tileSize), Math.floor(y / tileSize))
        ? x
        : x - (x % tileSize) + tileSize - step,
      field.rock(Math.floor(x / tileSize), Math.floor((y + step) / tileSize))
        ? y
        : y - (y % tileSize) + tileSize - step,
    );
    const grain = hash2(x, y);
    if (edge < -0.055 + grain * 0.03 || z < 1.8) {
      pixels.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    if (z < MESA_HEIGHT - 4) continue;
    const inset = Math.min(edge, field.depthAt(x, y + MESA_HEIGHT * slope));
    const base = inset < 0.08 + grain * 0.025 ? rim : caprock;
    const wash =
      cliffNoise(x / 86, y / 58) * 0.69 + cliffNoise(x / 28, y / 16) * 0.31;
    const shade = 0.82 + Math.floor(wash * 7) * 0.045 + grain * 0.09;
    for (let k = 0; k < 3; k++) pixels[i * 4 + k] = Math.round(base[k] * shade);
  }
  return new Uint8Array(pixels.buffer);
}
