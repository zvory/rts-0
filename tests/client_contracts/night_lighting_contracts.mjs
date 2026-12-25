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
const scene = {
  lamps: [], flashes: [], rockets: [], smokes: [], modelHeadlights: new Map(), bodies: new Map([[7, soldier]]),
};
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
scene.bodies.set(7, soldier);

scene.lamps.push({ id: 1, x: 80, y: 100, facing: 0, kind: "tank" });
const model = {};
soldier.receiver = model;
function sampleModelLight() {
  scene.modelHeadlights.clear();
  lightModels(renderer, scene, buildBlockers(renderer, scene));
  return scene.modelHeadlights.get(model)?.[3] ?? 0;
}
const clearLight = sampleModelLight();
assert.ok(clearLight > 0 && scene.modelHeadlights.get(model)[0] < 0,
  "the model receives light from the side facing the source");
scene.bodies.set(8, { id: 8, x: 114, y: 108, kind: "tank", angle: 0 });
assert.ok(sampleModelLight() < clearLight * 0.2, "another hull occludes the receiver");
scene.bodies.delete(8);
scene.smokes.push({ x: 109, y: 100, radius: 20 });
assert.equal(shadows(1).filter(blocker => blocker[2] < 0).length, 1, "smoke enters the terrain light pass");
assert.ok(sampleModelLight() < clearLight * 0.1, "smoke dims the beam before it reaches the model");
scene.smokes[0].x = 80;
assert.equal(shadows(1).filter(blocker => blocker[2] < 0).length, 1, "a beam that starts inside smoke is attenuated");
assert.ok(sampleModelLight() < clearLight, "smoke attenuates the segment starting at the lamp");
scene.smokes[0].x = 185;
assert.equal(sampleModelLight(), clearLight, "smoke behind the receiver leaves its lighting unchanged");
scene.smokes.length = 0;
scene.lamps[0].facing = Math.PI;
assert.equal(sampleModelLight(), 0, "the model is unlit outside the beam");
scene.lamps[0] = { id: 1, x: 80, y: 100, facing: 0, floodlight: true };
assert.ok(sampleModelLight() > 0, "nearby models receive building floodlights");
scene.lamps.length = 0;
renderer._mapTiltDegrees = 45;
const { height } = renderer.app.renderer.screen;
const horizon = height + (3 * height) / Math.sin(Math.PI / 4);
scene.bodies.set(8, { id: 8, kind: "tank", x: 400, y: (horizon - 0.001) / 2 + 10 });
let writes = 0;
buildBlockers(renderer, scene)(0, 0, 200, 1, 0, 0, 0, 9, () => { writes++; return false; });
assert.equal(writes, 1, "a near-horizon silhouette keeps the search bounded and honors the write limit");
delete renderer._mapTiltDegrees;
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
assert.deepEqual(yardGlow.map(([type]) => type), [3], "lens bloom never adds a ground-level pool");
scene.lamps[0] = { ...yardLamp, groundX: 202, groundY: 180, sourceHeight: 30 };
const [raisedBeam] = lights();
assert.equal(raisedBeam[2], yardLamp.y, "a beam starts at the projected lens");
assert.ok(Math.abs(raisedBeam[3] - Math.hypot(2, 176)) < 1e-9,
  "the beam aims at the yard from the fixture's ground position");
assert.equal(raisedBeam[10], 30);

// Both blockers are inside the wide end of the beam but outside its reach
// measured as a circle around the lamp.
const [, lampX, lampY, range, , beamX, beamY, spread] = yardBeam;
scene.bodies.set(7, { ...soldier, x: lampX + 75, y: lampY + 139 + 4.8 });
scene.smokes.push({ x: lampX - 75, y: lampY + 139, radius: 4 });
const queryYard = buildBlockers(renderer, scene);
const yardBlockers = [];
queryYard(lampX, lampY, range, yardLamp.id, beamX, beamY, spread, 9, (...blocker) => yardBlockers.push(blocker));
assert.equal(yardBlockers.filter(blocker => blocker[2] < 0).length, 1, "smoke absorbs light near a beam corner");
const [cornerShadow] = yardBlockers.filter(blocker => blocker[2] > 0);
assert.ok(cornerShadow && cornerShadow[2] > range, "a unit near a beam corner casts a shadow");
assert.ok(Math.abs(cornerShadow[3] * (cornerShadow[0] * beamX + cornerShadow[1] * beamY) - range) < 1e-9,
  "the shadow reaches the beam's end plane");
const roundBlockers = [];
queryYard(lampX, lampY, range, yardLamp.id, 0, 0, 0, 9, (...blocker) => roundBlockers.push(blocker));
assert.deepEqual(roundBlockers, [], "radial lights still reject blockers beyond their radius");
scene.bodies.clear();
scene.smokes.length = 0;

scene.lamps[0] = { ...yardLamp, x: -40, facing: 0 };
assert.deepEqual(lights().map(([type]) => type), [0], "an offscreen fixture can still light a visible approach");

renderer._mapTiltDegrees = 45;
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
  active.smokes.push({ x: 80, y: 100, radius: 20 });
  active.modelHeadlights.set(model, [1, 0, 0, 0.5]);
  active.blockers = () => {};
  active.beginFrame();
  assert.equal(active.bodies.size, 0);
  assert.equal(active.lamps.length, 0);
  assert.equal(active.flashes.length, 0);
  assert.equal(active.smokes.length, 0);
  assert.equal(active.modelHeadlights.size, 0, "pooled models cannot retain their previous beam");
  assert.equal(active.blockers, null);
  owner._map = map;
  installNight(owner);
  assert.equal(freed, 1);
  assert.equal(owner._night, null);
  assert.deepEqual(children, ["units", "buildingOverlays", "hpBars", "fog"]);
} finally {
  if (previousPixi === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = previousPixi;
}
