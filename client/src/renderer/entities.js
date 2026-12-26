import { cultivatorBuilding } from "./cultivator_buildings.js";
import { isModeledProductionBuilding } from "./buildings.js";
import { OBSERVATION_POST_VISUAL_TOP } from "./rigs/observation_post_shadow_geometry.js";
import { projectRendererWorldPoint, uprightWorldPoint } from "./upright_unit_sprite.js";
import { drawCarriedItemRosette } from "./carried_items.js";
import { rigContainerScale } from "./rigs/animation.js";
import { frameStripFrameIndex, frameStripSpriteOffset, frameStripWorldScale } from './rigs/frame_strip_runtime.js';
import { infantryGroundAnchor, infantryTrenchFrameTuning, isDirectionalInfantryStrip } from './rigs/infantry_ground_alignment.js';
import { createDaoCorona } from "./dao_corona.js";
import { MORTAR_VISUAL_SCALE } from "./mortar_geometry.js";
import { modelScale } from "./lab_model_render.js";
import { gfxNoFill, gfxEllipse, gfxPoly, gfxRect, gfxReset, gfxFill, gfxStroke, gfxStrokePaths } from "./native_graphics.js";
import {
  carriedItemMask,
  COLORS,
  INFANTRY_TRENCH,
  STATS,
  entityBodyRadius,
  unitSelectionPadding,
  INFANTRY_SELECTION_OVAL_FLATTENING,
  DISCIPLE_INSIGHT_REQUIRED,
  DISCIPLE_EVOLVED_INSIGHT_CAP,
  PLAYER_PALETTE,
  RESOURCE_AMOUNTS,
  ANTI_TANK_GUN_DEPLOYED_RANGE_TILES,
  ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
  isProducerBuilding,
} from "../config.js";
import { isDiscipleKind, KIND, SETUP, STATE, isBuilding, isResource, isUnit } from "../protocol.js";
import { buildingProgressStatus } from "./entity_state.js";
import {
  DEPLOYED_WEAPON_ANIM_MS,
  SWEEP_EVICT_FRAMES,
  WEAPON_RECOIL_PX,
  ZERO_OFFSET,
} from "./palette.js";
import {
  angleDelta,
  clamp01,
  dashedLine,
  ellipseDashes,
  drawAntiTankGun,
  drawFacingWedge,
  drawInfantryBase,
  drawInfantryMachineGun,
  drawInfantryRifle,
  drawRotatedRect,
  drawScoutCar,
  drawTankHull,
  drawTankTracks,
  finiteNumber,
  hexToInt,
  isVehicleBodyKind,
  muzzleFlashRadius,
  normRect,
  polar,
  recoilVector,
  rectEdgePointTowardCenter,
  smoothstep01,
  tankBodyVisual,
  weaponRecoilOffset,
} from "./shared.js";
import {
  drawImpassableEdge,
  isImpassableAt,
  terrainColor,
  terrainOverlayColor,
} from "./terrain_palette.js";

const HP_PER_SEGMENT = 15;
const HP_SEGMENTS_PER_MAJOR_DIVIDER = 7;
const HP_MINOR_DIVIDER_WIDTH = 0.75;
const HP_MAJOR_DIVIDER_WIDTH = 1.5;

// Ground-plane radii, with an optional offset along the carriage's forward axis.
// The gun footprints enclose the wheels and trails under the raised barrels.
const CARRIAGE_RINGS = {
  [KIND.MORTAR_TEAM]: [14, 10, -7],
  [KIND.ANTI_TANK_GUN]: [18, 15, -8],
  [KIND.ARTILLERY]: [24, 21, -12],
};
const VEHICLE_RINGS = {
  [KIND.COMMAND_CAR]: [22, 13],
  [KIND.SCOUT_CAR]: [24, 14],
  [KIND.ROCKET_LAUNCHER]: [30, 15],
  [KIND.SCOUT_PLANE]: [24, 21],
};

export function _ownerColors(state) {
  const out = new Map();
  const players = state.players || [];
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    out.set(p.id, hexToInt(p.color || PLAYER_PALETTE[i % PLAYER_PALETTE.length]));
  }
  return out;
}

export function _tintFor(owner, colorByOwner) {
  if (owner === 0) return 0x9aa0a8;
  return colorByOwner.get(owner) ?? 0x9aa0a8;
}

export function _slot(poolName, id) {
  const pool = this._pools[poolName];
  let g = pool.get(id);
  if (!g) {
    g = new PIXI.Graphics();
    pool.set(id, g);
    this.layers[poolName].addChild(g);
    this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.created.${poolName}`);
  } else {
    this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.reused.${poolName}`);
  }
  this._seen[poolName].add(id);
  g.visible = true;
  g.alpha = 1;
  g.rtsStaticRedraw = true;
  g.rtsStaticRenderKey = undefined;
  this._recordRenderDiagnostic?.(`renderer.graphics.clear.${poolName}`);
  gfxReset(g.clear());
  return g;
}

export function _staticSlot(poolName, id, renderKey, parentForNewSlot, visible = true) {
  const pool = this._pools[poolName];
  let g = pool.get(id);
  if (!g) {
    g = new PIXI.Graphics();
    pool.set(id, g);
    const layer = this.layers[poolName];
    (parentForNewSlot ? parentForNewSlot(layer) : layer).addChild(g);
    this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.created.${poolName}`);
  }
  this._seen[poolName].add(id);
  g.visible = visible;
  g.alpha = 1;

  g.rtsStaticRedraw = g.rtsStaticRenderKey !== renderKey;
  if (g.rtsStaticRedraw) {
    // Repack the whole run on changes (e.g. loading footprint to scuffs).
    // Pixi's incremental batch updates can retain old geometry.
    if (g.parent?.rtsTrapContacts && g.parent.renderGroup) {
      g.parent.renderGroup.structureDidChange = true;
    }
    // Invalidate before drawing, without deleting a property on the pooled
    // Graphics object every time the cached geometry changes.
    g.rtsStaticRenderKey = undefined;
    this._recordRenderDiagnostic?.(`renderer.cache.miss.${poolName}`);
    this._recordRenderDiagnostic?.(`renderer.graphics.clear.${poolName}`);
    gfxReset(g.clear());
  } else {
    this._recordRenderDiagnostic?.(`renderer.cache.hit.${poolName}`);
  }
  return g;
}

export function _shadow(g, cx, cy, radius) {
  gfxFill(g, COLORS.shadow, 0.28);
  gfxEllipse(g, cx, cy + radius * 0.35, radius, radius * 0.6);
  gfxNoFill(g);
}

export function _vehicleShadow(g, cx, cy, body, facing) {
  const rx = body.halfLen + body.clearance + 3;
  const ry = body.halfWidth + body.clearance + 3;
  const drop = ry * 0.35;
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  const points = [];
  for (let i = 0; i < 24; i += 1) {
    const a = (Math.PI * 2 * i) / 24;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    points.push(cx + x * c - y * s, cy + drop + x * s + y * c);
  }
  gfxFill(g, COLORS.shadow, 0.28);
  gfxPoly(g, points);
  gfxNoFill(g);
}

export function _drawSelectionAndHp(e, selection, state, ownerColor = null) {
  if (e.kind === KIND.SHOP_DELIVERY) {
    const g = this._slot("shotReveals", e.id);
    const scale = this._healthBarScale ?? 1;
    const y = e.y - 7 - 3 * scale;
    gfxStroke(g, 0);
    gfxFill(g, 0x000000, 0.9);
    gfxRect(g, e.x - 7 * scale, y, 14 * scale, 3 * scale);
    gfxFill(g, 0x65e879, 1);
    gfxRect(g, e.x - 6 * scale, y + scale, 12 * scale * clamp01(e.hp / e.maxHp), scale);
    gfxNoFill(g);
    return;
  }
  const selected = selection.has(e.id);
  const hasHealth = !isResource(e.kind) && Number.isFinite(e.maxHp) && e.maxHp > 0;
  const damaged = hasHealth && Number.isFinite(e.hp) && e.hp < e.maxHp;
  const alwaysShow = !!state?.showHealthBarsAlwaysEnabled || isDiscipleKind(e.kind) || e.kind === KIND.HEALING_SEAL;
  const progressStatus = buildingProgressStatus(e);

  if (selected) {
    let color;
    if (ownOwner(state, e.owner)) color = COLORS.selectOwn;
    else if (allyOwner(state, e.owner)) color = COLORS.selectAlly;
    else if (neutralOwner(state, e.owner)) color = COLORS.selectNeutral;
    else color = COLORS.selectEnemy;
    drawSelectionRing(this, e, color);
  }

  const showHp = !!progressStatus || (hasHealth && (damaged || selected || alwaysShow));
  if (showHp || carriedItemMask(e)) {
    const g = this._hpBarSlot(e.id);
    this._hpBar(g, e, progressStatus, ownerColor, showHp, e.factionId);
    drawCarriedItemRosette(this, e);
  }
}

function drawSelectionRing(renderer, entity, color) {
  const { x, y, rx, ry, rotation } = selectionRing(renderer, entity);
  const dashed = isUnit(entity.kind);
  const key = `${rx}|${ry}|${color}|${dashed}`;
  const g = renderer._staticSlot("selectionRings", entity.id, key);
  g.position.set(x, y);
  g.rotation = rotation;
  if (!g.rtsStaticRedraw) return;

  if (dashed) {
    gfxStrokePaths(g, ellipseDashes(rx, ry, 2.5, 3.5), 1.65, color, 0.85);
  } else {
    gfxStroke(g, 4, color, 0.16);
    gfxEllipse(g, 0, 0, rx, ry);
    gfxStroke(g, 1.5, color, 0.78);
    gfxEllipse(g, 0, 0, rx, ry);
  }
  g.rtsStaticRenderKey = key;
}

function selectionRing(renderer, entity) {
  const { kind, x, y } = entity;
  const facing = Number.isFinite(entity.facing) ? entity.facing : 0;
  const context = renderer._unitRenderContexts?.get(entity.id);
  const carriage = CARRIAGE_RINGS[kind];
  if (carriage) {
    const rotation = context?.carriageVisualFacing ?? facing;
    const scale = modelScale[kind] * (context?.visualScale ?? (kind === KIND.MORTAR_TEAM ? MORTAR_VISUAL_SCALE : 1));
    const [rx, ry, offset] = carriage;
    return { x: x + Math.cos(rotation) * offset * scale, y: y + Math.sin(rotation) * offset * scale,
      rx: rx * scale, ry: ry * scale, rotation };
  }
  const vehicle = VEHICLE_RINGS[kind];
  if (vehicle) {
    const [rx, ry] = vehicle;
    return { x, y, rx, ry, rotation: facing };
  }
  if (isUnit(kind) && kind !== KIND.TANK) {
    // The pool retains rigs between frames, including when a fallback marker
    // replaces the body. Only follow an anchor from this frame's unit pass.
    const anchor = renderer._seen?.liveUnitRigs?.has(entity.id)
      ? renderer._liveRigPools.liveUnitRigs.get(entity.id)?.groundAnchor
      : null;
    const radius = Math.max(6, entityBodyRadius(entity) * 0.68);
    return { x: anchor?.x ?? x, y: anchor?.y ?? y, rx: radius, ry: radius * 0.8, rotation: 0 };
  }
  const ring = renderer._ringRadius(entity);
  return { x, y: y + ring.cy, rx: ring.rx, ry: ring.ry, rotation: kind === KIND.TANK ? facing : 0 };
}

export function _drawAboveFogHp(e, state, ownerColor = null) {
  const hasHealth = !isResource(e?.kind) && Number.isFinite(e?.maxHp) && e.maxHp > 0;
  const damaged = Number.isFinite(e?.hp)
    && hasHealth
    && e.hp < e.maxHp;
  if (e?.aboveFogReveal !== true && e?.visionOnly !== true) return;
  if (!hasHealth) return;
  const showHp = damaged || !!state?.showHealthBarsAlwaysEnabled || isDiscipleKind(e.kind);
  if (!showHp && !carriedItemMask(e)) return;
  const g = this._hpBarSlot(e.id, "aboveFogHpBars");
  this._hpBar(g, e, null, ownerColor, showHp, e.factionId);
  drawCarriedItemRosette(this, e, "aboveFogCarriedItems");
}

export function _hpBarSlot(id, poolName = "hpBars") {
  const pool = this._pools[poolName];
  let container = pool.get(id);
  if (!container) {
    container = new PIXI.Container();
    pool.set(id, container);
    this.layers[poolName].addChild(container);
    this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.created.${poolName}`);
  } else {
    this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.reused.${poolName}`);
  }
  container.rtsBatch = poolName === "hpBars" && !!this._hpBatch?.active;
  container.renderable = !container.rtsBatch || !!container.roleIcon;
  container.rtsBatchVisible = false;
  if (!container.rtsBatch && !container.rtsBackground) {
    container.rtsBackground = new PIXI.Graphics();
    container.rtsFill = new PIXI.Graphics();
    container.rtsTicks = new PIXI.Graphics();
    container.addChild(container.rtsBackground, container.rtsFill, container.rtsTicks);
    // A batched bar may already own a mark when a Disciple joins the view.
    if (container.roleIcon) container.addChild(container.roleIcon);
  }
  this._seen[poolName].add(id);
  container.visible = true;
  container.alpha = 1;
  return container;
}

function ownOwner(state, owner) {
  if (typeof state?.isFeedbackOwner === "function") return state.isFeedbackOwner(owner);
  return typeof state?.isOwnOwner === "function"
    ? state.isOwnOwner(owner)
    : Number(owner) === state?.playerId;
}

function allyOwner(state, owner) {
  return typeof state?.isAllyOwner === "function" && state.isAllyOwner(owner);
}

function neutralOwner(state, owner) {
  return typeof state?.isNeutralOwner === "function"
    ? state.isNeutralOwner(owner)
    : Number(owner) === 0;
}

function usesVehicleSelectionBody(kind) {
  return kind === KIND.SCOUT_PLANE || isVehicleBodyKind(kind);
}

function renderedBoundedFrameStrip(renderer, entity) {
  const pool = entity.shotReveal || entity.aboveFogReveal
    ? renderer._liveRigPools?.liveShotRevealRigs : renderer._liveRigPools?.liveUnitRigs;
  const instance = pool?.get?.(entity.id);
  return isDirectionalInfantryStrip(instance?.strip) || instance?.strip?.directional?.setupFrames > 0
    || ((instance?.modelSize || instance?.strip?.uprightBillboard) && Number.isFinite(instance.visualTopY)) ? instance : null;
}

export function _ringRadius(e) {
  const stat = STATS[e.kind] || {};
  if (isBuilding(e.kind)) {
    const ts = (this._map && this._map.tileSize) || 32;
    const w = (stat.footW || 2) * ts;
    const h = (stat.footH || 2) * ts;
    return { rx: w * 0.6, ry: h * 0.42, cy: 0 };
  }
  if (usesVehicleSelectionBody(e.kind)) {
    const body = tankBodyVisual(stat);
    return { rx: body.halfLen + 7, ry: body.halfWidth + 7, cy: 2 };
  }
  const r = (entityBodyRadius(e) || 9) + unitSelectionPadding(e);
  const strip = renderedBoundedFrameStrip(this, e)?.strip
    || this._infantryFrameStrip?.(e)?.strip;
  return { rx: r, ry: r * INFANTRY_SELECTION_OVAL_FLATTENING, cy: strip?.poseSequence || strip?.riflemanEightAnimation || strip?.mgHumanAnimation || strip?.directional?.setupFrames > 0 ? 0 : r * 0.36 };
}

export function _hpBar(g, e, status = null, ownerColor = null, showHp = true, ownerFactionId = null) {
  if (!e.maxHp && !status) return;
  const frac = clamp01(status ? status.fraction : e.hp / e.maxHp);
  const stat = STATS[e.kind] || {};
  let halfW;
  let barX = e.x;
  let topY;
  if (isBuilding(e.kind)) {
    const ts = (this._map && this._map.tileSize) || 32;
    const w = (stat.footW || 2) * ts;
    const h = (stat.footH || 2) * ts;
    halfW = e.kind === KIND.HEALING_SEAL ? w * 0.4 : Math.min(w * 0.45, 28);
    topY = e.kind === KIND.HEALING_SEAL ? e.y + h / 2 + 10 : e.y - h / 2 - 8;
  } else {
    if (usesVehicleSelectionBody(e.kind)) {
      const body = tankBodyVisual(stat);
      halfW = body.halfLen * 0.8;
      topY = e.y - body.shadowRadius - 8;
    } else {
      const r = entityBodyRadius(e) || 9;
      halfW = Math.max(10, r);
      topY = e.y - r - 8;
    }
  }
  const cultivator = cultivatorBuilding(e);
  const depotLookout = e.kind === KIND.RESOURCE_DEPOT && e.observationPost === true
    && !cultivator;
  if (cultivator) topY = e.y - cultivator.roof - (e.kind === KIND.SHOP ? 10 : 18);
  if (depotLookout) topY = e.y - 93;
  if (e.kind === KIND.OBSERVATION_POST) topY = e.y + OBSERVATION_POST_VISUAL_TOP - 8;
  const barW = halfW * 2;
  const directional = renderedBoundedFrameStrip(this, e)
    || this._vehicleFrameStrip?.(e) || this._infantryFrameStrip?.(e);
  let bodyAnchor = e;
  let closeToHelmet = false;
  if (directional) {
    const context = this._unitRenderContexts?.get?.(e.id) || {};
    const scale = rigContainerScale(context);
    const pool = e.shotReveal || e.aboveFogReveal
      ? this._liveRigPools?.liveShotRevealRigs : this._liveRigPools?.liveUnitRigs;
    const instance = pool?.get?.(e.id);
    const strip = directional.strip;
    const directionalInfantry = isDirectionalInfantryStrip(strip);
    const renderedTop = Number.isFinite(instance?.visualTopY);
    closeToHelmet = instance?.rawRifleman3d === true && renderedTop;
    if (closeToHelmet) bodyAnchor = instance.groundAnchor;
    else if (directionalInfantry) bodyAnchor = instance?.groundAnchor || infantryGroundAnchor(e, context, strip);
    if (renderedTop) topY = instance.visualTopY - (closeToHelmet ? 0 : 8);
    if (directionalInfantry && strip.poseGeometry?.frameBounds) {
      const frame = renderedTop ? instance._frameIndex : frameStripFrameIndex(strip, e, context);
      barX += infantryTrenchFrameTuning(strip, frame, context)?.x ?? 0;
      if (!renderedTop) {
        const bounds = strip.poseGeometry.frameBounds[frame];
        const offset = frameStripSpriteOffset(strip, frame, context, e);
        const worldScale = frameStripWorldScale(strip, e, context, frame);
        const sink = context.occupiedTrench && strip.trenchOccupant
          ? INFANTRY_TRENCH.sinkPx * (strip.infantryVisualScale ?? 1) : 0;
        topY = bodyAnchor.y + ((bounds.y - strip.anchorY * strip.frameHeight) * worldScale + offset.y + sink) * scale - 8;
      }
    } else if (!renderedTop && strip.poseGeometry) {
      const facing = Number.isFinite(e.weaponFacing) ? e.weaponFacing : e.facing || 0;
      const count = strip.directional.directionCount;
      const step = Math.PI * 2 / count;
      const direction = ((Math.round((facing - strip.directional.firstFacing) / step) % count) + count) % count;
      topY = e.y + ((strip.poseGeometry.topByDirection?.[direction] ?? Math.min(...strip.poseGeometry.frameBounds.map((b,i)=>b.y + strip.anchorY*strip.frameHeight - strip.frameOrigins[i][1]))) - strip.anchorY * strip.frameHeight) * strip.worldScale * scale
        + (this._unitRenderContexts?.get?.(e.id)?.occupiedTrench ? INFANTRY_TRENCH.sinkPx * (strip.infantryVisualScale ?? 1) * scale : 0) - 8;
    } else if (!renderedTop) topY = e.y - 48 * scale;
  }
  // Workers have upright models but no authored frame strip clearance.
  if (e.kind === KIND.WORKER && !directional) topY -= 25;
  const barH = 4;
  if (isDiscipleKind(e.kind) || (e.kind === KIND.WORKER && ownerFactionId === "cultivators")) topY += barH / 2;
  const maxHp = Number.isFinite(e.maxHp) && e.maxHp > 0 ? e.maxHp : 0;
  const segmentCount = e.kind === KIND.HEALING_SEAL ? 1 : Math.max(1, Math.round(maxHp / HP_PER_SEGMENT));
  const dividerCount = segmentCount - 1;
  const geometryKey = `${halfW}|${barH}|${segmentCount}|${g.rtsBatch}`;
  if (g.rtsGeometryKey !== geometryKey) {
    g.rtsGeometryKey = geometryKey;
    if (g.rtsBatch) g.rtsDividers = [];
    else {
      g.rtsBackground.clear().rect(-halfW - 1, -1, barW + 2, barH + 2).fill({ color: COLORS.hpBack, alpha: 0.9 });
      g.rtsFill.clear().rect(0, 0, barW, barH).fill(0xffffff);
      g.rtsFill.position.x = -halfW;
      g.rtsTicks.clear();
    }
    for (let i = 1; i <= dividerCount; i++) {
      const x = -halfW + barW * (i / segmentCount);
      const width = i % HP_SEGMENTS_PER_MAJOR_DIVIDER === 0
        ? HP_MAJOR_DIVIDER_WIDTH
        : HP_MINOR_DIVIDER_WIDTH;
      if (g.rtsBatch) g.rtsDividers.push(x - width / 2, width);
      else g.rtsTicks.rect(x - width / 2, 0, width, barH);
    }
    if (!g.rtsBatch && dividerCount > 0) g.rtsTicks.fill({ color: 0x000000, alpha: 0.95 });
  }
  const barOrigin = directional || e.kind === KIND.OBSERVATION_POST || isModeledProductionBuilding(e.kind) || depotLookout
    || cultivator
    ? uprightWorldPoint(this, bodyAnchor, { x: barX, y: topY }) : { x: barX, y: topY };
  const scale = this._healthBarScale ?? 1;
  // Grow away from the sprite so the bar's lower edge keeps its clearance.
  const barOffset = (1 - scale) * (barH + 1);
  if (closeToHelmet) {
    const screen = projectRendererWorldPoint(this, barOrigin);
    const bottom = projectRendererWorldPoint(this, { x: screen.x, y: screen.y - 3 }, true);
    g.position.set(bottom.x, bottom.y - (barH + 1) * scale);
  } else {
    g.position.set(barOrigin.x, barOrigin.y + barOffset);
  }
  g.scale.set(scale);
  let color = Number.isFinite(ownerColor)
    ? ownerColor
    : hexToInt(typeof e.teamColor === "string" ? e.teamColor : "#9aa0a8");
  if (status?.kind === "deconstruction") {
    color = COLORS.hpMid;
  } else if (status?.kind === "construction") {
    color = COLORS.hpGood;
  }
  if (e.kind === KIND.HEALING_SEAL) color = 0x46eb81;
  this._healthIcons?.draw(g, e, halfW, segmentCount, frac, color,
    showHp && !e.shotReveal && !e.visionOnly && !e.aboveFogReveal, ownerFactionId);
  if (g.rtsBatch) {
    if (g.rtsBackground) g.rtsBackground.visible = g.rtsFill.visible = g.rtsTicks.visible = false;
    g.rtsBatchVisible = showHp;
    g.rtsHalfWidth = halfW;
    g.rtsBarHeight = barH;
    g.rtsFraction = frac;
    g.rtsColor = color;
    return;
  }
  g.rtsBackground.visible = g.rtsFill.visible = g.rtsTicks.visible = showHp;
  g.rtsFill.tint = color;
  g.rtsFill.scale.set(frac, 1);
  // Most health bars never need Dao overlays. Allocate them only for Disciples,
  // retaining the same child order so their radiance stays behind the HP bar.
  if (!isDiscipleKind(e.kind)) {
    if (g.rtsInsight) {
      g.rtsInsight.visible = g.rtsDao.visible = g.rtsRadiance.visible = false;
    }
    return;
  }
  if (!g.rtsInsight) {
    g.rtsInsight = new PIXI.Graphics();
    g.rtsDao = new PIXI.Graphics();
    g.rtsRadiance = createDaoCorona();
    g.addChildAt(g.rtsRadiance, 0);
    g.addChild(g.rtsInsight, g.rtsDao);
  }
  g.rtsInsight.visible = g.rtsDao.visible = g.rtsRadiance.visible = true;
  // The corona belongs to the unit and keeps its world size and center.
  g.rtsRadiance.scale.set(1 / scale);
  g.rtsRadiance.update(e, e.y - topY - barOffset, this._renderClock?.now?.() ?? performance.now());
  const insightKey = `${e.insight ?? ""}|${e.dao ?? ""}|${e.daoMaster}|${halfW}`;
  if (g.rtsInsightKey !== insightKey) {
    g.rtsInsightKey = insightKey;
    const bar = g.rtsInsight;
    const icon = g.rtsDao;
    bar.clear(); icon.clear();
    if (isDiscipleKind(e.kind)) {
      if (e.dao && Number.isFinite(e.insight) && !e.daoMaster) {
        bar.rect(-halfW - 1, 5, barW + 2, 2.5).fill(0x8b2028);
        bar.rect(-halfW, 5.5, barW * clamp01(e.insight / (e.dao ? DISCIPLE_EVOLVED_INSIGHT_CAP : DISCIPLE_INSIGHT_REQUIRED)), 1.5).fill(0x368dff);
      }
    }
  }
}

export function _queueLabel(e, cx, cy, count, bodyAlpha) {
  if (!this._queueLabelPool) this._queueLabelPool = new Map();
  let t = this._queueLabelPool.get(e.id);
  if (!t) {
    t = new PIXI.Text({ text: "", style: {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: 11,
      fill: 0xffe080,
      align: "center",
      fontWeight: "700",
      stroke: { color: 0x000000, width: 3 },
    } });
    t.anchor.set(0.5, 0);
    this._queueLabelPool.set(e.id, t);
    // Queue labels must stay above a producer's body. PNG building rigs can
    // replace their SVG fallback after this label is created, which otherwise
    // appends the body above the text in the buildings layer.
    this.layers.buildingOverlays.addChild(t);
    this._recordRenderDiagnostic?.("renderer.pixi.displayObject.created.queueText");
  } else {
    this._recordRenderDiagnostic?.("renderer.pixi.displayObject.reused.queueText");
  }
  if (count > 0) {
    const label = `+${count}`;
    if (t.text !== label) t.text = label;
    t.visible = true;
    t.alpha = bodyAlpha;
    t.position.set(cx, cy);
  } else {
    t.visible = false;
  }
  this._seen.buildings.add(e.id);
}
