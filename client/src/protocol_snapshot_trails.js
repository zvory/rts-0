import { KIND } from "./protocol_constants.js";

const TRAIL_KINDS = new Set([KIND.TANK, KIND.SCOUT_CAR, KIND.COMMAND_CAR, KIND.ROCKET_LAUNCHER]);

// Reliable repair and compact snapshot rows use the same packed coordinates.
// Older tank-only records omit the vehicle kind.
export function normalizeVehicleTrail(record) {
  if (!record) return null;
  const { id, sourceKind = KIND.TANK, poses } = record;
  if (!Number.isInteger(id) || id <= 0 || id > 0xffffffff || !TRAIL_KINDS.has(sourceKind) ||
      !Array.isArray(poses) || poses.length < 2 || poses.length > 64) return null;
  const packed = [];
  for (const pose of poses) {
    if (!Array.isArray(pose) || pose.length !== 3 ||
        !Number.isInteger(pose[0]) || pose[0] < 0 || pose[0] > 0xffff ||
        !Number.isInteger(pose[1]) || pose[1] < 0 || pose[1] > 0xffff ||
        !Number.isInteger(pose[2]) || pose[2] < -0x8000 || pose[2] > 0x7fff) return null;
    packed.push([pose[0], pose[1], pose[2]]);
  }
  return { id, sourceKind, poses: packed };
}

export function decodeCompactTankTrail(row, index) {
  if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) {
    throw new Error(`vehicle trail ${index} field count mismatch`);
  }
  const trail = normalizeVehicleTrail({ id: row[0], poses: row[1], sourceKind: row[2] });
  if (!trail) throw new Error(`invalid vehicle trail ${index}`);
  return trail;
}
