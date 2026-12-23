import { KIND } from "../protocol.js";

// Reserve a range above all ground coordinates while retaining Y order between planes.
const AIRBORNE_DEPTH_OFFSET = 2 ** 32;

export function worldYDepth(record) {
  const y = Number(record?.y);
  const groundY = Number.isFinite(y) ? y : 0;
  return record?.kind === KIND.SCOUT_PLANE ? AIRBORNE_DEPTH_OFFSET + groundY : groundY;
}

/** Apply the shared back-to-front key used by bodies, tree canopies and outlines. */
export function applyWorldYDepth(display, record) {
  if (!display) return 0;
  const depth = worldYDepth(record);
  display.zIndex = depth;
  return depth;
}
