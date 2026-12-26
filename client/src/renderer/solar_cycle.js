import { waterSunTint } from "./water.js";

const radians = Math.PI / 180;
const latitude = 48.7 * radians;
const declination = 23.44 * radians; // Northern summer solstice

export function cycleDarkness(seconds, cycle) {
  const { daySeconds, nightSeconds } = cycle;
  const phase = seconds % (daySeconds + nightSeconds || 1) - daySeconds;
  const fade = Math.min(10, nightSeconds / 2);
  return fade ? Math.max(0, Math.min(1, phase / fade, (nightSeconds - phase) / fade)) : 0;
}

const sunsetAngle = Math.acos((Math.sin(-0.833 * radians) - Math.sin(latitude) * Math.sin(declination))
  / (Math.cos(latitude) * Math.cos(declination)));

// Stretch the apparent sunrise and sunset to the authored day boundaries.
// Continue through north overnight so dawn never snaps back from the west.
function cycleSun(seconds, { daySeconds, nightSeconds }, darkness) {
  const phase = seconds % (daySeconds + nightSeconds);
  const hourAngle = phase < daySeconds
    ? (2 * phase / daySeconds - 1) * sunsetAngle
    : sunsetAngle + 2 * (Math.PI - sunsetAngle) * (phase - daySeconds) / nightSeconds;
  const elevation = Math.asin(Math.sin(latitude) * Math.sin(declination)
    + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle)) / radians;
  const azimuth = 180 + Math.atan2(Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitude) - Math.tan(declination) * Math.cos(latitude)) / radians;
  return {
    azimuthDegrees: azimuth % 360,
    // Limit horizon casts to about five times the caster height.
    elevationDegrees: Math.max(12, elevation) + 43 * darkness,
    warmth: Math.max(10, 100 - Math.max(0, elevation) * 1.7) * (1 - darkness),
  };
}

export function worldSunTint(sun) {
  if (!sun) return 0xffffff;
  const amount = Math.max(0, Math.min(1, sun.warmth / 100));
  const green = Math.round(255 - 47 * amount);
  const blue = Math.round(255 - 117 * amount);
  return 0xff0000 | (green << 8) | blue;
}

export function updateSun(renderer, seconds, darkness) {
  const map = renderer._map;
  const cycle = map.weatherCycle;
  if (!cycle.daySeconds || !cycle.nightSeconds) return;
  map.sun = cycleSun(seconds, cycle, darkness);
  renderer._projectedUnitShadows?.setSun(map.sun);
  // Tree and depot casts are raster textures, sampled once per game second.
  const second = Math.floor(seconds);
  if (map.castSecond !== second) {
    map.castSecond = second;
    map.castSun = cycleSun(second, cycle, cycleDarkness(second, cycle));
  }
  const tint = worldSunTint(map.sun);
  if (renderer.world.tint === tint) return;
  renderer.world.tint = tint;
  const rgb = waterSunTint(tint);
  for (const layer of [renderer._grassLayer, renderer._sandLayer, renderer._roadLayer,
    renderer._waterLayer, renderer._shorelineLayer, renderer._cliffLoam]) {
    layer?.uniforms?.uniforms.uTint?.set(rgb);
  }
}
