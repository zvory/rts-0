import { CLIFF_FIELD_STEP as step } from "./cliff_field.js";
import { hash2 } from "./shared.js";

// Chipped sandstone column. Rings run from the flared foot to the stone cap.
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
    [-7, -5, 43],
    [3, -8, 44],
    [8, -4, 44],
    [7, 4, 45],
    [2, 7, 44],
    [-4, 7, 43],
    [-8, 3, 44],
  ],
];
const slope = 1.22077459;
const stone = [137, 129, 111];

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
    const brightness = tone * (0.61 + 0.69 * light);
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
        const bed =
          (z + 0.025 * (left + x * pixel) + grain) % 7 < 1.1 ? 0.81 : 1;
        const shade =
          brightness *
          (0.88 + grain * 0.24) *
          (bed * Math.min(1, 0.68 + z * 0.024));
        for (let k = 0; k < 3; k++)
          pixels[4 * i + k] = Math.round((stone[k] * shade) / 4) * 4;
        pixels[4 * i + 3] = 255;
      }
  }

  const inRock = (x, y) =>
    field.rock(Math.floor(x / tileSize), Math.floor(y / tileSize));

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
      // Height sampling clamps at map edges and can bleed into adjacent cells.
      if (!inRock(x, y)) continue;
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
        center = project([0, 0, 46]);
      const tone = 0.84 + seed * 0.32;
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
  // Probe the footprint in world space so a chunk boundary never creates a rim.
  function exposed(x, y) {
    return !inRock(x, y) || field.depthAt(x, y) < -0.04;
  }

  // Round the back and side corners and expose the underlying mesh there.
  for (let i = 0; i < depth.length; i++) {
    const z = depth[i];
    if (!z) continue;
    const x = left + ((i % w) + 0.5) * pixel,
      y = top + (Math.floor(i / w) + 0.5) * pixel;
    // Clip projected faces to the authoritative footprint.
    if (!inRock(x, y) || z < 1.8) {
      pixels.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    // Outside the footprint depth samples are zero. Extend the last
    // interior sample instead of interpolating back up to zero.
    const edge = field.depthAt(
      inRock(x + step, y)
        ? x
        : x - (x % tileSize) + tileSize - step,
      inRock(x, y + step)
        ? y
        : y - (y % tileSize) + tileSize - step,
    );
    const grain = hash2(x, y);
    if (edge < -0.055 + grain * 0.03) {
      pixels.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    const groundY = y + z * slope;
    const crown = field.peakAt(x, groundY);
    if (z <= 28 || z <= crown - 12 || field.depthAt(x, groundY) <= 0.075)
      continue;

    // A small fan follows the silhouette, including diagonal coves. Clipping
    // the outermost chips keeps tile corners out of the visible cap.
    const radius = 12 + 3 * Math.sin(x * 0.13 + y * 0.06) + grain * 2;
    const north = exposed(x, y - radius);
    const west = exposed(x - radius, y);
    const east = exposed(x + radius, y);
    const leftCorner = exposed(x - radius * 0.8, y - radius * 0.8);
    const rightCorner = exposed(x + radius * 0.8, y - radius * 0.8);
    const exposure =
      Number(north) +
      Number(west) +
      Number(east) +
      Number(leftCorner) +
      Number(rightCorner);
    const chip = 3 + 2 * Math.sin(x * 0.085 - y * 0.11) + grain * 2;
    if (
      exposure >= 2 &&
      (exposed(x, y - chip) ||
        exposed(x - chip, y) ||
        exposed(x + chip, y) ||
        (north &&
          (west || east) &&
          exposed(x, y - radius * 0.65) &&
          (exposed(x - radius * 0.65, y) || exposed(x + radius * 0.65, y))))
    ) {
      pixels.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    // Keep the facets of the same projected columns across the plateau.
    const rim = edge <= 0.012 || exposure >= 2;
    const shade = 0.345 + grain * 0.05 + (field.peakAt(x, y) - 52) * 0.004;
    for (let k = 0; k < 3; k++) {
      const faceColor = pixels[4 * i + k];
      pixels[4 * i + k] = rim
        ? faceColor * 0.69 + stone[k] * (0.29 + grain * 0.1)
        : faceColor * 0.23 + stone[k] * shade;
    }
  }
  return new Uint8Array(pixels.buffer);
}
