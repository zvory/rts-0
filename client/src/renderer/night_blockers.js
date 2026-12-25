import { projectRendererWorldPoint as project } from "./upright_unit_sprite.js";

// Store one half of each centrally symmetric silhouette. The second half
// is its reflection about the screen-space center.
function footprint(length, width, lift, hull = false) {
  const xy = [];
  const curve = (v) => (hull ? Math.sign(v) * Math.abs(v) ** 0.38 : v);
  for (let k = 0; k < 6; ++k) {
    xy.push(length * curve(Math.cos((k * Math.PI) / 6)), width * curve(Math.sin((k * Math.PI) / 6)));
  }
  return { xy, lift, hull };
}
const shapes = new Map([
  ["tank", footprint(29, 18, 10, true)],
  ["rocket_launcher", footprint(25, 10, 8, true)],
  ["scout_car", footprint(20, 10, 8, true)],
  ["command_car", footprint(18, 9, 8, true)],
  ["anti_tank_gun", footprint(12, 9, 6)],
]);
const infantry = footprint(5.6, 4.2, 4.8);
const CELL = 96;

// The frame owns the grid. Link each blocker into a single bucket and
// expand light bounds by the largest projected radius to avoid duplicates.
export function buildBlockers(r, scene) {
  const grid = new Map();
  const points = new Float32Array(scene.bodies.size * 12);
  let offset = 0,
    padding = 0;
  const zoom = (r.world?.scale?.x || 1) * 0.5;
  const h = r.app?.renderer?.screen?.height;
  const cx = (r.app?.renderer?.screen?.width || 0) * 0.5;
  const tilt = h ? ((r._mapTiltDegrees || 0) * Math.PI) / 180 : 0;
  const shear = tilt ? Math.sin(tilt) / (3 * h) : 0;
  const cosine = Math.cos(tilt);
  for (const b of scene.bodies.values()) {
    const { xy, lift, hull } = shapes.get(b.kind) ?? infantry;
    const q = project(r, { x: b.x, y: b.y - lift });
    if (!(q.depth > 0)) continue;
    const x = q.x * 0.5,
      y = q.y * 0.5;
    const s = Math.sin(b.angle || 0),
      c = Math.cos(b.angle || 0);
    // Local derivative of the camera homography at the feet.
    const scale = zoom / q.depth,
      skew = (q.x - cx) * shear;
    const vertical = (scale * cosine) / q.depth;
    let radius2 = 0;
    for (let i = 0; i < 12; i += 2) {
      const u = xy[i] * c - xy[i + 1] * s,
        v = xy[i] * s + xy[i + 1] * c;
      const px = scale * (u + v * skew),
        py = vertical * v;
      points[offset + i] = px;
      points[offset + i + 1] = py;
      radius2 = Math.max(radius2, px * px + py * py);
    }
    const row = Math.floor(y / CELL), col = Math.floor(x / CELL);
    const key = `${row},${col}`;
    const radius = Math.sqrt(radius2);
    padding = Math.max(padding, radius);
    grid.set(key, { row, col, x, y, radius, offset, hull, id: b.id, height: b.height ?? (hull ? 23 : 16), next: grid.get(key) });
    offset += 12;
  }

  let occupiedCells;
  function* cellsInBounds(left, right, top, bottom) {
    // A silhouette near the perspective horizon can make padding enormous.
    // Keep scans proportional to occupied cells and preserve row-major order
    // when the shadow buffer fills partway through a query.
    const columns = right - left + 1, rows = bottom - top + 1;
    if (!(columns * rows <= grid.size)) {
      occupiedCells ??= [...grid.values()].sort((a, b) => a.row - b.row || a.col - b.col);
      for (const cell of occupiedCells) {
        if (cell.row >= top && cell.row <= bottom && cell.col >= left && cell.col <= right) yield cell;
      }
      return;
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const cell = grid.get(`${top + row},${left + col}`);
        if (cell) yield cell;
      }
    }
  }

  return function shadows(x, y, range, ownerId, ux, uy, spread, height, write) {
    const beam = ux !== 0 || uy !== 0;
    const farX = x + ux * range,
      farY = y + uy * range;
    const lateral = beam ? range * (spread + 0.12) + 10 : range;
    const mx = padding + (beam ? lateral * Math.abs(uy) : lateral);
    const my = padding + (beam ? lateral * Math.abs(ux) : lateral);
    const left = Math.floor((Math.min(x, farX) - mx) / CELL);
    const right = Math.floor((Math.max(x, farX) + mx) / CELL);
    const top = Math.floor((Math.min(y, farY) - my) / CELL);
    const bottom = Math.floor((Math.max(y, farY) + my) / CELL);
    for (const cell of cellsInBounds(left, right, top, bottom)) {
      for (let b = cell; b; b = b.next) {
        if (b.id === ownerId) continue;
        const rx = b.x - x,
          ry = b.y - y;
        if (beam) {
          const ahead = rx * ux + ry * uy;
          if (
            ahead <= 0 ||
            ahead > range + b.radius ||
            Math.abs(rx * uy - ry * ux) > 10 + ahead * (spread + 0.12) + 1.15 * b.radius
          )
            continue;
        }
        const d = Math.sqrt(rx * rx + ry * ry);
        if (d < 1 || d > range + b.radius) continue;
        const dx = rx / d,
          dy = ry / d;
        let low = 0,
          high = 0,
          depth = 0;
        for (let i = b.offset; i < b.offset + 12; i += 2) {
          const px = points[i],
            py = points[i + 1];
          const along = px * dx + py * dy,
            side = px * dy - py * dx;
          depth = Math.max(depth, Math.abs(along));
          const a = side / Math.max(1, d + along),
            z = -side / Math.max(1, d - along);
          low = Math.min(low, a, z);
          high = Math.max(high, a, z);
        }
        if (!beam && d - depth < 1) continue;
        const start = Math.max(2, d + depth * (beam ? (b.hull ? -0.36 : 0.12) : -0.3));
        const end = !beam && height > b.height ? Math.min(range, (d * height) / (height - b.height)) : range;
        if (end <= start) continue;
        if (
          write(
            dx,
            dy,
            start,
            end,
            low,
            high,
            beam ? 0.058 + Math.min(0.12, 5 / start) : 0.12,
            beam ? (b.hull ? 0.95 : 0.87) : 0.89,
          ) === false
        )
          return;
      }
    }
  };
}
