import { GridSnapshotCache } from "./grid_snapshot.js";
import { PRESENTATION_LAYER_IDS, createEmptyLayerRecords } from "./layers.js";
import {
  PRESENTATION_ENTITY_FIELDS,
  preparedPresentationEntityRecordWithFrozenDerived,
} from "./entity_snapshot.js";
import { createRendererProjectionRecord } from "./projection_record.js";
import { DEFAULT_MAP_SUN, DEFAULT_MOON_DIRECTION, DOODAD_TYPE_IDS, DAO_MASTER_BODY_SCALE } from "../config.js";

export const PRESENTATION_FRAME_VERSION = 2;
export const STATIC_MAP_PRESENTATION_VERSION = 5;
export const MAX_PRESENTED_DOODADS = 4096;

const STATIC_DOODAD_TYPES = new Set(DOODAD_TYPE_IDS);
const DOODAD_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const FEEDBACK_ARRAYS = Object.freeze([
  ["commandFeedback", "command"],
  ["escapeTrails", "escapeTrail"],
  ["smokeCanisters", "smokeCanister"],
  ["mortarLaunches", "mortarLaunch"],
  ["mortarShells", "mortarShell"],
  ["mortarTargets", "mortarTarget"],
  ["mortarImpacts", "mortarImpact"],
  ["artilleryTargets", "artilleryTarget"],
  ["artilleryLaunches", "artilleryLaunch"],
  ["artilleryImpacts", "artilleryImpact"],
  ["panzerfaustShots", "panzerfaustShot"],
  ["panzerfaustImpacts", "panzerfaustImpact"],
  ["muzzleFlashes", "muzzleFlash"],
  ["missToasts", "missToast"],
  ["enemyAntiTankGunThreats", "enemyAntiTankGunThreat"],
]);

const FEEDBACK_SINGLETONS = Object.freeze([
  ["placement", "placement"],
  ["formationMovePreview", "formationMovePreview"],
  ["labToolPreview", "labToolPreview"],
  ["labRuler", "labRuler"],
  ["attackTargetPreview", "attackTargetPreview"],
  ["antiTankGunSetupPreview", "supportWeaponSetupPreview"],
  ["pointTargetPreview", "pointTargetPreview"],
  ["abilityTargetPreview", "abilityTargetPreview"],
  ["resourceMiningPreview", "resourceMiningPreview"],
  ["shopDeliveryPreview", "shopDeliveryPreview"],
]);

export class PresentationFrameAssembler {
  constructor({ map = null, generation = 1, entityStats = null } = {}) {
    this._generation = normalizeGeneration(generation);
    this._entityStats = entityStats || Object.freeze({});
    this._frameId = 0;
    this._assemblyCount = 0;
    this._staticRevision = 0;
    this._mapSource = null;
    this._staticMap = null;
    this._terrainCache = new GridSnapshotCache();
    this._elevationCache = new GridSnapshotCache();
    this._visibleCache = new GridSnapshotCache();
    this._exploredCache = new GridSnapshotCache();
    if (map) this._replaceStaticMap(map);
  }

  get staticMap() {
    return this._staticMap;
  }

  reset({ map = null, generation = this._generation + 1 } = {}) {
    this._generation = normalizeGeneration(generation);
    this._frameId = 0;
    this._assemblyCount = 0;
    this._visibleCache.clear();
    this._exploredCache.clear();
    this._mapSource = null;
    this._staticMap = null;
    if (map) this._replaceStaticMap(map);
  }

  assemble({
    map,
    frameContext,
    projection,
    fog,
    feedback = null,
    weatherCursor = null,
    rememberedBuildings = [],
    trenches = [],
    groundDecals = [],
    groundDecalRevision = 0,
    selectionIds = null,
    players = [],
    playerId = null,
    spectator = false,
    visualSamples = [],
    screenOverlay = null,
    visualTimeMs = 0,
    mode = "live",
    sourceTick = 0,
  }) {
    if (map && map !== this._mapSource) {
      if (this._mapSource) this.reset({ map, generation: this._generation + 1 });
      else this._replaceStaticMap(map);
    }
    if (!this._staticMap) throw new Error("PresentationFrameAssembler requires a static map.");

    const diagnostics = {
      droppedRecords: 0,
      droppedByCategory: {},
      assembledByLayer: Object.fromEntries(PRESENTATION_LAYER_IDS.map((id) => [id, 0])),
    };
    const layers = createEmptyLayerRecords();
    const context = buildViewerContext({ players, playerId, spectator });
    const selected = selectionIds instanceof Set ? selectionIds : new Set(selectionIds || []);
    const entities = Array.isArray(frameContext?.interpolatedEntities)
      ? frameContext.interpolatedEntities
      : [];

    const preparedEntities = frameContext?.preparedEntities;
    const tileSizePx = this._staticMap.tileSizePx;
    const entityStats = this._entityStats;
    const visualBounds = this._visualBoundsCache(tileSizePx, entityStats);
    for (let entityIndex = 0; entityIndex < entities.length; entityIndex += 1) {
      const entity = entities[entityIndex];
      const prepared = preparedEntities?.[entityIndex];
      const aboveFogReveal = entity?.shotReveal || entity?.aboveFogReveal;
      const layerId = aboveFogReveal
        ? "aboveFogReveal"
        : entity?.visionOnly
          ? "belowFogIntel"
          : "fogGatedWorld";
      let record;
      try {
        record = entityRecord(
          entity,
          prepared,
          selected.has(entity?.id),
          context,
          tileSizePx,
          entityStats,
          aboveFogReveal
            ? "shotRevealEntity"
            : entity?.visionOnly
              ? "intelEntity"
              : "entity",
          visualBounds,
        );
      } catch {
        recordDropped(diagnostics, "entity");
        continue;
      }
      layers[layerId].push(record);
      diagnostics.assembledByLayer[layerId] += 1;
    }
    for (const entity of rememberedBuildings || []) {
      safePush(layers, "rememberedWorld", "rememberedBuilding", diagnostics, () =>
        entityRecord(
          entity,
          null,
          false,
          context,
          tileSizePx,
          entityStats,
          "rememberedBuilding",
          visualBounds,
        ));
    }
    pushTypedRecords(layers, "persistentGroundMark", "trench", trenches, diagnostics);
    pushTypedRecords(layers, "persistentGroundMark", "groundDecal", groundDecals, diagnostics);
    pushTypedRecords(layers, "persistentGroundMark", "visualSample", visualSamples, diagnostics);
    pushTypedRecords(layers, "fogGatedWorld", "smoke", feedback?.smokes, diagnostics);
    pushTypedRecords(layers, "fogGatedWorld", "abilityObject", feedback?.abilityObjects, diagnostics);

    for (const [field, type] of FEEDBACK_ARRAYS) {
      const value = typeof feedback?.[field] === "function"
        ? feedback[field]()
        : feedback?.[field];
      pushTypedRecords(layers, "tacticalFeedback", type, value, diagnostics);
    }
    for (const [field, type] of FEEDBACK_SINGLETONS) {
      if (feedback?.[field] != null) {
        safePush(layers, "tacticalFeedback", type, diagnostics, () =>
          field === "placement"
            ? placementRecord(feedback[field], this._entityStats, this._staticMap.tileSizePx)
            : detachedRecord({ type, ...feedback[field] }));
      }
    }
    if (feedback) {
      safePush(layers, "tacticalFeedback", "feedbackContext", diagnostics, () => detachedRecord({
        type: "feedbackContext",
        feedbackOwnerId: feedback.feedbackOwnerId,
        feedbackOwnerIds: feedback.feedbackOwnerIds,
        issueAsOwnerId: feedback.issueAsOwnerId,
        showUnitRangesEnabled: feedback.showUnitRangesEnabled,
        ...((this._staticMap.weather !== "clear" || this._staticMap.weatherCycle?.rainChancePercent) && Number.isFinite(weatherCursor?.x) && Number.isFinite(weatherCursor?.y)
          ? { weatherCursor: { x: weatherCursor.x, y: weatherCursor.y } } : {}),
        hoverUnitId: feedback.hoverUnitId ?? null,
        showHealthBarsAlwaysEnabled: feedback.showHealthBarsAlwaysEnabled,
        showAllUnitRangesEnabled: feedback.showAllUnitRangesEnabled,
        showSelectedFieldOfFireEnabled: feedback.showSelectedFieldOfFireEnabled,
        debugPathOverlaysEnabled: feedback.debugPathOverlaysEnabled,
        showAllDebugPathOverlays: feedback.showAllDebugPathOverlays,
      }));
    }
    if (screenOverlay?.marquee) {
      safePush(layers, "screenOverlay", "marquee", diagnostics, () =>
        detachedRecord({ type: "marquee", rect: screenOverlay.marquee }));
    }

    const width = this._staticMap.terrain.width;
    const height = this._staticMap.terrain.height;
    const visible = this._visibleCache.snapshot({
      revision: fog?.visibleRevision ?? 0,
      width,
      height,
      source: fog?.visibleGrid || new Uint8Array(width * height),
    });
    const explored = this._exploredCache.snapshot({
      revision: fog?.exploredRevision ?? 0,
      width,
      height,
      source: fog?.exploredGrid || new Uint8Array(width * height),
    });
    safePush(layers, "currentFog", "fogMask", diagnostics, () => detachedRecord({
      type: "fogMask",
      width,
      height,
      visibleRevision: visible.revision,
      exploredRevision: explored.revision,
    }));

    const frozenLayers = Object.freeze(Object.fromEntries(
      PRESENTATION_LAYER_IDS.map((id) => [id, Object.freeze(layers[id])]),
    ));
    this._frameId += 1;
    this._assemblyCount += 1;
    const diagnosticsContext = detachedRecord({
      mode: mode === "fixedCapture" ? "fixedCapture" : "live",
      sourceTick: finiteNonNegativeInteger(sourceTick),
      interpolationAlpha: normalizeAlpha(frameContext?.alpha),
      assemblyOrdinal: this._assemblyCount,
      droppedRecords: diagnostics.droppedRecords,
      droppedByCategory: diagnostics.droppedByCategory,
      assembledByLayer: diagnostics.assembledByLayer,
    });
    return Object.freeze({
      version: PRESENTATION_FRAME_VERSION,
      generation: this._generation,
      frameId: this._frameId,
      groundDecalRevision: finiteNonNegativeInteger(groundDecalRevision),
      visualTimeMs: finiteNonNegativeNumber(visualTimeMs),
      projection: createRendererProjectionRecord(projection),
      staticMapRevision: this._staticMap.revision,
      visible,
      explored,
      layers: frozenLayers,
      diagnosticsContext,
    });
  }

  _visualBoundsCache(tileSizePx, entityStats) {
    let cache = this._visualBounds;
    if (!cache || cache.tileSizePx !== tileSizePx || cache.entityStats !== entityStats) {
      cache = new VisualBoundsCache(tileSizePx, entityStats);
      this._visualBounds = cache;
    }
    return cache;
  }

  _replaceStaticMap(map) {
    const width = finiteNonNegativeInteger(map?.width);
    const height = finiteNonNegativeInteger(map?.height);
    const tileSizePx = finitePositiveNumber(map?.tileSize);
    this._staticRevision += 1;
    this._terrainCache.clear();
    this._elevationCache.clear();
    const terrain = this._terrainCache.snapshot({
      revision: this._staticRevision,
      width,
      height,
      source: map?.terrain || new Uint8Array(width * height),
    });
    const elevation = this._elevationCache.snapshot({
      revision: this._staticRevision,
      width,
      height,
      source: map?.elevation || new Uint8Array(width * height),
    });
    const resourceSites = [];
    for (const resource of map?.resources || []) {
      try {
        resourceSites.push(detachedRecord({
          id: resource?.id,
          kind: resource?.kind,
          x: resource?.x,
          y: resource?.y,
        }));
      } catch {
        // Malformed static resource records are omitted; dynamic assembly diagnostics remain bounded.
      }
    }
    const doodads = normalizeStaticDoodads(map?.doodads, {
      widthPx: width * tileSizePx,
      heightPx: height * tileSizePx,
    });
    const concealmentTiles = normalizeStaticTiles(map?.concealmentTiles, { width, height });
    this._mapSource = map;
    this._staticMap = Object.freeze({
      version: STATIC_MAP_PRESENTATION_VERSION,
      generation: this._generation,
      revision: this._staticRevision,
      widthPx: width * tileSizePx,
      heightPx: height * tileSizePx,
      tileSizePx,
      terrain,
      elevation,
      sun: normalizeMapSun(map?.sun),
      weatherCycle: map?.weatherCycle ? Object.freeze({ ...map.weatherCycle }) : undefined,
      weather: map?.weather ?? "clear",
      night: map?.night === true,
      moonDirection: Number.isInteger(map?.moonDirection) && map.moonDirection >= 0 && map.moonDirection <= 359
        ? map.moonDirection : DEFAULT_MOON_DIRECTION,
      resourceSites: Object.freeze(resourceSites),
      doodads,
      concealmentTiles,
    });
  }
}

function normalizeStaticTiles(records, { width, height }) {
  if (!Array.isArray(records)) return Object.freeze([]);
  const seen = new Set();
  const tiles = [];
  for (const record of records) {
    const x = Number(record?.x);
    const y = Number(record?.y);
    if (
      !Number.isInteger(x) || !Number.isInteger(y)
      || x < 0 || y < 0 || x >= width || y >= height
    ) continue;
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tiles.push(Object.freeze({ x, y }));
  }
  return Object.freeze(tiles);
}

function normalizeMapSun(value) {
  if (!value || typeof value !== "object") return DEFAULT_MAP_SUN;
  const azimuthDegrees = Number(value.azimuthDegrees);
  const elevationDegrees = Number(value.elevationDegrees);
  const warmth = Number(value.warmth);
  if (!Number.isInteger(azimuthDegrees) || azimuthDegrees < 0 || azimuthDegrees > 359) return DEFAULT_MAP_SUN;
  if (!Number.isInteger(elevationDegrees) || elevationDegrees < 1 || elevationDegrees > 89) return DEFAULT_MAP_SUN;
  if (!Number.isInteger(warmth) || warmth < 0 || warmth > 100) return DEFAULT_MAP_SUN;
  return Object.freeze({ azimuthDegrees, elevationDegrees, warmth });
}

function normalizeStaticDoodads(values, { widthPx, heightPx }) {
  if (!Array.isArray(values)) return Object.freeze([]);
  const records = [];
  const ids = new Set();
  for (const value of values) {
    if (records.length >= MAX_PRESENTED_DOODADS) break;
    const id = Number(value?.id);
    const typeId = typeof value?.typeId === "string" ? value.typeId : "";
    const x = Number(value?.x);
    const y = Number(value?.y);
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) continue;
    if (!STATIC_DOODAD_TYPES.has(typeId)) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= widthPx || y >= heightPx) continue;
    const record = { id, typeId, x, y };
    if (DOODAD_COLOR_RE.test(value?.color || "") && typeId.startsWith("wildflower.")) {
      record.color = value.color.toLowerCase();
    }
    ids.add(id);
    records.push(detachedRecord(record));
  }
  return Object.freeze(records);
}

function entityRecord(
  entity,
  prepared,
  selected,
  context,
  tileSizePx,
  entityStats,
  presentationKind,
  visualBoundsCache,
) {
  if (!entity || (typeof entity.id !== "number" && typeof entity.id !== "string")) {
    throw new TypeError("Presented entity requires a stable id.");
  }
  if (typeof entity.kind !== "string" || !entity.kind) {
    throw new TypeError("Presented entity requires a kind.");
  }
  const x = finiteNumber(entity.x);
  const y = finiteNumber(entity.y);
  const owner = Number.isFinite(Number(entity.owner)) ? Number(entity.owner) : 0;
  const baseStat = entityStats?.[entity.kind] || null;
  const visualBounds = visualBoundsCache.boundsFor(baseStat, !!(entity.daoMaster && baseStat));
  const derived = {
    type: presentationKind,
    x,
    y,
    owner,
    relationship: relationshipForOwner(owner, context),
    teamId: context.teams[owner] || 0,
    teamColor: context.colors[owner] || "#9aa0a8",
    factionId: context.factions[owner] || null,
    selected: !!selected,
    visualBounds,
  };
  if (prepared?.source === entity) return preparedPresentationEntityRecordWithFrozenDerived(prepared, derived);
  const record = { type: presentationKind };
  for (const field of PRESENTATION_ENTITY_FIELDS) {
    if (entity[field] !== undefined) record[field] = entity[field];
  }
  Object.assign(record, derived);
  return detachedRecord(record);
}

/**
 * Frozen visual bounds depend only on the entity stat record, the dao-master body scale, and the
 * tile size, so one immutable record per stat is shared by every entity and frame that uses it.
 */
class VisualBoundsCache {
  constructor(tileSizePx, entityStats) {
    this.tileSizePx = tileSizePx;
    this.entityStats = entityStats;
    this._byStat = new Map();
  }

  boundsFor(baseStat, daoMaster) {
    let slots = this._byStat.get(baseStat);
    if (!slots) {
      slots = [null, null];
      this._byStat.set(baseStat, slots);
    }
    const slot = daoMaster ? 1 : 0;
    let bounds = slots[slot];
    if (!bounds) {
      const stat = daoMaster ? { ...baseStat, size: baseStat.size * DAO_MASTER_BODY_SCALE } : baseStat;
      bounds = Object.freeze(entityVisualBounds(stat, this.tileSizePx));
      slots[slot] = bounds;
    }
    return bounds;
  }
}

function entityVisualBounds(stat, tileSizePx) {
  const building = Number.isFinite(stat?.footW) && Number.isFinite(stat?.footH);
  const widthPx = building
    ? Math.max(8, stat.footW * tileSizePx)
    : Math.max(8, Number.isFinite(stat?.size) ? stat.size * 2 : 16);
  const depthPx = building
    ? Math.max(8, stat.footH * tileSizePx)
    : widthPx;
  return {
    class: building ? "building" : "unit",
    widthPx,
    depthPx,
    heightPx: entitySemanticHeight(stat, tileSizePx),
  };
}

function placementRecord(placement, entityStats, tileSizePx) {
  const stat = entityStats?.[placement?.building] || null;
  const footW = Number.isFinite(stat?.footW) ? Math.max(1, stat.footW) : 1;
  const footH = Number.isFinite(stat?.footH) ? Math.max(1, stat.footH) : 1;
  return detachedRecord({
    type: "placement",
    ...placement,
    footprint: { footW, footH, tileSizePx },
  });
}

function entitySemanticHeight(stat, tileSizePx) {
  if (Number.isFinite(stat?.footW) && Number.isFinite(stat?.footH)) {
    return Math.max(8, Math.max(stat.footW, stat.footH) * tileSizePx * 0.5);
  }
  return Math.max(8, Number.isFinite(stat?.size) ? stat.size : 0);
}

function buildViewerContext({ players, playerId, spectator }) {
  const teams = {};
  const factions = {};
  const colors = { 0: "#9aa0a8" };
  for (const player of players || []) {
    const id = Number(player?.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    teams[id] = Number(player?.teamId) || 0;
    factions[id] = typeof player?.factionId === "string" ? player.factionId : null;
    colors[id] = /^#[0-9a-fA-F]{6}$/.test(player?.color || "") ? player.color : "#9aa0a8";
  }
  return {
    playerId: Number.isInteger(Number(playerId)) ? Number(playerId) : null,
    spectator: !!spectator,
    teams,
    factions,
    colors,
  };
}

function relationshipForOwner(owner, context) {
  if (owner === 0) return "neutral";
  if (context.spectator || context.playerId == null) return "observed";
  if (owner === context.playerId) return "own";
  const ownTeam = context.teams[context.playerId] || 0;
  const ownerTeam = context.teams[owner] || 0;
  return ownTeam !== 0 && ownTeam === ownerTeam ? "ally" : "enemy";
}

function pushTypedRecords(layers, layerId, type, records, diagnostics) {
  if (!Array.isArray(records)) return;
  for (const record of records) {
    safePush(layers, layerId, type, diagnostics, () => detachedRecord({ type, ...record }));
  }
}

function safePush(layers, layerId, category, diagnostics, build) {
  try {
    layers[layerId].push(build());
    diagnostics.assembledByLayer[layerId] += 1;
  } catch {
    recordDropped(diagnostics, category);
  }
}

function recordDropped(diagnostics, category) {
  diagnostics.droppedRecords += 1;
  diagnostics.droppedByCategory[category] = Math.min(
    9999,
    (diagnostics.droppedByCategory[category] || 0) + 1,
  );
}

export function detachedRecord(value) {
  return detach(value, new Set(), 0);
}

function detach(value, seen, depth) {
  if (value == null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return finiteNumber(value);
  if (typeof value !== "object") throw new TypeError("Presentation records may contain only plain data.");
  if (depth > 16 || seen.has(value)) throw new TypeError("Presentation record is too deep or cyclic.");
  if (ArrayBuffer.isView(value) || value instanceof Map || value instanceof Set) {
    throw new TypeError("Presentation records cannot expose mutable collection views.");
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("Presentation records must use plain objects.");
  }
  seen.add(value);
  let out;
  if (Array.isArray(value)) {
    out = value.map((entry) => detach(entry, seen, depth + 1));
  } else {
    out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) out[key] = detach(entry, seen, depth + 1);
    }
  }
  seen.delete(value);
  return Object.freeze(out);
}

function normalizeGeneration(value) {
  const generation = Number(value);
  if (!Number.isInteger(generation) || generation <= 0) throw new RangeError("Generation must be a positive integer.");
  return generation;
}

function normalizeAlpha(value) {
  const alpha = Number(value);
  if (!Number.isFinite(alpha)) return 1;
  return Math.max(0, Math.min(1, alpha));
}

function finiteNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new TypeError("Presentation number must be finite.");
  return number;
}

function finiteNonNegativeNumber(value) {
  const number = finiteNumber(value);
  if (number < 0) throw new RangeError("Presentation number must be non-negative.");
  return number;
}

function finitePositiveNumber(value) {
  const number = finiteNumber(value);
  if (number <= 0) throw new RangeError("Presentation number must be positive.");
  return number;
}

function finiteNonNegativeInteger(value) {
  const number = finiteNumber(value);
  if (!Number.isInteger(number) || number < 0) throw new RangeError("Presentation value must be a non-negative integer.");
  return number;
}
