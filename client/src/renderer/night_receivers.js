import { emitHeadlights } from "./night_emit.js";

function smoothstep(start, end, value) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function transmission(blocker, x, y) {
  const [dx, dy, start, end, low, high, softness, opacity] = blocker;
  if (start < 0) {
    // Same ellipse and extinction as the terrain light shader.
    const cx = dx / -start, cy = dy / end;
    const rx = x / -start, ry = y / end;
    const length2 = rx * rx + ry * ry;
    const side = rx * cy - ry * cx;
    const chord = length2 - side * side;
    if (chord <= 0 || length2 < 0.00001) return 1;
    const mid = (rx * cx + ry * cy) / length2;
    const half = Math.sqrt(chord) / length2;
    const through = Math.max(0, Math.min(1, mid + half) - Math.max(0, mid - half));
    return Math.exp(-1.9 * through * Math.sqrt(length2));
  }
  const depth = x * dx + y * dy;
  if (depth <= start || depth >= end) return 1;
  const lateral = x * dy - y * dx;
  const w = 5.6 + softness * (depth - start);
  const cover = smoothstep(-w, w, lateral - depth * low) - smoothstep(-w, w, lateral - depth * high);
  return 1 - opacity * cover * smoothstep(0, 14, depth - start) * smoothstep(0, 16, end - depth);
}

export function lightModels(renderer, scene, shadows) {
  const { width, height } = renderer.app.renderer.screen;
  const { modelHeadlights } = scene;
  const blockers = [], receivers = [];
  emitHeadlights(renderer, scene, width / 2, height / 2, (_kind, x, y, range, power, ux, uy, spread, halfWidth, id, sourceHeight, lamp) => {
    blockers.length = receivers.length = 0;
    shadows(x, y, range, id, ux, uy, spread, sourceHeight,
      (...blocker) => { blockers.push(blocker); },
      receiver => { receivers.push(receiver); });

    for (const { x: bx, y: by, body } of receivers) {
      const dx = bx - x, dy = by - y;
      const depth = dx * ux + dy * uy;
      const t = depth / range;
      if (t <= 0 || t >= 1) continue;
      const side = (dx * uy - dy * ux) / (halfWidth + spread * depth);
      const across = Math.max(0, 1 - side * side);
      let energy = power * across ** 3 * (1 - t * t) ** 2 * smoothstep(0, halfWidth, depth) / (1 + 0.65 * t);
      const threshold = modelHeadlights.get(body.receiver)?.[3] ?? 0.015;
      if (energy <= threshold) continue;
      for (const blocker of blockers) {
        if (blocker[8] !== body.id) energy *= transmission(blocker, dx, dy);
        if (energy <= threshold) break;
      }
      if (energy <= threshold) continue;
      const lx = (lamp.groundX ?? lamp.x) - body.x, lz = (lamp.groundY ?? lamp.y) - body.y;
      const length = Math.hypot(lx, lz) || 1;
      // Keep the strongest visible beam and aim the fill almost horizontally.
      modelHeadlights.set(body.receiver, [lx / length, 0.1, lz / length, energy]);
    }
  });
}
