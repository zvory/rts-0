import { DEFAULT_MAP_SUN } from "../config.js";
import { shadowSunModel } from "./unified_gpu_shadows.js";

export const MODEL_CAMERA_ELEVATION = 55 * Math.PI / 180;
const groundScale = Math.sin(MODEL_CAMERA_ELEVATION);

// The orthographic span also separates vehicles for directional self-shading.
export const VEHICLE_MODEL_SPAN = 192;
// Only vehicle self-shading uses the directional shadow map. Limit the reach so
// neighboring poses cannot shade each other. Ground casts always use the world mask.
export function fitsModelShadow(mapSun) {
  const { directionX, directionY, slope } = shadowSunModel(mapSun ?? DEFAULT_MAP_SUN);
  return Math.max(Math.abs(directionX), Math.abs(directionY)) <= 1.05 * slope;
}

export function createModelLighting(THREE, scene) {
  scene.add(new THREE.HemisphereLight(0xe3ebf5, 0x4c4941, 2));
  const sun = new THREE.DirectionalLight(0xffecd4, 3);
  const fill = new THREE.DirectionalLight(0xb7d4f3, 1.1);
  scene.add(sun, fill);
  let previous, previousNight, fits;
  function sync(mapSun, night = false) {
    const conditions = mapSun ?? DEFAULT_MAP_SUN;
    if (previous === conditions && previousNight === night) return fits;
    previousNight = night;
    previous = conditions;
    fits = !night && fitsModelShadow(conditions);
    sun.color.setHex(night ? 0xebeefe : 0xffecd4);
    sun.intensity = night ? 2.4 : 3;
    const { directionX, directionY, slope } = shadowSunModel(conditions);
    // The model camera compresses ground Z into screen Y. Undo that
    // compression so a projected metre matches the map on both axes.
    const z = directionY / groundScale;
    sun.position.set(directionX, slope, z).normalize().multiplyScalar(225);
    fill.position.set(-directionX, 0.4, -z);
    return fits;
  }
  sync();
  return { sun, sync };
}
