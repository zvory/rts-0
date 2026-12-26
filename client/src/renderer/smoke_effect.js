import { gfxFill, gfxNoFill, gfxPoly, gfxStroke } from "./native_graphics.js";
import { finiteNumber, rendererVisualNow } from "./shared.js";

const SMOKE_RING_BILLOWS = [
  [-0.54, -0.18, 0.43, 0.74, 0x4d4d50, 0.31],
  [-0.45, -0.38, 0.34, 0.68, 0x626266, 0.23],
  [-0.28, -0.49, 0.39, 0.69, 0x707073, 0.25],
  [0.0, -0.58, 0.33, 0.76, 0x8a8a8d, 0.2],
  [0.18, -0.47, 0.45, 0.8, 0x5c5c60, 0.3],
  [0.42, -0.36, 0.35, 0.66, 0x727276, 0.22],
  [0.52, -0.16, 0.4, 0.72, 0x848487, 0.22],
  [0.59, 0.08, 0.32, 0.79, 0x57575b, 0.25],
  [0.44, 0.3, 0.46, 0.75, 0x66666a, 0.28],
  [0.25, 0.49, 0.34, 0.67, 0x8d8d90, 0.19],
  [0.02, 0.52, 0.42, 0.7, 0x77777b, 0.24],
  [-0.25, 0.5, 0.35, 0.81, 0x5e5e62, 0.24],
  [-0.44, 0.34, 0.4, 0.78, 0x555559, 0.29],
  [-0.59, 0.09, 0.33, 0.71, 0x7d7d80, 0.21],
];
const SMOKE_CORE_BILLOWS = [
  [-0.2, -0.08, 0.62, 0.64, 0x3f3f43, 0.38],
  [0.22, 0.04, 0.58, 0.58, 0x6c6c70, 0.3],
  [-0.02, 0.22, 0.5, 0.52, 0x8b8b8e, 0.22],
  [0.08, -0.28, 0.46, 0.46, 0xa0a0a2, 0.17],
];

// Calibrate stacked polygon opacity to the sampled center transmission.
const CENTER_TRANSMISSION = 0.43;
const TRANSMISSION_REDUCTION = 0.45;
const DENSITY = Math.log(CENTER_TRANSMISSION * (1 - TRANSMISSION_REDUCTION))
  / Math.log(CENTER_TRANSMISSION);

function elevatedOpacity(alpha) {
  return 1 - (1 - alpha) ** DENSITY;
}

const ELEVATED_BILLOW_COUNT = 48;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const ELEVATED_SMOKE_GRAYS = [0x4d4d50, 0x5e5e62, 0x6c6c70, 0x77777b, 0x848487, 0x8b8b8e];

function smokeHash(seed) {
  const n = Math.sin(seed * 12.9898) * 43758.5453;
  return n - Math.floor(n);
}

function drawSmokeBillow(g, cx, cy, radius, sides, phase, seed, color, alpha) {
  const points = [];
  const twist = phase * 0.00018 * (smokeHash(seed + 11) > 0.5 ? 1 : -1);
  for (let i = 0; i < sides; i++) {
    const t = i / sides;
    const a = t * Math.PI * 2 + twist;
    const jitter =
      0.86 +
      smokeHash(seed + i * 5.17) * 0.18 +
      Math.sin(phase * 0.0012 + seed + i * 1.8) * 0.025;
    points.push(cx + Math.cos(a) * radius * jitter, cy + Math.sin(a) * radius * jitter);
  }
  gfxFill(g, color, alpha);
  gfxPoly(g, points);
  gfxNoFill(g);
}

function layerProjection(renderer) {
  const angle = renderer._mapTiltDegrees * Math.PI / 180;
  if (!angle) return null;
  const { width, height } = renderer.app.renderer.screen;
  const zoom = renderer.world.scale.x;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  // The tilted battlefield renders to a 2× overscan target. Treat each contour
  // as a horizontal slice at height z and find its equivalent on that target.
  return {
    centerX: (width - renderer.world.x) / zoom,
    centerY: (height - renderer.world.y) / zoom,
    sin,
    cos,
    rise: sin / cos,
    focalDepth: height * 3 * cos / zoom,
  };
}

function drawElevatedSmoke(g, smoke, radius, phase, seed, projection) {
  const billows = [];
  const addContour = (ox, oy, height, size, drift, color, alpha, sides, sampleSeed) => {
    const clock = phase * 0.00105 * drift + sampleSeed;
    const x = smoke.x + (ox + Math.cos(clock * 0.51) * 0.04) * radius;
    const y = smoke.y + (oy + Math.sin(clock * 0.44) * 0.035) * radius;
    const z = (height + Math.sin(clock) * height * 0.25) * radius;
    const scale = 1 / (1 - z / projection.focalDepth);
    const depth = (y - smoke.y) * projection.sin + z * projection.cos;
    billows.push({
      x: projection.centerX + (x - projection.centerX) * scale,
      y: projection.centerY + (y - projection.centerY - z * projection.rise) * scale,
      radius: radius * size * scale * (1 + Math.sin(clock + 1.7) * 0.06),
      depth, sides, phase: phase * drift, seed: sampleSeed, color, alpha,
    });
  };

  drawSmokeBillow(g, smoke.x, smoke.y, radius * 0.98, 13, phase * 0.72, seed, 0x262629, elevatedOpacity(0.27));
  const rotation = smokeHash(seed + 23) * Math.PI * 2;
  for (let i = 0; i < ELEVATED_BILLOW_COUNT; i++) {
    const billowSeed = seed + 31 + i * 3.73;
    // Increase radius with the square root of area fraction so each billow
    // covers a similar share of the disk, including at the center.
    const radialFraction = Math.sqrt((i + 0.5) / ELEVATED_BILLOW_COUNT);
    const spread = 0.82 * radialFraction;
    const angle = rotation + i * GOLDEN_ANGLE + 0.13 * (smokeHash(billowSeed) - 0.5);
    const height = 0.06 + (0.50 - 0.20 * radialFraction) * smokeHash(billowSeed + 1);
    const size = 0.21 + 0.05 * smokeHash(billowSeed + 2);
    const drift = 0.55 + 0.4 * smokeHash(billowSeed + 3);
    const gray = Math.floor(smokeHash(billowSeed + 4) * ELEVATED_SMOKE_GRAYS.length);
    const alpha = 0.15 + 0.05 * smokeHash(billowSeed + 5);
    addContour(Math.cos(angle) * spread, Math.sin(angle) * spread,
      height, size, drift, ELEVATED_SMOKE_GRAYS[gray], elevatedOpacity(alpha), 7, billowSeed);
  }

  billows.sort((a, b) => a.depth - b.depth);
  for (const billow of billows) {
    drawSmokeBillow(g, billow.x, billow.y, billow.radius, billow.sides,
      billow.phase, billow.seed, billow.color, billow.alpha);
  }
}

export function _drawSmokes(state) {
  const smokes = state?.smokes;
  if (!Array.isArray(smokes) || smokes.length === 0) return;
  const g = this._smokeGfx;
  if (!g) return;
  const ts = (this._map && this._map.tileSize) || 32;
  const now = rendererVisualNow(this);
  const projection = layerProjection(this);
  gfxStroke(g, 0, 0x000000, 0);
  for (const smoke of smokes) {
    if (!finiteNumber(smoke.x) || !finiteNumber(smoke.y)) continue;
    const r = Math.max(8, (smoke.radiusTiles || 0) * ts);
    this._night?.smokes.push({ x: smoke.x, y: smoke.y, radius: r });
    const base = (smoke.id || 1) * 17.31;
    const phase = now + base * 83;
    if (projection) {
      drawElevatedSmoke(g, smoke, r, phase, base, projection);
      continue;
    }

    // Low-poly overlapping gray billows: readable tactical radius, no hard outline.
    drawSmokeBillow(g, smoke.x, smoke.y, r * 0.98, 13, phase * 0.72, base, 0x262629, 0.34);
    for (let i = 0; i < SMOKE_RING_BILLOWS.length; i++) {
      const [ox, oy, scale, drift, color, alpha] = SMOKE_RING_BILLOWS[i];
      const seed = base + i * 3.73;
      const dx = (Math.sin(phase * 0.00035 + seed) * 0.025 + ox) * r;
      const dy = (Math.cos(phase * 0.00032 + seed * 1.4) * 0.025 + oy) * r;
      drawSmokeBillow(
        g,
        smoke.x + dx,
        smoke.y + dy,
        r * scale,
        7,
        phase * drift,
        seed,
        color,
        alpha,
      );
    }
    for (let i = 0; i < SMOKE_CORE_BILLOWS.length; i++) {
      const [ox, oy, scale, drift, color, alpha] = SMOKE_CORE_BILLOWS[i];
      const seed = base + 41 + i * 4.91;
      const dx = (Math.sin(phase * 0.00042 + seed) * 0.04 + ox) * r;
      const dy = (Math.cos(phase * 0.00039 + seed * 1.3) * 0.04 + oy) * r;
      drawSmokeBillow(
        g,
        smoke.x + dx,
        smoke.y + dy,
        r * scale,
        8,
        phase * drift,
        seed,
        color,
        alpha,
      );
    }
  }
}
