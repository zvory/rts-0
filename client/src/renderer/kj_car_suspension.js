import { frontWheelYaw } from "./wheel_steering.js";

const rear = -1.32, front = 1.34, radius = 0.51;

// Scout and command cars share a chassis. Build each tire around its own
// hub so steering doesn't swing the entire axle or change ground contact.
export function carWheels(parent, { make, cyl, box, black, tire, steel, edge }) {
  const wheels = [];
  const r = 0.489, width = 0.411, face = width / 2;
  for (const z of [rear, front]) {
    for (const s of [-1, 1]) {
      const part = make(parent, s, radius, z);
      wheels.push({ part, s, z });
      cyl(part, black, 0, 0, 0, r * 0.94, width, "x", 20);
      cyl(part, tire, 0, 0, 0, r, width * 0.8, "x", 20);
      cyl(part, steel, s * face, 0, 0, r * 0.74, 0.055, "x");
      cyl(part, black, s * (face + 0.03), 0, 0, r * 0.56, 0.02, "x");
      cyl(part, edge, s * (face + 0.05), 0, 0, r * 0.33, 0.06, "x", 8);
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5;
        cyl(part, steel, s * (face + 0.05), Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, 0.026, 0.035, "x", 6);
      }
      for (let i = 0; i < 18; i++) {
        const a = (i * Math.PI) / 9;
        box(part, 0x33333a, 0, 0.49 * Math.cos(a), 0.49 * Math.sin(a), width, 0.04, 0.088, a);
      }
    }
  }
  return wheels;
}

export function poseCar(hull, wheels, scale, {
  ridePitch = 0, rideRoll = 0, curvature = 0, wheelTravel = 0, wreckMs = 0, fire = 0,
}) {
  // Ease the last live pose out as the wreck animation takes over.
  const live = Math.max(0, 1 - wreckMs / 180);
  hull.rotation.set(-ridePitch * live - 0.009 * fire, 0, -rideRoll * live);
  // Rotate about axle height, leaving the hubs planted on the chassis.
  hull.position.set(0, -radius, 0).applyQuaternion(hull.quaternion);
  hull.position.y += radius;
  const spin = wheelTravel / (scale * radius);
  for (const { part, s, z } of wheels) {
    const yaw = z === front ? frontWheelYaw(curvature * scale, s, front - rear) : 0;
    part.position.set(s, radius, z);
    part.rotation.set(spin, yaw, 0, "YZX");
  }
  return live;
}
