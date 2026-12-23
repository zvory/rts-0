import { stampCrater } from "./crater.js";
import { STATS } from "../config.js";
import { KIND, TERRAIN } from "../protocol.js";
import {
  mulberry32,
  normalizeColorNumber,
  rgba,
} from "./decals/selection.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { TankTreadLayer } from "./tank_tread_layer.js";

export const GROUND_DECAL_TEXTURE_WORLD_SCALE = 4;
const PERSPECTIVE_HYDRATION_BATCH_SIZE = 48;

const DECAL_CLASS_INFANTRY = "infantry";
const DECAL_CLASS_SCORCH = "scorch";
const DECAL_CLASS_BUILDING_SCORCH = "buildingScorch";
const DECAL_CLASS_MORTAR_BLAST = "mortarBlast";
const DECAL_CLASS_ARTILLERY_BLAST = "artilleryBlast";
const SCORCH_DARK = 0x070706;
const SCORCH_ASH = 0x181816;
const BLAST_SOIL = 0x5a4024;
const BLAST_CHAR = 0x1d170e;
const MORTAR_BLAST_RADIUS_WORLD = 48;
const ARTILLERY_BLAST_RADIUS_WORLD = 64;
export class GroundDecalLayer {
  craters = new Map();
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
    this.tankTreads.resetForMap(map);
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
    if (!replacement.resetForMap(map)) {
      replacement.destroy();
      return false;
    }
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
    const dirtyCraters = new Set();
    let stamped = 0;
    for (const decal of decals) {
      try {
        // A fall needs a live pose. The ground mark also survives repairs and replay seeks.
        if (!stampGroundDecal(this.ctx, decal, this.downsample)) {
          this.recordDiagnostic?.("renderer.groundDecals.skipped", 1);
          continue;
        }
        stamped += 1;
        if (isBlastDecalClass(decal.decalClass)) stampCrater(this, decal, dirtyCraters);
        if (decal.decalClass === DECAL_CLASS_INFANTRY && decal.animateInfantryDeath === true) {
          this.falls?.start(decal);
        }
      } catch (err) {
        this.recordDiagnostic?.("renderer.groundDecals.skipped", 1);
        onError?.("groundDecal", err);
      }
    }
    if (stamped > 0) {
      for (const texture of dirtyCraters) updateTexture(texture);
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
    this.craters.clear();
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
      "canvas", "ctx", "texture", "sprite", "craters",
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

function stampBuildingScorch(ctx, decal, downsample) {
  if (!ctx || !Number.isFinite(decal?.x) || !Number.isFinite(decal?.y)) return false;
  if (!Number.isFinite(decal.footprintWidth) || decal.footprintWidth <= 0) return false;
  if (!Number.isFinite(decal.footprintHeight) || decal.footprintHeight <= 0) return false;

  const width = decal.footprintWidth / downsample;
  const height = decal.footprintHeight / downsample;
  const x = decal.x / downsample - width / 2;
  const y = decal.y / downsample - height / 2;
  const rng = mulberry32(decal.seed || decal.id || 1);
  const edgeX = clamp(width * (0.09 + rng() * 0.04), 1, width * 0.24);
  const edgeY = clamp(height * (0.09 + rng() * 0.04), 1, height * 0.24);
  const coreAlpha = 0.48 + rng() * 0.08;
  ctx.save();
  stampFeatheredBuildingScorch(ctx, x, y, width, height, edgeX, edgeY, coreAlpha, rng);
  stampBuildingScorchAsh(ctx, x, y, width, height, edgeX, edgeY, decal, rng);
  ctx.restore();
  return true;
}

function stampFeatheredBuildingScorch(ctx, x, y, width, height, edgeX, edgeY, coreAlpha, rng) {
  stampBuildingScorchSootEdge(ctx, x, y, width, height, edgeX, edgeY, rng);
  const coreX = x + edgeX;
  const coreY = y + edgeY;
  const coreWidth = width - edgeX * 2;
  const coreHeight = height - edgeY * 2;
  ctx.fillStyle = rgba(SCORCH_DARK, coreAlpha * 0.86);
  ctx.fillRect(coreX, coreY, coreWidth, coreHeight);
  stampBuildingScorchEdgeBites(ctx, coreX, coreY, coreWidth, coreHeight, rng);
}

function stampBuildingScorchSootEdge(ctx, x, y, width, height, edgeX, edgeY, rng) {
  const fragmentCount = 16 + Math.floor(rng() * 7);
  for (let index = 0; index < fragmentCount; index += 1) {
    const side = Math.floor(rng() * 4);
    const fragmentWidth = Math.max(1, width * (0.025 + rng() * 0.065));
    const fragmentHeight = Math.max(1, height * (0.025 + rng() * 0.065));
    let fragmentX = x + rng() * Math.max(0, width - fragmentWidth);
    let fragmentY = y + rng() * Math.max(0, height - fragmentHeight);
    if (side === 0) fragmentY = y + rng() * edgeY * 1.5;
    else if (side === 1) fragmentX = x + width - fragmentWidth - rng() * edgeX * 1.5;
    else if (side === 2) fragmentY = y + height - fragmentHeight - rng() * edgeY * 1.5;
    else fragmentX = x + rng() * edgeX * 1.5;
    ctx.fillStyle = rgba(SCORCH_DARK, 0.04 + rng() * 0.1);
    ctx.fillRect(fragmentX, fragmentY, fragmentWidth, fragmentHeight);
  }
}

function stampBuildingScorchEdgeBites(ctx, x, y, width, height, rng) {
  const biteCount = 8 + Math.floor(rng() * 5);
  ctx.globalCompositeOperation = "destination-out";
  for (let index = 0; index < biteCount; index += 1) {
    const side = Math.floor(rng() * 4);
    const biteWidth = Math.max(1, width * (0.05 + rng() * 0.08));
    const biteHeight = Math.max(1, height * (0.05 + rng() * 0.08));
    let biteX = x + rng() * Math.max(0, width - biteWidth);
    let biteY = y + rng() * Math.max(0, height - biteHeight);
    if (side === 0) biteY = y;
    else if (side === 1) biteX = x + width - biteWidth;
    else if (side === 2) biteY = y + height - biteHeight;
    else biteX = x;
    ctx.fillStyle = rgba(0x000000, 0.16 + rng() * 0.28);
    ctx.fillRect(biteX, biteY, biteWidth, biteHeight);
  }
  ctx.globalCompositeOperation = "source-over";
}

function stampBuildingScorchAsh(ctx, x, y, width, height, edgeX, edgeY, decal, rng) {
  const innerX = x + edgeX * (1.45 + rng() * 0.25);
  const innerY = y + edgeY * (1.45 + rng() * 0.25);
  const innerWidth = Math.max(1, width - (innerX - x) * 2);
  const innerHeight = Math.max(1, height - (innerY - y) * 2);
  const fragmentCount = 7 + ((decal.variant || 0) % 3);
  for (let index = 0; index < fragmentCount; index += 1) {
    const fragmentWidth = Math.max(1, innerWidth * (0.1 + rng() * 0.15));
    const fragmentHeight = Math.max(1, innerHeight * (0.08 + rng() * 0.14));
    const fragmentX = innerX + rng() * Math.max(0, innerWidth - fragmentWidth);
    const fragmentY = innerY + rng() * Math.max(0, innerHeight - fragmentHeight);
    ctx.fillStyle = rgba(index % 3 === 0 ? SCORCH_DARK : SCORCH_ASH, 0.07 + rng() * 0.1);
    ctx.fillRect(fragmentX, fragmentY, fragmentWidth, fragmentHeight);
  }
}

export function stampGroundDecal(ctx, decal, downsample = GROUND_DECAL_TEXTURE_WORLD_SCALE) {
  if (decal?.decalClass === DECAL_CLASS_BUILDING_SCORCH) {
    return stampBuildingScorch(ctx, decal, downsample);
  }
  if (!ctx || !decal || !Number.isFinite(decal.x) || !Number.isFinite(decal.y)) return false;
  if (
    decal.decalClass !== DECAL_CLASS_INFANTRY &&
    decal.decalClass !== DECAL_CLASS_SCORCH &&
    !isBlastDecalClass(decal.decalClass)
  ) {
    return false;
  }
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
  } else if (decal.decalClass === DECAL_CLASS_SCORCH) {
    stampScorch(ctx, decal, rng, downsample);
  } else {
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

function stampScorch(ctx, decal, rng, downsample) {
  const color = normalizeColorNumber(decal.color);
  const stat = STATS[decal.kind] || {};
  const body = stat.body || {};
  const isTank = decal.kind === KIND.TANK;
  const lengthScale = isTank ? 1.65 : 1;
  const widthScale = isTank ? 1.38 : 1;
  const length = Math.max(22, body.length || (stat.size || 16) * 2.4) * lengthScale / downsample;
  const width = Math.max(12, body.width || (stat.size || 16) * 1.25) * widthScale / downsample;
  const char = 0.8 + rng() * 0.16;
  if (isTank) {
    ctx.fillStyle = rgba(0x070706, 0.12);
    irregularHullPath(ctx, length * char * 1.14, width * 1.14 * (0.9 + rng() * 0.18), rng);
    ctx.fill();
    ctx.fillStyle = rgba(0x070706, 0.18);
    irregularHullPath(ctx, length * char * 1.07, width * 1.07 * (0.9 + rng() * 0.18), rng);
    ctx.fill();
  }
  ctx.fillStyle = rgba(0x070706, isTank ? 0.5 : 0.36);
  irregularHullPath(ctx, length * char, width * (0.9 + rng() * 0.18), rng);
  ctx.fill();
  ctx.fillStyle = rgba(0x181816, isTank ? 0.2 : 0.14);
  irregularHullPath(ctx, length * 0.76, width * 0.7, rng);
  ctx.fill();

  const chips = 2 + (decal.variant % 3);
  ctx.fillStyle = rgba(color, isTank ? 0.3 : 0.22);
  for (let i = 0; i < chips; i += 1) {
    const px = (-length * 0.35) + rng() * length * 0.7;
    const py = (-width * 0.32) + rng() * width * 0.64;
    const chipW = Math.max(1, (3 + rng() * 7) / downsample);
    const chipH = Math.max(1, (2 + rng() * 4) / downsample);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((rng() - 0.5) * 0.8);
    ctx.fillRect(-chipW / 2, -chipH / 2, chipW, chipH);
    ctx.restore();
  }
}

function irregularHullPath(ctx, length, width, rng) {
  const halfL = length / 2;
  const halfW = width / 2;
  const jitterL = length * 0.08;
  const jitterW = width * 0.12;
  ctx.beginPath();
  ctx.moveTo(-halfL + (rng() - 0.5) * jitterL, -halfW + (rng() - 0.5) * jitterW);
  ctx.lineTo(halfL + (rng() - 0.5) * jitterL, -halfW * 0.85 + (rng() - 0.5) * jitterW);
  ctx.lineTo(halfL * 0.95 + (rng() - 0.5) * jitterL, halfW + (rng() - 0.5) * jitterW);
  ctx.lineTo(-halfL * 0.9 + (rng() - 0.5) * jitterL, halfW * 0.9 + (rng() - 0.5) * jitterW);
  ctx.closePath();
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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
