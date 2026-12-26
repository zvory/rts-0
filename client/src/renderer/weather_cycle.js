import { TICK_HZ } from "../config.js";

// Stable per block even when a replay jumps directly into a shower.
function sample(seed, block) {
  let x = (seed + Math.imul(block + 1, 0x9e3779b9)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function showerStart({ rainSeed = 0, rainChancePercent }, block) {
  const roll = sample(rainSeed, block);
  const chance = rainChancePercent / 100;
  // Conditional on a successful roll, the remaining fraction is uniform.
  return roll < chance ? Math.floor(541 * (roll / chance)) : Infinity;
}

export const FILL_SECONDS = 12;
const DRAIN_SECONDS = 20;

export function craterLevel(cycle, tick) {
  if (!cycle) return 1;
  const seconds = tick / TICK_HZ;
  const block = Math.floor(seconds / 600);
  const elapsed = seconds % 600 - showerStart(cycle, block);
  const level = Math.min(elapsed / FILL_SECONDS, 1 - (elapsed - 60) / DRAIN_SECONDS);
  // A late shower can leave standing water across a block boundary.
  let previous = 0;
  if (block > 0 && seconds % 600 < DRAIN_SECONDS) {
    const start = showerStart(cycle, block - 1);
    if (Number.isFinite(start)) previous = 1 - (540 + seconds % 600 - start) / DRAIN_SECONDS;
  }
  return Math.max(0, Math.min(1, level), previous);
}

// Newly exposed dirt cannot collect water after the last drop.
export function lastRainTick(tick, rain, level) {
  return rain > 0 ? tick : Math.round(tick - (1 - level) * DRAIN_SECONDS * TICK_HZ);
}

export function weatherAtTick(cycle, tick) {
  const seconds = Math.max(0, tick || 0) / TICK_HZ;
  const { daySeconds, nightSeconds } = cycle;
  const phase = seconds % (daySeconds + nightSeconds || 1) - daySeconds;
  const fade = Math.min(10, nightSeconds / 2);
  const darkness = fade ? Math.max(0, Math.min(1, phase / fade, (nightSeconds - phase) / fade)) : 0;
  const block = Math.floor(seconds / 600);
  const start = showerStart(cycle, block);
  const elapsed = seconds % 600 - start;
  // Ease both ends of the shower over four seconds, including on replay seeks.
  const t = Math.max(0, Math.min(1, elapsed / 4, (60 - elapsed) / 4));
  return { darkness, raining: elapsed >= 0 && elapsed < 60, rainIntensity: t * t * (3 - 2 * t) };
}

export function beginWeatherFrame(renderer, tick) {
  const map = renderer._map;
  if (renderer._groundDecals) renderer._groundDecals.tick = tick;
  if (map?.weatherCycle) {
    const { darkness, rainIntensity } = weatherAtTick(map.weatherCycle, tick);
    map.darkness = darkness;
    const light = renderer._groundDecals?.craterLight;
    if (light) light.blend.uniforms.uDarkness = darkness;
    map.rainIntensity = rainIntensity;
    renderer._night = darkness > 0 ? renderer._cycleNight : null;
    renderer._cycleNight?.setDarkness(darkness);
    renderer._rain?.setWeather(rainIntensity, darkness);
  }
  renderer._night?.beginFrame();
}

export function updateRain(renderer, nowMs) {
  renderer._rain?.update(nowMs);
  const ground = renderer._groundDecals;
  ground?.water?.update(nowMs, ground.tick, renderer._map.rainIntensity ?? 1,
    craterLevel(renderer._map.weatherCycle, ground.tick));
}
