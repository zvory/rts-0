export const TURRET_RECOIL_PX = 4.5;

// A short impulse rocks the sprung hull through neutral. Fade the last
// oscillation smoothly so a recycled model always returns to its rest pose.
export function tankRockAngle(seconds) {
  if (!(seconds > 0 && seconds < 0.65)) return 0;
  const fade = Math.min(1, (0.65 - seconds) / 0.15);
  return 0.115 * Math.exp(-4.5 * seconds) * Math.sin(15 * seconds) * fade * fade;
}
