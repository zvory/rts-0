import { visibleSheet } from "./map_tilt.js";
import { MIN_DEPOSIT_SCALE, RESOURCE_MODEL_SPAN } from "./resource_models.js";
import { gfxNoFill, gfxCircle, gfxRect, gfxStrokePaths, gfxFill, gfxStroke } from "./native_graphics.js";
import {
  COLORS,
  STATS,
  PLAYER_PALETTE,
  RESOURCE_AMOUNTS,
  ANTI_TANK_GUN_DEPLOYED_RANGE_TILES,
  ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
  isProducerBuilding,
} from "../config.js";
import { KIND, SETUP, STATE, isBuilding, isResource } from "../protocol.js";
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

// Deposits and their markers are flat ground art within the model square.
// Keep a physical pixel beyond the full tilted sheet, including its overscan.
export function resourceViewBounds(renderer) {
  const { screen, resolution } = renderer.app?.renderer ?? {};
  const { x, y, scale } = renderer.world;
  if (!screen || !(resolution > 0) || !(scale?.x > 0)) return null;
  const { width, height } = screen;
  const crop = renderer._mapTiltDegrees
    ? visibleSheet(width, height, renderer._mapTiltDegrees, resolution)
    : { x: 0, y: 0, width, height };
  const pad = RESOURCE_MODEL_SPAN / 2 + 1 / (resolution * scale.x);
  return {
    left: (crop.x - x) / scale.x - pad,
    top: (crop.y - y) / scale.x - pad,
    right: (crop.x + crop.width - x) / scale.x + pad,
    bottom: (crop.y + crop.height - y) / scale.x + pad,
  };
}

export function _drawResource(e, fog, bounds) {
  const ts = (this._map && this._map.tileSize) || 32;
  const visible = !fog || fog.isVisible(Math.floor(e.x / ts), Math.floor(e.y / ts));
  const alpha = visible ? 1 : 0.7;

  const mined = !!(this._miningNodes && this._miningNodes.has(e.id));
  const models = this._resourceModels?.sheet ? this._resourceModels : null;
  // A wire amount is u32. Multiplication leaves four bits for the visual
  // variant without truncating the high bits through a JS bitwise shift.
  const flags = (models ? 1 : 0) | (e.golden ? 2 : 0) | (mined ? 4 : 0) | (e.kind === KIND.OIL ? 8 : 0);
  const renderKey = (e.kind === KIND.STEEL || e.kind === KIND.OIL) &&
    Number.isInteger(e.remaining) && e.remaining >= 0 && e.remaining <= 0xffffffff
    ? e.remaining * 16 + flags
    : `${e.kind}|${Number.isFinite(e.remaining) ? e.remaining : "full"}|${flags}`;
  // Keep slot order and cached art current while hidden. Set visibility only
  // once per frame so offscreen slots don't invalidate Pixi's display list.
  const inView = !bounds || !(e.x < bounds.left || e.x > bounds.right || e.y < bounds.top || e.y > bounds.bottom);
  const g = this._staticSlot?.(
    "resources",
    e.id,
    renderKey,
    undefined,
    inView,
  ) || this._slot("resources", e.id);
  g.position.set(e.x, e.y);
  g.alpha = alpha;
  if (g.rtsStaticRedraw === false) return;

  drawResourceNodeGraphic(g, e.kind, { remaining: e.remaining, mined, golden: e.golden, models });
  g.rtsStaticRenderKey = renderKey;
}

/** Draw one resource node at a Graphics object's local origin. */
export function drawResourceNodeGraphic(graphics, kind, { remaining = null, mined = false, golden = false, models = null } = {}) {
  const stat = STATS[kind] || {};
  const base = stat.size || 11;
  // Scale a little with remaining amount (clamped) so depleted nodes shrink.
  const full = (RESOURCE_AMOUNTS[kind] || 1) * (golden ? 2 : 1);
  const frac = remaining == null ? 1 : clamp01(remaining / full);
  const scale = MIN_DEPOSIT_SCALE + (1 - MIN_DEPOSIT_SCALE) * frac;
  const radius = base * scale;

  if (models) {
    if (golden) {
      gfxNoFill(graphics);
      gfxStroke(graphics, 3 * scale, 0xffcd54);
      gfxCircle(graphics, 0, 0, 16 * scale);
      gfxStroke(graphics, 0);
    }
    models.deposit(graphics, kind, scale);
  } else if (kind === KIND.OIL) {
    drawOilSpring(graphics, radius, golden);
  } else {
    drawSteelBarStack(graphics, radius, golden);
  }

  if (!mined) return;
  if (kind === KIND.OIL) {
    const xr = radius * 0.45;
    gfxStrokePaths(graphics, [
      [[-xr, -xr], [xr, xr]],
      [[xr, -xr], [-xr, xr]],
    ], 2.5, 0xffffff, 0.95);
  } else {
    drawSteelMiningCracks(graphics, radius);
  }
}

const OIL_POOL_CIRCLES = [
  [-0.32, 0.33, 0.42], [0.18, 0.35, 0.46], [0.5, 0.28, 0.26],
];
const OIL_JET_CIRCLES = [
  [0, -0.58, 0.15], [-0.09, -0.22, 0.14], [0.11, 0.03, 0.13],
];
const OIL_DROPLETS = [
  [-0.42, -0.45, 0.12], [0.36, -0.36, 0.1], [-0.26, -0.73, 0.09],
  [0.22, -0.78, 0.08], [0.55, -0.08, 0.075],
];
const OIL_POOL_RECT = [-0.55, 0.12, 1.16, 0.36];
const OIL_JET_RECT = [-0.15, -0.58, 0.3, 0.95];

function drawOilCircles(g, circles, r, padding = 0) {
  for (const [x, y, radius] of circles) gfxCircle(g, r * x, r * y, r * radius + padding);
}

function drawPaddedRect(g, x, y, width, height, padding) {
  gfxRect(g, x - padding, y - padding, width + 2 * padding, height + 2 * padding);
}

function drawOilSpring(g, r, golden) {
  // Original drum fill area was roughly 1.514r². Scale the spring to 125%,
  // landing near 2.37r² so the gusher reads clearly at gameplay zoom.
  r *= 1.25;
  gfxStroke(g, 0);
  if (golden) {
    // Draw expanded copies of the artwork behind the original so the visible rim
    // follows the combined silhouette, including the individual droplets.
    for (const [padding, color] of [[1.55, 0x53340f], [1.05, 0xffcd54]]) {
      gfxFill(g, color);
      drawOilCircles(g, OIL_POOL_CIRCLES, r, padding);
      drawPaddedRect(g, ...OIL_POOL_RECT.map((value) => value * r), padding);
      drawPaddedRect(g, ...OIL_JET_RECT.map((value) => value * r), padding);
      drawOilCircles(g, OIL_JET_CIRCLES, r, padding);
      drawOilCircles(g, OIL_DROPLETS, r, padding);
    }
  }
  gfxFill(g, golden ? 0xbd812a : 0xffffff, 0.9);
  drawOilCircles(g, OIL_POOL_CIRCLES, r);
  drawPaddedRect(g, ...OIL_POOL_RECT.map((value) => value * r), 0);

  gfxFill(g, 0x0f1512, 0.98);
  gfxCircle(g, -r * 0.32, r * 0.33, r * 0.38);
  gfxCircle(g, r * 0.18, r * 0.35, r * 0.42);
  gfxCircle(g, r * 0.5, r * 0.28, r * 0.22);
  gfxRect(g, -r * 0.54, r * 0.12, r * 1.14, r * 0.34);

  gfxFill(g, COLORS.oil, 1);
  drawPaddedRect(g, ...OIL_JET_RECT.map((value) => value * r), 0);
  drawOilCircles(g, OIL_JET_CIRCLES, r);

  gfxFill(g, 0x263225, 0.72);
  gfxRect(g, r * 0.04, -r * 0.49, r * 0.08, r * 0.76);
  gfxCircle(g, r * 0.08, -r * 0.54, r * 0.06);
  gfxRect(g, -r * 0.44, r * 0.26, r * 0.78, r * 0.1);

  gfxFill(g, COLORS.oil, 0.96);
  drawOilCircles(g, OIL_DROPLETS, r);

  gfxFill(g, 0x0a0d0b, 0.58);
  gfxCircle(g, -r * 0.08, r * 0.38, r * 0.18);
  gfxCircle(g, r * 0.29, r * 0.31, r * 0.16);
  gfxNoFill(g);
}

const STEEL_BARS = [
  [-0.18, -0.16, 1.2, 0.26, 0.12, 0.96],
  [0.13, 0.09, 1.22, 0.27, 0.12, 1],
  [-0.05, 0.34, 1.24, 0.28, 0.13, 1],
];

function drawSteelBarStack(g, r, golden) {
  // Original crate fill area was 0.63 * (0.65² + 0.70² + 0.80²) = 0.978075r².
  // These front faces total 0.9886r², keeping the resource footprint in the same visual weight.
  drawSteelCastShadow(g, -r * 0.18, -r * 0.16, r * 1.2, r * 0.26, r * 0.08, 0.38);
  drawSteelCastShadow(g, r * 0.13, r * 0.09, r * 1.22, r * 0.27, r * 0.09, 0.44);
  drawSteelCastShadow(g, -r * 0.05, r * 0.34, r * 1.24, r * 0.28, r * 0.1, 0.5);
  if (golden) {
    for (const [padding, color] of [[1.8, 0x53340f], [1.2, 0xffcd54]]) {
      gfxFill(g, color);
      for (const [cx, cy, width, height] of STEEL_BARS) {
        drawPaddedRect(g, cx * r - (width * r) / 2, cy * r - (height * r) / 2, width * r, height * r, padding);
      }
    }
  }
  for (const [cx, cy, width, height, depth, alpha] of STEEL_BARS) {
    drawSteelBar(g, cx * r, cy * r, width * r, height * r, depth * r, alpha);
  }

  gfxStrokePaths(g, [
    [[-r * 0.72, -r * 0.17], [r * 0.32, -r * 0.17]],
    [[-r * 0.41, r * 0.08], [r * 0.65, r * 0.08]],
    [[-r * 0.62, r * 0.33], [r * 0.48, r * 0.33]],
  ], Math.max(1, r * 0.055), 0xd8d0b0, 0.58);
}

function drawSteelBar(g, cx, cy, width, height, depth, alpha) {
  const x = cx - width / 2;
  const y = cy - height / 2;
  const top = Math.max(1, height * 0.28);
  const side = Math.max(1, Math.min(depth, width * 0.12));
  const bottom = Math.max(1, height * 0.18);
  const seam = Math.max(0.75, height * 0.08);

  gfxStroke(g, 0);
  gfxFill(g, COLORS.steel, alpha);
  gfxRect(g, x, y, width, height);

  gfxFill(g, 0x8f876d, alpha * 0.94);
  gfxRect(g, x, y, width, top);

  gfxFill(g, 0x3f3d35, alpha * 0.9);
  gfxRect(g, x + width - side, y + top, side, height - top);

  gfxFill(g, 0x565144, alpha * 0.86);
  gfxRect(g, x, y + height - bottom, width, bottom);

  gfxFill(g, 0x24231f, alpha * 0.56);
  gfxRect(g, x, y, width, seam);
  gfxRect(g, x, y + height - seam, width, seam);
  gfxRect(g, x + width - seam, y, seam, height);

  gfxNoFill(g);
}

function drawSteelCastShadow(g, cx, cy, width, height, offset, alpha) {
  const x = cx - width / 2;
  const y = cy - height / 2;
  gfxStroke(g, 0);
  gfxFill(g, 0x0b0a08, alpha);
  gfxRect(g, x + offset, y + height, width * 0.9, Math.max(1, height * 0.22));
  gfxRect(g, x + width, y + offset, Math.max(1, offset * 0.75), height * 0.74);
  gfxNoFill(g);
}

function drawSteelMiningCracks(g, r) {
  const crackShadow = 0x050504;
  const crackHighlight = 0xb8ae8f;
  const cracks = [
    [[-r * 0.66, -r * 0.18], [-r * 0.54, -r * 0.1], [-r * 0.43, -r * 0.16]],
    [[-r * 0.2, -r * 0.2], [-r * 0.08, -r * 0.12], [r * 0.08, -r * 0.16]],
    [[-r * 0.28, r * 0.07], [-r * 0.13, r * 0.15], [r * 0.03, r * 0.1]],
    [[r * 0.23, r * 0.08], [r * 0.38, r * 0.16], [r * 0.55, r * 0.09]],
    [[-r * 0.48, r * 0.32], [-r * 0.32, r * 0.41], [-r * 0.14, r * 0.34]],
    [[r * 0.05, r * 0.31], [r * 0.22, r * 0.4], [r * 0.42, r * 0.33]],
  ];
  const highlights = cracks.map((path) => path.map(([x, y]) => [x - r * 0.016, y - r * 0.014]));

  gfxStrokePaths(g, cracks, Math.max(1.5, r * 0.085), crackShadow, 0.9);
  gfxStrokePaths(g, highlights, Math.max(0.75, r * 0.035), crackHighlight, 0.52);
}
