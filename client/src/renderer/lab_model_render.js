import { KIND } from "../protocol.js";

// East-facing Lab comparison at the same camera and ground anchors. Compare the
// whole silhouette: matching barrel length alone undersizes the carriage.
// The rig still applies its own artillery and mortar multipliers separately.
export const modelScale = Object.freeze({
  // Compare hair to boots against the Rifleman. The raised shovel can extend above the head.
  [KIND.WORKER]: 0.94,
  [KIND.ANTI_TANK_GUN]: 1.01,
  [KIND.MORTAR_TEAM]: 1,
  [KIND.ARTILLERY]: 0.89,
  [KIND.ROCKET_LAUNCHER]: 1.14,
  [KIND.SCOUT_CAR]: 1.16,
  [KIND.COMMAND_CAR]: 1.19,
  [KIND.TANK]: 1.02,
  [KIND.SCOUT_PLANE]: 1,
});

export function modelViewport(size, _kind, pixels) {
  return size / (pixels === "1" ? 1 : pixels === "4" ? 4 : 2);
}
