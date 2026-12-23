// Ackermann steering. Both front wheels point around the same turn centre,
// so the inside wheel turns further. The vehicle faces +Z in model space.
export function frontWheelYaw(steer, localWheelX, wheelbase) {
  const slope = Math.tan(steer);
  return Math.atan2(slope, 1 - localWheelX * slope / wheelbase);
}
