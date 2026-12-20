import { TERRAIN } from "../protocol.js";

const ROCK_SEARCH = 8;
const EDGE_PADDING = 3;

function nearestDistance(tiles, width, x, y, reach) {
  let best = (reach + 1) ** 2;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const distance = dx * dx + dy * dy;
      if (distance < best && tiles.has((y + dy) * width + x + dx) &&
          x + dx >= 0 && x + dx < width) best = distance;
    }
  }
  return Math.sqrt(best);
}

/** Bake a small tile-resolution mask from authored loam near cliff terrain. */
export function cliffLoamField(map) {
  const { width, height, terrain } = map;
  if (!terrain.includes(TERRAIN.DIRT_A) || !terrain.includes(TERRAIN.ROCK)) return null;
  const rocks = new Set();
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] === TERRAIN.ROCK) rocks.add(i);
  }

  const painted = new Set();
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TERRAIN.DIRT_A) continue;
    const x = i % width, y = Math.floor(i / width);
    if (nearestDistance(rocks, width, x, y, ROCK_SEARCH) > ROCK_SEARCH) continue;
    painted.add(i);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (painted.size === 0) return null;

  const fans = new Set();
  for (const tile of painted) {
    if (nearestDistance(rocks, width, tile % width, Math.floor(tile / width), 1) > Math.SQRT2) {
      fans.add(tile);
    }
  }
  const left = Math.max(0, minX - EDGE_PADDING);
  const top = Math.max(0, minY - EDGE_PADDING);
  const cols = Math.min(width, maxX + EDGE_PADDING + 1) - left;
  const rows = Math.min(height, maxY + EDGE_PADDING + 1) - top;
  const pixels = new Uint8Array(cols * rows * 4);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const tx = left + x, ty = top + y, tile = ty * width + tx;
      const distance = nearestDistance(painted, width, tx, ty, EDGE_PADDING);
      const i = (y * cols + x) * 4;
      const code = terrain[tile];
      // The narrow underlay beneath a rock lip is part of the soil transition.
      const rockLip = code === TERRAIN.ROCK && distance <= Math.SQRT2;
      const soil = painted.has(tile) || rockLip;
      const fanEdge = nearestDistance(fans, width, tx, ty, 1) <= Math.SQRT2;
      const canBlend = code === TERRAIN.GRASS || soil || code === TERRAIN.DIRT_C;
      pixels[i] = soil ? (fanEdge ? 255 : 138) : 0;
      pixels[i + 1] = Math.round(Math.max(0, 1 - distance / EDGE_PADDING) * 255);
      pixels[i + 2] = canBlend ? 255 : 0;
      pixels[i + 3] = rockLip ? 255 : 0;
    }
  }
  return { painted, left, top, cols, rows, pixels };
}
