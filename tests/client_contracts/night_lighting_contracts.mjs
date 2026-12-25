import assert from "node:assert/strict";
import { buildBlockers } from "../../client/src/renderer/night_blockers.js";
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
const scene = { lamps: [], flashes: [], rockets: [], bodies: new Map([[7, soldier]]) };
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
scene.bodies.set(7, { ...soldier, kind: "command_car", y: 108 });
const [carShadow] = shadows(1);
assert.ok(carShadow[2] < 70 && carShadow[5] - carShadow[4] > hits[0][5] - hits[0][4],
  "a Command Car casts a shadow across the length and width of its hull");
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
for (const [kind, reach, power, spread] of [
  ["tank", 202, 0.79, 0.32],
  ["scout_car", 340, 1.04, 0.465],
  ["rocket_launcher", 325, 0.9, 0.465],
  ["command_car", 340, 1.04, 0.465],
]) {
  scene.lamps[0].kind = kind;
  let previous;
  for (const zoom of [1, 0.4]) {
    renderer.world.scale.x = zoom;
    const [cone, spill, bulb, ...extra] = lights();
    assert.deepEqual([cone[0], spill[0], bulb[0], ...extra], [0, 1, 3], "one beam, soft spill and bulb");
    assert.ok(Math.abs(cone[3] - Math.hypot(reach, 9) * zoom / 2) < 1e-6, `${kind} beam reach`);
    assert.equal(cone[4], power, `${kind} beam power`);
    assert.equal(cone[7], spread, `${kind} beam spread`);
    assert.ok(spill[4] < cone[4] * 0.2 && spill[3] < cone[3] * 0.1, "spill stays local and dim");
    assert.ok(bulb[3] < spill[3] && bulb[4] > cone[4], "bright core stays inside the spill");
    const sizes = [cone[8], spill[3], bulb[3]];
    if (previous) assert.ok(sizes.every((size, i) => size > 0 && size < previous[i]), "lamp shrinks with zoom");
    previous = sizes;
  }
}
renderer.world.scale.x = 2;
scene.lamps.length = 0;
const yardLamp = { id: 9, x: 200, y: 150, facing: Math.PI / 2, floodlight: true };
scene.lamps.push(yardLamp);
const [yardBeam, ...yardGlow] = lights();
assert.equal(yardBeam[0], 0);
assert.equal(yardBeam[9], yardLamp.id);
assert.ok(Math.abs(yardBeam[3] - 146) < 1e-9 && Math.abs(yardBeam[6] - 1) < 1e-9,
  "a floodlight projects along its authored ground bearing");
assert.deepEqual(yardGlow.map(([type]) => type), [1, 3, 3]);
scene.lamps[0] = { ...yardLamp, x: -40, facing: 0 };
assert.deepEqual(lights().map(([type]) => type), [0], "an offscreen fixture can still light a visible approach");

renderer._mapTiltDegrees = 45;
scene.lamps[0] = { ...yardLamp, x: 245, y: 100, facing: 0 };
const [, x, y, range, , ux, uy, spread, , owner, height] = lights()[0];
function floodlightShadows() {
  const hits = [];
  buildBlockers(renderer, scene)(x, y, range, owner, ux, uy, spread, height, (...hit) => hits.push(hit));
  return hits;
}
scene.bodies.set(soldier.id, { ...soldier, x: 290 });
const tiltedShadows = floodlightShadows();
assert.equal(tiltedShadows.length, 1);
const horizon = (600 + 1800 / Math.sin(Math.PI / 4) * (1 - 1e-6)) / 2;
scene.bodies.set(8, { ...soldier, id: 8, x: 400, y: horizon + 4.8 });
assert.deepEqual(floodlightShadows(), tiltedShadows, "a near-horizon blocker cannot stall a visible beam's shadow search");
scene.bodies.clear();
scene.lamps[0] = { ...yardLamp, y: 1426 };
assert.deepEqual(lights(), [], "a long offscreen beam near the horizon skips emission and blocker search");
scene.lamps[0] = { ...yardLamp, y: 1500 };
assert.deepEqual(lights(), [], "a beam crossing the perspective horizon does not light the viewport");
scene.lamps[0] = { ...yardLamp, y: 1640, facing: -Math.PI / 2 };
assert.deepEqual(lights(), [], "a source beyond the perspective horizon cannot shine back into view");
delete renderer._mapTiltDegrees;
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
  active.lamps.push(yardLamp);
  active.flashes.push([1, 1]);
  active.beginFrame();
  assert.equal(active.bodies.size, 0);
  assert.equal(active.lamps.length, 0);
  assert.equal(active.flashes.length, 0);
  owner._map = map;
  installNight(owner);
  assert.equal(freed, 1);
  assert.equal(owner._night, null);
  assert.deepEqual(children, ["units", "buildingOverlays", "hpBars", "fog"]);
} finally {
  if (previousPixi === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previousPixi;
}
