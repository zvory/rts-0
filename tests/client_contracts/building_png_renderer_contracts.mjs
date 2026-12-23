import { steelMine, pumpJack } from "../../client/src/renderer/extractor_models.js";
import { build as barracks } from "../../client/src/renderer/barracks_model.js";
import { stageBuilding } from "../../client/src/renderer/building_construction.js";
import { loadPngRigAtlasTexture } from "../../client/src/renderer/rigs/png_routing.js";
import { build as trainingCentre } from "../../client/src/renderer/training_centre_model.js";
import { build as depot } from "../../client/src/renderer/resource_depot_model.js";
import { factory, steelworks } from "../../client/src/renderer/works_model.js";
import * as THREE from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { build as engineeringComplex } from "../../client/src/renderer/engineering_complex_model.js";
import { RESOURCE_DEPOT_VISUAL_SCALE } from "../../client/src/renderer/rigs/resource_depot_visual_scale.js";
import { uprightWorldPoint } from '../../client/src/renderer/upright_unit_sprite.js';
import strictAssert from "node:assert/strict";
import fs from "node:fs";
import { PNG } from "pngjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HARVEST_TICKS, STATS, TICK_HZ } from "../../client/src/config.js";
import { KIND } from "../../client/src/protocol.js";
import { createBuildingRigDefinitions } from "../../client/src/renderer/rigs/building_routing.js";
import { resolvePngSpriteTransform } from "../../client/src/renderer/rigs/png_transform.js";
import { Renderer } from "../../client/src/renderer/index.js";
import {
  createBuildingPngRigAtlases,
  createBuildingPngRigDefinitions,
  buildingPngRigKey,
} from "../../client/src/renderer/rigs/building_png.js";
import {
  createRigRenderContext,
  sampleRigAnimation,
} from "../../client/src/renderer/rigs/animation.js";
import {
  pngAtlasCanRenderRoute,
  pngAtlasRouteCoverage,
} from "../../client/src/renderer/rigs/png_runtime.js";
import { assert } from "./assertions.mjs";
import { installFakePixi } from "./pixi_fakes.mjs";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const expectedFootprints = new Map([
  [KIND.THREE_DAO_PAVILION, [3, 3]],
  [KIND.TECHNIQUE_LIBRARY, [3, 3]],
  [KIND.PORTAL, [3, 3]],
  [KIND.PROVEN_GROUNDS, [3, 3]],
  [KIND.SHOP, [3, 4]],
  [KIND.BARBED_WIRE, [1, 1]],
  [KIND.TANK_TRAP, [1, 1]],
  [KIND.TOURNAMENT_GROUNDS, [4, 4]],
  [KIND.RESOURCE_DEPOT, [4, 4]],
  [KIND.BARRACKS, [3, 2]],
  [KIND.TRAINING_CENTRE, [3, 2]],
  [KIND.OBSERVATION_POST, [2, 2]],
  [KIND.ENGINEERING_COMPLEX, [3, 3]],
  [KIND.FACTORY, [3, 3]],
  [KIND.STEELWORKS, [3, 3]],
  [KIND.STEEL_MINE, [1, 1]],
  [KIND.PUMP_JACK, [1, 1]],
]);
const silhouetteShadowKinds = new Set();
const emblemKinds = new Set();
const depotFallback = createBuildingRigDefinitions().get(KIND.RESOURCE_DEPOT);
const depotFallbackBase = depotFallback.parts.find((part) => part.id === "part.base");
strictAssert.ok(Math.abs(depotFallbackBase.geometry.width * depotFallbackBase.transform.scaleX - 128) < 0.001,
  "depot fallback artwork scales to four tiles");
strictAssert.equal(depotFallback.anchors.hp.y, -64);

const definitions = createBuildingPngRigDefinitions();
const atlases = createBuildingPngRigAtlases();
// Measure actual alpha coverage, then resolve the same sprite transform used by Pixi.
// Preserve the registered ground anchor at the calibrated body scale.
const depotAtlas = atlases.get(KIND.RESOURCE_DEPOT);
const depotPixels = PNG.sync.read(fs.readFileSync(path.join(repoRoot, "client", depotAtlas.image.split("?")[0])));
const depotEntity = { id: 903, kind: KIND.RESOURCE_DEPOT };
const depotPose = sampleRigAnimation(definitions.get(KIND.RESOURCE_DEPOT), depotEntity,
  createRigRenderContext(depotEntity, { now: 0 }));
for (const sprite of depotAtlas.sprites) {
  const frame = sprite.frame;
  const bounds = alphaBounds(depotPixels, frame);
  if (sprite.id === "sprite.base") {
    strictAssert.equal(frame.originX, 320);
    strictAssert.equal(frame.originY, 448);
  }
  if (sprite.id === "sprite.shadow") {
    strictAssert.deepEqual(bounds, { minX: 12, minY: 9, maxX: 372, maxY: 376, count: 106187 });
  }
  const transform = resolvePngSpriteTransform(depotPose.parts[sprite.animationPart], frame, sprite);
  for (const [axis, edges, origin, scale, pivot, position, footprint] of [
    ["x", [bounds.minX, bounds.maxX], frame.originX, transform.scaleX, transform.pivotX, transform.x, 128],
    ["y", [bounds.minY, bounds.maxY], frame.originY, transform.scaleY, transform.pivotY, transform.y, 128],
  ]) {
    for (const edge of edges) {
      const originalNormalizedEdge = (edge - origin) * (128 * RESOURCE_DEPOT_VISUAL_SCALE / 384) / 128;
      const renderedNormalizedEdge = ((edge - pivot) * scale + position) / footprint;
      strictAssert.ok(Math.abs(renderedNormalizedEdge) <= 0.5, "depot structure fits legacy area");
      strictAssert.ok(Math.abs(renderedNormalizedEdge - originalNormalizedEdge) < 1e-9,
        `${sprite.id} ${axis} alpha edge preserves ground registration`);
    }
  }
}

strictAssert.equal(definitions.size, expectedFootprints.size + 1);
strictAssert.equal(atlases.size, expectedFootprints.size + 1);
for (const excludedKind of [KIND.DEPOT]) {
  strictAssert.equal(definitions.has(excludedKind), false);
  strictAssert.equal(atlases.has(excludedKind), false);
}
for (const [kind, footprint] of expectedFootprints) {
  const definition = definitions.get(kind);
  const atlas = atlases.get(kind);
  strictAssert.ok(definition, `missing building PNG definition for ${kind}`);
  strictAssert.ok(atlas, `missing building PNG atlas for ${kind}`);
  strictAssert.deepEqual([STATS[kind].footW, STATS[kind].footH], footprint);
  strictAssert.deepEqual(
    [atlas.viewBox.width, atlas.viewBox.height],
    footprint.map((tiles) => tiles * 32),
  );
  const hasSilhouetteShadow = silhouetteShadowKinds.has(kind);
  const hasEmblem = emblemKinds.has(kind);
  const componentBodyParts = (kind === KIND.BARBED_WIRE || kind === KIND.TANK_TRAP)
    ? ["part.base"]
    : kind === KIND.STEEL_MINE
      ? ["part.jackhammer"]
      : kind === KIND.PUMP_JACK
        ? ["part.frame", "part.beam"]
        : null;
  const expectedBodyParts = componentBodyParts
    ?? ["part.base", "part.tint", ...(hasEmblem ? ["part.emblem"] : [])];
  const expectedShadowParts = hasSilhouetteShadow ? ["part.shadow"] : [];
  strictAssert.deepEqual(atlas.routes.body, expectedBodyParts);
  strictAssert.deepEqual(atlas.routes.shadow, expectedShadowParts);
  strictAssert.equal(Object.isFrozen(atlas.routes), true);
  strictAssert.equal(Object.isFrozen(atlas.routes.body), true);
  strictAssert.equal(Object.isFrozen(atlas.routes.shadow), true);
  strictAssert.equal(pngAtlasCanRenderRoute(definition, atlas, { parts: atlas.routes.body }), true);
  strictAssert.deepEqual(
    pngAtlasRouteCoverage(definition, atlas, { parts: atlas.routes.body }).missingParts,
    [],
  );
  strictAssert.deepEqual(
    atlas.sprites.map((sprite) => sprite.id),
    componentBodyParts
      ? componentBodyParts.map((part) => `sprite.${part.slice("part.".length)}`)
      : [
        "sprite.base",
        "sprite.tint",
        ...(hasSilhouetteShadow ? ["sprite.shadow"] : []),
        ...(hasEmblem ? ["sprite.emblem"] : []),
      ],
  );
  strictAssert.deepEqual(
    atlas.sprites.map((sprite) => sprite.tintSlot),
    componentBodyParts
      ? componentBodyParts.map(() => kind === KIND.STEEL_MINE ? "team-light" : "fixed")
      : [
        "fixed",
        "team",
        ...(hasSilhouetteShadow ? ["fixed"] : []),
        ...(hasEmblem ? ["team"] : []),
      ],
  );
  strictAssert.deepEqual(
    new Set(atlas.sprites.flatMap((sprite) => sprite.sourceParts)),
    new Set(definition.parts.map((part) => part.id)),
  );
  strictAssert.equal(atlas.grid.columns, kind === KIND.TANK_TRAP ? 4 : atlas.sprites.length);
  for (const [column, sprite] of atlas.sprites.entries()) {
    strictAssert.equal(sprite.frame.x, column * sprite.frame.w);
    strictAssert.ok(sprite.frame.x >= 0 && sprite.frame.y >= 0, `${kind}.${sprite.id} frame starts in grid`);
    strictAssert.ok(
      sprite.frame.x + sprite.frame.w <= atlas.grid.width
        && sprite.frame.y + sprite.frame.h <= atlas.grid.height,
      `${kind}.${sprite.id} frame fits grid`,
    );
    const expectedVisualScale = kind === KIND.RESOURCE_DEPOT ? RESOURCE_DEPOT_VISUAL_SCALE * 640 / 384 : kind === KIND.OBSERVATION_POST ? 1024 / 230 : kind === KIND.THREE_DAO_PAVILION || kind === KIND.TECHNIQUE_LIBRARY || kind === KIND.TOURNAMENT_GROUNDS || kind === KIND.PORTAL || kind === KIND.PROVEN_GROUNDS || kind === KIND.SHOP
      ? 1.1
      : kind === KIND.TANK_TRAP
        ? 16 / 9
        : kind === KIND.STEEL_MINE
        ? 1.35
        : 1;
    const uniformMilitary = kind === KIND.BARRACKS || kind === KIND.TRAINING_CENTRE;
    const uniformIndustrial = [KIND.FACTORY, KIND.STEELWORKS, KIND.ENGINEERING_COMPLEX].includes(kind);
    strictAssert.equal(
      sprite.frame.w / sprite.frame.pixelsPerUnitX,
      uniformIndustrial || uniformMilitary ? sprite.frame.w / sprite.frame.pixelsPerUnitY : footprint[0] * 32 * expectedVisualScale,
    );
    strictAssert.equal(
      sprite.frame.h / sprite.frame.pixelsPerUnitY,
      uniformIndustrial || uniformMilitary ? sprite.frame.h / sprite.frame.pixelsPerUnitX : footprint[1] * 32 * expectedVisualScale,
    );
  }
  strictAssert.equal(definition.parts.some((part) => part.id === "part.emblem"), hasEmblem);
  if (hasEmblem) {
    strictAssert.equal(definition.parts.find((part) => part.id === "part.emblem")?.tintSlot, "team");
    strictAssert.equal(atlas.sprites.find((sprite) => sprite.id === "sprite.emblem")?.tintSlot, "team");
  }
  if (hasSilhouetteShadow) {
    const shadowRoute = { parts: atlas.routes.shadow };
    strictAssert.equal(pngAtlasCanRenderRoute(definition, atlas, shadowRoute), true);
    strictAssert.deepEqual(pngAtlasRouteCoverage(definition, atlas, shadowRoute).missingParts, []);
  }
  const assetPath = atlas.image.split("?", 1)[0].replace(/^\/assets\//, "client/assets/");
  const absoluteAssetPath = path.join(repoRoot, assetPath);
  strictAssert.equal(fs.existsSync(absoluteAssetPath), true, `missing ${assetPath}`);
  const source = atlas.sourceGrid ?? atlas.grid;
  strictAssert.deepEqual(readPngDimensions(absoluteAssetPath), {
    width: source.width,
    height: source.height,
  });
}

for (const [kind, columns, size] of [[KIND.BARBED_WIRE, 1, 32], [KIND.TANK_TRAP, 4, 57]]) {
  const atlas = atlases.get(kind);
  const { w, h, originX } = atlas.sprites[0].frame;
  strictAssert.deepEqual([w, h, originX], [size, size, size / 2]);
  const draws = [];
  let closed = 0;
  const bitmap = { width: columns * 256, height: 256, close() { closed++; } };
  const options = {
    fetchFn: async () => ({ ok: true, blob: async () => bitmap }),
    createImageBitmapFn: async image => image,
    OffscreenCanvasCtor: class {
      constructor(width, height) {
        strictAssert.deepEqual([width, height], [columns * size, size]);
      }
      getContext() { return { drawImage: (...args) => draws.push(args) }; }
    },
  };
  const pixi = { Texture: { from: () => ({ source: {} }) } };
  const texture = await loadPngRigAtlasTexture(pixi, atlas, options);
  strictAssert.equal(texture.source.scaleMode, "nearest");
  strictAssert.equal(texture.rtsRendererOwnedTexture, true);
  strictAssert.equal(closed, 1);
  strictAssert.deepEqual(draws, Array.from({ length: columns }, (_, col) =>
    [bitmap, col * 256, 0, 256, 256, col * size, 0, size, size]));
  bitmap.width--;
  await strictAssert.rejects(loadPngRigAtlasTexture(pixi, atlas, options), /atlas dimensions/);
  strictAssert.equal(closed, 2);
}

for (const kind of [KIND.BARRACKS, KIND.TRAINING_CENTRE, KIND.FACTORY, KIND.STEELWORKS, KIND.ENGINEERING_COMPLEX]) {
  const atlas = atlases.get(kind), definition = definitions.get(kind);
  const pixels = PNG.sync.read(fs.readFileSync(path.join(repoRoot, "client", atlas.image)));
  strictAssert.equal(atlas.omitFootprintShadow, true);
  strictAssert.equal(atlas.grid.columns, 2, "production atlas has no duplicated authoring slots");
  for (const sprite of atlas.sprites) {
    strictAssert.equal(sprite.frame.pixelsPerUnitX, sprite.frame.pixelsPerUnitY);
    strictAssert.ok(sprite.frame.pixelsPerUnitY > 4, "oversized sprites are reduced uniformly");
    const bounds = alphaBounds(pixels, sprite.frame);
    strictAssert.ok(bounds.minX > 0 && bounds.minY > 0 && bounds.maxX < sprite.frame.w && bounds.maxY < sprite.frame.h,
      "both layers preserve transparent margins without clipping");
    const bodyTop = (bounds.minY - sprite.frame.originY) / sprite.frame.pixelsPerUnitY;
    for (const [lo, hi, origin, ppu, tiles] of [
      [bounds.minX, bounds.maxX + 1, sprite.frame.originX, sprite.frame.pixelsPerUnitX, STATS[kind].footW],
      [bounds.minY, bounds.maxY + 1, sprite.frame.originY, sprite.frame.pixelsPerUnitY, STATS[kind].footH],
    ]) {
      strictAssert.ok((lo - origin) / ppu >= -tiles * 16, `${kind} begins inside legacy visual area`);
      strictAssert.ok((hi - origin) / ppu <= tiles * 16, `${kind} ends inside legacy visual area`);
    }
    strictAssert.ok(definition.anchors.hp.y <= bodyTop, "health-bar anchor clears the visible body");
  }
  const paint = atlas.sprites.find(sprite => sprite.id === "sprite.tint").frame;
  for (let y = 0; y < paint.h; y++) for (let x = 0; x < paint.w; x++) {
    const i = (y * pixels.width + paint.x + x) * 4;
    if (pixels.data[i + 3] === 0) continue;
    strictAssert.equal(pixels.data[i], pixels.data[i + 1], "team paint retains neutral shading");
    strictAssert.equal(pixels.data[i], pixels.data[i + 2]);
  }
}

const pavilionAtlas = atlases.get(KIND.THREE_DAO_PAVILION);
strictAssert.equal(pavilionAtlas.omitFootprintShadow, true);
for (const sprite of pavilionAtlas.sprites) {
  strictAssert.equal(sprite.frame.pixelsPerUnitX, sprite.frame.pixelsPerUnitY,
    "Pavilion preserves source proportions instead of squashing the square art");
}
const pavilionPixels = PNG.sync.read(fs.readFileSync(path.join(repoRoot, "client", pavilionAtlas.image.split("?")[0])));
for (const sprite of pavilionAtlas.sprites) {
  const bounds = alphaBounds(pavilionPixels, sprite.frame);
  strictAssert.ok(bounds.minX > 0 && bounds.minY > 0 && bounds.maxX < 384 && bounds.maxY < 384,
    "Pavilion layers have transparent borders after chroma keying");
}
const pavilionTint = pavilionAtlas.sprites.find((sprite) => sprite.id === "sprite.tint").frame;
strictAssert.ok(alphaBounds(pavilionPixels, pavilionTint).maxY <= Math.ceil(384 * 0.46),
  "Pavilion team paint stays above the natural scrolls and stone dais");

const nexusKey = buildingPngRigKey(KIND.RESOURCE_DEPOT, "cultivators");
const nexusAtlas = atlases.get(nexusKey);
strictAssert.equal(buildingPngRigKey(KIND.RESOURCE_DEPOT, "kriegsia"), KIND.RESOURCE_DEPOT);
strictAssert.equal(buildingPngRigKey(KIND.RESOURCE_DEPOT, null), KIND.RESOURCE_DEPOT);
strictAssert.equal(buildingPngRigKey(KIND.BARRACKS, "cultivators"), KIND.BARRACKS);
strictAssert.equal(nexusAtlas.unit, KIND.RESOURCE_DEPOT);
strictAssert.deepEqual(nexusAtlas.routes.shadow, []);
strictAssert.equal(nexusAtlas.omitFootprintShadow, true, "Nexus never draws the placeholder dark rectangle");
strictAssert.notEqual(definitions.get(nexusKey).id, definitions.get(KIND.RESOURCE_DEPOT).id);
const nexusPixels = PNG.sync.read(fs.readFileSync(path.join(repoRoot, "client", nexusAtlas.image.split("?")[0])));
strictAssert.equal(nexusPixels.width, nexusAtlas.grid.width);
strictAssert.equal(nexusPixels.height, nexusAtlas.grid.height);
strictAssert.equal(pngAtlasCanRenderRoute(definitions.get(nexusKey), nexusAtlas, { parts: nexusAtlas.routes.body }), true);
for (const sprite of nexusAtlas.sprites) {
  const bounds = alphaBounds(nexusPixels, sprite.frame);
  strictAssert.ok(bounds.minX > 0 && bounds.minY > 0 && bounds.maxX < 384 && bounds.maxY < 384,
    "Nexus layers have fully transparent borders after chroma keying");
}

const extractorCycleMs = (HARVEST_TICKS / TICK_HZ) * 1000;
const steelDefinition = definitions.get(KIND.STEEL_MINE);
const activeSteel = { id: 1000, kind: KIND.STEEL_MINE, extractorActive: true };
const plantedSteel = sampleRigAnimation(
  steelDefinition,
  activeSteel,
  createRigRenderContext(activeSteel, { now: 0 }),
);
const liftedSteel = sampleRigAnimation(
  steelDefinition,
  activeSteel,
  createRigRenderContext(activeSteel, { now: 1000 / 14 }),
);
strictAssert.ok(
  liftedSteel.parts["part.jackhammer"].transform.y
    < plantedSteel.parts["part.jackhammer"].transform.y - 3,
  "steel extractor lifts the jackhammer primarily along its impact axis",
);
strictAssert.ok(
  Math.abs(
    liftedSteel.parts["part.jackhammer"].transform.x
      - plantedSteel.parts["part.jackhammer"].transform.x,
  ) < 0.2,
  "steel extractor drifts only slightly across one impact stroke",
);
const inactiveSteel = { ...activeSteel, extractorActive: false };
const inactiveSample = sampleRigAnimation(
  steelDefinition,
  inactiveSteel,
  createRigRenderContext(inactiveSteel, { now: extractorCycleMs }),
);
strictAssert.equal(inactiveSample.parts["part.jackhammer"].transform.x, 0);
strictAssert.equal(inactiveSample.parts["part.jackhammer"].transform.y, 8);

const pumpDefinition = definitions.get(KIND.PUMP_JACK);
const activePump = { id: 902, kind: KIND.PUMP_JACK, extractorActive: true };
const pumpTop = sampleRigAnimation(
  pumpDefinition,
  activePump,
  createRigRenderContext(activePump, { now: extractorCycleMs * 3 * 0.25 }),
);
const pumpBottom = sampleRigAnimation(
  pumpDefinition,
  activePump,
  createRigRenderContext(activePump, { now: extractorCycleMs * 3 * 0.75 }),
);
strictAssert.ok(pumpTop.parts["part.beam"].transform.rotation > 0.15);
strictAssert.ok(pumpBottom.parts["part.beam"].transform.rotation < -0.15);
const pumpAfterOneHarvest = sampleRigAnimation(
  pumpDefinition,
  activePump,
  createRigRenderContext(activePump, { now: extractorCycleMs }),
);
strictAssert.ok(
  pumpAfterOneHarvest.parts["part.beam"].transform.rotation > 0.13,
  "pump jack advances only one third of its motion cycle per harvest",
);
const inactivePump = { ...activePump, extractorActive: false };
const inactivePumpSample = sampleRigAnimation(
  pumpDefinition,
  inactivePump,
  createRigRenderContext(inactivePump, { now: extractorCycleMs * 3 * 0.25 }),
);
strictAssert.equal(inactivePumpSample.parts["part.beam"].transform.rotation, 0);

const restorePixi = installFakePixi();
let renderer;
try {
  const parent = {
    clientWidth: 640,
    clientHeight: 480,
    appendChild(view) { view.parentNode = this; },
    removeChild(view) { view.parentNode = null; },
  };
  renderer = await Renderer.create(parent);
  renderer._map = { tileSize: 32 };
  const post = { id: 899, owner: 2, kind: KIND.OBSERVATION_POST, x: 160, y: 177, hp: 100, maxHp: 100 };
  renderer._buildingPngRigAtlasTextures.set(KIND.OBSERVATION_POST, PIXI.Texture.from("post-atlas-test"));
  renderer._drawBuilding(post, new Map([[2, 0xff0000]]), { playerId: 2 });
  const postRig = renderer._liveRigPools.buildingRigs.get(post.id);
  strictAssert.equal(postRig.container.parent, renderer.layers.units,
    "only the tall post body joins the shared unit/canopy depth layer");
  strictAssert.equal(postRig.container.zIndex, 177, "tower sorting uses its ground Y, not roof height");
  for (const seen of Object.values(renderer._seen)) seen.clear();
  renderer._sweep();
  strictAssert.equal(postRig.container.visible, false, "ordinary building pool lifecycle hides an unseen depth-sorted post");
  const trap = {id: 900, owner: 2, kind: KIND.TANK_TRAP, x: 160, y: 160, hp: 72, maxHp: 72};
  const trapColors = new Map([[2, 0xff0000]]);
  const trapState = {playerId: 99, players: [{id: 2, color: "#ff0000"}], spectator: true};
  const clearSeen = () => { for (const seen of Object.values(renderer._seen)) seen.clear(); };
  renderer._experimentalGraphicsEnabled = true;
  renderer._drawBuilding(trap, trapColors, trapState);
  assert(!renderer._liveRigPools.buildingRigs.has(trap.id), "pending tank-trap artwork retains legacy fallback");
  renderer._buildingPngRigAtlasTextures.set(KIND.TANK_TRAP, PIXI.Texture.from("trap-atlas-test"));
  clearSeen();
  renderer._drawBuilding(trap, trapColors, trapState);
  renderer._sweep();
  const paintedTrap = renderer._liveRigPools.buildingRigs.get(trap.id);
  assert(paintedTrap?.parts.size === 1, "ready experimental trap uses one fixed-color sprite");
  assert(paintedTrap.parts.get("sprite.base").display.tint === 0xffffff, "tank-trap steel never receives team tint");
  renderer._experimentalGraphicsEnabled = false;
  clearSeen();
  renderer._drawBuilding(trap, trapColors, trapState);
  renderer._sweep();
  assert(paintedTrap.container.visible === false, "disabling experimental art immediately hides the PNG rig");
  assert(renderer._pools.buildings.get(trap.id)?.visible === true, "normal graphics retains legacy trap body");
  // The raster body cancels map tilt; its HP anchor must cancel the same warp.
  const previousTilt = renderer._mapTiltDegrees, previousExperimental = renderer._experimentalGraphicsEnabled;
  const previousScreen = renderer.app.renderer.screen;
  renderer.app.renderer.screen = { width: 640, height: 480 };
  renderer.world.x = renderer.world.y = 0; renderer.world.scale.x = 1;
  renderer._experimentalGraphicsEnabled = true;
  renderer._mapTiltDegrees = 55;
  renderer._buildingPngRigAtlasTextures.set(KIND.BARRACKS, PIXI.Texture.from("military-hp-test"));
  const military = { id: 998, kind: KIND.BARRACKS, x: 160, y: 160, hp: 98, maxHp: 98 };
  const hp = renderer._hpBarSlot(military.id);
  renderer._hpBar(hp, military, null, 0x0072b2, true);
  const hpPoint = uprightWorldPoint(renderer, military, { x: military.x, y: military.y - 32 - 8 });
  strictAssert.equal(hp.x, hpPoint.x);
  strictAssert.equal(hp.y, hpPoint.y, "HP anchor shares the raster's upright projection");
  renderer._buildingPngRigAtlasTextures.delete(KIND.BARRACKS);
  renderer._mapTiltDegrees = previousTilt;
  renderer._experimentalGraphicsEnabled = previousExperimental;
  renderer.app.renderer.screen = previousScreen;
  const entity = {
    id: 506,
    owner: 2,
    kind: KIND.STEELWORKS,
    x: 160,
    y: 160,
    hp: 100,
    maxHp: 400,
    state: "train",
    buildProgress: 0.42,
    prodProgress: 0.25,
    prodQueue: 6,
  };
  const colorByOwner = new Map([[2, 0xc85050]]);
  const state = {
    playerId: 99,
    players: [{ id: 2, color: "#c85050" }],
    spectator: true,
  };

  renderer._drawBuilding(entity, colorByOwner, state);
  const fallback = renderer._liveRigPools.buildingRigs.get(entity.id);
  assert(!renderer._iconPool, "building renderer omits legacy abbreviation labels");
  assert(
    typeof fallback?.matches === "function",
    "building uses its SVG rig while the production atlas is unavailable",
  );

  for (const seen of Object.values(renderer._seen)) seen.clear();
  renderer._buildingPngRigAtlasTextures.set(
    KIND.STEELWORKS,
    PIXI.Texture.from("gun-works-building-atlas-test-texture"),
  );
  renderer._drawBuilding(entity, colorByOwner, state);
  renderer._sweep();

  const body = renderer._liveRigPools.buildingRigs.get(entity.id);
  const shadow = renderer._liveRigPools.buildingPngShadows.get(entity.id);
  assert(
    body !== fallback && typeof body?.matchesPngAtlasRig === "function",
    "loaded building atlas replaces the temporary SVG instance in the shared body pool",
  );
  assert(fallback._destroyed === true, "building atlas promotion destroys the replaced SVG instance");
  assert(body.parts.size === 2, "industrial body draws fixed materials and designated team paint");
  assert(!shadow, "industrial raster does not add an unregistered silhouette shadow");
  assert(body.container.alpha === 0.45, "building PNG preserves scaffold transparency");

  assert(
    body.parts.get("sprite.base")?.display.tint === 0xffffff
      && body.parts.get("sprite.tint")?.display.tint === 0xc85050,
    "building PNG applies the owning player's color to the designated paint",
  );
  assert(
    renderer._pools.buildingShadows.get(entity.id)?.visible === false,
    "silhouette shadow replaces the temporary footprint shadow after the atlas loads",
  );
  const queueLabel = renderer._queueLabelPool.get(entity.id);
  assert(
    queueLabel?.text === "+5" && queueLabel.visible,
    "a production queue exposes the count waiting behind its active item",
  );
  entity.prodQueue = 1;
  entity.prodWaiting = true;
  renderer._drawBuilding(entity, colorByOwner, state);
  assert(
    queueLabel?.text === "+1" && queueLabel.visible,
    "an unpaid production item is shown as waiting in the queue",
  );
  entity.prodWaiting = false;
  renderer._drawBuilding(entity, colorByOwner, state);
  assert(
    queueLabel?.visible === false,
    "a single active production item is not shown as waiting in the queue",
  );
  assert(
    queueLabel.parent === renderer.layers.buildingOverlays,
    "queue labels stay above producer bodies when PNG art replaces an SVG fallback",
  );
  assert(
    renderer.world.children.indexOf(renderer.layers.buildingOverlays) >
      renderer.world.children.indexOf(renderer.layers.units),
    "production bars and queue labels render above 3D buildings",
  );

  const steelMine = {
    ...entity,
    id: 507,
    kind: KIND.STEEL_MINE,
    state: "idle",
    buildProgress: 1,
    prodProgress: 0,
    prodQueue: 0,
  };
  renderer._drawBuilding(steelMine, colorByOwner, state);
  assert(
    renderer._pools.buildingShadows.get(steelMine.id)?.visible === true,
    "extractor SVG fallback keeps its footprint shadow while the component atlas is unavailable",
  );
  for (const seen of Object.values(renderer._seen)) seen.clear();
  renderer._buildingPngRigAtlasTextures.set(
    KIND.STEEL_MINE,
    PIXI.Texture.from("steel-mine-building-atlas-test-texture"),
  );
  renderer._drawBuilding(steelMine, colorByOwner, state);
  renderer._sweep();
  assert(
    renderer._pools.buildingShadows.get(steelMine.id)?.visible === false,
    "loaded extractor component art suppresses the temporary fallback shadow",
  );
  const nexus = { ...steelMine, id: 508, kind: KIND.RESOURCE_DEPOT, factionId: "cultivators" };
  renderer._buildingPngRigAtlasTextures.set(nexusKey, PIXI.Texture.from("nexus-test-texture"));
  renderer._buildingPngRigAtlasTextures.set(KIND.RESOURCE_DEPOT, PIXI.Texture.from("depot-test-texture"));
  renderer._drawBuilding(nexus, colorByOwner, state);
  const nexusBody = renderer._liveRigPools.buildingRigs.get(nexus.id);
  assert(nexusBody.atlas === nexusAtlas, "Cultivator owner selects the Nexus atlas");
  assert(nexusBody.parts.size === 2, "Nexus has no industrial depot emblem");
  assert(nexusBody.parts.get("sprite.tint").display.tint === 0xc85050, "Nexus uses runtime player tint");
  assert(!renderer._pools.buildingShadows.get(nexus.id)?.visible, "Nexus omits rectangular footprint shadow");
  nexus.factionId = "kriegsia";
  renderer._drawBuilding(nexus, colorByOwner, state);
  const depotBody = renderer._liveRigPools.buildingRigs.get(nexus.id);
  assert(depotBody.atlas === depotAtlas && nexusBody._destroyed,
    "owner faction changes replace the Nexus with unchanged Kriegsia depot art");
  const models = [];
  renderer._experimentalGraphicsEnabled = true;
  renderer._kjExperiment = { renderBuilding: (_, e) => models.push(!!e.observationPost) };
  renderer._drawBuilding(nexus, colorByOwner, state);
  renderer._drawBuilding({ ...nexus, observationPost: true }, colorByOwner, state);
  renderer._drawBuilding({ ...nexus, buildProgress: 0.3 }, colorByOwner, state);
  nexus.factionId = "cultivators";
  renderer._drawBuilding(nexus, colorByOwner, state);
  renderer._drawBuilding({ ...nexus, buildProgress: 0.3 }, colorByOwner, state);
  strictAssert.deepEqual(models, [false, true, false], "only industrial depots route to the direct model");
  const modelKinds = [KIND.BARRACKS, KIND.TRAINING_CENTRE, KIND.FACTORY, KIND.STEELWORKS, KIND.ENGINEERING_COMPLEX];
  const directModels = [];
  renderer._kjExperiment.renderBuilding = (_, e, tint) => directModels.push([e.kind, tint, e.buildProgress]);
  for (const kind of modelKinds) {
    const building = { ...military, kind, owner: 2 };
    renderer._buildingPngRigAtlasTextures.set(kind, PIXI.Texture.from(kind));
    renderer._experimentalGraphicsEnabled = true;
    renderer._drawBuilding(building, colorByOwner, state);
    renderer._drawBuilding({ ...building, buildProgress: 0.5 }, colorByOwner, state);
    renderer._experimentalGraphicsEnabled = false;
    renderer._drawBuilding({ ...building, buildProgress: 0.5 }, colorByOwner, state);
    assert(renderer._liveRigPools.buildingRigs.get(building.id)?.container.alpha === 0.45,
      "construction without model graphics retains the translucent raster");
    renderer._drawBuilding(building, colorByOwner, state);
    renderer._buildingPngRigAtlasTextures.delete(kind);
  }
  strictAssert.deepEqual(directModels, modelKinds.flatMap(kind => [[kind, 0xc85050, military.buildProgress], [kind, 0xc85050, 0.5]]),
    "completed and unfinished military and industrial buildings with model graphics route to the direct renderer with owner tint");
  delete renderer._kjExperiment;
  renderer._buildingPngRigAtlasTextures.delete(nexusKey);
  renderer._drawBuilding(nexus, colorByOwner, state);
  assert(typeof renderer._liveRigPools.buildingRigs.get(nexus.id)?.matches === "function",
    "missing Nexus texture retains the existing SVG fallback");

} finally {
  renderer?.destroy();
  restorePixi();
}

const readinessRenderer = {
  _assetReadiness: new Map(),
  _missingTextureEntityIds: new Set(),
  _renderFrameCount: 0,
  _renderErrors: new Map(),
  groundDecalDiagnostics: () => ({ assetStatus: "idle" }),
};
Renderer.prototype._trackVisualAsset.call(
  readinessRenderer,
  "building-png:barracks",
  Promise.reject(new Error("building atlas unavailable")),
  { kind: KIND.BARRACKS, source: "buildingPngAtlas", required: false },
);
await Promise.resolve();
await Promise.resolve();
const startupReadiness = Renderer.prototype.startupAssetReadiness.call(readinessRenderer);
strictAssert.equal(startupReadiness.ready, true);
strictAssert.equal(startupReadiness.failedAssets.length, 0);
strictAssert.equal(startupReadiness.fallbackAssets.length, 1);
const captureReadiness = Renderer.prototype.captureReadiness.call(readinessRenderer, {
  subjectKinds: [KIND.BARRACKS],
});
strictAssert.equal(captureReadiness.ready, false);
strictAssert.equal(captureReadiness.failedAssets.length, 1);
Renderer.prototype._trackVisualAsset.call(
  readinessRenderer,
  "live-png:tank",
  Promise.reject(new Error("required unit atlas unavailable")),
  { kind: KIND.TANK, source: "livePngAtlas" },
);
await Promise.resolve();
await Promise.resolve();
const blockedStartup = Renderer.prototype.startupAssetReadiness.call(readinessRenderer);
strictAssert.equal(blockedStartup.ready, false);
strictAssert.equal(blockedStartup.failedAssets.length, 1);
strictAssert.equal(blockedStartup.fallbackAssets.length, 1);

// One scratch rig is shared by idle, waiting and researching buildings in the same frame.
const savedCanvas = globalThis.OffscreenCanvas;
try {
  const gradient = { addColorStop() {} };
  globalThis.OffscreenCanvas = class {
    getContext() {
      return { beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, fillText() {}, fillRect() {}, save() {}, restore() {}, transform() {},
        createLinearGradient: () => gradient, createRadialGradient: () => gradient };
    }
  };
  // A single scratch rig supplies every visible building of the same kind.
  // Include roof fittings and off-duty machinery, even when temporarily hidden.
  function triangles(model) {
    let total = 0;
    model.root.traverse(part => {
      if (!part.isMesh) return;
      const { index, attributes } = part.geometry;
      total += (index?.count ?? attributes.position.count) * (part.count ?? 1) / 3;
      if (part.material.map) strictAssert.equal(attributes.uv.count, attributes.position.count);
      if (part.material.vertexColors) strictAssert.equal(attributes.color.count, attributes.position.count);
    });
    return total;
  }
  for (const [build, limit] of [[barracks, 8500], [depot, 5600], [engineeringComplex, 7000], [steelworks, 5500]]) {
    const model = build(THREE);
    const count = triangles(model);
    strictAssert.ok(count > 0 && count <= limit, `${build.name} has ${count} triangles`);
  }
  for (const build of [trainingCentre, depot, factory, steelworks]) {
    const model = build(THREE);
    function snapshot(entity) {
      model.update(0.5, 0x207bc1, entity);
      model.root.updateMatrixWorld();
      const parts = [];
      model.root.traverseVisible(part => {
        if (part.isMesh) parts.push(part.matrixWorld.toArray());
      });
      return parts;
    }
    const rest = snapshot({});
    strictAssert.notDeepEqual(snapshot({ prodProgress: 0.5 }), rest, build.name);
    // The same scratch model can draw an idle neighbour immediately afterwards.
    strictAssert.deepEqual(snapshot({ prodProgress: 0.5, prodWaiting: true }), rest);
    strictAssert.deepEqual(snapshot({ prodProgress: 1 }), rest);
    strictAssert.deepEqual(snapshot({}), rest);
  }
  for (const build of [steelMine, pumpJack]) {
    const model = build(THREE);
    function sample(time, extractorActive, color = 0x207bc1) {
      model.update(time, color, { id: 7, extractorActive });
      model.root.updateMatrixWorld();
      const parts = [];
      model.root.traverseVisible(part => {
        if (!part.isMesh) return;
        const matrix = part.matrixWorld.toArray();
        strictAssert.ok(matrix.every(Number.isFinite));
        parts.push([part.material.color.getHex(), ...matrix]);
      });
      return parts;
    }
    const idle = sample(0, false);
    strictAssert.ok(idle.length <= (build === steelMine ? 6 : 11), "rigid extractor parts share draws");
    strictAssert.ok(triangles(model) < 1500, "extractor fittings stay within the simplified geometry budget");
    let sharedColors = false;
    model.root.traverse(part => {
      if (part.material?.vertexColors) {
        const rgb = part.geometry.attributes.color;
        if (new Set(Array.from({ length: rgb.count }, (_, i) => rgb.getX(i))).size > 1) sharedColors = true;
      }
    });
    strictAssert.ok(sharedColors, "the same fixed mesh retains multiple finishes");
    const running = sample(0.1, true);
    strictAssert.ok(running.some(([color]) => color === 0x207bc1));
    strictAssert.notDeepEqual(sample(0.4, true), running);
    strictAssert.notDeepEqual(sample(0.1, true, 0xffcc00), running);
    strictAssert.deepEqual(sample(1, false), idle);
    strictAssert.deepEqual(sample(0.1, true), running);
  }
  for (const [kind, build] of [
    [KIND.RESOURCE_DEPOT, (T, stage) => depot(T, false, stage)],
    [KIND.BARRACKS, barracks], [KIND.TRAINING_CENTRE, trainingCentre],
    [KIND.FACTORY, factory], [KIND.STEELWORKS, steelworks], [KIND.ENGINEERING_COMPLEX, engineeringComplex],
  ]) {
    const rig = build(THREE, (root, combine) => stageBuilding(THREE, root, kind, combine));
    function snapshot(progress) {
      rig.update(0, 0x207bc1, { buildProgress: progress });
      rig.assemble(progress);
      rig.root.updateMatrixWorld();
      const parts = [];
      rig.root.traverseVisible(part => {
        if (part.isMesh) parts.push([part.id, ...part.matrixWorld.toArray()]);
      });
      return parts;
    }
    const foundation = snapshot(0);
    const frame = snapshot(0.36);
    const walls = snapshot(0.58);
    const finished = snapshot(1);
    strictAssert.ok(foundation.length > 0 && frame.length > foundation.length, kind);
    strictAssert.notDeepEqual(walls, frame, kind);
    strictAssert.notDeepEqual(finished, walls, kind);
    strictAssert.deepEqual(snapshot(0.36), frame, kind + " resets between neighbours");
    strictAssert.deepEqual(snapshot(0), foundation, kind + " rewinds to foundation");
    strictAssert.equal(build(THREE).assemble, undefined, kind + " retains the finished rig");
  }
  const rig = engineeringComplex(THREE);
  function pose(time, entity) {
    rig.update(time, 0x207bc1, entity);
    rig.root.updateMatrixWorld();
    const beams = [], glass = [];
    rig.root.traverseVisible(part => {
      if (!part.isMesh || !part.material.transparent) return;
      if (part.material.blending === THREE.AdditiveBlending) beams.push(part.matrixWorld.toArray());
      else glass.push(part.material.color.getHex());
    });
    return { beams, glass };
  }
  const idle = pose(0, {});
  strictAssert.ok(idle.glass.length > 0);
  strictAssert.deepEqual(idle.beams, []);
  const active = pose(1, { prodProgress: 0.25 });
  strictAssert.ok(active.beams.length > 0);
  strictAssert.notDeepEqual(active.glass, idle.glass);
  strictAssert.notDeepEqual(pose(1.3, { prodProgress: 0.27 }).beams, active.beams);
  strictAssert.deepEqual(pose(1.3, { prodProgress: 0.27, prodWaiting: true }), idle);
  pose(2, { prodProgress: 0.9 });
  strictAssert.deepEqual(pose(2, {}), idle);
} finally {
  if (savedCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = savedCanvas;
}

console.log("building_png_renderer_contracts: ok");

function readPngDimensions(filePath) {
  const buffer = Buffer.alloc(24);
  const file = fs.openSync(filePath, "r");
  try {
    strictAssert.equal(fs.readSync(file, buffer, 0, buffer.length, 0), buffer.length);
  } finally {
    fs.closeSync(file);
  }
  strictAssert.equal(buffer.toString("hex", 0, 8), "89504e470d0a1a0a");
  strictAssert.equal(buffer.toString("ascii", 12, 16), "IHDR");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function alphaBounds(png, frame) {
  const bounds = { minX: frame.w, minY: frame.h, maxX: 0, maxY: 0, count: 0 };
  for (let y = 0; y < frame.h; y++) {
    for (let x = 0; x < frame.w; x++) {
      if (png.data[((frame.y + y) * png.width + frame.x + x) * 4 + 3] === 0) continue;
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxX = Math.max(bounds.maxX, x + 1);
      bounds.maxY = Math.max(bounds.maxY, y + 1);
      bounds.count++;
    }
  }
  strictAssert.ok(bounds.count > 0, "depot layer has visible pixels");
  return bounds;
}

// Only the cloth is recolorable; lower wood/steel and transparent openings must remain fixed.
const postAtlas = atlases.get(KIND.OBSERVATION_POST);
const postPixels = PNG.sync.read(fs.readFileSync(path.join(repoRoot, "client", postAtlas.image)));
let clothPixels = 0, fixedLowerPixels = 0;
for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
  const base = (y * 2048 + x) * 4, paint = base + 1024 * 4;
  if (postPixels.data[paint + 3]) {
    clothPixels++;
    strictAssert.ok(y < 200, "team paint must stay on the canvas above the deck");
    strictAssert.equal(postPixels.data[paint], postPixels.data[paint + 1]);
    strictAssert.equal(postPixels.data[paint], postPixels.data[paint + 2]);
    strictAssert.equal(postPixels.data[base + 3], 0, "cloth is carried by team layer only");
  } else if (y >= 200 && postPixels.data[base + 3]) fixedLowerPixels++;
}
strictAssert.ok(clothPixels > 10000 && fixedLowerPixels > 10000);
strictAssert.equal(postAtlas.sprites.find(s => s.id === "sprite.tint").tintSlot, "team");
strictAssert.deepEqual([postAtlas.sprites[0].frame.originX, postAtlas.sprites[0].frame.originY], [512, 470]);
