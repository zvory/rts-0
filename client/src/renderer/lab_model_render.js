import { KIND } from "../protocol.js";

// East-facing Lab comparison at the same camera and ground anchors. Match hulls,
// wingspan, gun length and the worker icon's width, excluding cast shadows.
// The rig still applies its own artillery and mortar multipliers separately.
export const modelScale = Object.freeze({
  [KIND.WORKER]: 0.98,
  [KIND.ANTI_TANK_GUN]: 0.81,
  [KIND.MORTAR_TEAM]: 0.87,
  [KIND.ARTILLERY]: 0.89,
  [KIND.ROCKET_LAUNCHER]: 0.95,
  [KIND.SCOUT_CAR]: 1.08,
  [KIND.COMMAND_CAR]: 1.08,
  [KIND.TANK]: 1.02,
  [KIND.SCOUT_PLANE]: 1,
});

export function modelViewport(size, kind, pixels) {
  const coarse = pixels === "4" || (pixels !== "1" && kind === KIND.RIFLEMAN);
  return coarse ? size / 4 : size;
}

// WebGL's viewport starts at bottom left, drawImage reads from top left.
// Keep the texture and projection fixed so resolution never changes registration.
export function renderModel(gpu, scene, camera, instance, size) {
  const width = gpu.domElement.width;
  gpu.setViewport(0, width - size, size, size);
  gpu.render(scene, camera);
  const ctx = instance.context;
  ctx.clearRect(0, 0, width, width);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(gpu.domElement, 0, 0, size, size, 0, 0, width, width);
  instance.texture.source.update();
}
