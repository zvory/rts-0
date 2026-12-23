import { KIND } from "../protocol.js";

// Reserve a range above all ground coordinates while retaining Y order between planes.
const AIRBORNE_DEPTH_OFFSET = 2 ** 32;

/** Apply the shared back-to-front world-Y key used by unit bodies and tree canopies. */
export function applyWorldYDepth(display, record) {
  if (!display) return 0;
  const y = Number(record?.y);
  const groundY = Number.isFinite(y) ? y : 0;
  const depth = record?.kind === KIND.SCOUT_PLANE ? AIRBORNE_DEPTH_OFFSET + groundY : groundY;
  display.zIndex = depth;
  return depth;
}
