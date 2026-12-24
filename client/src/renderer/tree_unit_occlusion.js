import { applyWorldYDepth } from "./world_y_depth.js";
import { observationPostOccluders, observationPostsOccludeUnit } from "./observation_post_occlusion.js";
import { isUnit } from "../protocol.js";
import { _tintFor } from "./entities.js";
import { liveRigKeyForEntity } from "./rigs/live_routing.js";
import { createUnitOutlineFilter, FOREST_UNIT_FILL_ALPHA } from "./unit_outline_filter.js";

const FOREST_OUTLINE_POOL_NAMES = Object.freeze([
  "forestUnitOutlineRigs",
  "forestUnitOutlineRigOverlays",
]);

/**
 * Duplicate the presented unit rig for concealment tiles or opaque foreground tower art.
 * Enemy admission remains server/fog-owned: this pass only sees the filtered entity list.
 */
export function _drawConcealmentTileUnitOutlines(entities, state, colorByOwner, options = {}) {
  // Outline rig instances are retained while their ordinary unit remains alive. Hide their
  // filtered parents up front, then reactivate only the units still occluded this frame.
  if (this._forestUnitOutlineGroups) {
    for (const entry of this._forestUnitOutlineGroups.values()) entry.group.visible = false;
  }
  if (!Array.isArray(entities)) return 0;
  let count = 0;
  const posts = observationPostOccluders(this, options.posts ?? entities);
  for (const entity of entities) {
    if (!isUnit(entity?.kind) || entity.visionOnly) continue;
    if (!unitOnConcealmentTile(this._map, entity)
      && !observationPostsOccludeUnit(this, entity, posts)) continue;
    const renderContext = options.renderContexts?.get?.(entity.id);
    if (!renderContext) continue;
    if (drawActualUnitOutline.call(this, entity, state, colorByOwner, {
      ...options,
      renderContext,
      layerName: "forestUnitOutlines",
      unitPool: "forestUnitOutlineRigs",
      overlayPool: "forestUnitOutlineRigOverlays",
      errorPrefix: "forestUnitOutline",
      teamFill: true,
    })) count += 1;
  }
  this._recordRenderDiagnostic?.("renderer.concealmentTileUnitOutlines", count);
  return count;
}

/** Draw authoritative concealment reveals from their real animated rig, filtered to its outer edge. */
export function _drawConcealmentUnitOutlines(entities, state, colorByOwner, options = {}) {
  if (!Array.isArray(entities)) return 0;
  let count = 0;
  for (const entity of entities) {
    if (!isUnit(entity?.kind) || !entity.visionOnly) continue;
    if (drawActualUnitOutline.call(this, entity, state, colorByOwner, {
      ...options,
      renderContext: null,
      layerName: "concealmentUnitOutlines",
      unitPool: "concealmentUnitOutlineRigs",
      overlayPool: "concealmentUnitOutlineRigOverlays",
      errorPrefix: "concealmentUnitOutline",
    })) count += 1;
  }
  this._recordRenderDiagnostic?.("renderer.concealmentUnitOutlines", count);
  return count;
}

// The rendered ground point selects the same tile as the simulation. Canopy pixels and
// the surrounding unit footprint can both extend outside that tile.
export function unitOnConcealmentTile(map, entity) {
  const { x, y } = entity || {};
  const size = map?.tileSize;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size) || size <= 0) return false;
  const tx = Math.floor(x / size);
  const ty = Math.floor(y / size);
  if (map._concealmentRows) return map._concealmentRows.get(ty)?.has(tx) ?? false;
  return map.concealmentTiles?.some(tile => tile.x === tx && tile.y === ty) ?? false;
}

function drawActualUnitOutline(entity, state, colorByOwner, options) {
  try {
    this._drawUnit(entity, colorByOwner, state, {
      omitShadow: true,
      omitEffects: true,
      unit: options.layerName,
      overlay: options.layerName,
      liveRigUnit: options.unitPool,
      liveRigOverlay: options.overlayPool,
      ...(options.renderContext ? { renderContext: { ...options.renderContext } } : {}),
      visualOverride: options.visualUnitOverrides?.get?.(entity.id) || null,
      visualFrameStrip: options.visualFrameStripOverrides?.get?.(entity.kind)
        || options.visualFrameStripOverrides?.get?.(liveRigKeyForEntity(entity)) || null,
    });
    if (options.teamFill) this._attachForestUnitOutline?.(entity, colorByOwner);
    return true;
  } catch (error) {
    this._recordRenderError?.(`${options.errorPrefix}:${entity.kind || "unknown"}`, error);
    return false;
  }
}

/** Group a unit's body and overlay before filtering so only the combined silhouette gets an edge. */
export function _attachForestUnitOutline(entity, colorByOwner) {
  if (entity?.id == null || !this.layers?.forestUnitOutlines) return null;
  const teamColor = _tintFor(entity.owner, colorByOwner);
  let entry = this._forestUnitOutlineGroups?.get?.(entity.id);
  if (!entry || entry.teamColor !== teamColor) {
    if (entry) this._destroyForestUnitOutlineGroup(entity.id);
    const group = new PIXI.Container();
    const filter = createUnitOutlineFilter(PIXI, {
      fillColor: teamColor,
      fillAlpha: FOREST_UNIT_FILL_ALPHA,
    });
    // A tilted camera can bring a silhouette outside the flat viewport
    // back on screen. Each group is already bounded to one unit.
    filter.clipToViewport = false;
    group.filters = [filter];
    this.layers.forestUnitOutlines.addChild(group);
    entry = { group, filter, teamColor };
    this._forestUnitOutlineGroups.set(entity.id, entry);
  }
  entry.group.visible = true;
  applyWorldYDepth(entry.group, entity);
  for (const poolName of FOREST_OUTLINE_POOL_NAMES) {
    const container = this._liveRigPools?.[poolName]?.get?.(entity.id)?.container;
    if (!container || container.parent === entry.group) continue;
    container.parent?.removeChild?.(container);
    entry.group.addChild(container);
  }
  return entry;
}

export function _destroyForestUnitOutlineGroup(id) {
  const entry = this._forestUnitOutlineGroups?.get?.(id);
  if (!entry) return false;
  entry.group.filters = null;
  entry.filter.destroy?.();
  entry.group.parent?.removeChild?.(entry.group);
  entry.group.destroy?.();
  this._forestUnitOutlineGroups.delete(id);
  return true;
}
