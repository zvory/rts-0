import { DEFAULT_MAP_SUN } from "../config.js";
import { shadowSunModel } from "./unified_gpu_shadows.js";

export const MODEL_CAMERA_ELEVATION = 55 * Math.PI / 180;
const groundScale = Math.sin(MODEL_CAMERA_ELEVATION);

// Leave room for the tank barrel at peak recoil (~53 px reach, 36 px high)
// plus filtering on either side of the ground anchor.
export const VEHICLE_TILE_SPAN = 192;
// Only vehicle self-shading uses the atlas shadow map. Limit the reach so
// neighboring tiles cannot shade each other. Ground casts always use the world mask.
export function fitsModelShadow(mapSun) {
  const { directionX, directionY, slope } = shadowSunModel(mapSun ?? DEFAULT_MAP_SUN);
  return Math.max(Math.abs(directionX), Math.abs(directionY)) <= 1.05 * slope;
}

export function createModelLighting(THREE, scene) {
  scene.add(new THREE.HemisphereLight(0xe3ebf5, 0x4c4941, 2));
  const sun = new THREE.DirectionalLight(0xffecd4, 3);
  const fill = new THREE.DirectionalLight(0xb7d4f3, 1.1);
  scene.add(sun, fill);
  let previous, fits;
  function sync(mapSun) {
    const conditions = mapSun ?? DEFAULT_MAP_SUN;
    if (previous === conditions) return fits;
    previous = conditions;
    fits = fitsModelShadow(conditions);
    const { directionX, directionY, slope } = shadowSunModel(conditions);
    // The atlas camera compresses ground Z into screen Y. Undo that
    // compression so a projected metre matches the map on both axes.
    const z = directionY / groundScale;
    sun.position.set(directionX, slope, z).normalize().multiplyScalar(225);
    fill.position.set(-directionX, 0.4, -z);
    return fits;
  }
  sync();
  return { sun, sync };
}
