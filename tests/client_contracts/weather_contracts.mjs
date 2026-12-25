import { beginWeatherFrame, weatherAtTick } from "../../client/src/renderer/weather_cycle.js";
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
const schedule = { ...classic.weatherCycle, rainSeed: 2026 };
const at = seconds => weatherAtTick(schedule, seconds * TICK_HZ);
for (const [seconds, darkness] of [[0,0], [540,0], [545,.5], [550,1], [590,1], [595,.5], [600,0], [1150,1]]) {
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
const renderer = { _map: { weatherCycle: schedule }, _cycleNight: night };
for (const seconds of [555, 100, 555, 600]) {
  beginWeatherFrame(renderer, seconds * TICK_HZ);
  assert.equal(renderer._night, seconds === 555 ? night : null);
  assert.equal(night.value, at(seconds).darkness);
  assert.equal(renderer._map.rainIntensity, at(seconds).rainIntensity);
}
