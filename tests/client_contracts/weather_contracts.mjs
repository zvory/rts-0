import { CraterWater } from "../../client/src/renderer/crater_water.js";
import { beginWeatherFrame, craterLevel, lastRainTick, weatherAtTick } from "../../client/src/renderer/weather_cycle.js";
import { TICK_HZ } from "../../client/src/config.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRain } from "../../client/src/renderer/rain.js";
import { waterRain } from "../../client/src/renderer/weather.js";

assert.equal(waterRain("clear"), "");
assert(!waterRain("rain").includes("impact(p+rainOffset)"));
assert(waterRain("storm").includes("impact(p+rainOffset)"));

class Resource {
  constructor(data) { Object.assign(this, data); }
  destroy() { this.destroyed = true; }
}
const P = {
  Geometry: Resource, Mesh: Resource, UniformGroup: class extends Resource { uniforms = {}; },
  Shader: { from: data => new Resource(data) },
  Graphics: class extends Resource {
    rect() { return this; }
    fill() { return this; }
  },
};
for (const weather of ["rain", "storm"]) {
  const children = [];
  const owner = {
    _map: { weather, width: 64, height: 64, tileSize: 32 },
    world: { x: -40, y: -90, scale: { x: 2 } },
    layers: {
      doodadUnderstory: { addChild: node => children.push(node) },
      unitShadows: { alpha: .8 }, buildingShadows: { alpha: 1 },
    },
    app: { screen: { width: 1440, height: 810 } },
  };
  const rain = createRain(P, owner);
  const [film, mesh] = children;
  const { uClock, uView, uTilt } = mesh.shader.resources.weather;
  rain.cursor = { x: 0, y: 450 };
  rain.update(1500);
  assert.deepEqual([...uClock.value], [0, 450, 1.5, 2]);
  assert.deepEqual([...uView.value], [20, 45, 1440, 810]);
  assert.equal(uTilt.value[1], 0);
  owner._mapTiltDegrees = 30;
  rain.cursor = null;
  rain.update(2000);
  assert(uTilt.value[1] > 0 && uClock.value[0] < 0);
  assert.equal(children.length, 2);
  rain.setWeather(0, 0);
  assert(!mesh.visible && !film.visible);
  assert.equal(owner.layers.unitShadows.alpha, .8);
  rain.setWeather(.5, 0);
  assert.equal(film.alpha, .5);
  assert.equal(mesh.shader.resources.weather.uniforms.uIntensity, .5);
  assert.equal(owner.layers.buildingShadows.alpha, .775);
  rain.setWeather(1, .5);
  assert(mesh.visible && film.visible);
  assert.equal(owner.layers.buildingShadows.alpha, .275);
  rain.destroy();
  assert.equal(owner.layers.unitShadows.alpha, .8);
  assert.equal(owner.layers.buildingShadows.alpha, 1);
  assert([mesh, film, mesh.geometry, mesh.shader].every(resource => resource.destroyed));
}

const classic = JSON.parse(readFileSync(new URL("../../server/assets/maps/classic.json", import.meta.url)));
const fixed = { _map: { ...classic } };
for (let second = 0; second <= 1200; second++) {
  beginWeatherFrame(fixed, second * TICK_HZ);
  assert.equal(fixed._map.darkness, 0);
  assert.equal(fixed._map.sun, classic.sun);
}
const dynamic = JSON.parse(readFileSync(new URL("../../server/assets/maps/classic-dynamic.json", import.meta.url)));
const schedule = { ...dynamic.weatherCycle, rainSeed: 2026 };
assert.equal(schedule.daySeconds, Math.round((16 * 3600 + 9 * 60 + 26) / 86400 * 600));
assert.equal(schedule.daySeconds + schedule.nightSeconds, 600);
const at = seconds => weatherAtTick(schedule, seconds * TICK_HZ);
for (const [seconds, darkness] of [[0,0], [404,0], [409,.5], [414,1], [590,1], [595,.5], [600,0], [1150,1]]) {
  assert.equal(at(seconds).darkness, darkness);
}
const starts = new Set();
for (let block = 0; block < 12; block++) {
  const wet = Array.from({ length: 600 }, (_, i) => i).filter(i => at(block * 600 + i).raining);
  assert.equal(wet.length, 60);
  assert.equal(wet.at(-1) - wet[0], 59);
  const start = block * 600 + wet[0];
  for (const [offset, intensity] of [[0,0], [1,.15625], [2,.5], [4,1], [56,1], [58,.5], [59,.15625], [60,0]]) {
    assert.equal(at(start + offset).rainIntensity, intensity);
  }
  starts.add(wet[0]);
}
assert(starts.size > 1);
const custom = { daySeconds: 20, nightSeconds: 40, rainChancePercent: 0 };
assert.deepEqual(weatherAtTick(custom, 85 * TICK_HZ), { darkness: .5, raining: false, rainIntensity: 0 });
const night = { setDarkness(value) { this.value = value; }, beginFrame() {} };
const blend = { uniforms: {} };
const grassTint = new Float32Array(3);
const renderer = { world: {}, _grassLayer: { uniforms: { uniforms: { uTint: grassTint } } },
  _projectedUnitShadows: { setSun(sun) { this.sun = sun; } }, _map: { weatherCycle: schedule }, _cycleNight: night,
  _groundDecals: { craterLight: { blend } } };
for (const seconds of [555, 100, 409, 555, 600]) {
  beginWeatherFrame(renderer, seconds * TICK_HZ);
  assert.equal(renderer._night, at(seconds).darkness > 0 ? night : null);
  assert.equal(blend.uniforms.uDarkness, at(seconds).darkness);
  assert.equal(night.value, at(seconds).darkness);
  assert.equal(renderer._map.rainIntensity, at(seconds).rainIntensity);
}

function lighting(seconds) {
  beginWeatherFrame(renderer, seconds * TICK_HZ);
  assert.equal(renderer._projectedUnitShadows.sun, renderer._map.sun);
  return { ...renderer._map.sun, tint: renderer.world.tint, blue: grassTint[2] };
}
const sunrise = lighting(0), noon = lighting(202), sunset = lighting(404);
assert(sunrise.azimuthDegrees < 55 && sunset.azimuthDegrees > 305);
assert.equal(noon.azimuthDegrees, 180);
assert(noon.elevationDegrees > 64 && noon.elevationDegrees < 65);
assert(sunrise.elevationDegrees < noon.elevationDegrees && sunset.elevationDegrees < noon.elevationDegrees);
assert(sunrise.blue < noon.blue && sunset.tint < noon.tint);
assert.deepEqual(lighting(600), sunrise);
assert.deepEqual(lighting(802), noon);

// This seed starts its first shower at second 540, right before a block boundary.
const lateShower = { ...schedule, rainChancePercent: 100, rainSeed: 1268 };
for (const [seconds, level] of [[539,0],[540,0],[546,.5],[552,1],[600,1],[610,.5],[620,0]]) {
  assert.equal(craterLevel(lateShower, seconds * TICK_HZ), level);
}
assert.equal(craterLevel(custom, 610 * TICK_HZ), 0);
assert.equal(craterLevel(null, 0), 1);
assert.equal(lastRainTick(610 * TICK_HZ, 0, .5), 600 * TICK_HZ);
assert.equal(lastRainTick(546 * TICK_HZ, 1, .5), 546 * TICK_HZ);

class Upload extends Resource {
  uploads = 0;
  update() { this.uploads++; }
}
const pools = new CraterWater({
  ...P, Buffer: Upload, BufferImageSource: Upload, BufferUsage: { VERTEX: 1, COPY_DST: 2 },
  Container: class extends Resource { addChild() {} },
}, { addChild() {} }, "rain");
for (let x = 0; x < 257; x++) pools.stamp(x * 16, 0, .6, 300);
pools.stamp(0, 0, 1, 700);
pools.flush();
assert.equal(pools.pages.length, 2);
const [full, tail] = pools.pages;
assert.deepEqual([...full.pixels.slice(0, 4)], [255, 44, 1, 0], "overlap keeps original wetting time");
assert.equal(full.geometry.instanceCount, 256);
assert.equal(tail.geometry.instanceCount, 1);
for (let i = 0; i < 360; i++) pools.update(i * 1000 / 30, 300 + i, 1, 1);
pools.flush();
assert.equal(full.source.uploads, 1);
assert.equal(full.buffer.uploads, 1);
pools.update(20000, 900, 0, 0);
assert.equal(pools.container.visible, false);
pools.destroy();
assert(pools.pages.every(page => [page.source, page.geometry, page.shader, page.mesh].every(r => r.destroyed)));
