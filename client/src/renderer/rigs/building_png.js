import { modelPixels } from "../model_pixels.js";
import { MILITARY_BUILDING_PIXELS_PER_UNIT } from './building_visual_scale.js';
import { OBSERVATION_POST_VISUAL_TOP } from "./observation_post_shadow_geometry.js";
import { RESOURCE_DEPOT_VISUAL_SCALE } from "./resource_depot_visual_scale.js";
import { tankTrapVariant } from "./tank_trap_shadow_geometry.js";
import { CULTIVATORS_FACTION_ID, STATS } from "../../config.js";
import { KIND } from "../../protocol.js";
import { RIG_SCHEMA_VERSION, validateRigDefinition } from "./schema.js";

const IDENTITY_TRANSFORM = Object.freeze({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });
const ZERO_POINT = Object.freeze({ x: 0, y: 0 });
const INVISIBLE_PAINT = Object.freeze({
  fill: null,
  stroke: null,
  strokeWidth: null,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
});
const PLACEHOLDER_GEOMETRY = Object.freeze({ type: "rect", x: 0, y: 0, width: 1, height: 1 });
const RUNTIME_TILE_SIZE = 32;

function buildingSpec(kind, frameWidth, frameHeight, image, {
  silhouetteShadow = true,
  emblem = false,
  visualScale = 1,
  componentRig = null,
  omitFootprintShadow = false,
  factionId = null,
  pixelsPerUnit = null,
  visualTop = null,
} = {}) {
  return Object.freeze({
    kind,
    factionId,
    pixelsPerUnit,
    visualTop,
    frameWidth,
    frameHeight,
    image,
    silhouetteShadow,
    emblem,
    visualScale,
    componentRig,
    omitFootprintShadow,
  });
}

const STEEL_MINE_COMPONENT_RIG = Object.freeze({
  parts: Object.freeze([
    Object.freeze({
      id: "part.jackhammer",
      drawOrder: 11,
      column: 0,
      originX: 64,
      originY: 125,
      x: 0,
      y: 8,
      tintSlot: "team-light",
    }),
  ]),
  animations: Object.freeze([
    Object.freeze({ partId: "part.jackhammer", input: "extractorSteelToolOffsetX", property: "transform.x" }),
    Object.freeze({ partId: "part.jackhammer", input: "extractorSteelToolOffsetY", property: "transform.y" }),
  ]),
});

const PUMP_JACK_COMPONENT_RIG = Object.freeze({
  parts: Object.freeze([
    Object.freeze({ id: "part.frame", drawOrder: 10, column: 0, originX: 63, originY: 48, x: 0, y: -7 }),
    Object.freeze({ id: "part.beam", drawOrder: 11, column: 1, originX: 63, originY: 35, x: 0, y: -7 }),
  ]),
  animations: Object.freeze([
    Object.freeze({ partId: "part.beam", input: "extractorPumpRotation", property: "transform.rotation" }),
  ]),
});

// Supply Depots retain their legacy renderer.
const BUILDING_PNG_SPECS = Object.freeze([
  buildingSpec(KIND.OBSERVATION_POST, 1024, 1024,
    "/assets/rigs/observation-post/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1024 / 230,
      componentRig: { parts: [
        { id: "part.base", drawOrder: 10, column: 0, originX: 512, originY: 470 },
        { id: "part.tint", drawOrder: 11, column: 1, originX: 512, originY: 470, tintSlot: "team" },
      ], animations: [] } }),

  buildingSpec(KIND.SHOP, 384, 384,
    "/assets/rigs/cultivator-shop/shop-atlas.png?v=gourd-01",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.PORTAL, 384, 384,
    "/assets/rigs/proven-grounds/proven-atlas.png?v=training-gate-01",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.PROVEN_GROUNDS, 384, 384,
    "/assets/rigs/proven-grounds/proven-atlas.png?v=training-gate-01",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.TOURNAMENT_GROUNDS, 384, 384,
    "/assets/rigs/tournament-grounds/tournament-atlas.png?v=tournament-bowl-02",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.THREE_DAO_PAVILION, 384, 384,
    "/assets/rigs/three-dao-pavilion/pavilion-atlas.png?v=triad-01",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.TECHNIQUE_LIBRARY, 384, 384,
    "/assets/rigs/technique-library/library-atlas.png?v=library-02",
    { silhouetteShadow: false, omitFootprintShadow: true, visualScale: 1.1 }),
  buildingSpec(KIND.BARBED_WIRE, 256, 256,
    "/assets/rigs/barbed-wire-tangled/barbed-wire.png?v=tangled-01",
    {
      silhouetteShadow: false,
      omitFootprintShadow: true,
      componentRig: {
        parts: [{ id: "part.base", drawOrder: 10, column: 0, originX: 128, originY: 128 }],
        animations: [],
      },
    }),
  buildingSpec(KIND.TANK_TRAP, 256, 256,
    "/assets/rigs/tank-trap-grounded-v2/atlas.png?v=grounded-combined-02",
    {
      silhouetteShadow: false,
      omitFootprintShadow: true,
      visualScale: 16 / 9,
      componentRig: {
        parts: [{ id: "part.base", drawOrder: 10, column: 0, originX: 128, originY: 165.5 }],
        animations: [],
      },
    }),
  // The footprint already scales the artwork; preserve the original transparent-padding ratio.
  buildingSpec(KIND.RESOURCE_DEPOT, 640, 640,
    "/assets/rigs/resource-depot-warehouse-v1/lookout/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: 384 / (128 * RESOURCE_DEPOT_VISUAL_SCALE) }),
  // Alpha extents relative to the registered ground anchor, fitted uniformly to
  // the legacy footprint. Transparent atlas padding and soil are excluded.
  buildingSpec(KIND.BARRACKS, 512, 512,
    "/assets/rigs/military-buildings-v1/barracks/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: MILITARY_BUILDING_PIXELS_PER_UNIT.barracks, visualTop: -32 }),
  buildingSpec(KIND.TRAINING_CENTRE, 512, 512,
    "/assets/rigs/military-buildings-v1/training/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: MILITARY_BUILDING_PIXELS_PER_UNIT.training_centre, visualTop: -32 }),
  buildingSpec(KIND.ENGINEERING_COMPLEX, 1024, 1024,
    "/assets/rigs/industrial-buildings-v1/engineering-a1/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: MILITARY_BUILDING_PIXELS_PER_UNIT.engineering_complex, visualTop: -48 }),
  buildingSpec(KIND.FACTORY, 1024, 1024,
    "/assets/rigs/industrial-buildings-v1/vehicle-a1/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: MILITARY_BUILDING_PIXELS_PER_UNIT.factory, visualTop: -48 }),
  buildingSpec(KIND.STEELWORKS, 1024, 1024,
    "/assets/rigs/industrial-buildings-v1/gun-balanced-v1/atlas.png",
    { silhouetteShadow: false, omitFootprintShadow: true, pixelsPerUnit: MILITARY_BUILDING_PIXELS_PER_UNIT.steelworks, visualTop: -48 }),
  buildingSpec(KIND.STEEL_MINE, 128, 128,
    "/assets/rigs/steel-mine-jackhammer/jackhammer-1940s-white.png?v=steel-mine-jackhammer-01",
    {
      silhouetteShadow: false,
      visualScale: 1.35,
      componentRig: STEEL_MINE_COMPONENT_RIG,
      omitFootprintShadow: true,
    }),
  buildingSpec(KIND.PUMP_JACK, 128, 128,
    "/assets/rigs/extractor-animation-poc/pump-jack-atlas.png?v=extractor-animation-poc-01",
    { silhouetteShadow: false, componentRig: PUMP_JACK_COMPONENT_RIG, omitFootprintShadow: true }),
]);

const NEXUS_PNG_SPEC = buildingSpec(KIND.RESOURCE_DEPOT, 384, 384,
  "/assets/rigs/cultivator-nexus/nexus-atlas.png?v=lotus-01",
  {
    factionId: CULTIVATORS_FACTION_ID,
    silhouetteShadow: false,
    omitFootprintShadow: true,
    visualScale: 1.1,
  });

export function buildingPngRigKey(kind, factionId) {
  return kind === KIND.RESOURCE_DEPOT && factionId === CULTIVATORS_FACTION_ID
    ? `${kind}.${CULTIVATORS_FACTION_ID}`
    : kind;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function part(id, drawOrder, tintSlot, opacity = 1) {
  return {
    id,
    drawOrder,
    geometry: PLACEHOLDER_GEOMETRY,
    transform: IDENTITY_TRANSFORM,
    pivot: ZERO_POINT,
    tintSlot,
    paint: opacity === 1 ? INVISIBLE_PAINT : { ...INVISIBLE_PAINT, opacity },
  };
}

function componentPart(component) {
  return {
    ...part(component.id, component.drawOrder, component.tintSlot ?? "fixed"),
    transform: Object.freeze({
      x: component.x ?? 0,
      y: component.y ?? 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
    }),
  };
}

function buildingFootprint(kind) {
  const { footW, footH } = STATS[kind] || {};
  if (!Number.isInteger(footW) || footW <= 0 || !Number.isInteger(footH) || footH <= 0) {
    throw new TypeError(`Missing building footprint for PNG rig ${kind}`);
  }
  return { footW, footH };
}

function definition(spec) {
  const { kind, silhouetteShadow, emblem, componentRig } = spec;
  const visualTop = spec.visualTop;
  const { footW, footH } = buildingFootprint(kind);
  const width = footW * RUNTIME_TILE_SIZE;
  const height = footH * RUNTIME_TILE_SIZE;
  const parts = componentRig
    ? componentRig.parts.map(componentPart)
    : [part("part.base", 10, "fixed"), part("part.tint", 11, "team")];
  if (emblem) parts.push(part("part.emblem", 12, "team"));
  if (silhouetteShadow) parts.push(part("part.shadow", 0, "fixed", 0.3));
  const validation = validateRigDefinition({
    id: `${buildingPngRigKey(kind, spec.factionId)}.building-raster`,
    kind,
    schemaVersion: RIG_SCHEMA_VERSION,
    parts,
    anchors: {
      origin: { x: 0, y: 0 },
      selection: { x: 0, y: 0 },
      hp: { x: 0, y: kind === KIND.OBSERVATION_POST ? OBSERVATION_POST_VISUAL_TOP : (visualTop ?? -height / 2) },
    },
    bounds: {
      selection: { x: -width / 2, y: -height / 2, width, height },
      hp: { x: -width * 0.4, y: kind === KIND.OBSERVATION_POST ? OBSERVATION_POST_VISUAL_TOP - 8 : (visualTop ?? -height / 2) - 7, width: width * 0.8, height: 6 },
    },
    animations: componentRig?.animations ?? [],
    requiredRuntimeInputs: componentRig
      ? [...new Set(componentRig.animations.map((animation) => animation.input))]
      : [],
  });
  if (!validation.ok) {
    throw new TypeError(`Invalid building PNG definition ${kind}: ${JSON.stringify(validation.errors)}`);
  }
  return deepFreeze(validation.definition);
}

function atlas(spec) {
  const {
    kind,
    frameWidth,
    frameHeight,
    image,
    silhouetteShadow,
    emblem,
    visualScale,
    componentRig,
    omitFootprintShadow,
  } = spec;
  const { footW, footH } = buildingFootprint(kind);
  const industrialDepot = kind === KIND.RESOURCE_DEPOT && !spec.factionId;
  const worldWidth = footW * RUNTIME_TILE_SIZE;
  const worldHeight = footH * RUNTIME_TILE_SIZE;
  const frame = (x) => ({
    x,
    y: 0,
    w: frameWidth,
    h: frameHeight,
    originX: frameWidth / 2,
    originY: industrialDepot ? 448 : frameHeight / 2,
    // Keep authoritative footprint and selection geometry unchanged while
    // allowing atlas-specific transparent padding to be compensated visually.
    pixelsPerUnitX: spec.pixelsPerUnit ?? frameWidth / (worldWidth * visualScale),
    pixelsPerUnitY: spec.pixelsPerUnit ?? frameHeight / (worldHeight * visualScale),
  });
  if (componentRig) {
    const sprites = componentRig.parts.map((component) => ({
      id: `sprite.${component.id.slice("part.".length)}`,
      animationPart: component.id,
      sourceParts: [component.id],
      tintSlot: component.tintSlot ?? "fixed",
      drawOrder: component.drawOrder,
      frame: {
        ...frame(frameWidth * component.column),
        originX: component.originX,
        originY: component.originY,
      },
    }));
    return deepFreeze({
      enabled: true,
      unit: kind,
      image,
      omitFootprintShadow,
      viewBox: { x: -worldWidth / 2, y: -worldHeight / 2, width: worldWidth, height: worldHeight },
      grid: {
        columns: kind === KIND.TANK_TRAP ? 4 : sprites.length,
        rows: 1,
        width: frameWidth * (kind === KIND.TANK_TRAP ? 4 : sprites.length),
        height: frameHeight,
      },
      routes: { body: componentRig.parts.map((component) => component.id), shadow: [] },
      sprites,
    });
  }
  const sprites = [
    {
      id: "sprite.base",
      animationPart: "part.base",
      sourceParts: ["part.base"],
      tintSlot: "fixed",
      drawOrder: 10,
      frame: frame(0),
    },
    {
      id: "sprite.tint",
      animationPart: "part.tint",
      sourceParts: ["part.tint"],
      tintSlot: "team",
      drawOrder: 11,
      frame: frame(frameWidth),
    },
  ];
  const bodyParts = ["part.base", "part.tint"];
  const shadowParts = [];
  let nextColumn = 2;
  if (silhouetteShadow) {
    sprites.push({
      id: "sprite.shadow",
      animationPart: "part.shadow",
      sourceParts: ["part.shadow"],
      tintSlot: "fixed",
      drawOrder: 0,
      frame: frame(frameWidth * nextColumn),
    });
    shadowParts.push("part.shadow");
    nextColumn += 1;
  }
  if (emblem) {
    sprites.push({
      id: "sprite.emblem",
      animationPart: "part.emblem",
      sourceParts: ["part.emblem"],
      tintSlot: "team",
      drawOrder: 12,
      frame: frame(frameWidth * nextColumn),
    });
    bodyParts.push("part.emblem");
    nextColumn += 1;
  }
  const columns = nextColumn;
  return deepFreeze({
    enabled: true,
    unit: kind,
    image,
    omitFootprintShadow,
    viewBox: {
      x: -worldWidth / 2,
      y: -worldHeight / 2,
      width: worldWidth,
      height: worldHeight,
    },
    grid: {
      columns,
      rows: industrialDepot ? 2 : 1,
      width: frameWidth * columns,
      height: industrialDepot ? 2 * frameHeight : frameHeight,
    },
    routes: {
      body: bodyParts,
      shadow: shadowParts,
    },
    sprites,
  });
}

const BUILDING_PNG_DEFINITIONS = new Map();
// Keep the authored padding and foot anchor in world coordinates. Only
// the number of texture samples changes, including for each trap variant.
function fortificationAtlas(source) {
  const { grid, sprites } = source;
  const frame = sprites[0].frame;
  const w = modelPixels(frame.w / frame.pixelsPerUnitX);
  const h = modelPixels(frame.h / frame.pixelsPerUnitY);
  const sx = w / frame.w, sy = h / frame.h;
  return deepFreeze({
    ...source,
    sourceGrid: grid,
    grid: { ...grid, width: grid.columns * w, height: h },
    sprites: [{ ...sprites[0], frame: {
      ...frame, w, h,
      originX: frame.originX * sx, originY: frame.originY * sy,
      pixelsPerUnitX: frame.pixelsPerUnitX * sx,
      pixelsPerUnitY: frame.pixelsPerUnitY * sy,
    } }],
  });
}

const BUILDING_PNG_ATLASES = new Map();
for (const spec of [...BUILDING_PNG_SPECS, NEXUS_PNG_SPEC]) {
  const key = buildingPngRigKey(spec.kind, spec.factionId);
  BUILDING_PNG_DEFINITIONS.set(key, definition(spec));
  const source = atlas(spec);
  BUILDING_PNG_ATLASES.set(key, key === KIND.TANK_TRAP || key === KIND.BARBED_WIRE
    ? fortificationAtlas(source) : source);
}

export function createBuildingPngRigDefinitions() {
  return new Map(BUILDING_PNG_DEFINITIONS);
}

export function createBuildingPngRigAtlases() {
  return new Map(BUILDING_PNG_ATLASES);
}

export function buildingPngRigDefinitionFor(definitions, kind) {
  return definitions?.get?.(kind) ?? null;
}

export function buildingPngRigAtlasFor(atlases, kind) {
  return atlases?.get?.(kind) ?? null;
}

// The approved atlas contains four stable views; changing a view never changes collision geometry.
const TANK_TRAP_VARIANT_ATLASES = new WeakMap();
export function tankTrapAtlasVariant(atlas, id) {
  const variant = tankTrapVariant(id);
  let variants = TANK_TRAP_VARIANT_ATLASES.get(atlas);
  if (!variants) { variants = []; TANK_TRAP_VARIANT_ATLASES.set(atlas, variants); }
  if (!variants[variant]) variants[variant] = deepFreeze({...atlas,
    sprites: atlas.sprites.map(sprite => ({...sprite, frame: {...sprite.frame, x: variant * sprite.frame.w}})),
  });
  return variants[variant];
}

export function experimentalTankTrapReady(renderer) {
  return renderer?._experimentalGraphicsEnabled === true
    && !!renderer?._buildingPngRigAtlasTextures?.get?.(KIND.TANK_TRAP);
}

const DEPOT_LOOKOUT_ATLASES = new WeakMap();

export function resourceDepotLookoutAtlas(atlas) {
  if (!DEPOT_LOOKOUT_ATLASES.has(atlas)) {
    DEPOT_LOOKOUT_ATLASES.set(atlas, deepFreeze({
      ...atlas,
      sprites: atlas.sprites.map(sprite => ({
        ...sprite,
        frame: { ...sprite.frame, y: sprite.frame.h },
      })),
    }));
  }
  return DEPOT_LOOKOUT_ATLASES.get(atlas);
}
