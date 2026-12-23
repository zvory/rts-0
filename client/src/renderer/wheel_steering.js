const maxSlope = Math.tan(0.56);

// Ackermann steering. Both front wheels point around the same turn centre,
// so the inside wheel turns further. The vehicle faces +Z in model space.
export function frontWheelYaw(curvature, localWheelX, wheelbase) {
  const slope = Math.max(-maxSlope, Math.min(maxSlope, wheelbase * curvature));
  return Math.atan2(slope, 1 - localWheelX * slope / wheelbase);
}
