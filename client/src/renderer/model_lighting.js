import { DEFAULT_MAP_SUN } from "../config.js";
import { shadowSunModel } from "./unified_gpu_shadows.js";

export const MODEL_CAMERA_ELEVATION = 55 * Math.PI / 180;
const groundScale = Math.sin(MODEL_CAMERA_ELEVATION);

// The orthographic span also separates vehicles for directional self-shading.
export const VEHICLE_MODEL_SPAN = 192;
// Limit geometric reach on vehicle and building pages. At thin MSAA edges a
// shadow lookup can still reach another tile. Ground casts use the world mask.
export function fitsModelShadow(mapSun) {
  const { directionX, directionY, slope } = shadowSunModel(mapSun ?? DEFAULT_MAP_SUN);
  return Math.max(Math.abs(directionX), Math.abs(directionY)) <= 1.05 * slope;
}

export function createModelLighting(THREE, scene) {
  const sky = new THREE.HemisphereLight(0xe3ebf5);
  const sun = new THREE.DirectionalLight();
  const fill = new THREE.DirectionalLight();
  scene.add(sky, sun, fill);
  let previous, previousNight, fits;
  const moon = new THREE.Color(0xebeefe);
  const ground = new THREE.Color(0xb5a58d);
  const cool = new THREE.Color(0xe5efff);
  function sync(mapSun, night = false) {
    const conditions = mapSun ?? DEFAULT_MAP_SUN;
    if (previous === conditions && previousNight === night) return fits;
    previousNight = night;
    previous = conditions;
    const d = Number(night);
    fits = d < 1 && fitsModelShadow(conditions);
    sun.color.setHex(0xffecd4).lerp(moon, d);
    sun.intensity = 4.3 * (1 - d) + 2.4 * d;
    sky.groundColor.setHex(0x403b38).lerp(ground, d);
    sky.intensity = 1.35 * (1 - d) + 3.7 * d;
    fill.color.setHex(0xb7d4f3).lerp(cool, d);
    fill.intensity = 0.6 * (1 - d) + 2.6 * d;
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
