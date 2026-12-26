// High-count ground decal renderer contracts.

import { assert } from "./assertions.mjs";
import { installFakePixi } from "./pixi_fakes.mjs";
import { KIND, TERRAIN } from "../../client/src/protocol.js";
import { GroundDecalBuffer } from "../../client/src/state_ground_decals.js";
import {
  GroundDecalLayer, GROUND_DECAL_TEXTURE_WORLD_SCALE, stampGroundDecal,
} from "../../client/src/renderer/decals.js";
import { craterLighting } from "../../client/src/renderer/crater_lighting.js";
import { craterRadius } from "../../client/src/renderer/crater.js";
import { cell, wreckageRows } from "../../client/src/renderer/decals/wreckage.js";
import { Renderer } from "../../client/src/renderer/index.js";

const STRESS_DECAL_COUNT = 1200;
const CURRENT_MAP_TILES = 126;
const TILE_SIZE = 32;
const EXPECTED_DECAL_TEXTURE_SIZE = (CURRENT_MAP_TILES * TILE_SIZE) / GROUND_DECAL_TEXTURE_WORLD_SCALE;

// Rockets also arrive as mortarBlast. The renderer cannot infer actual damage.
const sizes = decalClass => Array.from({ length: 128 }, (_, i) =>
  craterRadius({ decalClass, seed: i + 1 }));
const small = sizes("mortarBlast"), large = sizes("artilleryBlast");
assert(Math.max(...small) < Math.min(...large), "artillery keeps the larger crater class");
for (const radii of [small, large]) {
  assert(Math.max(...radii) > Math.min(...radii) * 1.2, "each class varies in size");
}

class RecordingCanvasContext {
  constructor() {
    this.calls = [];
  }
  setTransform(...values) { this.calls.push(["setTransform", ...values]); }
  resetTransform() { this.calls.push(["resetTransform"]); }
  save() { this.calls.push(["save"]); }
  restore() { this.calls.push(["restore"]); }
  translate(x, y) { this.calls.push(["translate", x, y]); }
  rotate(angle) { this.calls.push(["rotate", angle]); }
  scale(x, y) { this.calls.push(["scale", x, y]); }
  clearRect(x, y, w, h) { this.calls.push(["clearRect", x, y, w, h]); }
  fillRect(x, y, w, h) { this.calls.push(["fillRect", x, y, w, h]); }
  drawImage(...args) { this.calls.push(["drawImage", ...args]); }
  createImageData(width, height) {
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  }
  getImageData(_x, _y, width, height) {
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  }
  putImageData(imageData, x, y) { this.calls.push(["putImageData", imageData.width, imageData.height, x, y]); }
  beginPath() { this.calls.push(["beginPath"]); }
  rect(x, y, width, height) { this.calls.push(["rect", x, y, width, height]); }
  clip() { this.calls.push(["clip"]); }
  moveTo(x, y) { this.calls.push(["moveTo", x, y]); }
  lineTo(x, y) { this.calls.push(["lineTo", x, y]); }
  closePath() { this.calls.push(["closePath"]); }
  ellipse(x, y, rx, ry, rotation) { this.calls.push(["ellipse", x, y, rx, ry, rotation]); }
  arc(x, y, radius, start, end) { this.calls.push(["arc", x, y, radius, start, end]); }
  fill() { this.calls.push(["fill", this.fillStyle]); }
}

{
  for (const [decalClass, rays, flecks] of [["mortarBlast", 9, 11], ["artilleryBlast", 14, 19]]) {
    const ctx = new RecordingCanvasContext();
    stampGroundDecal(ctx, { decalClass, seed: 33, x: 64, y: 80, radiusWorld: 64 });
    const fills = ctx.calls.filter(([op]) => op === "fill").map(([, color]) => color);
    const polygons = ctx.calls.filter(([op]) => op === "closePath").length;
    const charRays = rays - Math.floor((rays + 1) / 3);
    assert(polygons === rays + charRays + 3, "blast keeps soil rays, char streaks and three core layers");
    assert(fills.includes("rgba(10,10,8,0.42)"), "blackened core remains beneath the crater");
    assert(ctx.calls.filter(([op]) => op === "arc").length === flecks, "blast flecks survive the soil pass");
  }
}

{
  const buffer = new GroundDecalBuffer();
  const records = [];
  for (let i = 0; i < STRESS_DECAL_COUNT; i += 1) {
    const record = makeAuthoritativeRecord(i);
    records.push(record);
    if (i % 3 === 0) records.push({ ...record });
  }

  const { queued } = buffer.applyAuthoritativeBatch({ revision: 1, decals: records }, {
    players: [{ id: 1, color: "#4878c8" }],
  });
  const firstBatch = buffer.consumePending();
  assert(queued === STRESS_DECAL_COUNT, "stress buffer queues each authoritative id only once");
  assert(firstBatch.length === STRESS_DECAL_COUNT, "stress buffer exposes the deduped high-count decal batch");

  buffer.applyAuthoritativeBatch({ revision: 2, decals: records }, {
    players: [{ id: 1, color: "#4878c8" }],
  });
  assert(buffer.consumePending().length === 0,
    "stress buffer keeps stable authoritative ids deduped after consumption");
}

{
  const restorePixi = installFakePixi();
  const priorDocument = globalThis.document;
  const priorImage = globalThis.Image;
  const canvasContexts = [];
  globalThis.Image = undefined;
  globalThis.document = {
    createElement(tag) {
      assert(tag === "canvas", "ground decal stress renderer only creates canvas elements");
      const ctx = new RecordingCanvasContext();
      canvasContexts.push(ctx);
      return {
        width: 0,
        height: 0,
        getContext(type) {
          assert(type === "2d", "ground decal stress renderer requests 2d canvas contexts");
          return ctx;
        },
      };
    },
  };
  globalThis.OffscreenCanvas = class RecordingOffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.context = new RecordingCanvasContext();
      canvasContexts.push(this.context);
    }
    getContext() { return this.context; }
  };
  try {
    const renderer = await Renderer.create(fakeParent(), {
      renderClock: { now: () => 1_000 },
    });
    muteRenderOverlays(renderer);
    const map = {
      width: CURRENT_MAP_TILES,
      height: CURRENT_MAP_TILES,
      tileSize: TILE_SIZE,
      terrain: new Array(CURRENT_MAP_TILES * CURRENT_MAP_TILES).fill(0),
    };
    renderer.buildStaticMap(map);

    // Two neighbouring strikes cross a chunk boundary. The midpoint must be
    // deeper than either individual contribution and both sides must agree.
    const low = craterLighting(PIXI, {
      sun: { azimuthDegrees: 90, elevationDegrees: 15 }, moonDirection: 270,
    });
    const high = craterLighting(PIXI, {
      sun: { azimuthDegrees: 90, elevationDegrees: 85 },
    });
    assert(low.day.x < 0 && low.night.x > 0 && Math.abs(low.day.y) < 1e-6,
      "east sun and west moon light opposite walls");
    assert(Math.abs(high.day.x) < Math.abs(low.day.x), "overhead light softens relief");
    const craters = new GroundDecalLayer({ layer: new PIXI.Container() });
    const shore = { width: 16, height: 2, tileSize: 32, terrain: new Array(32).fill(0) };
    shore.terrain[24] = TERRAIN.WATER;
    craters.resetForMap(shore);
    const blast = { decalClass: "mortarBlast", seed: 5, y: 30 };
    const pair = [{ ...blast, x: 249 }, { ...blast, x: 263 }];
    craters.stampBatch(pair);
    const chunks = [...craters.craters.values()];
    assert(chunks.length === 2 && chunks.every(({ mesh }) =>
      mesh.texture.sourceUpdateCount === 1 && mesh.texture.source.scaleMode === "nearest"),
    "a batch uploads each affected pixelated crater texture once");
    const [west, east] = chunks;
    craters.updateCraterVisibility({ left: 257, top: 0, right: 320, bottom: 100 });
    assert(!west.mesh.visible && east.mesh.visible, "offscreen crater chunks skip drawing");
    craters.updateCraterVisibility({ left: 0, top: 0, right: 256, bottom: 100 });
    assert(west.mesh.visible && east.mesh.visible, "a camera jump restores both sides of the seam");
    craters.updateCraterVisibility({ left: 0, top: 257, right: 512, bottom: 320 });
    assert(!west.mesh.visible && !east.mesh.visible, "chunks above the view are culled");
    craters.updateCraterVisibility(null);
    assert(west.mesh.visible && east.mesh.visible, "missing bounds keep every chunk visible");
    const center = 31 * 258 + 1;
    const merged = east.field[center];
    assert(merged > 0.52 && merged === west.field[center + 256],
      "the seam halo includes both impacts in one continuous depression");
    let checkedWater = false;
    east.surface.putImageData = ({ data, width }, x, y) => {
      const alpha = row => data[((row - y) * width - x) * 4 + 3];
      checkedWater = alpha(30) > 0 && alpha(32) === 0;
    };
    craters.stampBatch([{ ...blast, x: 256 }]);
    assert(checkedWater, "the same crater paints land and leaves water transparent");
    craters.beginPerspectiveTransition(shore);
    craters.stampBatch([pair[0]]);
    assert(craters.craters.get("256,0").field[center] < merged,
      "perspective repair replaces the previous crater field");
    const first = craters.craters.get("0,0").field;
    const origin = 31 * 258 + 250;
    assert(first[origin + 6] !== first[origin - 6],
      "opposite banks can differ at equal distances from the impact");
    craters.beginPerspectiveTransition(shore);
    craters.stampBatch([pair[0]]);
    const rebuilt = craters.craters.get("0,0").field;
    assert(first.every((value, index) => value === rebuilt[index]),
      "rehydrating the same impact reproduces its entire uneven contour");
    const floor = rebuilt[origin];
    craters.stampBatch(Array.from({ length: 32 }, () => pair[0]));
    assert(floor === 1 && rebuilt[origin] === floor && rebuilt.every(f => f >= 0 && f <= 1),
      "repeated hits widen the disturbed patch but keep the single-impact depth limit");
    craters.destroy();
    assert(west.mesh.geometry.destroyed && west.mesh.shader.destroyed,
      "perspective repair releases old lighting meshes");
    assert(craters.craters.size === 0, "teardown releases crater fields");

    // A missing context on one side must not poison the cache or abort the other side.
    let allocations = 0;
    const recovering = new GroundDecalLayer({
      layer: new PIXI.Container(),
      createCanvas: () => ++allocations === 2
        ? { getContext: () => null }
        : new OffscreenCanvas(1, 1),
    });
    recovering.resetForMap(shore);
    recovering.stampBatch([pair[0]]);
    assert(recovering.craters.size === 1 && recovering.craters.has("256,0"),
      "a failed west canvas leaves the east crater intact");
    recovering.stampBatch([pair[1]]);
    const recovered = recovering.craters.get("0,0")?.mesh.texture.resource;
    assert(recovered?.width === 256 && recovered.height === 256,
      "the next impact retries the missing chunk at full resolution");
    recovering.destroy();

    let closed = 0;
    const atlas = { close() { closed++; } };
    // At the patch center each part is fully contained, so every mark
    // produces exactly one draw. Replay metadata cannot change the pose.
    const sample = new GroundDecalLayer({ layer: new PIXI.Container() });
    sample.resetForMap(map);
    sample.wreckageAtlas = atlas;
    const capture = record => {
      sample.stampBatch([{ x: 64, y: 64, decalClass: "scorch", ...record }]);
      const ctx = sample.wreckage.get("0,0").ctx;
      const draws = ctx.calls.splice(0).filter(call => call[0] === "drawImage");
      assert(draws.length === 1 && draws[0][1] === atlas, "one component per destruction");
      return draws[0].slice(2);
    };
    const tankParts = new Set();
    for (let seed = 0; seed < 48; seed++) {
      const tank = { kind: KIND.TANK, seed };
      const live = capture({ ...tank, deathEntityId: 19 });
      assert(live.join() === capture(tank).join(), "history restores the same part and location");
      tankParts.add(wreckageRows[live[1] / cell]);
    }
    assert([...tankParts].sort().join() === "barrel,track,turret", "tank wrecks vary by seed");
    for (const [kind, name] of [[KIND.SCOUT_CAR, "machineGun"], [KIND.COMMAND_CAR, "radio"]]) {
      assert(wreckageRows[capture({ kind, seed: 0 })[1] / cell] === name, "car uses its own model");
    }
    sample.destroy();
    renderer._groundDecals.wreckageAtlas = atlas;
    const firstBatch = makeDecalBatch(20000, STRESS_DECAL_COUNT);
    const pendingBatches = [firstBatch];
    const state = makeRenderState(map, pendingBatches);
    const stamped = renderer._drawGroundDecals(state);
    let diagnostics = renderer.groundDecalDiagnostics();
    assert(stamped === STRESS_DECAL_COUNT, "stress renderer stamps the full high-count batch");
    assert(diagnostics.totalStamped === STRESS_DECAL_COUNT, "decal diagnostics expose total stamped decals");
    assert(diagnostics.pendingDecals === 0, "decal diagnostics expose no retained pending decals after stamping");
    assert(diagnostics.textureUpdateCount === 1, "one stress batch produces one texture update");
    assert(diagnostics.textureWidth === EXPECTED_DECAL_TEXTURE_SIZE, "126x126 map decal texture width is downsampled to 2016px");
    assert(diagnostics.textureHeight === EXPECTED_DECAL_TEXTURE_SIZE, "126x126 map decal texture height is downsampled to 2016px");
    assert(diagnostics.downsample === GROUND_DECAL_TEXTURE_WORLD_SCALE, "decal diagnostics expose the texture downsample");
    assert(diagnostics.layerChildCount === 1,
      "stress renderer retains one permanent decal surface");

    const decalCtx = renderer._groundDecals.ctx;
    assert(canvasContexts.includes(decalCtx), "decal assertions use the decal surface rather than an unrelated terrain atlas");
    const patches = [...renderer._groundDecals.wreckage.values()];
    assert(patches.length && patches.every(({ texture }) => texture.sourceUpdateCount === 1),
      "each occupied wreckage patch uploads once for a mixed death batch");
    const stampCount = () => patches.reduce((sum, patch) => sum + patch.ctx.calls.length, 0);
    const beforeIdle = stampCount();
    const callsAfterStamp = decalCtx.calls.length;
    for (let i = 0; i < 10; i += 1) {
      renderer.render(state, { x: 0, y: 0, zoom: 1 }, null, 1);
    }
    diagnostics = renderer.groundDecalDiagnostics();
    assert(stampCount() === beforeIdle && patches.every(({ texture }) => texture.sourceUpdateCount === 1),
      "settled wreckage has no idle canvas writes or texture uploads");
    assert(decalCtx.calls.length === callsAfterStamp, "normal render frames do not redraw old decal pixels");
    assert(diagnostics.textureUpdateCount === 1, "normal render frames do not update the decal texture without new deaths");
    assert(diagnostics.layerChildCount === 1,
      "normal render frames do not add per-death display objects");

    pendingBatches.push(makeDecalBatch(40000, 9));
    renderer.render(state, { x: 0, y: 0, zoom: 1 }, null, 1);
    diagnostics = renderer.groundDecalDiagnostics();
    assert(diagnostics.totalStamped === STRESS_DECAL_COUNT + 9, "new deaths append to the existing decal texture");
    assert(diagnostics.textureUpdateCount === 2, "texture updates track new-death batches, not historical decal count");
    assert(diagnostics.layerChildCount === 1,
      "additional deaths reuse the permanent decal surface");

    const oldSprite = renderer._groundDecals.sprite;
    const replacementBatch = makeDecalBatch(50000, 49);
    assert(renderer._groundDecals.beginPerspectiveTransition(map),
      "perspective reset creates a hidden replacement decal surface");
    const replacementSprite = renderer._groundDecals._replacement.sprite;
    assert(oldSprite.visible !== false && replacementSprite.visible === false,
      "the old perspective remains visible while its replacement hydrates offscreen");
    assert(renderer._groundDecals.stampBatch(replacementBatch) === 0
      && renderer.groundDecalDiagnostics().pendingDecals === 1
      && !renderer._groundDecals.completePerspectiveTransition(),
      "perspective hydration processes only one bounded record batch per rendered frame");
    assert(oldSprite.parent === renderer.layers.decals && replacementSprite.visible === false,
      "a partial replacement does not disturb the visible perspective surface");
    assert(renderer._groundDecals.stampBatch(replacementBatch) === replacementBatch.length,
      "the completed replacement acknowledges the original durable batch");
    assert(oldSprite.parent == null && renderer._groundDecals.sprite === replacementSprite
      && replacementSprite.visible !== false,
      "the completed replacement atomically replaces and destroys the old surface");

    assert(renderer._groundDecals.wreckage.size && closed === 0,
      "perspective hydration reuses the shared atlas and replaces the old wreckage patches");
    const growingBatchOldSprite = renderer._groundDecals.sprite;
    const initialGrowingBatch = makeDecalBatch(60000, 49);
    const expandedGrowingBatch = initialGrowingBatch.concat(makeDecalBatch(70000, 2));
    assert(renderer._groundDecals.beginPerspectiveTransition(map)
      && renderer._groundDecals.stampBatch(initialGrowingBatch) === 0,
    "a growing perspective repair begins with one bounded hidden-surface batch");
    assert(renderer._groundDecals.stampBatch(expandedGrowingBatch) === expandedGrowingBatch.length,
      "durable records arriving during hydration extend and complete the remaining replacement tail");
    assert(growingBatchOldSprite.parent == null
      && renderer._groundDecals.totalStamped === expandedGrowingBatch.length,
    "the expanded replacement swaps once without repainting its initial durable prefix");

    const hydratedSprite = renderer._groundDecals.sprite;
    assert(renderer._groundDecals.beginPerspectiveTransition(map)
      && renderer._groundDecals.completePerspectiveTransition(),
      "an empty perspective repair completes without waiting for a decal batch");
    assert(hydratedSprite.parent == null && renderer._groundDecals.totalStamped === 0,
      "an empty replacement swaps to a clean surface instead of retaining stale marks forever");

    const nextBatch = makeDecalBatch(80000, 1);
    assert(renderer._groundDecals.stampBatch(nextBatch) === 1
      && renderer._groundDecals.totalStamped === 1,
    "new deaths stamp immediately after an empty perspective repair");

    renderer.destroy();
    assert(closed === 1, "the renderer closes the wreckage bitmap once");
    assert(renderer.layers.decals.children.length === 0,
      "renderer teardown removes permanent decals");
    renderer.destroy();
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
    if (priorImage === undefined) delete globalThis.Image;
    else globalThis.Image = priorImage;
    restorePixi();
  }
}

function makeAuthoritativeRecord(index) {
  return {
    id: 10000 + index,
    sourceKind: index % 2 === 0 ? KIND.WORKER : KIND.TANK,
    decalClass: index % 2 === 0 ? "infantry" : "scorch",
    x: 16 + (index % 80) * 50,
    y: 24 + Math.floor(index / 80) * 240,
    owner: 1,
    seed: 910000 + index,
  };
}

function makeDecalBatch(baseId, count) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const decalType = i % 4;
    const infantry = decalType === 0;
    const scorch = decalType === 1;
    const mortar = decalType === 2;
    out.push({
      id: baseId + i,
      kind: infantry ? KIND.RIFLEMAN : scorch ? KIND.TANK : mortar ? KIND.MORTAR_TEAM : KIND.ARTILLERY,
      decalClass: infantry ? "infantry" : scorch ? "scorch" : mortar ? "mortarBlast" : "artilleryBlast",
      x: 16 + (i % 80) * 50,
      y: 24 + Math.floor(i / 80) * 240,
      owner: 1,
      color: infantry ? "#4878c8" : "#c85050",
      facing: (i % 32) * 0.12,
      weaponFacing: (i % 32) * 0.12,
      radiusWorld: mortar ? 48 : decalType === 3 ? 64 : undefined,
      seed: 910000 + i,
      variant: i % 4,
    });
  }
  return out;
}

function makeRenderState(map, pendingBatches) {
  return {
    playerId: 1,
    players: [{ id: 1, color: "#4878c8" }],
    selection: new Set(),
    rememberedBuildings: [],
    map,
    abilityObjects: [],
    smokes: [],
    entitiesInterpolated() {
      return [];
    },
    selectedEntities() {
      return [];
    },
    consumePendingGroundDecals() {
      return pendingBatches.shift() || [];
    },
  };
}

function fakeParent() {
  return {
    clientWidth: 640,
    clientHeight: 480,
    appendChild(view) {
      view.parentNode = this;
    },
    removeChild(view) {
      view.parentNode = null;
    },
  };
}

function muteRenderOverlays(renderer) {
  const noOp = () => {};
  for (const name of [
    "_drawAbilityObjects",
    "_drawSmokes",
    "_drawFog",
    "_drawSmokeCanisters",
    "_drawCommandFeedback",
    "_drawMortarTargets",
    "_drawMortarLaunches",
    "_drawMortarShells",
    "_drawMortarImpacts",
    "_drawArtilleryLaunches",
    "_drawArtilleryTargets",
    "_drawArtilleryImpacts",
    "_drawSelectedUnitRanges",
    "_drawSelectedMortarRanges",
    "_drawBreakthroughAuras",
    "_drawAbilityTargetPreview",
    "_drawAntiTankGunSetupPreview",
    "_drawOrderPlan",
    "_drawDebugPathOverlay",
    "_drawRallyPoints",
    "_drawResourceMiningPreview",
    "_drawMuzzleFlashes",
    "_drawPlacement",
  ]) {
    renderer[name] = noOp;
  }
}
