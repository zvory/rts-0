export const progress = (ms, duration, delay = 0) => Math.min(1, Math.max(0, (ms - delay) / duration));
export const arc = t => 4 * t * (1 - t);

// Always start from the original finishes. A shared rig can draw a live
// vehicle immediately after drawing a burnt-out one.
export function scorch(paint, color, ms) {
  const heat = progress(ms, 380);
  paint.color.setHex(color).lerp({ r: 0.026, g: 0.022, b: 0.021 }, heat);
  return 1 - 0.81 * heat;
}
