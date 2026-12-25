import { gfxStrokePaths } from "./native_graphics.js";
import {
  BINOCULARS_PASSIVE_SIGHT_TILES, canFocusBinoculars,
  BINOCULARS_RANGE_TILES, BINOCULARS_ARC_RAD, BINOCULARS_NEAR_TILES,
  ANTI_TANK_GUN_DEPLOYED_RANGE_TILES,
  ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
  ARTILLERY_MAX_RANGE_TILES,
  MORTAR_FIELD_OF_FIRE_RAD,
  MORTAR_MIN_RANGE_TILES,
  MORTAR_RANGE_TILES,
  STATS,
  entityAttackRangeTiles,
} from "../config.js";
import { KIND, SETUP, isUnit } from "../protocol.js";
import { feedbackOwner } from "./feedback_ownership.js";
import { drawFacingWedge, finiteNumber, hexToInt } from "./shared.js";

const UNIT_RANGE_COLOR = 0x8eb7ff;
const UNIT_RANGE_MIN_COLOR = 0x9f3a34;
const UNIT_RANGE_DOT_SPACING_PX = 15;
const UNIT_RANGE_LINE_ALPHA = 0.68;
const UNIT_RANGE_MIN_LINE_ALPHA = 0.56;
const UNIT_FIELD_OF_FIRE_FILL_ALPHA = 0.07;
const UNIT_FIELD_OF_FIRE_LINE_ALPHA = 0.36;
const ENEMY_AT_THREAT_COLOR = 0xffb000;
const ENEMY_AT_THREAT_DARK_COLOR = 0x3d2b00;
const ENEMY_AT_MEMORY_COLOR = 0xfff1f5;
const ENEMY_AT_MEMORY_DARK_COLOR = 0x8b7279;
const ENEMY_AT_THREAT_HATCH_SPACING_PX = 60;
const ENEMY_AT_THREAT_HATCH_ANGLE = Math.PI / 4;
const ENEMY_AT_THREAT_ARC_STEP_PX = 42;
const ENEMY_AT_THREAT_OUTLINE_WIDTH = 1.95;
const SPECTATOR_AT_THREAT_STROKE_SCALE = 2;
const LIVE_ENEMY_AT_THREAT_STROKE_SCALE = 1.5;
const SPECTATOR_AT_THREAT_DARK_ALPHA = 0.14;
const SPECTATOR_AT_THREAT_HATCH_ALPHA = 0.42;
const SPECTATOR_AT_THREAT_HATCH_WIDTH = 1;
const SPECTATOR_AT_THREAT_KEYLINE_WIDTH = 1.9;
const SPECTATOR_AT_THREAT_OUTLINE_ALPHA = 0.38;
const ENEMY_AT_MEMORY_MARK_DISTANCE_RATIO = 0.48;
const ENEMY_AT_MEMORY_MARK_WIDTH_PX = 12;
const ENEMY_AT_MEMORY_MARK_HEIGHT_PX = 20;

export function _drawSelectedMortarRanges(state) {
  return _drawSelectedUnitRanges.call(this, state);
}

export function _drawSelectedUnitRanges(state) {
  if (!state) return;
  drawEnemyAntiTankGunThreats(this._groundFeedbackGfx, state, (this._map && this._map.tileSize) || 32);
  const drawEveryVisibleRange = !!state.showAllUnitRangesEnabled;
  const rangeEntities = drawEveryVisibleRange
    ? state.unitRangeEntities?.()
    : state.selectedEntities?.();
  if (!Array.isArray(rangeEntities)) return;
  const drawAllRanges = !!state.showUnitRangesEnabled;
  const drawSelectedFieldOfFire = !!state.showSelectedFieldOfFireEnabled;
  const g = this._groundFeedbackGfx;
  const tileSize = (this._map && this._map.tileSize) || 32;

  const coverage = [];
  for (const e of rangeEntities) {
    if (!finiteNumber(e.x) || !finiteNumber(e.y)) continue;
    if ((!drawEveryVisibleRange && !feedbackOwner(state, e.owner)) || !isUnit(e.kind)) continue;
    if (e.visionOnly || e.shotReveal || e.aboveFogReveal) continue;
    if (canFocusBinoculars(e) && feedbackOwner(state, e.owner)
        && (e.kind === KIND.BINOCULARS || e.setupState !== SETUP.PACKED || drawAllRanges || drawEveryVisibleRange)) {
      const raising = e.setupState === SETUP.SETTING_UP && finiteNumber(e.binocularRangeTiles);
      const focused = raising || e.setupState === SETUP.DEPLOYED || e.setupState === SETUP.TEARING_DOWN;
      const reach = raising ? Math.min(e.binocularRangeTiles, BINOCULARS_RANGE_TILES) : BINOCULARS_RANGE_TILES;
      dottedCircle(g, e.x, e.y, (focused ? BINOCULARS_NEAR_TILES : BINOCULARS_PASSIVE_SIGHT_TILES) * tileSize, 15, UNIT_RANGE_COLOR, 0.72);
      if (finiteNumber(e.setupFacing)) {
        drawFacingWedge(g, e.x, e.y, reach * tileSize, e.setupFacing, BINOCULARS_ARC_RAD,
          UNIT_RANGE_COLOR, focused ? 0.13 : 0.04, 0.7, 0);
      }
      if (e.kind === KIND.BINOCULARS || focused) continue;
    }
    const profile = selectedUnitRangeProfile(e, tileSize);
    if (!profile) continue;
    if (!drawEveryVisibleRange && !drawAllRanges && e.kind !== KIND.TANK &&
        !(drawSelectedFieldOfFire && profile.kind === "fieldOfFire")) continue;
    if (profile.kind === "fieldOfFire") {
      drawFacingWedge(
        g,
        e.x,
        e.y,
        profile.maxRadius,
        profile.facing,
        profile.arc,
        UNIT_RANGE_COLOR,
        UNIT_FIELD_OF_FIRE_FILL_ALPHA,
        UNIT_FIELD_OF_FIRE_LINE_ALPHA,
        profile.minRadius,
      );
    } else if (drawAllRanges && !drawEveryVisibleRange && !profile.minRadius) {
      coverage.push({ x: e.x, y: e.y, radius: profile.maxRadius, owner: e.owner });
    } else {
      dottedCircle(g, e.x, e.y, profile.maxRadius, UNIT_RANGE_DOT_SPACING_PX,
        UNIT_RANGE_COLOR, UNIT_RANGE_LINE_ALPHA);
      if (profile.minRadius > 0) {
        dottedCircle(g, e.x, e.y, profile.minRadius, UNIT_RANGE_DOT_SPACING_PX * 0.8,
          UNIT_RANGE_MIN_COLOR, UNIT_RANGE_MIN_LINE_ALPHA);
      }
    }
  }
  // Only ordinary selected weapon ranges share an outline. Keep minimum
  // ranges, firing arcs and spectator overlays independently readable.
  for (const circle of coverage) {
    const neighbors = coverage.filter(other => other !== circle && other.owner === circle.owner &&
      Math.hypot(other.x - circle.x, other.y - circle.y) < other.radius + circle.radius);
    dottedCircle(g, circle.x, circle.y, circle.radius, UNIT_RANGE_DOT_SPACING_PX,
      UNIT_RANGE_COLOR, UNIT_RANGE_LINE_ALPHA, neighbors);
  }
}

function drawEnemyAntiTankGunThreats(g, state, tileSize) {
  if (typeof state.enemyAntiTankGunThreats !== "function") return;
  const weapon = fieldOfFireProfile(KIND.ANTI_TANK_GUN, tileSize);
  if (!weapon) return;

  for (const entity of state.enemyAntiTankGunThreats()) {
    // A live warning is anchored to the immutable emplacement direction. Remembered warnings
    // already carry that same direction in their compact `facing` field. Never fall back to the
    // gun's body/weapon facing: deployed AT guns visually track targets inside their fixed field,
    // and using either dynamic angle makes the warning cone follow the target too.
    const facing = entity?.threatMemory === true ? entity?.facing : entity?.setupFacing;
    if (!finiteNumber(entity?.x) || !finiteNumber(entity?.y) || !finiteNumber(facing)) continue;
    const paths = hatchedWedgePaths(
      entity.x,
      entity.y,
      weapon.maxRadius,
      facing,
      weapon.arc,
      ENEMY_AT_THREAT_HATCH_SPACING_PX,
      ENEMY_AT_THREAT_HATCH_ANGLE,
    );
    const remembered = entity?.threatMemory === true;
    const spectator = entity?.spectatorThreat === true;
    const teamColor = spectator && entity?.threatTeamColor
      ? hexToInt(entity.threatTeamColor)
      : null;
    const color = Number.isFinite(teamColor)
      ? teamColor
      : remembered ? ENEMY_AT_MEMORY_COLOR : ENEMY_AT_THREAT_COLOR;
    const darkColor = spectator
      ? darkenColor(color, 0.38)
      : remembered ? ENEMY_AT_MEMORY_DARK_COLOR : ENEMY_AT_THREAT_DARK_COLOR;
    // Spectator tint controls hue, while remembered status still controls
    // certainty. A fog-limited observer must not mistake stale intel for a
    // confirmed live gun merely because both cones use the owner's color.
    const darkAlpha = remembered
      ? 0.05
      : spectator ? SPECTATOR_AT_THREAT_DARK_ALPHA : 0.26;
    const hatchAlpha = remembered
      ? 0.18
      : spectator ? SPECTATOR_AT_THREAT_HATCH_ALPHA : 0.78;
    const hatchWidth = remembered
      ? 0.65
      : spectator ? SPECTATOR_AT_THREAT_HATCH_WIDTH : 1.3;
    const keylineWidth = remembered
      ? 1.35
      : spectator ? SPECTATOR_AT_THREAT_KEYLINE_WIDTH : 2.8;
    const outlineAlpha = remembered
      ? 0.14
      : spectator ? SPECTATOR_AT_THREAT_OUTLINE_ALPHA : 0.68;
    // Luminance and stroke weight distinguish live threats from stale intel even
    // without red/green hue perception. The dark keyline remains legible on snow.
    const strokeScale = spectator
      ? SPECTATOR_AT_THREAT_STROKE_SCALE
      : remembered ? 1 : LIVE_ENEMY_AT_THREAT_STROKE_SCALE;
    gfxStrokePaths(g, paths, keylineWidth * strokeScale, darkColor, darkAlpha);
    gfxStrokePaths(g, paths, hatchWidth * strokeScale, color, hatchAlpha);
    drawFacingWedge(
      g,
      entity.x,
      entity.y,
      weapon.maxRadius,
      facing,
      weapon.arc,
      color,
      0,
      outlineAlpha,
      0,
      ENEMY_AT_THREAT_OUTLINE_WIDTH * strokeScale,
    );
    if (remembered) {
      drawRememberedThreatMarker(g, entity.x, entity.y, weapon.maxRadius, facing);
    }
  }
}

function darkenColor(color, factor) {
  const red = Math.round(((color >> 16) & 0xff) * factor);
  const green = Math.round(((color >> 8) & 0xff) * factor);
  const blue = Math.round((color & 0xff) * factor);
  return (red << 16) | (green << 8) | blue;
}

function drawRememberedThreatMarker(g, x, y, radius, facing) {
  const cx = x + Math.cos(facing) * radius * ENEMY_AT_MEMORY_MARK_DISTANCE_RATIO;
  const cy = y + Math.sin(facing) * radius * ENEMY_AT_MEMORY_MARK_DISTANCE_RATIO;
  const halfWidth = ENEMY_AT_MEMORY_MARK_WIDTH_PX / 2;
  const halfHeight = ENEMY_AT_MEMORY_MARK_HEIGHT_PX / 2;
  const questionMark = [
    [
      [cx - halfWidth, cy - halfHeight * 0.45],
      [cx - halfWidth, cy - halfHeight * 0.72],
      [cx - halfWidth * 0.45, cy - halfHeight],
      [cx + halfWidth * 0.35, cy - halfHeight],
      [cx + halfWidth, cy - halfHeight * 0.55],
      [cx + halfWidth, cy - halfHeight * 0.18],
      [cx + halfWidth * 0.3, cy + halfHeight * 0.12],
      [cx, cy + halfHeight * 0.35],
      [cx, cy + halfHeight * 0.55],
    ],
    [
      [cx, cy + halfHeight * 0.82],
      [cx, cy + halfHeight],
    ],
  ];
  gfxStrokePaths(g, questionMark, 2.8, ENEMY_AT_MEMORY_DARK_COLOR, 0.16);
  gfxStrokePaths(g, questionMark, 1.25, ENEMY_AT_MEMORY_COLOR, 0.58);
}

function hatchedWedgePaths(cx, cy, radius, facing, arc, spacing, hatchAngle) {
  if (!(radius > 0) || !(arc > 0) || !(spacing > 0)) return [];
  const polygon = wedgePolygon(cx, cy, radius, facing, arc);
  const direction = { x: Math.cos(hatchAngle), y: Math.sin(hatchAngle) };
  const normal = { x: -direction.y, y: direction.x };
  const reach = radius * 2;
  const paths = [];
  for (let offset = -radius; offset <= radius; offset += spacing) {
    const midX = cx + normal.x * offset;
    const midY = cy + normal.y * offset;
    const clipped = clipSegmentToConvexPolygon(
      [midX - direction.x * reach, midY - direction.y * reach],
      [midX + direction.x * reach, midY + direction.y * reach],
      polygon,
    );
    if (clipped) paths.push(clipped);
  }
  return paths;
}

function wedgePolygon(cx, cy, radius, facing, arc) {
  const start = facing - arc / 2;
  const steps = Math.max(8, Math.ceil((radius * arc) / ENEMY_AT_THREAT_ARC_STEP_PX));
  const points = [[cx, cy]];
  for (let i = 0; i <= steps; i += 1) {
    const angle = start + (arc * i) / steps;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return points;
}

function clipSegmentToConvexPolygon(start, end, polygon) {
  const winding = polygonSignedArea(polygon) >= 0 ? 1 : -1;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  let enter = 0;
  let exit = 1;

  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const edgeX = b[0] - a[0];
    const edgeY = b[1] - a[1];
    const startSide = winding * (edgeX * (start[1] - a[1]) - edgeY * (start[0] - a[0]));
    const deltaSide = winding * (edgeX * dy - edgeY * dx);
    if (Math.abs(deltaSide) < 1e-9) {
      if (startSide < 0) return null;
      continue;
    }
    const crossing = -startSide / deltaSide;
    if (deltaSide > 0) enter = Math.max(enter, crossing);
    else exit = Math.min(exit, crossing);
    if (enter > exit) return null;
  }

  if (exit < 0 || enter > 1) return null;
  const t0 = Math.max(0, enter);
  const t1 = Math.min(1, exit);
  if (t1 - t0 <= 1e-6) return null;
  return [
    [start[0] + dx * t0, start[1] + dy * t0],
    [start[0] + dx * t1, start[1] + dy * t1],
  ];
}

function polygonSignedArea(points) {
  let twiceArea = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    twiceArea += a[0] * b[1] - b[0] * a[1];
  }
  return twiceArea / 2;
}

function selectedUnitRangeProfile(e, tileSize) {
  if (e?.kind === KIND.WORKER) return null;
  const dynamic = dynamicUnitRangeProfile(e, tileSize);
  if (dynamic !== undefined) return dynamic;
  return staticUnitRangeProfile(e, tileSize);
}

function dynamicUnitRangeProfile(e, tileSize) {
  const source = firstObject(e?.weaponRangeProfile, e?.firingRangeProfile, e?.attackRangeProfile);
  const hasDynamicRangeFields = !!source || firstFinite(
    e?.weaponRangePx,
    e?.firingRangePx,
    e?.attackRangePx,
    e?.weaponRangeTiles,
    e?.firingRangeTiles,
    e?.attackRangeTiles,
  ) !== null;
  if (!hasDynamicRangeFields) return undefined;
  if (source?.active === false || source?.available === false) return null;
  const maxRadius = firstFinite(
    source?.maxPx,
    source?.rangePx,
    e?.weaponRangePx,
    e?.firingRangePx,
    e?.attackRangePx,
  ) ?? tilesToPx(firstFinite(
    source?.maxTiles,
    source?.rangeTiles,
    e?.weaponRangeTiles,
    e?.firingRangeTiles,
    e?.attackRangeTiles,
  ), tileSize);
  if (!(maxRadius > 0)) return null;

  const minRadius = Math.max(0, firstFinite(
    source?.minPx,
    e?.weaponMinRangePx,
    e?.firingMinRangePx,
    e?.attackMinRangePx,
  ) ?? tilesToPx(firstFinite(
    source?.minTiles,
    e?.weaponMinRangeTiles,
    e?.firingMinRangeTiles,
    e?.attackMinRangeTiles,
  ), tileSize) ?? 0);
  const arc = firstFinite(source?.arcRad, source?.arc, e?.weaponArcRad, e?.firingArcRad, e?.attackArcRad);
  // Dynamic range metadata may refine availability or radii, but an AT gun's arc remains fixed to
  // its emplacement. Never let a backend-provided tracking angle rotate that field of fire.
  const facing = e?.kind === KIND.ANTI_TANK_GUN
    ? e?.setupFacing
    : firstFinite(source?.facing, e?.setupFacing, e?.weaponFacing, e?.facing);
  if (arc > 0 && arc < Math.PI * 2 && finiteNumber(facing)) {
    return {
      kind: "fieldOfFire",
      minRadius,
      maxRadius,
      arc,
      facing,
    };
  }
  return { kind: "circle", minRadius, maxRadius };
}

function staticUnitRangeProfile(e, tileSize) {
  if (e.kind === KIND.ARTILLERY) {
    return {
      kind: "circle",
      minRadius: 0,
      maxRadius: ARTILLERY_MAX_RANGE_TILES * tileSize,
    };
  }

  if (e.kind === KIND.ANTI_TANK_GUN) {
    if (e.setupState !== SETUP.DEPLOYED) return null;
    const weapon = fieldOfFireProfile(e.kind, tileSize);
    if (!weapon) return null;
    const facing = e.setupFacing;
    if (!finiteNumber(facing) && weapon.arc < Math.PI * 2) return null;
    return {
      kind: "fieldOfFire",
      minRadius: weapon.minRadius,
      maxRadius: weapon.maxRadius,
      arc: weapon.arc,
      facing: finiteNumber(facing) ? facing : 0,
    };
  }

  if (e.kind === KIND.MORTAR_TEAM) {
    const weapon = fieldOfFireProfile(e.kind, tileSize);
    if (!weapon) return null;
    return {
      kind: "fieldOfFire",
      minRadius: weapon.minRadius,
      maxRadius: weapon.maxRadius,
      arc: weapon.arc,
      facing: 0,
    };
  }

  const stat = STATS[e.kind] || {};
  const rangeTiles = entityAttackRangeTiles(e);
  const maxRadius = rangeTiles * tileSize;
  if (!(maxRadius > 0)) return null;
  const minRadius = Math.max(0, (stat.minRangeTiles || 0) * tileSize);
  return { kind: "circle", minRadius, maxRadius };
}

function fieldOfFireProfile(kind, tileSize) {
  if (kind === KIND.ANTI_TANK_GUN) {
    return {
      minRadius: 0,
      maxRadius: ANTI_TANK_GUN_DEPLOYED_RANGE_TILES * tileSize,
      arc: ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
    };
  }
  if (kind === KIND.MORTAR_TEAM) {
    return {
      minRadius: MORTAR_MIN_RANGE_TILES * tileSize,
      maxRadius: MORTAR_RANGE_TILES * tileSize,
      arc: MORTAR_FIELD_OF_FIRE_RAD,
    };
  }
  return null;
}

function dottedCircle(g, cx, cy, radius, dotSpacing, color, alpha, neighbors = null) {
  if (!(radius > 0)) return;
  const circumference = Math.PI * 2 * radius;
  const count = Math.max(18, Math.ceil(circumference / Math.max(6, dotSpacing)));
  const dotArc = Math.min(0.035, 2.2 / Math.max(1, radius));
  const paths = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    if (neighbors?.length) {
      const x = cx + Math.cos(a) * radius;
      const y = cy + Math.sin(a) * radius;
      if (neighbors.some(other => (x - other.x) ** 2 + (y - other.y) ** 2 < other.radius ** 2 - 0.01)) continue;
    }
    const a0 = a - dotArc;
    const a1 = a + dotArc;
    paths.push([
      [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius],
      [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius],
    ]);
  }
  gfxStrokePaths(g, paths, 1, color, alpha);
}

function firstFinite(...values) {
  for (const value of values) {
    if (finiteNumber(value)) return value;
  }
  return null;
}

function firstObject(...values) {
  for (const value of values) {
    if (value && typeof value === "object") return value;
  }
  return null;
}

function tilesToPx(value, tileSize) {
  return finiteNumber(value) ? value * tileSize : null;
}
