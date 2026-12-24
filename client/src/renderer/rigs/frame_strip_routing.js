import { loadTeamPaintTexture } from "./team_paint.js";
import { KIND } from "../../protocol.js";
import { loadColorAdjustedTexture } from "./color_adjusted_texture.js";
import { loadWorkerSafeTexture } from "../raster_primitives.js";
import { frameStripRuntimeColorAdjustment } from "./frame_strip_color_profile.js";
import { liveRigKeyForEntity, LOADED_RIFLEMAN_RIG_KEY } from "./live_routing.js";
import { MACHINE_GUNNER_PNG_FRAME_STRIP } from "./machine_gunner_png_strip.js";
import { RIFLEMAN_PANZERFAUST_PNG_FRAME_STRIP } from "./rifleman_panzerfaust_png_strip.js";
import { RIFLEMAN_PNG_FRAME_STRIP } from "./rifleman_png_strip.js";
import { SCOUT_PLANE_PNG_FRAME_STRIP } from "./scout_plane_png_strip.js";
import { WARRIOR_PNG_FRAME_STRIP } from "./warrior_png_strip.js";
import { STRIP as WAR_STATIONARY_PAGE } from "./war_adept_relaxed_idle_metadata.js";
import { PAGES as WAR_STANDARD_RUN_PAGES } from "./war_adept_standard_run_metadata.js";
import { PAGES as WAR_INTERMEDIATE_RUN_PAGES } from "./war_adept_intermediate_run_metadata.js";
import { STRIP as WAR_RUN_PAGE } from "./war_adept_black_steel_run_metadata.js";
import { STRIP as WAR_DARK_READY_PAGE } from "./war_adept_dark_ready_metadata.js";
import { PAGES as WAR_REMAINING_THRUST_PAGES } from "./war_adept_remaining_thrust_metadata.js";
import { STRIP as WAR_THRUST_PAGE } from "./war_adept_black_steel_thrust_metadata.js";

import {
  WIND_FRAME_STRIP_KEY, MAGIC_FRAME_STRIP_KEY, WAR_FRAME_STRIP_KEY,
  WIND_PNG_FRAME_STRIP, MAGIC_PNG_FRAME_STRIP, WAR_PNG_FRAME_STRIP,
  WIND_MASTER_FRAME_STRIP_KEY, MAGIC_MASTER_FRAME_STRIP_KEY, WAR_MASTER_FRAME_STRIP_KEY,
  WIND_MASTER_PNG_FRAME_STRIP, MAGIC_MASTER_PNG_FRAME_STRIP, WAR_MASTER_PNG_FRAME_STRIP,
} from "./disciple_png_strips.js";

import { STRIPS as BOW_PAGES } from "./bow_full16_candidate_metadata.js";
import { selectFrameStripPage } from "./frame_strip_page_selection.js";

export const BOW_APPROVED_FRAME_STRIP = Object.freeze({ ...BOW_PAGES[0], directionalStrips: BOW_PAGES });

const WAR_STATIONARY_FRAME_STRIP = Object.freeze({
  ...WAR_STATIONARY_PAGE,
  directionalStrips: Object.freeze([WAR_STATIONARY_PAGE, WAR_PNG_FRAME_STRIP, WAR_RUN_PAGE, WAR_THRUST_PAGE,
    ...WAR_INTERMEDIATE_RUN_PAGES, ...WAR_STANDARD_RUN_PAGES, WAR_DARK_READY_PAGE, ...WAR_REMAINING_THRUST_PAGES]),
});

// These are the only unit textures needed by the match renderer. The full
// catalog below also serves icons and explicit visual review profiles.
const MASTER_FRAME_STRIPS = Object.freeze([
  [WIND_MASTER_FRAME_STRIP_KEY, WIND_MASTER_PNG_FRAME_STRIP],
  [MAGIC_MASTER_FRAME_STRIP_KEY, MAGIC_MASTER_PNG_FRAME_STRIP],
  [WAR_MASTER_FRAME_STRIP_KEY, WAR_MASTER_PNG_FRAME_STRIP],
]);

export function createMasterFrameStrips() {
  return new Map(MASTER_FRAME_STRIPS);
}

const LIVE_FRAME_STRIPS = Object.freeze([
  [KIND.MACHINE_GUNNER, MACHINE_GUNNER_PNG_FRAME_STRIP],
  [LOADED_RIFLEMAN_RIG_KEY, RIFLEMAN_PANZERFAUST_PNG_FRAME_STRIP],
  [KIND.RIFLEMAN, RIFLEMAN_PNG_FRAME_STRIP],
  [KIND.SCOUT_PLANE, SCOUT_PLANE_PNG_FRAME_STRIP],
  [KIND.WARRIOR, WARRIOR_PNG_FRAME_STRIP],
  [KIND.BOW_NOVICE, BOW_APPROVED_FRAME_STRIP],
  [WIND_FRAME_STRIP_KEY, WIND_PNG_FRAME_STRIP],
  [MAGIC_FRAME_STRIP_KEY, MAGIC_PNG_FRAME_STRIP],
  [WAR_FRAME_STRIP_KEY, WAR_STATIONARY_FRAME_STRIP],
  ...MASTER_FRAME_STRIPS,
]);

export function createLiveFrameStrips() {
  const strips = new Map();
  for (const [kind, strip] of LIVE_FRAME_STRIPS) {
    if (strip?.enabled) strips.set(kind, strip);
  }
  return strips;
}

// Each authoritative kind routes to its own production strip.
export function liveFrameStripKeyForEntity(entity) {
  if (entity?.daoMaster) {
    if (entity.kind === KIND.WIND_ADEPT) return WIND_MASTER_FRAME_STRIP_KEY;
    if (entity.kind === KIND.WAR_ADEPT) return WAR_MASTER_FRAME_STRIP_KEY;
    if (entity.kind === KIND.MAGIC_ADEPT) return MAGIC_MASTER_FRAME_STRIP_KEY;
  }
  return liveRigKeyForEntity(entity);
}

export function liveFrameStripFor(strips, kind) {
  return strips?.get?.(kind) ?? null;
}

export function loadFrameStripTexture(pixi, strip) {
  if (!pixi || !strip?.image) return Promise.resolve(null);
  const adjustment = frameStripRuntimeColorAdjustment(strip);
  if (strip.teamPaint) return loadTeamPaintTexture(pixi, strip, adjustment);
  const frameWidth = positiveDimension(strip.frameWidth, 1);
  const frameHeight = positiveDimension(strip.frameHeight, 1);
  const frameCount = Math.max(1, Math.trunc(positiveDimension(strip.frameCount, 1)));
  const columns = Math.max(1, Math.trunc(positiveDimension(strip.frameColumns, frameCount)));
  return loadColorAdjustedTexture(pixi, {
    image: strip.image,
    adjustment,
    widthFallbacks: [frameWidth * columns],
    heightFallbacks: [frameHeight * Math.ceil(frameCount / columns)],
    rawLoad: () => loadRawFrameStripTexture(pixi, strip),
    errorLabel: "frame strip image",
  });
}

function loadRawFrameStripTexture(pixi, strip) {
  return loadWorkerSafeTexture(pixi, strip.image);
}

function positiveDimension(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// All production pages use the same tracked readiness barrier as single-strip units.
export function liveFrameStripTextureKey(kind, strip, index = 0) {
  return index === 0 ? kind : `${kind}:${strip.imageVersion || strip.image}`;
}

export function liveFrameStripEntryFor(renderer, key) {
  const strip = liveFrameStripFor(renderer._liveFrameStripsByKind, key);
  if (!strip) return null;
  const pages = (strip.directionalStrips || [strip]).map((page, index) => ({
    strip: page, texture: renderer._liveFrameStripTextures?.get(liveFrameStripTextureKey(key, page, index)),
  }));
  return pages.length === 1 ? pages[0] : { ...pages[0], directionalPages: pages };
}

export function selectLiveFrameStrip(renderer, entity, context) {
  return selectFrameStripPage(liveFrameStripEntryFor(renderer, liveFrameStripKeyForEntity(entity)), entity, context);
}
