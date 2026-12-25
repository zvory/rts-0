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
  Geometry: Resource, Mesh: Resource, UniformGroup: Resource,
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
  rain.destroy();
  assert.equal(owner.layers.unitShadows.alpha, .8);
  assert.equal(owner.layers.buildingShadows.alpha, 1);
  assert([mesh, film, mesh.geometry, mesh.shader].every(resource => resource.destroyed));
}
