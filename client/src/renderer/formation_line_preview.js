import { COLORS } from "../config.js";
import {
  gfxCircle,
  gfxFill,
  gfxNoFill,
  gfxStroke,
  gfxStrokePaths,
} from "./native_graphics.js";

export function drawFormationMovePreview(g, preview) {
  const points = Array.isArray(preview?.points)
    ? preview.points.filter(finitePoint)
    : [];
  if (points.length < 2) return;
  const color = preview?.kind === "attackMove" ? COLORS.selectEnemy : COLORS.selectOwn;
  // A dark outside stroke keeps the freehand path readable over bright terrain,
  // selection ranges, and fog; the saturated inner stroke shows the exact path.
  const path = points.map(({ x, y }) => [x, y]);
  gfxStrokePaths(g, [path], 7, 0x071018, 0.72);
  gfxStrokePaths(g, [path], 3, color, 1);

  gfxStroke(g, 2, 0x071018, 0.8);
  gfxFill(g, color, 1);
  gfxCircle(g, points[0].x, points[0].y, 4);
  gfxCircle(g, points[points.length - 1].x, points[points.length - 1].y, 4);
  gfxNoFill(g);

  for (const slot of Array.isArray(preview?.slots) ? preview.slots : []) {
    if (!finitePoint(slot)) continue;
    const radius = Math.max(6, Number.isFinite(slot.radius) ? slot.radius : 10);
    gfxStroke(g, 2, color, 0.78);
    gfxFill(g, color, 0.1);
    gfxCircle(g, slot.x, slot.y, radius);
    gfxNoFill(g);
  }
}

function finitePoint(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

/** Position line-rally connectors halfway along the stroke, independent of vertex density. */
export function rallyStageMarker(stage) {
  const points = stage.points;
  if (!Array.isArray(points) || points.length < 2) return stage;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  if (!Number.isFinite(total) || total <= 0) return stage;
  let remaining = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length > 0 && remaining <= length) {
      const t = remaining / length;
      return { ...stage, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    }
    remaining -= length;
  }
  return stage;
}
