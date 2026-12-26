import { STATS } from "../../config.js";
import { KIND } from "../../protocol.js";
import { mulberry32, normalizeColorNumber, rgba } from "./selection.js";
import { stampWreckage } from "./wreckage.js";

const SOOT_CELL = 4;
const TURN = 6.28; // Preserve the seeded angles of the reviewed marks.
const TONES = ["#50301938", "#3b281c60", "#271e1791", "#191715b0", "#111314cf"];
// p = paint, d = shaded paint, s = shadow. One character per texture pixel.
const CHIPS = [
  ["..p", "ppd", "ss."],
  ["p..", "dp.", ".ss"],
  ["pdp", "ss."],
  [".p..", "pdp.", ".ssd"],
  ["..pp", "ppds", "ss.."],
  ["pd", "ps", ".s"],
];

function stampChip(ctx, shape, color, x, y, flip) {
  for (let row = 0; row < shape.length; row++) {
    for (let col = 0; col < shape[row].length; col++) {
      const part = shape[row][col];
      if (part === ".") continue;
      const px = x + (col - 1) * flip;
      const py = y + row - 1;
      ctx.fillStyle = part === "s" ? "#110f0d9e" : color;
      ctx.globalAlpha = part === "s" ? 1 : 0.89;
      ctx.fillRect(px, py, 1, 1);
      if (part === "d") {
        ctx.fillStyle = "#10121382";
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }
}

export function stampScorch(ctx, decal, downsample) {
  const building = decal.decalClass === "buildingScorch";
  const tank = decal.kind === KIND.TANK;
  const stat = STATS[decal.kind] || {};
  const length = building ? decal.footprintWidth
    : Math.max(22, stat.body?.length || (stat.size || 16) * 2.4) * (tank ? 1.65 : 1);
  const width = building ? decal.footprintHeight
    : Math.max(12, stat.body?.width || (stat.size || 16) * 1.25) * (tank ? 1.38 : 1);
  if (!Number.isFinite(length) || !Number.isFinite(width) || length <= 0 || width <= 0) return false;

  // Rotate the distance field, keeping the pixel grid fixed to the terrain.
  const step = SOOT_CELL / downsample;
  const x = Math.round(decal.x / SOOT_CELL);
  const y = Math.round(decal.y / SOOT_CELL);
  const rx = length * (building ? 0.52 : 0.54) / SOOT_CELL;
  const ry = Math.max(width * 0.61, length * 0.37) / SOOT_CELL;
  const theta = building || !Number.isFinite(decal.facing) ? 0 : decal.facing;
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const random = mulberry32(decal.seed ?? decal.id ?? 1);
  const phase = random() * TURN, phase2 = random() * TURN;
  const field = Array.from({ length: 256 }, () => random() - 0.5);
  const shade = (i, j) => field[(i & 15) + 16 * (j & 15)];
  const span = Math.ceil(Math.max(rx, ry) * 1.45);
  // Bound the raster loop even if a malformed footprint reaches the worker.
  if (span > 128) return false;
  ctx.save();
  try {
    // Fill gaps behind earlier fragments without reading back the shared texture.
    ctx.globalCompositeOperation = "destination-over";
    for (let j = -span; j < span; j++) {
      for (let i = -span; i < span; i++) {
        const u = ((i + 0.5) * cos + (j + 0.5) * sin) / rx;
        const v = ((j + 0.5) * cos - (i + 0.5) * sin) / ry;
        // Even the largest edge (1.21) and patch (+0.25) cannot reach this far.
        if (u * u + v * v > 1.66 * 1.66) continue;
        const angle = Math.atan2(v, u);
        const edge = 1 + 0.12 * Math.cos(3 * angle + phase) + 0.09 * Math.sin(5 * angle + phase2);
        const patch = 0.29 * shade(i >> 1, j >> 1) + 0.21 * shade(i, j);
        const band = Math.floor((1.12 - Math.hypot(u, v) / edge + patch) * TONES.length);
        if (band < 0) continue;
        ctx.fillStyle = TONES[Math.min(TONES.length - 1, band)];
        ctx.fillRect((x + i) * step, (y + j) * step, step, step);
      }
    }

    ctx.globalCompositeOperation = "source-over";
    const color = rgba(normalizeColorNumber(decal.color), 1);
    const count = building ? 5 : tank ? 3 : 2;
    const start = random() * TURN;
    for (let k = 0; k < count; k++) {
      const angle = start + (k + random() * 0.82) * TURN / count;
      const radius = 0.25 + random() * 0.83;
      const a = rx * radius * Math.cos(angle), b = ry * radius * Math.sin(angle);
      const px = Math.round((x + a * cos - b * sin) * step);
      const py = Math.round((y + a * sin + b * cos) * step);
      const shape = CHIPS[Math.floor(random() * CHIPS.length)];
      stampChip(ctx, shape, color, px, py, random() < 0.5 ? 1 : -1);
    }
    stampWreckage(ctx, decal, downsample);
  } finally {
    ctx.restore();
  }
  return true;
}
