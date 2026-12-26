// Client-owned presentation constants: rendering palette, local fog opacity,
// camera defaults, and command-card layout.

import { KIND, TERRAIN } from "../protocol.js";
import { entityBodyRadius } from "./rules_mirror.js";

// Visual contact bounds for ground vehicles, independent of collision clearance.
export const VEHICLE_HULLS = Object.freeze({
  [KIND.TANK]: { length: 65, width: 38 },
  [KIND.SCOUT_CAR]: { length: 44, width: 23 },
  [KIND.COMMAND_CAR]: { length: 39, width: 20 },
  [KIND.ROCKET_LAUNCHER]: { length: 55, width: 26.4 },
  [KIND.ANTI_TANK_GUN]: { length: 42, width: 24 },
  [KIND.ARTILLERY]: { length: 38, width: 22 },
  [KIND.MORTAR_TEAM]: { length: 50.4, width: 28.8, deployedYaw: Math.PI / 4 - Math.PI * .22 },
});

// Approved readability enlargement; physical radii are mirrored separately in STATS.
export const DIRECTIONAL_INFANTRY_SIZE_MULTIPLIER = 1.1;

const KRIEGSIA_INFANTRY_KINDS = new Set([
  KIND.BINOCULARS, KIND.RIFLEMAN, KIND.PANZERFAUST, KIND.MACHINE_GUNNER,
]);

export function kriegsiaInfantryScale(kind) {
  return KRIEGSIA_INFANTRY_KINDS.has(kind) ? 1.2 : 1;
}

// Multipliers relative to the base infantry art. Extra sink is measured in
// upright world pixels before the common occupied rig scale.
const RIFLEMAN_SPRITE_TUNING = Object.freeze({ size: 1.15, sink: 7 });
const ENTRENCHED_MG_SPRITE_TUNING = Object.freeze({ size: 1.34, sink: 15 });
const DEFAULT_INFANTRY_TUNING = Object.freeze({ size: 1, sink: 0 });

export function infantrySpriteTuning(kind, occupiedTrench = false) {
  if (kind === KIND.RIFLEMAN) return RIFLEMAN_SPRITE_TUNING;
  if (kind === KIND.MACHINE_GUNNER && occupiedTrench) return ENTRENCHED_MG_SPRITE_TUNING;
  return DEFAULT_INFANTRY_TUNING;
}

// Compass indices start at S and advance clockwise by 22.5 degrees.
// Sizes are percentage-point changes to the unit's authored size multiplier.
// Offsets are upright world pixels after the occupied rig scale.
const TRENCH_POSE_TUNING = {
  [KIND.MACHINE_GUNNER]: {
    0: { sizePoints: -5 }, // S
    1: { sizePoints: -5 }, // SSW
    6: { sizePoints: 10, x: 2 }, // NW
    10: { sizePoints: -5, x: -8 }, // NE
    11: { lowerShadow: true }, // ENE
    14: { y: -6, lowerShadow: true }, // SE
    15: { sizePoints: -5, lowerShadow: true }, // SSE
  },
  [KIND.PANZERFAUST]: {
    0: { sizePoints: -5 }, // S
    1: { x: 2, y: 1.5 }, // SSW
    10: { x: -4.5, y: 2.5 }, // NE
    11: { x: -6, y: 2.5 }, // ENE
    14: { sizePoints: 5, y: -4, lowerShadow: true }, // SE
    15: { x: 9.5, y: 2 }, // SSE, center the left-biased pose
  },
  [KIND.RIFLEMAN]: {
    6: { sizePoints: 5 }, // NW
    10: { sizePoints: 5 }, // NE
    11: { sizePoints: 5 }, // ENE
    14: { sizePoints: 5, y: -5, lowerShadow: true }, // SE
  },
};

export function infantryTrenchHeading(entity) {
  const facing = Number.isFinite(entity.weaponFacing) ? entity.weaponFacing
    : Number.isFinite(entity.facing) ? entity.facing : 0;
  return (Math.round((facing - Math.PI / 2) / (Math.PI / 8)) % 16 + 16) % 16;
}

export function infantryTrenchPoseTuning(kind, heading) {
  return TRENCH_POSE_TUNING[kind]?.[heading];
}

export function infantryTrenchScaleRatio(kind, tuning) {
  if (!tuning?.sizePoints) return 1;
  return 1 + tuning.sizePoints / (100 * infantrySpriteTuning(kind, true).size);
}

export function unitSelectionPadding(entity) {
  return KRIEGSIA_INFANTRY_KINDS.has(entity?.kind)
    ? 6 * DIRECTIONAL_INFANTRY_SIZE_MULTIPLIER * kriegsiaInfantryScale(entity.kind)
    : 6;
}

export const INFANTRY_SELECTION_OVAL_FLATTENING = 0.68;
// Presentation anchor only: collision, command positions and the oval stay put.
export function directionalInfantryGroundOffset(entity, occupiedTrench = false, context = {}) {
  if (occupiedTrench || Number(entity?.occupiedTrenchId) > 0
      || ![KIND.BINOCULARS, KIND.RIFLEMAN, KIND.PANZERFAUST, KIND.MACHINE_GUNNER, KIND.WARRIOR].includes(entity?.kind)) return 0;
  if (entity?.kind === KIND.MACHINE_GUNNER && (entity.setupState === "deployed"
      || (["setting_up", "tearing_down"].includes(entity.setupState)
        && Number(context.setupVisual?.frameProgress ?? context.setupVisual?.prongFactor) >= 0.5))) return 0;
  const radius = (entityBodyRadius(entity) || 9) + unitSelectionPadding(entity);
  // Sword Disciples retain their existing oval centre below the entity anchor.
  const centreOffset = entity?.kind === KIND.WARRIOR ? radius * .36 : 0;
  return centreOffset + radius * INFANTRY_SELECTION_OVAL_FLATTENING;
}

export const MORTAR_IMPACT_DURATION_MS = 500;
export const ESCAPE_TRAIL_DURATION_MS = 1000;

export const COLORS = Object.freeze({
  bgVoid: 0x11110f, // outside the map
  grass: 0x59633f, // base terrain
  grassAlt: 0x66704a, // dither alternate
  field: 0x746947,
  mud: 0x4b3e32,
  rock: 0x6a6659,
  cliffTop: 0x31271c,
  water: 0x2f5560,
  road: 0x30312f,
  roadAlt: 0x393a36,
  roadShoulder: 0x5a4934,
  roadShoulderDark: 0x40352a,
  roadLine: 0xd0aa32,
  minimapRoadLine: 0xf1cb43,
  minimapSand: 0xc3a76c, // dry sand shader's neutral ground color
  minimapSandAlt: 0xc9ad72,
  minimapForestCanopy: 0x263e22,
  minimapForestTrunk: 0x5a4330,
  minimapForestOutline: 0x172819,
  minimapForestHighlight: 0x3d5232,
  grid: 0x000000,
  steel: 0x9a9a9a,
  oil: 0x111111,
  shadow: 0x000000,
  hpBack: 0x101010,
  hpGood: 0x7ca45a,
  hpMid: 0xc7a24a,
  hpLow: 0xb64a3f,
  selectOwn: 0xc7d07a,
  selectAlly: 0x7ab8d0,
  selectEnemy: 0xd47a5f,
  selectNeutral: 0xc9b56a,
  dragBox: 0xc7d07a,
  placeOk: 0xc7d07a,
  placeBad: 0xd47a5f,
  trenchShadow: 0x20140d,
  trenchDirt: 0x5a3822,
  trenchDirtLight: 0x6f5136,
  trenchRim: 0x3f2919,
  fogUnexplored: 0x11110f,
  fogExplored: 0x000000, // drawn at fogExploredAlpha
});

export const TERRAIN_VARIANT_PALETTES = Object.freeze({
  [TERRAIN.GRAVEL_A]: Object.freeze({ base: 0x66685f, alt: 0x74766c, details: [0x939185, 0x494c48], pattern: "gravel" }),
  [TERRAIN.GRAVEL_B]: Object.freeze({ base: 0x7b705d, alt: 0x8c806a, details: [0xaaa087, 0x5a5246], pattern: "gravel" }),
  [TERRAIN.GRAVEL_C]: Object.freeze({ base: 0x8a8777, alt: 0x9b9787, details: [0xb9b4a0, 0x666357], pattern: "gravel" }),
  [TERRAIN.DIRT_A]: Object.freeze({ base: 0x70543b, alt: 0x806148, details: [0x9a7755, 0x4f3c2c], pattern: "dirt" }),
  [TERRAIN.DIRT_B]: Object.freeze({ base: 0x78503d, alt: 0x8b5e47, details: [0xa97958, 0x55372d], pattern: "dirt" }),
  [TERRAIN.DIRT_C]: Object.freeze({ base: 0x806d4a, alt: 0x927c55, details: [0xad9465, 0x5e5038], pattern: "dirt" }),
  [TERRAIN.MUD_A]: Object.freeze({ base: 0x49382c, alt: 0x594536, details: [0x2d241e, 0x6b5542], pattern: "mud", activity: 0.26 }),
  [TERRAIN.MUD_B]: Object.freeze({ base: 0x454235, alt: 0x534f3e, details: [0x292922, 0x77725b], pattern: "mud", activity: 0.33 }),
  [TERRAIN.MUD_C]: Object.freeze({ base: 0x503a32, alt: 0x5f463d, details: [0x302621, 0x73574a], pattern: "mud", activity: 0.4 }),
  [TERRAIN.FROSTED_GROUND]: Object.freeze({ base: 0x646b5e, alt: 0x70766a, details: [0x92978d, 0x4f5749], pattern: "frost" }),
});

// Main-map fog stays lighter than the compact minimap wash so roads, base clearings,
// and terrain remain legible while the viewport still distinguishes explored and unseen ground.
export const MAIN_MAP_FOG_EXPLORED_ALPHA = 0.30;
export const MAIN_MAP_FOG_UNEXPLORED_ALPHA = 0.60;

// Minimap tuning remains darker so the compact map preserves its at-a-glance fog boundary.
export const MINIMAP_FOG_EXPLORED_ALPHA = 0.48;
export const MINIMAP_FOG_UNEXPLORED_ALPHA = 0.8;

export const CAMERA = Object.freeze({
  mapTilt: 35, // Degrees from vertical: 55 degrees above the ground.
  minZoom: 0.4,
  maxZoom: 2.0,
  labMaxZoom: 8.0,
  maxVisibleTilesPerAxis: 100,
  panSpeed: 900, // world px / sec at zoom 1
  edgeScrollPx: 14, // screen-edge band that triggers panning
});

export const WORKER_BUILD_CARD_SLOTS = Object.freeze([
  KIND.RESOURCE_DEPOT,
  KIND.PUMP_JACK,
  KIND.BARRACKS,
  KIND.TRAINING_CENTRE,
  null,
  null,
  KIND.BARBED_WIRE,
  KIND.TANK_TRAP,
]);

// 14:00 local solar time, 23 Aug 1942, steppe west of Stalingrad.
export const DEFAULT_MAP_SUN = Object.freeze({
  azimuthDegrees: 224,
  elevationDegrees: 45,
  warmth: 23,
});

// Compass degrees clockwise from map north. Keep in sync with rts_contract.
export const DEFAULT_MOON_DIRECTION = 315;

export function validateMapNight({ night, moonDirection, weather, weatherCycle }) {
  if (weatherCycle !== undefined) {
    const { daySeconds, nightSeconds, rainChancePercent, rainSeed = 0 } = weatherCycle ?? {};
    const valid = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
    if (!valid(daySeconds, 65535) || !valid(nightSeconds, 65535)
        || !valid(rainChancePercent, 100) || !valid(rainSeed, 0xffffffff)) {
      throw new RangeError("Invalid weatherCycle durations, rain chance or seed");
    }
  }
  if (weather !== undefined && !["clear", "rain", "storm"].includes(weather)) {
    throw new RangeError("weather must be clear, rain or storm");
  }
  if (night !== undefined && typeof night !== "boolean") throw new TypeError("night must be boolean");
  if (moonDirection !== undefined &&
      (!Number.isInteger(moonDirection) || moonDirection < 0 || moonDirection > 359)) {
    throw new RangeError("moonDirection must be an integer between 0 and 359");
  }
}

// Approved shallow depth, in unscaled upright body pixels.
export const INFANTRY_TRENCH = Object.freeze({ sinkPx: 15, clipY: 4, scale: 0.85 });
