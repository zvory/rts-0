import assert from "node:assert/strict";
import { buildBlockers } from "../../client/src/renderer/night_blockers.js";
import { lightModels } from "../../client/src/renderer/night_receivers.js";
import { emitLights } from "../../client/src/renderer/night_emit.js";
import { rendererMapLighting } from "../../client/src/renderer/terrain.js";
import { supportsUnifiedGpuShadowPass } from "../../client/src/renderer/unified_gpu_shadows.js";

const sun = { azimuthDegrees: 123, elevationDegrees: 19, warmth: 40 };
const map = { width: 2, height: 2, elevation: [0, 0, 0, 0], sun };
const night = rendererMapLighting({ ...map, night: true, moonDirection: 0 });
assert.equal(night.sun.azimuthDegrees, 0, "north is a valid moon direction");
assert.equal(rendererMapLighting({ night: true }).sun.azimuthDegrees, 315);
assert.equal(supportsUnifiedGpuShadowPass({ ...map, ...night }), false);
assert.deepEqual(rendererMapLighting(map).sun, sun, "day keeps authored sunlight");
assert.equal(supportsUnifiedGpuShadowPass(map), true);
assert.equal(sun.azimuthDegrees, 123, "night never mutates the authored sun");

const renderer = {
  world: { scale: { x: 2 }, x: 0, y: 0 },
  app: { renderer: { screen: { width: 800, height: 600 } } },
};
const soldier = { id: 7, x: 152, y: 105, kind: "panzerfaust", angle: 0 };
const scene = { lamps: [], flashes: [], rockets: [], smokes: [], bodies: new Map([[7, soldier]]) };
function shadows(ux, owner = 1) {
  const hits = [];
  buildBlockers(renderer, scene)(80, 100, 200, owner, ux, 0, .32, 9, (...hit) => hits.push(hit));
  return hits;
}
const hits = shadows(1);
assert.equal(hits.length, 1, "infantry across a grid boundary block the light");
assert.ok(hits[0].every(Number.isFinite));
assert.ok(hits[0][4] < 0 && hits[0][5] > 0 && hits[0][6] > 0, "shadow has two edges and a penumbra");
assert.deepEqual(shadows(-1), [], "a body behind a lamp casts no shadow into the beam");
assert.deepEqual(shadows(1, 7), [], "a lamp does not occlude itself");
scene.lamps.push({ id: 1, x: 80, y: 100, facing: 0, kind: "tank" });
soldier.receiver = true;
function sampleModelLight() {
  delete soldier.headlight;
  scene.blockers = buildBlockers(renderer, scene);
  lightModels(renderer, scene);
  return soldier.headlight?.[3] ?? 0;
}
const clearLight = sampleModelLight();
assert.ok(clearLight > 0 && soldier.headlight[0] < 0, "the model receives light from the side facing the source");
scene.smokes.push({ x: 109, y: 100, radius: 20 });
assert.equal(shadows(1).filter(blocker => blocker[2] < 0).length, 1, "smoke enters the terrain light pass");
assert.ok(sampleModelLight() < clearLight * 0.1, "smoke dims the beam before it reaches the model");
scene.smokes[0].x = 80;
assert.equal(shadows(1).filter(blocker => blocker[2] < 0).length, 1, "a beam that starts inside smoke is attenuated");
scene.smokes.length = 0;
scene.lamps[0].facing = Math.PI;
assert.equal(sampleModelLight(), 0, "the model is unlit outside the beam");
scene.lamps.length = 0;
scene.bodies.clear();
assert.deepEqual(shadows(1), [], "removed or unseen units leave no shadow");

function lights(time = 0) {
  const output = [];
  emitLights(renderer, scene, time, 400, 300, (...light) => output.push(light));
  return output;
}
scene.rockets.push({ x: 125, y: 100, angle: 0 });
const exhaust = lights();
assert.ok(exhaust.length && exhaust.every(([type, x]) => type === 3 && x < 125),
  "airborne rocket exhaust glows behind the projectile without illuminating the ground");
scene.rockets.length = 0;
scene.lamps.push({ id: 1, x: 80, y: 100, facing: Math.PI, kind: "tank" });
const beam = lights().find(([type]) => type === 0);
assert.ok(beam[5] < 0 && beam[9] === 1, "opposing tanks cast beams toward the left");
for (const kind of ["tank", "scout_car", "rocket_launcher"]) {
  scene.lamps[0].kind = kind;
  let previous;
  for (const zoom of [1, 0.4]) {
    renderer.world.scale.x = zoom;
    const [cone, spill, bulb, ...extra] = lights();
    assert.deepEqual([cone[0], spill[0], bulb[0], ...extra], [0, 1, 3], "one beam, soft spill and bulb");
    assert.ok(spill[4] < cone[4] * 0.2 && spill[3] < cone[3] * 0.1, "spill stays local and dim");
    assert.ok(bulb[3] < spill[3] && bulb[4] > cone[4], "bright core stays inside the spill");
    const sizes = [cone[8], spill[3], bulb[3]];
    if (previous) assert.ok(sizes.every((size, i) => size > 0 && size < previous[i]), "lamp shrinks with zoom");
    previous = sizes;
  }
}
renderer.world.scale.x = 2;
scene.lamps.length = 0;
scene.flashes.push([140, 100, 154, 2.87, 0, 164]);
assert.ok(lights().length);
scene.flashes[0][4] = 164;
assert.deepEqual(lights(), [], "expired flashes cannot illuminate later frames");

// Replacing a map must remove the previous pass and its GPU resources,
// including when the next map has the same dimensions.
const { installNight } = await import("../../client/src/renderer/night_layer.js");
const previousPixi = globalThis.PIXI;
try {
  let freed = 0;
  const children = ["units", "buildingOverlays", "hpBars", "fog"];
  globalThis.PIXI = { RenderContainer: class {
    destroy() { assert.equal(this.parent, null); }
  } };
  const owner = {
    _map: night,
    app: { renderer: { gl: {} } },
    layers: { units: "units", buildingOverlays: "buildingOverlays" },
    world: {
      getChildIndex(child) { return children.indexOf(child); },
      addChildAt(child, index) { children.splice(index, 0, child); child.parent = this; },
      removeChild(child) { children.splice(children.indexOf(child), 1); child.parent = null; },
    },
  };
  installNight(owner);
  assert.equal(children.indexOf("units"), 1, "the terrain grade precedes the models");
  assert.equal(children.indexOf("buildingOverlays"), 2);
  const active = owner._night;
  active.gpu = { destroy() { freed++; } };
  active.bodies.set(7, soldier);
  active.flashes.push([1, 1]);
  active.smokes.push({ x: 80, y: 100, radius: 20 });
  active.beginFrame();
  assert.equal(active.bodies.size, 0);
  assert.equal(active.flashes.length, 0);
  assert.equal(active.smokes.length, 0);
  owner._map = map;
  installNight(owner);
  assert.equal(freed, 1);
  assert.equal(owner._night, null);
  assert.deepEqual(children, ["units", "buildingOverlays", "hpBars", "fog"]);
} finally {
  if (previousPixi === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previousPixi;
}
