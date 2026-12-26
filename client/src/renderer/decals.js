import { craterLighting } from "./crater_lighting.js";
import { CraterWater } from "./crater_water.js";
import { craterRadius, stampCrater } from "./crater.js";
import { stampWreckage } from "./decals/wreckage.js";
import { stampScorch } from "./decals/scorch.js";
import { TERRAIN } from "../protocol.js";
import {
  mulberry32,
  normalizeColorNumber,
  rgba,
} from "./decals/selection.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { TankTreadLayer } from "./tank_tread_layer.js";

export const GROUND_DECAL_TEXTURE_WORLD_SCALE = 2;
const PERSPECTIVE_HYDRATION_BATCH_SIZE = 48;

const DECAL_CLASS_INFANTRY = "infantry";
const DECAL_CLASS_SCORCH = "scorch";
const DECAL_CLASS_BUILDING_SCORCH = "buildingScorch";
const DECAL_CLASS_MORTAR_BLAST = "mortarBlast";
const DECAL_CLASS_ARTILLERY_BLAST = "artilleryBlast";

const BLAST_SOIL = 0x493c29;
const BLAST_CHAR = 0x1d170e;
const MORTAR_BLAST_RADIUS_WORLD = 48;
const ARTILLERY_BLAST_RADIUS_WORLD = 64;
export class GroundDecalLayer {
  tick = 0;
  craters = new Map();
  wreckage = new Map();
  constructor({
    layer,
    falls = null,
    pixi = globalThis.PIXI,
    createCanvas = createWorkerSafeCanvas,
    downsample = GROUND_DECAL_TEXTURE_WORLD_SCALE,
    recordDiagnostic = null,
  } = {}) {
    this.layer = layer;
    this.falls = falls;
    this.pixi = pixi;
    this.createCanvas = createCanvas;
    this.downsample = downsample;
    this.recordDiagnostic = recordDiagnostic;
    this.canvas = null;
    this.ctx = null;
    this.texture = null;
    this.sprite = null;
    this.tankTreads = new TankTreadLayer({ layer, pixi, createCanvas, recordDiagnostic });
    this.totalStamped = 0;
    this.textureUpdateCount = 0;
    this._map = null;
    this._replacement = null;
    this._replacementQueue = null;
    this._replacementExpectedCount = 0;
  }

  resetForMap(map) {
    this.destroy();
    this._map = map;
    this.totalStamped = 0;
    this.textureUpdateCount = 0;
    if (!this.pixi?.Texture || !this.pixi?.Sprite || !this.layer) return false;
    const tileSize = Number.isFinite(map?.tileSize) ? map.tileSize : 32;
    const worldWidth = Math.max(1, (map?.width || 1) * tileSize);
    const worldHeight = Math.max(1, (map?.height || 1) * tileSize);
    this.canvas = this.createCanvas();
    this.canvas.width = Math.max(1, Math.ceil(worldWidth / this.downsample));
    this.canvas.height = Math.max(1, Math.ceil(worldHeight / this.downsample));
    this.ctx = this.canvas.getContext("2d", { alpha: true });
    if (!this.ctx) {
      this.canvas = null;
      return false;
    }
    // Keep durable ground marks off water, including the water-facing part of shoreline blasts.
    // Install once on the persistent context so live stamps and history rebuilds
    // share the same boundary without scanning terrain for every explosion.
    if (map?.terrain?.includes(TERRAIN.WATER)) {
      const scale = tileSize / this.downsample;
      this.ctx.beginPath();
      for (let y = 0; y < map.height; y += 1) {
        for (let x = 0; x < map.width; x += 1) {
          if (map.terrain[y * map.width + x] !== TERRAIN.WATER) {
            this.ctx.rect(x * scale, y * scale, scale, scale);
          }
        }
      }
      this.ctx.clip();
      this.ctx.beginPath();
    }
    this.ctx.imageSmoothingEnabled = false;
    this.texture = this.pixi.Texture.from(this.canvas);
    const soot = new this.pixi.Sprite(this.texture);
    soot.scale.set(this.downsample);
    this.sprite = new this.pixi.Container();
    this.sprite.addChild(soot);
    this.layer.addChild(this.sprite);
    this.craterLight = craterLighting(this.pixi, map);
    const weather = map.weatherCycle && !map.night && (!map.weather || map.weather === "clear")
      ? "rain" : map.weather;
    if (weather === "rain" || weather === "storm") {
      this.water = new CraterWater(this.pixi, this.sprite, weather);
    }
    this.tankTreads.resetForMap(map, this.wetSoil?.texture);
    this.recordDiagnostic?.("renderer.groundDecals.displayObjects", this.displayObjectCount());
    return true;
  }

  beginPerspectiveTransition(map = this._map) {
    if (!map) return false;
    this.falls?.reset();
    this._destroyReplacement();
    const replacement = new GroundDecalLayer({
      layer: this.layer,
      pixi: this.pixi,
      createCanvas: this.createCanvas,
      downsample: this.downsample,
      recordDiagnostic: this.recordDiagnostic,
    });
    replacement.wetSoil = this.wetSoil;
    replacement.wreckageAtlas = this.wreckageAtlas;
    if (!replacement.resetForMap(map)) {
      replacement.destroy();
      return false;
    }
    replacement.craterLight = this.craterLight;
    replacement.setVisible(false);
    this._replacement = replacement;
    this._replacementQueue = null;
    this._replacementExpectedCount = 0;
    this.recordDiagnostic?.("renderer.groundDecals.perspectiveTransitionStarted", 1);
    return true;
  }

  setVisible(visible) {
    if (this.sprite) this.sprite.visible = !!visible;
    this.tankTreads.setVisible(visible);
  }

  completePerspectiveTransition() {
    if (!this._replacement || this._replacementQueue?.length) return false;
    this._adoptReplacement();
    this.recordDiagnostic?.("renderer.groundDecals.perspectiveTransitionCompleted", 1);
    return true;
  }

  stampBatch(decals, { onError = null, fog = null } = {}) {
    if (this._replacement) {
      this._replacement.tick = this.tick;
      return this._hydrateReplacement(decals, { onError, fog });
    }
    return this._stampBatchNow(decals, { onError, fog });
  }

  _stampBatchNow(decals, { onError = null, fog = null } = {}) {
    if (!this.ctx || !Array.isArray(decals) || decals.length === 0) return 0;
    const trails = [];
    const ordinary = [];
    for (const decal of decals) {
      if (decal?.decalClass === "tankTreads") {
        trails.push(decal);
        continue;
      }
      // A wreck needs the last live pose, even if the surface isn't ready to stamp yet.
      if (decal?.decalClass === DECAL_CLASS_SCORCH && decal.deathEntityId != null) {
        this.falls?.start(decal);
      }
      ordinary.push(decal);
    }
    const trailStamped = this.tankTreads.stampAuthoritativeTrails(trails, fog);
    if (ordinary.length === 0) return trailStamped;
    return trailStamped + this._stampSurface(ordinary, onError);
  }

  _hydrateReplacement(decals, { onError = null, fog = null } = {}) {
    if (!Array.isArray(decals) || decals.length === 0) return 0;
    if (this._replacementQueue === null) {
      this._replacementQueue = [...decals];
      this._replacementExpectedCount = decals.length;
      this.recordDiagnostic?.("renderer.groundDecals.perspectiveHydrationQueued", decals.length);
    } else if (decals.length > this._replacementExpectedCount) {
      // Durable worker batches are cumulative until the renderer acknowledges their revision.
      // Preserve work already stamped into the hidden surface while extending its remaining tail
      // when deaths arrive during a multi-frame perspective hydration.
      this._replacementQueue.push(...decals.slice(this._replacementExpectedCount));
      this.recordDiagnostic?.(
        "renderer.groundDecals.perspectiveHydrationQueued",
        decals.length - this._replacementExpectedCount,
      );
      this._replacementExpectedCount = decals.length;
    }
    const batch = this._replacementQueue.splice(0, PERSPECTIVE_HYDRATION_BATCH_SIZE);
    const stamped = this._replacement._stampBatchNow(batch, { onError, fog });
    if (stamped !== batch.length || this._replacementQueue.length > 0) return 0;
    const completed = this._replacementExpectedCount;
    this._adoptReplacement();
    this.recordDiagnostic?.("renderer.groundDecals.perspectiveTransitionCompleted", 1);
    return completed;
  }

  _stampSurface(decals, onError) {
    this.recordDiagnostic?.("renderer.groundDecals.pending", decals.length);
    const dirtyChunks = new Set();
    let stamped = 0;
    for (const decal of decals) {
      try {
        // A fall needs a live pose. The ground mark also survives repairs and replay seeks.
        if (!stampGroundDecal(this.ctx, decal, this.downsample)) {
          this.recordDiagnostic?.("renderer.groundDecals.skipped", 1);
          continue;
        }
        stamped += 1;
        if (isBlastDecalClass(decal.decalClass)) stampCrater(this, decal, dirtyChunks);
        if (decal.decalClass === DECAL_CLASS_SCORCH || decal.decalClass === DECAL_CLASS_BUILDING_SCORCH) {
          stampWreckage(this, decal, dirtyChunks);
        }
        if (decal.decalClass === DECAL_CLASS_INFANTRY && decal.animateInfantryDeath === true) {
          this.falls?.start(decal);
        }
      } catch (err) {
        this.recordDiagnostic?.("renderer.groundDecals.skipped", 1);
        onError?.("groundDecal", err);
      }
    }
    if (stamped > 0) {
      this.water?.flush();
      for (const texture of dirtyChunks) updateTexture(texture);
      updateTexture(this.texture);
      this.textureUpdateCount += 1;
      this.recordDiagnostic?.("renderer.groundDecals.textureUpdates", 1);
    }
    this.totalStamped += stamped;
    if (stamped > 0) this.recordDiagnostic?.("renderer.groundDecals.stamped", stamped);
    return stamped;
  }

  displayObjectCount() {
    return Array.isArray(this.layer?.children) ? this.layer.children.length : 0;
  }

  diagnostics() {
    const transition = this._replacement;
    return {
      totalStamped: this.totalStamped,
      pendingDecals: this._replacementQueue?.length || 0,
      textureUpdateCount: this.textureUpdateCount,
      textureWidth: this.canvas?.width || 0,
      textureHeight: this.canvas?.height || 0,
      downsample: this.downsample,
      craterChunks: this.craters.size,
      layerChildCount: this.displayObjectCount(),
      assetStatus: "idle",
      perspectiveTransition: transition ? {
        pendingRecords: this._replacementQueue?.length || 0,
        expectedRecords: this._replacementExpectedCount,
      } : null,
      tankTreads: this.tankTreads.diagnostics(),
    };
  }

  updateCraterVisibility(bounds) {
    // Keep stamping offscreen impacts. Only skip drawing whole chunks outside
    // the padded ground sheet so a camera jump reveals their complete history.
    for (const chunk of this.craters.values()) {
      chunk.mesh.visible = !bounds || !(chunk.right < bounds.left || chunk.x > bounds.right ||
        chunk.bottom < bounds.top || chunk.y > bounds.bottom);
    }
  }

  stampLiveTankTreads(entities, fog = null) {
    if (this._replacement) {
      return this._replacement.tankTreads.stampVisibleTankPoses(entities);
    }
    return this.tankTreads.revealAuthoritativeTrails(fog) +
      this.tankTreads.stampVisibleTankPoses(entities);
  }

  destroy() {
    this.falls?.reset();
    this._destroyReplacement();
    this._destroySurface();
    this._map = null;
  }

  _destroySurface() {
    this.water?.destroy();
    this.water = null;
    for (const { mesh } of this.craters.values()) {
      mesh.geometry.destroy(true);
      mesh.shader.destroy();
    }
    this.craters.clear();
    this.wreckage.clear();
    this.tankTreads.destroy();
    if (this.sprite) {
      if (this.sprite.parent && typeof this.sprite.parent.removeChild === "function") {
        this.sprite.parent.removeChild(this.sprite);
      }
      this.sprite.destroy?.({ children: true, texture: true, textureSource: true });
      this.sprite = null;
    } else if (this.texture) {
      this.texture.destroy?.(true);
      this.texture.source?.destroy?.();
    }
    this.texture = null;
    if (this.ctx && this.canvas) {
      this.ctx.clearRect?.(0, 0, this.canvas.width || 0, this.canvas.height || 0);
    }
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    this.ctx = null;
    this.canvas = null;
  }

  _destroyReplacement() {
    const replacement = this._replacement;
    this._replacement = null;
    this._replacementQueue = null;
    this._replacementExpectedCount = 0;
    replacement?.destroy();
  }

  _adoptReplacement() {
    const replacement = this._replacement;
    if (!replacement) return;
    replacement.setVisible(true);
    this._replacement = null;
    this._replacementQueue = null;
    this._replacementExpectedCount = 0;
    this._destroySurface();
    for (const key of [
      "canvas", "ctx", "texture", "sprite", "craters", "wreckage", "water",
      "tankTreads", "totalStamped", "textureUpdateCount", "_map",
    ]) {
      this[key] = replacement[key];
    }
  }
}

export function _initGroundDecalsForMap(map) {
  this._groundDecals?.resetForMap(map);
}

export function _drawGroundDecals(source, { fog = null } = {}) {
  if (!this._groundDecals) return 0;
  if (!this._groundDecals.ctx) return 0;
  const decals = Array.isArray(source)
    ? source
    : typeof source?.consumePendingGroundDecals === "function"
      ? source.consumePendingGroundDecals()
      : [];
  return this._groundDecals.stampBatch(decals, {
    onError: (label, err) => this._recordRenderError?.(label, err),
    fog,
  });
}

export function stampGroundDecal(ctx, decal, downsample = GROUND_DECAL_TEXTURE_WORLD_SCALE) {
  if (!ctx || !decal || !Number.isFinite(decal.x) || !Number.isFinite(decal.y)) return false;
  if (decal.decalClass === DECAL_CLASS_SCORCH || decal.decalClass === DECAL_CLASS_BUILDING_SCORCH) {
    return stampScorch(ctx, decal, downsample);
  }
  if (decal.decalClass !== DECAL_CLASS_INFANTRY && !isBlastDecalClass(decal.decalClass)) return false;
  const rng = mulberry32(decal.seed || decal.id || 1);
  const x = decal.x / downsample;
  const y = decal.y / downsample;
  const facing = Number.isFinite(decal.facing) ? decal.facing : seededAngle(rng);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(facing);
  const variantScale = 0.92 + rng() * 0.18;
  ctx.scale(variantScale, variantScale);
  if (decal.decalClass === DECAL_CLASS_INFANTRY) {
    stampInfantry(ctx, decal, rng, downsample);
  } else {
    stampDisturbedSoil(ctx, decal, downsample);
    stampBlast(ctx, decal, rng, downsample);
  }
  ctx.restore();
  return true;
}

function stampInfantry(ctx, decal, rng, downsample) {
  const color = normalizeColorNumber(decal.color);
  const blobs = 3 + ((decal.variant ?? 0) % 3);
  for (let i = 0; i < blobs; i += 1) {
    const angle = seededAngle(rng);
    const dist = (1.5 + rng() * 7) / downsample;
    const rx = (5 + rng() * 7) / downsample;
    const ry = (3 + rng() * 5) / downsample;
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist * 0.7;
    drawEllipse(ctx, x, y, rx, ry, seededAngle(rng), rgba(color, 0.28 + rng() * 0.18));
  }
  drawEllipse(ctx, 0, 0, 6 / downsample, 3 / downsample, seededAngle(rng), rgba(0x120908, 0.22));
}

function stampDisturbedSoil(ctx, decal, downsample) {
  // Broad, translucent disturbed soil accumulates between nearby impacts.
  // Keep the original fragmentation pattern independent of the extra clods.
  const rng = mulberry32((decal.seed || decal.id || 1) ^ 0x36b81c2);
  const radius = craterRadius(decal) / downsample;
  const groups = decal.decalClass === DECAL_CLASS_ARTILLERY_BLAST ? 12 : 8;
  // Feather the burn through the grass, strongest immediately beneath the lip.
  for (let i = 0; i < 5; i++) {
    const extent = radius * (1.1 + i * 0.26);
    drawEllipse(ctx, 0, 0, extent, extent * 0.93, i, rgba(0x151512, 0.23 - i * 0.043));
  }
  for (let i = 0; i < groups; i++) {
    const angle = rng() * Math.PI * 2;
    const distance = radius * (0.93 + rng() * 0.64);
    const x = Math.cos(angle) * distance, y = Math.sin(angle) * distance;
    drawEllipse(ctx, x, y, radius * (0.34 + 0.4 * rng()), radius * 0.28,
      angle, rgba(0x393124, 0.21 + 0.24 * rng()));
    for (let j = 0; j < 3; j++) {
      const spread = radius * (rng() - 0.5);
      const reach = distance + rng() * radius * 0.94;
      const size = 0.48 + 0.82 * rng();
      drawEllipse(ctx, Math.cos(angle) * reach - Math.sin(angle) * spread,
        Math.sin(angle) * reach + Math.cos(angle) * spread, size, size * 0.73,
        angle, rgba(j === 0 ? 0x94815d : 0x342b20, 0.36 + 0.42 * rng()));
    }
  }
}

function stampBlast(ctx, decal, rng, downsample) {
  const artillery = decal.decalClass === DECAL_CLASS_ARTILLERY_BLAST;
  const defaultRadius = artillery ? ARTILLERY_BLAST_RADIUS_WORLD : MORTAR_BLAST_RADIUS_WORLD;
  const worldRadius = Number.isFinite(decal.radiusWorld) && decal.radiusWorld > 0
    ? decal.radiusWorld
    : defaultRadius;
  const radius = worldRadius / downsample;
  const coreRadius = radius * (artillery ? 0.32 : 0.2);
  const rayCount = artillery ? 14 : 9;
  const maxRay = radius * (artillery ? 1 : 1.02);

  for (let i = 0; i < rayCount; i += 1) {
    const angle = (i / rayCount) * Math.PI * 2 + (rng() - 0.5) * 0.26;
    const length = maxRay * (0.6 + rng() * 0.4);
    const start = coreRadius * (0.62 + rng() * 0.28);
    const rootWidth = coreRadius * (0.32 + rng() * 0.22);
    const tipWidth = Math.max(0.4, rootWidth * (0.16 + rng() * 0.16));
    const axisX = Math.cos(angle);
    const axisY = Math.sin(angle);
    const normalX = -axisY;
    const normalY = axisX;
    ctx.fillStyle = rgba(BLAST_SOIL, artillery ? 0.32 : 0.3);
    fillPolygon(ctx, [
      [axisX * start + normalX * rootWidth, axisY * start + normalY * rootWidth],
      [axisX * length + normalX * tipWidth, axisY * length + normalY * tipWidth],
      [axisX * length * (0.88 + rng() * 0.08), axisY * length * (0.88 + rng() * 0.08)],
      [axisX * start - normalX * rootWidth, axisY * start - normalY * rootWidth],
    ]);
    if (i % 3 !== 1) {
      const charLength = length * (0.48 + rng() * 0.24);
      ctx.fillStyle = rgba(BLAST_CHAR, artillery ? 0.5 : 0.46);
      fillPolygon(ctx, [
        [axisX * (start * 0.45) + normalX * rootWidth * 0.42, axisY * (start * 0.45) + normalY * rootWidth * 0.42],
        [axisX * charLength + normalX * tipWidth * 0.45, axisY * charLength + normalY * tipWidth * 0.45],
        [axisX * charLength - normalX * tipWidth * 0.45, axisY * charLength - normalY * tipWidth * 0.45],
        [axisX * (start * 0.45) - normalX * rootWidth * 0.42, axisY * (start * 0.45) - normalY * rootWidth * 0.42],
      ]);
    }
  }

  ctx.fillStyle = rgba(BLAST_SOIL, 0.4);
  fillIrregularBlast(ctx, coreRadius * 1.12, artillery ? 15 : 12, rng, 0.77, 1.11);
  ctx.fillStyle = rgba(BLAST_CHAR, artillery ? 0.54 : 0.5);
  fillIrregularBlast(ctx, coreRadius * 0.8, artillery ? 13 : 10, rng, 0.74, 1.08);
  ctx.fillStyle = rgba(0x0a0a08, 0.42);
  fillIrregularBlast(ctx, coreRadius * 0.42, artillery ? 10 : 8, rng, 0.73, 1.06);

  const flecks = artillery ? 19 : 11;
  for (let i = 0; i < flecks; i += 1) {
    const angle = rng() * Math.PI * 2;
    const distance = coreRadius * (1.12 + rng() * (artillery ? 1.85 : 1.3));
    ctx.fillStyle = i % 3 === 0 ? rgba(BLAST_CHAR, 0.46) : rgba(BLAST_SOIL, 0.3);
    ctx.beginPath();
    ctx.arc(
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      0.25 + rng() * (artillery ? 0.62 : 0.42),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

function fillIrregularBlast(ctx, radius, points, rng, minScale, maxScale) {
  const vertices = [];
  for (let i = 0; i < points; i += 1) {
    const angle = (i / points) * Math.PI * 2;
    const distance = radius * (minScale + rng() * (maxScale - minScale));
    vertices.push([Math.cos(angle) * distance, Math.sin(angle) * distance]);
  }
  fillPolygon(ctx, vertices);
}

function fillPolygon(ctx, points) {
  if (!Array.isArray(points) || points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fill();
}

function drawEllipse(ctx, x, y, rx, ry, rotation, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  if (typeof ctx.ellipse === "function") {
    ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
  } else {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.scale(rx, ry);
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.restore();
  }
  ctx.fill();
}

function updateTexture(texture) {
  texture?.source?.update?.();
}

function isBlastDecalClass(decalClass) {
  return decalClass === DECAL_CLASS_MORTAR_BLAST || decalClass === DECAL_CLASS_ARTILLERY_BLAST;
}

function seededAngle(rng) {
  return (rng() * 2 - 1) * Math.PI;
}
