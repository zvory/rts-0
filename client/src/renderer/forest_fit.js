import { forestOwnedDoodadIds, forestSpansFromTiles } from "../map_authoring/forests.js";
import { CAMERA } from "../config.js";

// Fit the tilted view once in ground coordinates. The saved roots are calibrated for flat sprites.
const STEP = 8;
// Leave space for the full projected crown beyond a map boundary.
const PAD = 36;
const MAX_SHIFT = 6; // 48 world pixels on each axis
const TILT_SLOPE = Math.tan((CAMERA.experimentalMapTilt * Math.PI) / 180);
const ROTATION = (35 * Math.PI) / 180;
const COS = Math.cos(ROTATION),
  SIN = Math.sin(ROTATION);
// Retain some motion between crown layers without displacing the whole crown
// across a tile at the edge of the screen. Decorative models keep full depth.
export const FOREST_PARALLAX = 0.2;

// Project the seven foliage masks at the usual camera angle. A standing infantry
// torso sits about 14 ground pixels north of its selection point in this view.
function footprint(model, scale, record, stride) {
  const offsets = [];
  for (let j = -24; j <= 0; j++) {
    const y = (j + 0.5) * STEP - (record.y % STEP);
    if (y >= 0) continue; // World-Y sorting puts units south of the root in front.
    for (let i = -10; i <= 10; i++) {
      const x = (i + 0.5) * STEP - (record.x % STEP);
      for (const card of model.cards) {
        if (!card.horizontal) continue;
        const [cx, h, cz] = card.center;
        const z = (y - 14) / scale + h * TILT_SLOPE;
        const u = Math.floor(32 + (64 * ((COS * x) / scale + SIN * z - cx)) / card.width);
        const v = Math.floor(32 + (64 * (COS * z - (SIN * x) / scale - cz)) / card.height);
        if (u >= 0 && u < 64 && v >= 0 && v < 64 && card.leaves[v * 64 + u]) {
          offsets.push(j * stride + i);
          break;
        }
      }
    }
  }
  return offsets;
}

export function fitForest(map, instances, shadows) {
  const { width, height, tileSize, concealmentTiles } = map;
  for (const tree of instances.values()) tree.forestRoot = null;
  if (
    !concealmentTiles?.length ||
    tileSize !== 32 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 256 ||
    height > 256
  )
    return;
  // Match the full generated record. A manual tree can share a generated id.
  // Live maps provide the merged concealment mask, so unverifiable records
  // (including ambiguous mixed overlays) keep their original placement.
  const records = Array.from(instances.values(), (tree) => tree.record);
  if (!records.length) return;
  const owned = forestOwnedDoodadIds(records, {
    width,
    height,
    forestSpans: forestSpansFromTiles(concealmentTiles, map),
  });
  if (!owned.size) return;

  const stride = width * 4 + PAD * 2;
  const area = stride * (height * 4 + 2 * PAD);
  const desired = new Uint8Array(area);
  const coverage = new Uint16Array(area);
  const index = (x, y) => (y + PAD) * stride + x + PAD;
  for (const { x, y } of concealmentTiles) {
    for (let j = 0; j < 4; j++) {
      const start = index(x * 4, y * 4 + j);
      desired.fill(1, start, start + 4);
    }
  }
  const entries = [];
  for (const tree of instances.values()) {
    if (!tree.treeVariantKey) continue;
    const { record, variation } = tree;
    if (!owned.has(record.id)) continue;
    const { model } = shadows.tiltedModel(tree.treeVariantKey);
    const cells = footprint(model, variation, record, stride);
    const origin = index(Math.floor(record.x / STEP), Math.floor(record.y / STEP));
    for (const offset of cells) coverage[origin + offset]++;
    entries.push({ tree, cells, origin, current: origin });
  }
  entries.sort((a, b) => a.tree.record.id - b.tree.record.id);
  // Move each tree against the union of its neighbors. Reward newly covered
  // ground, penalize overhang, and prefer small displacements on ties.
  for (const step of [2, 1]) {
    for (const e of entries) {
      const { tree, cells, origin, current } = e;
      for (const cell of cells) coverage[current + cell]--;
      const { x, y } = tree.record;
      let best = -Infinity;
      for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy += step) {
        for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx += step) {
          const px = x + dx * STEP,
            py = y + dy * STEP;
          if (px < 0 || px >= width * 32 || py < 0 || py >= height * 32) continue;
          const start = origin + dy * stride + dx;
          let score = -0.16 * (dx * dx + dy * dy);
          for (const cell of cells) {
            const p = start + cell;
            if (!desired[p]) score -= 1.25;
            else if (!coverage[p]) score++;
          }
          if (score > best) {
            best = score;
            e.current = start;
            tree.forestRoot = { x: px, y: py };
          }
        }
      }
      for (const cell of cells) coverage[e.current + cell]++;
    }
  }
}
