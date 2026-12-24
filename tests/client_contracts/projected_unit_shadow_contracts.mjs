import assert from "node:assert/strict";

import { Renderer } from "../../client/src/renderer/index.js";
import { installFakePixi } from "./pixi_fakes.mjs";
import { KIND } from "../../client/src/protocol.js";
import {
  buildDirectionalHorizonMask,
  hasProjectedUnitShadow,
  MAX_RECEIVER_MARCH_STEPS,
  projectRayToTerrainReceiver,
  projectedProxyPolygon,
  RECEIVER_BISECTION_STEPS,
  shadowSunModel,
  STATIC_SHADOW_SAMPLES_PER_TILE,
  supportsUnifiedGpuShadowPass,
  unitMaskBounds,
  UnifiedGpuShadowLayer,
} from "../../client/src/renderer/unified_gpu_shadows.js";
import { shouldBakeLongTerrainShadows } from "../../client/src/renderer/terrain.js";

assert.equal(shouldBakeLongTerrainShadows(false, false), false,
  "no-shadow mode does not re-enable legacy baked terrain shadows when the unified layer is absent");
assert.equal(shouldBakeLongTerrainShadows(true, false), true,
  "legacy terrain shadows remain the fallback when cast shadows are enabled without unified GPU support");
assert.equal(shouldBakeLongTerrainShadows(true, true), false,
  "the unified terrain pass suppresses duplicate legacy baked shadows");

assert.equal(STATIC_SHADOW_SAMPLES_PER_TILE, 4, "static visibility is map-relative, not viewport-relative");
assert.equal(MAX_RECEIVER_MARCH_STEPS, 1536, "the fixed shader loop covers a maximum 256-tile map diagonal");
assert.equal(RECEIVER_BISECTION_STEPS, 4, "first receiver brackets get four bounded refinements");
assert.equal(
  shadowSunModel({ azimuthDegrees: 90, elevationDegrees: 12 }).slope,
  Math.tan(12 * Math.PI / 180),
  "dynamic projection uses the authored low sun without the former 30-degree clamp",
);
assert.equal(
  supportsUnifiedGpuShadowPass({
    width: 2,
    height: 2,
    tileSize: 32,
    elevation: [0, 0, 0, 0],
    sun: { azimuthDegrees: 0, elevationDegrees: 10, warmth: 0 },
  }),
  true,
  "flat maps with authored sunlight activate directional projected unit shadows",
);
assert.equal(
  supportsUnifiedGpuShadowPass({
    width: 2,
    height: 2,
    tileSize: 32,
    elevation: [0, 1, 0, 0],
    sun: { azimuthDegrees: 0, elevationDegrees: 10, warmth: 0 },
  }),
  true,
  "authored elevation and sun activate the unified terrain and unit shadow pass",
);

const flatStaticMask = buildDirectionalHorizonMask({
  width: 3,
  height: 3,
  tileSize: 32,
  elevation: Array(9).fill(0),
  sun: { azimuthDegrees: 180, elevationDegrees: 12 },
}, 2);
assert.deepEqual([flatStaticMask.width, flatStaticMask.height], [6, 6]);
assert(flatStaticMask.data.every((coverage) => coverage === 0), "flat light-space depth has no blockers");

const ridgeStaticMask = buildDirectionalHorizonMask({
  width: 3,
  height: 3,
  tileSize: 32,
  elevation: [0, 0, 0, 0, 0, 0, 0, 8, 0],
  sun: { azimuthDegrees: 180, elevationDegrees: 12 },
}, 4);
assert(
  ridgeStaticMask.data.slice(0, ridgeStaticMask.width * 8).some((coverage) => coverage > 0),
  "sun-facing ridge depth casts into downstream receivers",
);

const receiverCase = (overrides = {}) => projectRayToTerrainReceiver({
  worldX: 100,
  worldY: 50,
  worldHeight: 20,
  sunDirection: [1, 0],
  sunSlope: Math.tan(12 * Math.PI / 180),
  mapWorldWidth: 300,
  mapWorldHeight: 100,
  tileSize: 32,
  mapMinWorldHeight: 0,
  terrainHeightAt: () => 0,
  ...overrides,
});
const flatReceiver = receiverCase();
assert(flatReceiver.hit && Math.abs(flatReceiver.distance - 93.75) <= 0.5,
  "flat ground resolves the low-sun geometric receiver without oscillation");
const risingReceiver = receiverCase({ terrainHeightAt: (x) => 100 - x });
assert(risingReceiver.hit && Math.abs(risingReceiver.distance - 16.5) <= 0.5,
  "slope=1, height=20, sun=12 degrees finds the first receiver near 16.5px instead of the old ~94px fixed-point result");
const descendingReceiver = receiverCase({
  worldX: 250,
  mapWorldWidth: 500,
  mapMinWorldHeight: -50,
  terrainHeightAt: (x) => -(250 - x) * 0.1,
});
assert(descendingReceiver.hit && descendingReceiver.distance > 170 && descendingReceiver.distance < 180,
  "descending terrain extends the ray monotonically until its later first hit");
const edgeReceiver = receiverCase({ worldX: 40, mapWorldWidth: 100 });
assert(!edgeReceiver.hit && edgeReceiver.reason === "limit" && edgeReceiver.distance === 40 && edgeReceiver.x === 0,
  "a ray with no receiver ends consistently on its last valid map-boundary point");
const lowSunReceiver = receiverCase({
  sunSlope: Math.tan(2 * Math.PI / 180),
  terrainHeightAt: (x) => 100 - x,
});
assert(lowSunReceiver.hit && lowSunReceiver.distance > 19 && lowSunReceiver.distance < 20,
  "very low authored sun remains bounded and finds the first rising-slope receiver");
const originReceiver = receiverCase({ worldHeight: 0 });
assert(originReceiver.hit && originReceiver.distance === 0 && originReceiver.reason === "origin",
  "a box corner already touching terrain resolves at the origin");

const horizontalBarrel = projectedProxyPolygon({
  x: 100,
  y: 100,
  facing: 0,
  center: [0, 0, 20],
  size: [20, 4, 4],
  yaw: 0,
  pitch: 0,
}, new Float32Array([0, -1]), 1);
const barrelXs = horizontalBarrel.filter((_, index) => index % 2 === 0);
const barrelYs = horizontalBarrel.filter((_, index) => index % 2 === 1);
assert.equal(Math.min(...barrelXs), 90);
assert.equal(Math.max(...barrelXs), 110);
assert.equal(Math.min(...barrelYs), 116, "elevated barrel shadow starts at its bottom-height projection");
assert.equal(Math.max(...barrelYs), 124, "elevated barrel shadow ends at its top-height projection");
assert(Math.min(...barrelYs) > 100, "analytic projection leaves lit space beneath an elevated barrel");

for (const kind of [KIND.RIFLEMAN, KIND.MACHINE_GUNNER, KIND.SCOUT_CAR, KIND.TANK, KIND.ROCKET_LAUNCHER]) {
  assert.equal(hasProjectedUnitShadow(kind), true, `${kind} uses the projected GPU shadow path`);
}
for (const kind of [KIND.PANZERFAUST, KIND.ANTI_TANK_GUN, KIND.MORTAR_TEAM, KIND.ARTILLERY, KIND.COMMAND_CAR]) {
  assert.equal(hasProjectedUnitShadow(kind), true, `${kind} prototype uses the projected GPU shadow path`);
}
for (const kind of [KIND.SCOUT_PLANE, KIND.EKAT, KIND.WORKER, KIND.GOLEM]) {
  assert.equal(hasProjectedUnitShadow(kind), false, `${kind} remains outside this prototype`);
}

const layer = new UnifiedGpuShadowLayer({ pixi: null });
layer.supported = true;
layer.enabled = true;
layer.map = {
  width: 1,
  height: 1,
  tileSize: 32,
  elevation: [0],
  minElevation: 0,
};
layer.mesh = { visible: true };
layer.uniforms = { uniforms: { uSunDirection: new Float32Array([0, -1]), uSunSlope: 1 } };
layer.unitProjectionSlope = 1;
layer.staticBuildCount = 1;
layer.staticMapBuildCount = 1;
layer.staticBuildDurationMs = 2.5;
layer.staticCacheWidth = 504;
layer.staticCacheHeight = 504;
layer.map.width = 126;
layer.map.height = 126;
layer.unitUniforms = { uniforms: { uMaskOrigin: new Float32Array(2) } };
layer.uniforms.uniforms.uUnitMaskOrigin = new Float32Array(2);
layer.uniforms.uniforms.uUnitMaskWorldSize = new Float32Array(2);
const textureSizes = [];
layer.unitShadowTexture = { resize(width, height) { textureSizes.push([width, height]); } };
let uploadedShapes = [];
layer._writeInstances = (shapes) => { uploadedShapes = shapes; };
layer.unitMesh = {};
layer.unitGeometry = { instanceCount: 0 };
const entities = [
  { id: 1, kind: KIND.RIFLEMAN, x: 16, y: 16, facing: 0 },
  { id: 2, kind: KIND.RIFLEMAN, x: 16, y: 16, facing: 0, visionOnly: true },
];

layer.renderer = { render() {} };
const gpuLabels = [];
layer.gpuTimer = { measure(label, draw) { gpuLabels.push(label); return draw(); } };
const camera = { x: 100, y: 200, zoom: 1, viewportWidth: 800, viewportHeight: 600 };
assert.equal(layer.update(entities, camera), 2, "the first frame projects shadows without a settings message");
assert.equal(layer.staticBuildCount, 1, "entity and camera updates never rebuild static terrain visibility");
assert.deepEqual(layer.staticTerrainSummary(), {
  buildCount: 1,
  lifetimeBuildCount: 1,
  buildMs: 2.5,
  width: 504,
  height: 504,
  samplesPerTile: 4,
}, "worker diagnostics expose the one-shot cache build independently from frame updates");
assert.equal(layer.mesh.visible, true);
assert.equal(layer.hasShadowFor(entities[0].id), true);
assert.equal(layer.hasShadowFor(entities[1].id), false, "concealment-only units do not cast shadows");
assert.equal(gpuLabels.at(-1), "renderer.unitShadows.mask", "optional GPU diagnostics wrap the exact mask draw");

const modelOverrides = new Map(entities.map(e => [e.id, { model: true, volumes: [] }]));
layer.update(entities, { ...camera, frameStripShadowOverrides: modelOverrides });
assert.deepEqual(uploadedShapes, [], "models suppress the previous sprite boxes");
assert.ok(layer.modelShadow(1, "liveUnitRigs", 16, 16, 1));
assert.equal(layer.modelShadow(2, "liveUnitRigs", 16, 16, 1), null, "vision-only models cast nothing");
assert.equal(layer.modelShadow(1, "outline", 16, 16, 1), null, "outline passes do not duplicate shadows");

const prototypePairs = [
  KIND.PANZERFAUST,
  KIND.ANTI_TANK_GUN,
  KIND.MORTAR_TEAM,
  KIND.ARTILLERY,
  KIND.COMMAND_CAR,
].flatMap((kind, index) => [
  { id: 100 + index * 2, kind, x: 16, y: 16, facing: 0 },
  { id: 101 + index * 2, kind, x: 16, y: 16, facing: 0 },
]);
assert.equal(
  layer.update(prototypePairs, camera),
  58,
  "each model box becomes one analytic projected polygon with no barrel tessellation",
);
assert(prototypePairs.every((entity) => layer.hasShadowFor(entity.id)));
assert.equal(uploadedShapes.length, 58, "one typed instance is uploaded per model box");
assert.deepEqual(textureSizes.at(-1), [404, 304], "800x600 viewport uses a half-resolution R8 mask plus a two-texel filter gutter");
assert.deepEqual(
  unitMaskBounds(camera, layer.map),
  { minX: 96, minY: 196, widthPx: 404, heightPx: 304, widthWorld: 808, heightWorld: 608 },
  "mask bounds snap outward exactly and retain a two-texel linear-filter gutter",
);
assert.deepEqual(
  unitMaskBounds({ ...camera, x: -100, y: -200 }, layer.map),
  { minX: 0, minY: 0, widthPx: 352, heightPx: 202, widthWorld: 704, heightWorld: 404 },
  "overscroll is clipped to the exact visible map interval before the filter gutter is added",
);

const trap = {id: 21, kind: KIND.TANK_TRAP, x: 100, y: 200};
assert.equal(layer.update([trap], camera), 0, "pending trap atlas does not select the model shadow");
assert.equal(layer.update([trap], {...camera, tankTrapReady: true}), 15, "ready painted trap projects its fifteen authored model boxes");
assert(layer.hasShadowFor(trap.id));
assert.equal(layer.update([trap], camera), 0, "losing the trap atlas clears its model shadow");
assert(!layer.hasShadowFor(trap.id));
const tank = { id: 500, kind: KIND.TANK, x: 100, y: 200, facing: 0, weaponFacing: Math.PI / 2 };
assert.equal(layer.update([tank], camera), 1,
  "a pending tank atlas retains the normal shadow proxy");
assert.equal(layer.update([tank], { ...camera, tankStripReady: true }), 3,
  "ready directional tank uses only hull, turret and barrel boxes");
assert.equal(uploadedShapes[0].facing, 0);
assert.equal(uploadedShapes[1].facing, Math.PI / 2);
assert.equal(uploadedShapes[2].facing, Math.PI / 2);
const scout = { ...tank, id: 27, kind: 'scout_car', facing: Math.PI / 8, weaponFacing: -Math.PI / 2 };
assert.equal(layer.update([scout], { ...camera, tankStripReady: true }), 1,
  'ready tank artwork cannot switch a pending scout atlas to model shadows');
assert.equal(layer.update([scout], { ...camera, scoutStripReady: true }), 3,
  'ready scout artwork selects three body-only model shadow boxes');



layer.renderer.render = () => { throw new Error("planned texture render failure"); };
assert.throws(() => layer.update(entities, camera), /planned texture render failure/);
assert.equal(layer.mesh.visible, false, "failed uploads leave the projected mesh hidden");
assert.equal(layer.hasShadowFor(entities[0].id), false, "failed uploads retain native shadows");

// A distant vehicle in row zero must not shift the selected vehicle's palette
// index. The strongest two flashes project in opposite directions here.
{
  const { FlashMask } = await import("../../client/src/renderer/flash_mask.js");
  const projection = Object.create(FlashMask.prototype);
  const source = { instanceCount: 2, attributes: { aGround: {
    buffer: { data: new Float32Array([500, 500, 1, 1, 20, 20, 1, 1]) },
    stride: 16, offset: 0,
  } } };
  const data = new Float32Array(16);
  const mesh = { geometry: {} };
  const buffer = { data, setDataWithSize: (_, length) => assert.equal(length, 16) };
  projection.batches = new Map([[source, { buffer, mesh }]]);
  projection.lights = [
    { x: 10, y: 20, alpha: 0.5, radius2: 10000 },
    { x: 20, y: 21, alpha: 0.1, radius2: 10000 },
    { x: 30, y: 20, alpha: 0.9, radius2: 10000 },
  ];
  projection.submit(source, "rig");
  assert.equal(mesh.geometry.instanceCount, 2);
  assert.equal(data[7], 1);
  assert.equal(data[15], 1);
  assert.ok(data[4] > 0 && data[12] < 0);
  assert.ok(data[6] < data[14]);
  assert.equal(data[5], 0);
  assert.equal(data[13], 0);
  assert.equal(data[4], 1.75);

  // Two lights on 19 boxes grow the flash buffer to 64 rows. The
  // non-indexed draw must still use exactly 36 corners for every box.
  class Stub {
    constructor(options) { Object.assign(this, options); }
    setDataWithSize() {}
  }
  projection.P = { Buffer: Stub, Geometry: Stub, Mesh: Stub, BufferUsage: {} };
  projection.container = { addChild() {} };
  projection.shader = () => ({});
  const boxes = { instanceCount: 19, attributes: {
    aCorner: { buffer: { data: new Float32Array(36 * 3) }, stride: 12 },
    aInstanceOrigin: { buffer: { data: new Float32Array(19 * 11) }, stride: 44, offset: 0, instance: true },
  } };
  projection.submit(boxes, false);
  const { geometry } = projection.batches.get(boxes).mesh;
  assert.equal(geometry.instanceCount, 38);
  assert.equal(geometry.attributes.aFlash.buffer.data.length, 64 * 15);
  const first = Object.values(geometry.attributes)[0];
  assert.equal(first.buffer.data.byteLength / first.stride, 36);

  const viewport = { impacts: [{ x: 10, y: 20, createdAt: 0, radiusTiles: 2 }], now: 0 };
  const empty = { unitGeometry: { attributes: { aInstanceOrigin: source.attributes.aGround }, instanceCount: 0 } };
  projection.draw(empty, { viewport });
  assert.equal(projection.lights[0].alpha, 0.55);
  assert.equal(projection.lights[0].radius2, 114 ** 2);
  viewport.now = 245;
  projection.draw(empty, { viewport });
  assert.equal(projection.lights.length, 0);
}

// Repeated truck parts share a sunlight draw but remain separate, ordered
// flash writers. Two trucks at the same X may see different impacts.
{
  const { ModelShadowBatches } = await import("../../client/src/renderer/model_shadow_batches.js");
  const { FlashMask } = await import("../../client/src/renderer/flash_mask.js");
  class Stub {
    constructor(options) { Object.assign(this, options); }
    addChild() {}
    setDataWithSize(data) { this.data = data; }
    destroy() { assert.ok(!this.destroyed); this.destroyed = true; }
  }
  const pixi = { Container: Stub, Mesh: Stub, Buffer: Stub, Geometry: Stub, BufferUsage: {}, UniformGroup: Stub };
  const batches = new ModelShadowBatches(pixi, new Stub());
  const shape = () => ({ attributes: { position: { array: new Float32Array(9) } } });
  const shadowShape = {};
  const a = { ...shape(), shadowShape }, b = shape(), c = { ...shape(), shadowShape };
  const renderer = { render() {} };
  const flash = new FlashMask(pixi, () => new Stub());
  flash.uniforms.uniforms = { uMaskOrigin: new Float32Array(2) };
  const viewport = { impacts: [{ x: 10, y: 20, createdAt: 0, radiusTiles: 2 }], now: 0 };
  const scene = {
    modelBatches: batches, renderer, flashTexture: { resize() {} }, uniforms: { uniforms: {} },
    unitGeometry: { instanceCount: 0, attributes: { aInstanceOrigin: { buffer: {}, stride: 44 } } },
  };
  function add(source, label, y) {
    const matrix = new Float32Array(16);
    matrix[12] = label;
    batches.add(source, matrix, { x: 20, y, scale: 1, groundScale: 1, soil: 0 });
  }
  function draw() {
    batches.flush(renderer, null);
    flash.draw(scene, { viewport, mask: { minX: 0, minY: 0, widthPx: 100, heightPx: 100 } });
    return [...flash.batches.values()].filter(({ mesh }) => mesh.visible).map(({ mesh, buffer }) =>
      Array.from({ length: mesh.geometry.instanceCount }, (_, i) => buffer.data[i * 20 + 3]));
  }
  for (let i = 0; i < 6; i++) {
    add(a, i, 20);
    add(b, i + 10, 20);
    add(c, i + 20, i === 0 ? 500 : 20);
  }
  assert.deepEqual(draw(), [[0,1,2,3,4,5], [10,11,12,13,14,15], [21,22,23,24,25]]);
  assert.equal(batches.casters.size, 2);
  assert.equal(batches.casters.get(shadowShape).mesh.geometry.instanceCount, 12);
  add(c, 30, 20);
  assert.deepEqual(draw(), [[30]], "hidden parts leave no stale rows");
  viewport.impacts[0].x = 500;
  add(a, 40, 20);
  assert.deepEqual(draw(), [], "light choices expire every frame");
  flash.destroy();
  batches.destroy();
}

{
  const restore = installFakePixi();
  try {
    const renderer = await Renderer.create({ clientWidth: 640, clientHeight: 480, appendChild() {} });
    const originalLayer = renderer._projectedUnitShadows;
    let releases = 0;
    renderer._directModels = { clearTargets() { releases++; } };
    renderer.setLowGraphics(false);
    assert(originalLayer && originalLayer === renderer._projectedUnitShadows && releases === 0,
      "default graphics keep the initial shadow layer and model targets");
    renderer.setLowGraphics(true);
    renderer.setLowGraphics(true);
    assert(!renderer._castShadowsEnabled && !renderer._projectedUnitShadows && releases === 1,
      "low graphics frees model targets and removes projected shadows once");
    renderer.setLowGraphics(false);
    assert(renderer._castShadowsEnabled && renderer._projectedUnitShadows &&
      originalLayer !== renderer._projectedUnitShadows && releases === 2,
      "returning to full graphics restores a fresh shadow layer and releases low graphics targets");
    renderer._directModels = null;
    renderer.destroy();
  } finally {
    restore();
  }
}
