// High-count ground decal renderer contracts.

import { assert } from "./assertions.mjs";
import { installFakePixi } from "./pixi_fakes.mjs";
import { KIND } from "../../client/src/protocol.js";
import { GroundDecalBuffer } from "../../client/src/state_ground_decals.js";
import {
  GROUND_DECAL_TEXTURE_WORLD_SCALE,
  MAX_TRANSIENT_CORPSE_SPRITES,
} from "../../client/src/renderer/decals.js";
import { GROUND_DECAL_PNG_ATLAS } from "../../client/src/renderer/decals/atlas.generated.js";
import { Renderer } from "../../client/src/renderer/index.js";

const STRESS_DECAL_COUNT = 1200;
const CURRENT_MAP_TILES = 126;
const TILE_SIZE = 32;
const EXPECTED_DECAL_TEXTURE_SIZE = (CURRENT_MAP_TILES * TILE_SIZE) / GROUND_DECAL_TEXTURE_WORLD_SCALE;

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
  fill() { this.calls.push(["fill"]); }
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
  const priorFetch = globalThis.fetch;
  const priorCreateImageBitmap = globalThis.createImageBitmap;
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
  globalThis.fetch = async () => ({ ok: true, blob: async () => ({}) });
  globalThis.createImageBitmap = async () => ({
    width: GROUND_DECAL_PNG_ATLAS.width,
    height: GROUND_DECAL_PNG_ATLAS.height,
    close() {},
  });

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
    await renderer._groundDecals.assetLoadPromise;

    const firstBatch = makeDecalBatch(20000, STRESS_DECAL_COUNT);
    const pendingBatches = [firstBatch];
    const state = makeRenderState(map, pendingBatches);
    const stamped = renderer._drawGroundDecals(state);
    let diagnostics = renderer.groundDecalDiagnostics();
    assert(stamped === STRESS_DECAL_COUNT, "stress renderer stamps the full high-count batch");
    assert(diagnostics.totalStamped === STRESS_DECAL_COUNT, "decal diagnostics expose total stamped decals");
    assert(diagnostics.pendingDecals === 0, "decal diagnostics expose no retained pending decals after stamping");
    assert(diagnostics.textureUpdateCount === 1, "one stress batch produces one texture update");
    assert(diagnostics.textureWidth === EXPECTED_DECAL_TEXTURE_SIZE, "126x126 map decal texture width is downsampled to 1008px");
    assert(diagnostics.textureHeight === EXPECTED_DECAL_TEXTURE_SIZE, "126x126 map decal texture height is downsampled to 1008px");
    assert(diagnostics.downsample === GROUND_DECAL_TEXTURE_WORLD_SCALE, "decal diagnostics expose the texture downsample");
    assert(diagnostics.layerChildCount === 1 &&
      renderer.layers.corpses.children.length === MAX_TRANSIENT_CORPSE_SPRITES,
    "stress renderer caps transient corpses on their dedicated layer while retaining one permanent decal surface");

    const decalCtx = renderer._groundDecals.ctx;
    assert(canvasContexts.includes(decalCtx), "decal assertions use the decal surface rather than an unrelated terrain atlas");
    const callsAfterStamp = decalCtx.calls.length;
    for (let i = 0; i < 10; i += 1) {
      renderer.render(state, { x: 0, y: 0, zoom: 1 }, null, 1);
    }
    diagnostics = renderer.groundDecalDiagnostics();
    assert(decalCtx.calls.length === callsAfterStamp, "normal render frames do not redraw old decal pixels");
    assert(diagnostics.textureUpdateCount === 1, "normal render frames do not update the decal texture without new deaths");
    assert(diagnostics.layerChildCount === 1 &&
      renderer.layers.corpses.children.length === MAX_TRANSIENT_CORPSE_SPRITES,
      "normal render frames do not add historical corpse display objects");

    pendingBatches.push(makeDecalBatch(40000, 9));
    renderer.render(state, { x: 0, y: 0, zoom: 1 }, null, 1);
    diagnostics = renderer.groundDecalDiagnostics();
    assert(diagnostics.totalStamped === STRESS_DECAL_COUNT + 9, "new deaths append to the existing decal texture");
    assert(diagnostics.textureUpdateCount === 2, "texture updates track new-death batches, not historical decal count");
    assert(diagnostics.layerChildCount === 1 &&
      renderer.layers.corpses.children.length === MAX_TRANSIENT_CORPSE_SPRITES,
      "additional deaths evict the oldest transient corpses at the display-object cap");

    const oldSprite = renderer._groundDecals.sprite;
    const replacementBatch = makeDecalBatch(50000, 49);
    assert(renderer._groundDecals.beginPerspectiveTransition(map),
      "perspective reset creates a hidden replacement decal surface");
    const replacementSprite = renderer._groundDecals._replacement.sprite;
    assert(oldSprite.visible !== false && replacementSprite.visible === false,
      "the old perspective remains visible while its replacement hydrates offscreen");
    assert(renderer._groundDecals.stampBatch(replacementBatch) === 0
      && renderer._groundDecals._replacementQueue.length === 1,
      "perspective hydration processes only one bounded record batch per rendered frame");
    assert(oldSprite.parent === renderer.layers.decals && replacementSprite.visible === false,
      "a partial replacement does not disturb the visible perspective surface");
    assert(renderer._groundDecals.stampBatch(replacementBatch) === replacementBatch.length,
      "the completed replacement acknowledges the original durable batch");
    assert(oldSprite.parent == null && renderer._groundDecals.sprite === replacementSprite
      && replacementSprite.visible !== false,
      "the completed replacement atomically replaces and destroys the old surface");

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

    const delayedAssetOldSprite = renderer._groundDecals.sprite;
    assert(renderer._groundDecals.beginPerspectiveTransition(map),
      "a perspective replacement can begin before its asset dependency settles");
    const delayedAssetReplacement = renderer._groundDecals._replacement;
    let settleDelayedAsset;
    delayedAssetReplacement.assetStatus = "pending";
    delayedAssetReplacement.assetLoadPromise = new Promise((resolve) => {
      settleDelayedAsset = resolve;
    });
    assert(!renderer._groundDecals.completePerspectiveTransition(),
      "an empty repair waits for the replacement asset dependency");
    const decalArrivingDuringLoad = makeDecalBatch(80000, 1);
    assert(renderer._groundDecals.stampBatch(decalArrivingDuringLoad) === 0,
      "a durable row arriving during the empty repair waits on the same replacement surface");
    delayedAssetReplacement.assetStatus = "ready";
    settleDelayedAsset();
    await Promise.resolve();
    assert(renderer._groundDecals._replacement === delayedAssetReplacement
      && delayedAssetOldSprite.parent === renderer.layers.decals,
    "the stale empty completion cannot discard a durable row queued during asset loading");
    assert(renderer._groundDecals.stampBatch(decalArrivingDuringLoad) === decalArrivingDuringLoad.length
      && delayedAssetOldSprite.parent == null,
    "the queued durable row hydrates before the replacement becomes visible");

    renderer.destroy();
    assert(renderer.layers.decals.children.length === 0 && renderer.layers.corpses.children.length === 0,
      "renderer teardown removes permanent decals and transient corpse sprites");
    renderer.destroy();
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
    if (priorImage === undefined) delete globalThis.Image;
    else globalThis.Image = priorImage;
    if (priorFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = priorFetch;
    if (priorCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = priorCreateImageBitmap;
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
