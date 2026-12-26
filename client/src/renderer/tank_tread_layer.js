import { soilMask, churnMesh } from "./churned_ground.js";
import { KIND, isRoadTerrain } from "../protocol.js";
import { mulberry32, rgba } from "./decals/selection.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";

const TILE_WORLD_SIZE = 512;
const SEGMENT_PADDING = 40;
const MIN_CONTACT_MOTION = 3;
const UPLOAD_INTERVAL_MS = 100;
const COVERAGE_CELL_WORLD_SIZE = 8;
const COVERAGE_HEADING_BINS = 32;
const MAX_LIVE_COVERAGE_CELLS = 65_536;
const ORIGINAL_TRACK_STRENGTH = 0.42;
const TREAD_OPACITY_SCALE = ORIGINAL_TRACK_STRENGTH * 1.2;
// Rear axle contact in world pixels, using the midpoint of the truck's tandem axles.
const TIRES = new Map([
  [KIND.COMMAND_CAR, { channel: 1, rear: -9.5, offset: 7.2, width: 3, strength: ORIGINAL_TRACK_STRENGTH / 3 }],
  [KIND.SCOUT_CAR, { channel: 2, rear: -11.2, offset: 8.45, width: 3.5, strength: ORIGINAL_TRACK_STRENGTH / 3 }],
  [KIND.ROCKET_LAUNCHER, { channel: 3, rear: -13.3, offset: 7.75, width: 3.8, strength: ORIGINAL_TRACK_STRENGTH / 2 }],
]);
const BELT_OFFSET = 11.8;
const SHOE_HALF_LENGTH = 1.15;
const SHOE_HALF_WIDTH = 4.1;
const CONTACT_REACH = 25 + SHOE_HALF_LENGTH;
const SHEAR_WIDTH = 2.1;

/**
 * Renders approximate checkpointed tread history plus precise live marks for tracked and wheeled vehicles
 * present in this client's fog-filtered entity view. Server chunks restore approximate vehicle history
 * after reconnects, replay seeks, and later fog discovery.
 */
export class TankTreadLayer {
  constructor({
    layer,
    pixi = globalThis.PIXI,
    createCanvas = createWorkerSafeCanvas,
    recordDiagnostic = null,
  } = {}) {
    this.layer = layer;
    this.sampleSize = 2;
    this.gutter = 0;
    this.pixi = pixi;
    this.createCanvas = createCanvas;
    this.recordDiagnostic = recordDiagnostic;
    this.tiles = new Map();
    this.poses = new Map();
    this.authoritativeTrailIds = new Set();
    this.authoritativeTrails = new Map();
    this.liveCoverage = new Set();
    this.worldWidth = 0;
    this.worldHeight = 0;
    this.mapTileSize = 32;
    this.mapWidthTiles = 0;
    this.mapHeightTiles = 0;
    this.roadTiles = new Set();
    this.authoritativeRevealDirty = false;
    this.lastVisibleFogRevision = null;
    this.nextUploadAt = 0;
    this.totalSegments = 0;
    this.textureUpdateCount = 0;
    this.visible = true;
  }

  setVisible(visible) {
    this.visible = !!visible;
    for (const tile of this.tiles.values()) tile.sprite.visible = this.visible;
  }

  resetForMap(map, wetSoil = null) {
    this.destroy();
    if (!this.pixi?.Texture || !this.pixi?.Sprite || !this.layer) return false;
    const tileSize = Number.isFinite(map?.tileSize) ? map.tileSize : 32;
    this.worldWidth = Math.max(1, (map?.width || 1) * tileSize);
    this.worldHeight = Math.max(1, (map?.height || 1) * tileSize);
    if (wetSoil && map?.terrain) {
      this.wetSoil = wetSoil;
      this.soil = soilMask(this.pixi, map);
    }
    this.sampleSize = this.soil ? 1 : 2;
    // Duplicate one level-four mip texel across each backing tile boundary.
    this.gutter = this.soil ? 16 : 0;
    this.mapTileSize = tileSize;
    this.mapWidthTiles = Math.max(1, map?.width || 1);
    this.mapHeightTiles = Math.max(1, map?.height || 1);
    for (let index = 0; index < this.mapWidthTiles * this.mapHeightTiles; index += 1) {
      if (isRoadTerrain(map?.terrain?.[index])) this.roadTiles.add(index);
    }
    return true;
  }

  stampVisibleTankPoses(entities) {
    if (!Array.isArray(entities) ||
        this.worldWidth <= 0 || this.worldHeight <= 0) return 0;
    const now = globalThis.performance?.now?.() ?? Date.now();
    const vehicles = entities.filter((entity) => (entity?.kind === KIND.TANK || TIRES.has(entity?.kind)) && entity.hp > 0 &&
      Number.isSafeInteger(entity.id) && finitePose(entity));
    const seen = new Set(vehicles.map((entity) => entity.id));
    // Visibility is authoritative even between the bounded texture uploads. Forget a vehicle as soon
    // as it leaves the projected entity set so a brief fog/smoke gap can never be bridged by an
    // inferred trail when the same id reappears.
    for (const id of this.poses.keys()) {
      if (!seen.has(id)) this.poses.delete(id);
    }
    if (now < this.nextUploadAt) {
      for (const entity of vehicles) {
        if (!this.poses.has(entity.id)) {
          this.poses.set(entity.id, treadPose(entity.x, entity.y, entity.facing));
        }
      }
      return 0;
    }
    const dirty = new Set();
    let stamped = 0;
    for (const entity of vehicles) {
      const previous = this.poses.get(entity.id);
      const current = treadPose(entity.x, entity.y, entity.facing, previous);
      if (!previous) {
        this.poses.set(entity.id, current);
        continue;
      }
      const tires = TIRES.get(entity.kind);
      const travel = Math.hypot(current.x - previous.x, current.y - previous.y);
      // A pivot without rolling should neither stamp nor leave a stale axle heading.
      if (tires && travel === 0) {
        this.poses.set(entity.id, current);
        continue;
      }
      const contactMotion = tires ? travel : travel +
        Math.abs(shortestAngleDelta(previous.facing, current.facing)) * 29;
      if (contactMotion < MIN_CONTACT_MOTION) continue;
      const segment = treadSegment(previous, current, entity.id);
      if (tires) segment.tires = tires;
      if (this._stampSegment(segment, dirty)) {
        stamped += 1;
        this._rememberLiveCoverage(segment);
      }
      this.poses.set(entity.id, current);
    }
    if (stamped > 0) {
      this.nextUploadAt = now + UPLOAD_INTERVAL_MS;
      for (const tile of dirty) tile.texture?.source?.update?.();
      this.totalSegments += stamped;
      this.textureUpdateCount += dirty.size;
      this.recordDiagnostic?.("renderer.tankTreads.segments", stamped);
      this.recordDiagnostic?.("renderer.tankTreads.tileUploads", dirty.size);
    }
    return stamped;
  }

  stampAuthoritativeTrails(trails, fog = null) {
    if (!Array.isArray(trails) || this.worldWidth <= 0 || this.worldHeight <= 0) return 0;
    let accepted = 0;
    for (const trail of trails) {
      if (!Number.isSafeInteger(trail?.id) || trail.id <= 0) continue;
      if (this.authoritativeTrailIds.has(trail.id)) {
        accepted += 1;
        continue;
      }
      const poses = unpackAuthoritativePoses(trail.poses);
      if (poses.length < 2) continue;
      const tires = TIRES.get(trail.sourceKind);
      const segments = [];
      let previous = treadPose(poses[0].x, poses[0].y, poses[0].facing);
      for (let index = 1; index < poses.length; index += 1) {
        const pose = poses[index];
        const current = treadPose(pose.x, pose.y, pose.facing, previous);
        if (tires && previous.x === current.x && previous.y === current.y) {
          previous = current;
          continue;
        }
        const segment = treadSegment(previous, current, trail.id ^ index);
        if (tires) segment.tires = tires;
        if (!this._consumeLiveCoverage(segment)) segments.push(segment);
        previous = current;
      }
      const segmentsByTile = this._segmentsByMapTile(segments);
      this.authoritativeTrailIds.add(trail.id);
      if (segmentsByTile.size > 0) {
        this.authoritativeTrails.set(trail.id, segmentsByTile);
        if (typeof fog?.isVisible === "function") {
          this._revealTrailTiles(trail.id, segmentsByTile, fog);
        }
      }
      this.authoritativeRevealDirty = true;
      accepted += 1;
    }
    return accepted;
  }

  revealAuthoritativeTrails(fog = null) {
    if (typeof fog?.isVisible !== "function" || this.authoritativeTrails.size === 0 ||
        this.worldWidth <= 0 || this.worldHeight <= 0) {
      return 0;
    }
    const fogRevision = Number.isSafeInteger(fog.visibleRevision)
      ? fog.visibleRevision
      : Number.isSafeInteger(fog.revision) ? fog.revision : null;
    if (!this.authoritativeRevealDirty && fogRevision !== null &&
        fogRevision === this.lastVisibleFogRevision) return 0;
    const dirty = new Set();
    let stamped = 0;
    for (const [trailId, segmentsByTile] of this.authoritativeTrails) {
      for (const [tileIndex, segments] of segmentsByTile) {
        const tx = tileIndex % this.mapWidthTiles;
        const ty = Math.floor(tileIndex / this.mapWidthTiles);
        if (this.roadTiles.has(tileIndex)) {
          segmentsByTile.delete(tileIndex);
          continue;
        }
        if (!fog.isVisible(tx, ty)) continue;
        const clip = {
          x: tx * this.mapTileSize,
          y: ty * this.mapTileSize,
          width: this.mapTileSize,
          height: this.mapTileSize,
        };
        for (const segment of segments) {
          if (this._stampSegment(segment, dirty, clip)) stamped += 1;
        }
        segmentsByTile.delete(tileIndex);
      }
      if (segmentsByTile.size === 0) this.authoritativeTrails.delete(trailId);
    }
    this.authoritativeRevealDirty = false;
    this.lastVisibleFogRevision = fogRevision;
    if (stamped > 0) {
      for (const tile of dirty) tile.texture?.source?.update?.();
      this.totalSegments += stamped;
      this.textureUpdateCount += dirty.size;
      this.recordDiagnostic?.("renderer.tankTreads.authoritativeSegments", stamped);
      this.recordDiagnostic?.("renderer.tankTreads.tileUploads", dirty.size);
    }
    return stamped;
  }

  diagnostics() {
    return {
      tileCount: this.tiles.size,
      tileTextureSize: (TILE_WORLD_SIZE + 2 * this.gutter) / this.sampleSize,
      totalSegments: this.totalSegments,
      textureUpdateCount: this.textureUpdateCount,
    };
  }

  destroy() {
    this.poses.clear();
    this.authoritativeTrailIds.clear();
    this.authoritativeTrails.clear();
    this.liveCoverage.clear();
    this.nextUploadAt = 0;
    this.authoritativeRevealDirty = false;
    this.lastVisibleFogRevision = null;
    for (const tile of this.tiles.values()) {
      if (tile.sprite?.parent && typeof tile.sprite.parent.removeChild === "function") {
        tile.sprite.parent.removeChild(tile.sprite);
      }
      const { shader, geometry } = tile.sprite;
      tile.sprite.destroy({ children: true, texture: false, baseTexture: false });
      if (this.soil) {
        shader.destroy();
        geometry.destroy(true);
      }
      tile.texture?.destroy?.(true);
      tile.canvas.width = 0;
      tile.canvas.height = 0;
    }
    this.tiles.clear();
    this.soil?.destroy(true);
    this.soil = null;
    this.wetSoil = null;
    this.worldWidth = 0;
    this.worldHeight = 0;
    this.mapTileSize = 32;
    this.mapWidthTiles = 0;
    this.mapHeightTiles = 0;
    this.roadTiles.clear();
    this.totalSegments = 0;
    this.textureUpdateCount = 0;
  }

  _segmentsByMapTile(segments) {
    const byTile = new Map();
    for (const segment of segments) {
      const minX = Math.max(0, Math.min(segment.previousX, segment.x) - SEGMENT_PADDING);
      const minY = Math.max(0, Math.min(segment.previousY, segment.y) - SEGMENT_PADDING);
      const maxX = Math.min(this.worldWidth, Math.max(segment.previousX, segment.x) + SEGMENT_PADDING);
      const maxY = Math.min(this.worldHeight, Math.max(segment.previousY, segment.y) + SEGMENT_PADDING);
      const firstTx = Math.floor(minX / this.mapTileSize);
      const firstTy = Math.floor(minY / this.mapTileSize);
      const lastTx = Math.floor(Math.max(minX, maxX - 0.001) / this.mapTileSize);
      const lastTy = Math.floor(Math.max(minY, maxY - 0.001) / this.mapTileSize);
      for (let ty = firstTy; ty <= lastTy; ty += 1) {
        for (let tx = firstTx; tx <= lastTx; tx += 1) {
          if (tx < 0 || ty < 0 || tx >= this.mapWidthTiles || ty >= this.mapHeightTiles) continue;
          const tileIndex = ty * this.mapWidthTiles + tx;
          const bucket = byTile.get(tileIndex) || [];
          bucket.push(segment);
          byTile.set(tileIndex, bucket);
        }
      }
    }
    return byTile;
  }

  _stampSegment(segment, dirty, clip = null) {
    const minX = Math.max(0, Math.min(segment.previousX, segment.x) - SEGMENT_PADDING - this.gutter);
    const minY = Math.max(0, Math.min(segment.previousY, segment.y) - SEGMENT_PADDING - this.gutter);
    const maxX = Math.min(this.worldWidth, Math.max(segment.previousX, segment.x) + SEGMENT_PADDING + this.gutter);
    const maxY = Math.min(this.worldHeight, Math.max(segment.previousY, segment.y) + SEGMENT_PADDING + this.gutter);
    const firstTx = Math.floor(minX / TILE_WORLD_SIZE);
    const firstTy = Math.floor(minY / TILE_WORLD_SIZE);
    const lastTx = Math.floor(Math.max(minX, maxX - 0.001) / TILE_WORLD_SIZE);
    const lastTy = Math.floor(Math.max(minY, maxY - 0.001) / TILE_WORLD_SIZE);
    let painted = false;
    for (let ty = firstTy; ty <= lastTy; ty += 1) {
      for (let tx = firstTx; tx <= lastTx; tx += 1) {
        const tile = this._tile(tx, ty);
        if (!tile) continue;
        dirty.add(tile);
        painted = true;
        // Retain tile allocation and upload order even when this map-cell
        // clip belongs entirely to another backing canvas.
        if (clip && (clip.x >= (tx + 1) * TILE_WORLD_SIZE + this.gutter || clip.x + clip.width <= tx * TILE_WORLD_SIZE - this.gutter ||
            clip.y >= (ty + 1) * TILE_WORLD_SIZE + this.gutter || clip.y + clip.height <= ty * TILE_WORLD_SIZE - this.gutter)) continue;
        tile.ctx.save();
        tile.ctx.translate(-(tx * TILE_WORLD_SIZE - this.gutter) / this.sampleSize, -(ty * TILE_WORLD_SIZE - this.gutter) / this.sampleSize);
        if (clip) {
          tile.ctx.beginPath();
          tile.ctx.rect(
            clip.x / this.sampleSize,
            clip.y / this.sampleSize,
            clip.width / this.sampleSize,
            clip.height / this.sampleSize,
          );
          tile.ctx.clip();
        }
        if (segment.tires) stampTires(tile.ctx, segment, this.sampleSize);
        else stampTankTreads(tile.ctx, segment, this.sampleSize, clip);
        this._clearRoadPixels(tile.ctx, tx, ty, minX, minY, maxX, maxY, clip);
        tile.ctx.restore();
      }
    }
    return painted;
  }

  _clearRoadPixels(ctx, textureTx, textureTy, minX, minY, maxX, maxY, clip) {
    if (this.roadTiles.size === 0) return;
    const textureMinX = textureTx * TILE_WORLD_SIZE - this.gutter;
    const textureMinY = textureTy * TILE_WORLD_SIZE - this.gutter;
    const textureMaxX = textureMinX + TILE_WORLD_SIZE + 2 * this.gutter;
    const textureMaxY = textureMinY + TILE_WORLD_SIZE + 2 * this.gutter;
    const clearMinX = Math.max(minX, textureMinX, clip?.x ?? minX);
    const clearMinY = Math.max(minY, textureMinY, clip?.y ?? minY);
    const clearMaxX = Math.min(maxX, textureMaxX, clip ? clip.x + clip.width : maxX);
    const clearMaxY = Math.min(maxY, textureMaxY, clip ? clip.y + clip.height : maxY);
    if (clearMinX >= clearMaxX || clearMinY >= clearMaxY) return;
    const firstTx = Math.max(0, Math.floor(clearMinX / this.mapTileSize));
    const firstTy = Math.max(0, Math.floor(clearMinY / this.mapTileSize));
    const lastTx = Math.min(this.mapWidthTiles - 1,
      Math.floor(Math.max(clearMinX, clearMaxX - 0.001) / this.mapTileSize));
    const lastTy = Math.min(this.mapHeightTiles - 1,
      Math.floor(Math.max(clearMinY, clearMaxY - 0.001) / this.mapTileSize));
    for (let mapTy = firstTy; mapTy <= lastTy; mapTy += 1) {
      for (let mapTx = firstTx; mapTx <= lastTx; mapTx += 1) {
        if (!this.roadTiles.has(mapTy * this.mapWidthTiles + mapTx)) continue;
        const roadX = mapTx * this.mapTileSize;
        const roadY = mapTy * this.mapTileSize;
        const roadClearX = Math.max(roadX, clearMinX);
        const roadClearY = Math.max(roadY, clearMinY);
        const roadClearMaxX = Math.min(roadX + this.mapTileSize, clearMaxX);
        const roadClearMaxY = Math.min(roadY + this.mapTileSize, clearMaxY);
        ctx.clearRect(roadClearX / this.sampleSize, roadClearY / this.sampleSize,
          (roadClearMaxX - roadClearX) / this.sampleSize,
          (roadClearMaxY - roadClearY) / this.sampleSize);
      }
    }
  }

  _rememberLiveCoverage(segment) {
    for (const pose of coveragePoses(segment)) {
      this.liveCoverage.add(coverageKey(pose.x, pose.y, pose.facing, this.worldWidth, segment.tires));
    }
    while (this.liveCoverage.size > MAX_LIVE_COVERAGE_CELLS) {
      const oldest = this.liveCoverage.values().next().value;
      this.liveCoverage.delete(oldest);
    }
  }

  _consumeLiveCoverage(segment) {
    const matched = [];
    for (const pose of coveragePoses(segment)) {
      const key = nearbyCoverageKey(pose, this.liveCoverage, this.worldWidth, segment.tires);
      if (key === null) return false;
      matched.push(key);
    }
    for (const key of matched) this.liveCoverage.delete(key);
    return matched.length > 0;
  }

  _tile(tx, ty) {
    const key = `${tx}:${ty}`;
    const existing = this.tiles.get(key);
    if (existing) return existing;
    const canvas = this.createCanvas();
    canvas.width = (TILE_WORLD_SIZE + 2 * this.gutter) / this.sampleSize;
    canvas.height = (TILE_WORLD_SIZE + 2 * this.gutter) / this.sampleSize;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    const texture = this.pixi.Texture.from(canvas);
    const sprite = this.soil
      ? churnMesh(this.pixi, texture, {
        mask: this.soil, mud: this.wetSoil,
        x: tx * TILE_WORLD_SIZE, y: ty * TILE_WORLD_SIZE, size: TILE_WORLD_SIZE,
        width: this.worldWidth, height: this.worldHeight, gutter: this.gutter,
      })
      : new this.pixi.Sprite(texture);
    sprite.visible = this.visible;
    if (!this.soil) {
      sprite.position.set(tx * TILE_WORLD_SIZE, ty * TILE_WORLD_SIZE);
      sprite.scale.set(this.sampleSize);
    }
    this.layer.addChild(sprite);
    const tile = { canvas, ctx, texture, sprite };
    this.tiles.set(key, tile);
    return tile;
  }

  _revealTrailTiles(trailId, segmentsByTile, fog) {
    const dirty = new Set();
    let stamped = 0;
    for (const [tileIndex, segments] of segmentsByTile) {
      const tx = tileIndex % this.mapWidthTiles;
      const ty = Math.floor(tileIndex / this.mapWidthTiles);
      if (this.roadTiles.has(tileIndex)) {
        segmentsByTile.delete(tileIndex);
        continue;
      }
      if (!fog.isVisible(tx, ty)) continue;
      const clip = {
        x: tx * this.mapTileSize,
        y: ty * this.mapTileSize,
        width: this.mapTileSize,
        height: this.mapTileSize,
      };
      for (const segment of segments) {
        if (this._stampSegment(segment, dirty, clip)) stamped += 1;
      }
      segmentsByTile.delete(tileIndex);
    }
    if (segmentsByTile.size === 0) this.authoritativeTrails.delete(trailId);
    if (stamped > 0) {
      for (const tile of dirty) tile.texture?.source?.update?.();
      this.totalSegments += stamped;
      this.textureUpdateCount += dirty.size;
      this.recordDiagnostic?.("renderer.tankTreads.authoritativeSegments", stamped);
      this.recordDiagnostic?.("renderer.tankTreads.tileUploads", dirty.size);
    }
    return stamped;
  }
}

function unpackAuthoritativePoses(records) {
  const poses = [];
  for (const record of Array.isArray(records) ? records : []) {
    if (!Array.isArray(record) || record.length !== 3 ||
        !Number.isInteger(record[0]) || !Number.isInteger(record[1]) ||
        !Number.isInteger(record[2]) || record[0] < 0 || record[0] > 0xffff ||
        record[1] < 0 || record[1] > 0xffff || record[2] < -0x8000 ||
        record[2] > 0x7fff) continue;
    poses.push({
      x: record[0] / 4,
      y: record[1] / 4,
      facing: record[2] * Math.PI / 32767,
    });
  }
  return poses;
}

function finitePose(entity) {
  return Number.isFinite(entity.x) && Number.isFinite(entity.y) && Number.isFinite(entity.facing);
}

function treadPose(x, y, facing, previous = null) {
  if (!previous) return { x, y, facing, treadPhaseLeft: 0, treadPhaseRight: 0 };
  const turn = shortestAngleDelta(previous.facing, facing);
  const middleFacing = previous.facing + turn * 0.5;
  const forwardTravel = (x - previous.x) * Math.cos(middleFacing) +
    (y - previous.y) * Math.sin(middleFacing);
  return {
    x,
    y,
    facing,
    treadPhaseLeft: previous.treadPhaseLeft + forwardTravel - turn * BELT_OFFSET,
    treadPhaseRight: previous.treadPhaseRight + forwardTravel + turn * BELT_OFFSET,
  };
}

function treadSegment(previous, current, seed) {
  return {
    seed,
    x: current.x,
    y: current.y,
    facing: current.facing,
    previousX: previous.x,
    previousY: previous.y,
    previousFacing: previous.facing,
    treadPhaseLeft: current.treadPhaseLeft,
    treadPhaseRight: current.treadPhaseRight,
  };
}

function coveragePoses(segment) {
  const turn = shortestAngleDelta(segment.previousFacing, segment.facing);
  const travel = Math.hypot(segment.x - segment.previousX, segment.y - segment.previousY);
  const steps = Math.max(1, Math.ceil((travel + Math.abs(turn) * 29) / 4));
  const poses = [];
  for (let step = 0; step <= steps; step += 1) {
    poses.push(interpolatedPose(segment, turn, step / steps));
  }
  return poses;
}

function coverageKey(x, y, facing, worldWidth, tires) {
  const width = Math.ceil(worldWidth / COVERAGE_CELL_WORLD_SIZE);
  const cellX = Math.floor(x / COVERAGE_CELL_WORLD_SIZE);
  const cellY = Math.floor(y / COVERAGE_CELL_WORLD_SIZE);
  const heading = normalizedHeadingBin(facing);
  // Keep the global eviction limit, but never match a different vehicle's wheel spacing.
  const cell = (cellY * width + cellX) * COVERAGE_HEADING_BINS + heading;
  return cell * 4 + (tires?.channel ?? 0);
}

function nearbyCoverageKey(pose, coverage, worldWidth, tires) {
  const heading = normalizedHeadingBin(pose.facing);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dh = -1; dh <= 1; dh += 1) {
        const candidateHeading = (heading + dh + COVERAGE_HEADING_BINS) % COVERAGE_HEADING_BINS;
        const key = coverageKey(
          pose.x + dx * COVERAGE_CELL_WORLD_SIZE,
          pose.y + dy * COVERAGE_CELL_WORLD_SIZE,
          candidateHeading * Math.PI * 2 / COVERAGE_HEADING_BINS,
          worldWidth,
          tires,
        );
        if (coverage.has(key)) return key;
      }
    }
  }
  return null;
}

function normalizedHeadingBin(facing) {
  const normalized = ((facing % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(normalized * COVERAGE_HEADING_BINS / (Math.PI * 2)) % COVERAGE_HEADING_BINS;
}

function stampTires(ctx, segment, sampleSize) {
  const { rear, offset, width, strength } = segment.tires;
  const before = { x: segment.previousX, y: segment.previousY, facing: segment.previousFacing };
  ctx.fillStyle = rgba(0x544828, strength);
  for (const lateral of [-offset, offset]) {
    const from = treadPoint(before, rear, lateral);
    const to = treadPoint(segment, rear, lateral);
    // Overlap by one texel to avoid hairline gaps between successive sweeps.
    const length = Math.hypot(to.x - from.x, to.y - from.y) + sampleSize;
    stampSweptRect(ctx, from, to, length, width, sampleSize);
  }
}

function stampTankTreads(ctx, segment, downsample, clip) {
  const turn = shortestAngleDelta(segment.previousFacing, segment.facing);
  const travel = Math.hypot(segment.x - segment.previousX, segment.y - segment.previousY);
  const steps = Math.max(1, Math.min(48, Math.ceil((travel + Math.abs(turn) * 29) / 1.25)));
  const middleFacing = segment.previousFacing + turn * 0.5;
  const forwardTravel = (segment.x - segment.previousX) * Math.cos(middleFacing) +
    (segment.y - segment.previousY) * Math.sin(middleFacing);
  const leftDelta = forwardTravel - turn * BELT_OFFSET;
  const rightDelta = forwardTravel + turn * BELT_OFFSET;
  const previousLeft = segment.treadPhaseLeft - leftDelta;
  const previousRight = segment.treadPhaseRight - rightDelta;
  const rng = mulberry32(segment.seed || 1);

  // Both beds and both rows of shoes use the same pose. Restore the bed
  // paint with the transform after each step, preserving the order of fills.
  const churn = Math.min(1, Math.abs(turn) * 9);
  ctx.fillStyle = rgba(0x544828, ((0.19 + churn * 0.035) / steps) * TREAD_OPACITY_SCALE);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const pose = interpolatedPose(segment, turn, t);
    // Project a historical visibility tile onto the two tread axes. Keep
    // a texel of slack around all rotated fills. Live sweeps have no clip.
    let lo = -Infinity, hi = Infinity;
    let left = true, right = true;
    const shade = rng(); // Consume even culled samples so later marks keep their color.
    if (clip) {
      const dx = clip.x + clip.width / 2 - pose.x;
      const dy = clip.y + clip.height / 2 - pose.y;
      const cos = Math.cos(pose.facing), sin = Math.sin(pose.facing);
      const forward = dx * cos + dy * sin;
      const lateral = dy * cos - dx * sin;
      const extent = (Math.abs(cos) + Math.abs(sin)) * Math.max(clip.width, clip.height) / 2 + downsample;
      lo = forward - extent;
      hi = forward + extent;
      left = Math.abs(lateral + BELT_OFFSET) <= extent + SHOE_HALF_WIDTH;
      right = Math.abs(lateral - BELT_OFFSET) <= extent + SHOE_HALF_WIDTH;
      if ((!left && !right) || lo > CONTACT_REACH || hi < -CONTACT_REACH) continue;
    }
    ctx.save();
    ctx.translate(pose.x / downsample, pose.y / downsample);
    ctx.rotate(pose.facing);
    if (left) stampContactBed(ctx, downsample, -BELT_OFFSET);
    if (right) stampContactBed(ctx, downsample, BELT_OFFSET);
    ctx.fillStyle = rgba(0x241a10,
      ((0.035 + shade * 0.008) / Math.sqrt(steps)) * TREAD_OPACITY_SCALE);
    if (left) stampShoes(ctx, downsample, -BELT_OFFSET, lerp(previousLeft, segment.treadPhaseLeft, t), lo, hi);
    if (right) stampShoes(ctx, downsample, BELT_OFFSET, lerp(previousRight, segment.treadPhaseRight, t), lo, hi);
    ctx.restore();
  }
  stampShear(ctx, segment, downsample, -BELT_OFFSET, leftDelta, rng, clip);
  stampShear(ctx, segment, downsample, BELT_OFFSET, rightDelta, rng, clip);
}

function interpolatedPose(segment, turn, t) {
  return {
    x: lerp(segment.previousX, segment.x, t),
    y: lerp(segment.previousY, segment.y, t),
    facing: segment.previousFacing + turn * t,
  };
}

function stampContactBed(ctx, downsample, lateral) {
  ctx.fillRect(-25 / downsample, (lateral - 3.7) / downsample, 50 / downsample, 7.4 / downsample);
}

function stampShoes(ctx, downsample, lateral, phase, lo, hi) {
  const spacing = 7;
  const first = -25 + positiveModulo(-phase + 25, spacing);
  for (let longitudinal = first; longitudinal <= 25; longitudinal += spacing) {
    if (longitudinal + SHOE_HALF_LENGTH < lo || longitudinal - SHOE_HALF_LENGTH > hi) continue;
    ctx.fillRect((longitudinal - SHOE_HALF_LENGTH) / downsample, (lateral - SHOE_HALF_WIDTH) / downsample,
      2 * SHOE_HALF_LENGTH / downsample, 2 * SHOE_HALF_WIDTH / downsample);
  }
}

function stampShear(ctx, segment, downsample, lateral, beltDelta, rng, clip) {
  const before = { x: segment.previousX, y: segment.previousY, facing: segment.previousFacing };
  const after = { x: segment.x, y: segment.y, facing: segment.facing };
  for (let longitudinal = -22; longitudinal <= 22; longitudinal += 11) {
    const from = treadPoint(before, longitudinal, lateral);
    const to = treadPoint(after, longitudinal - beltDelta, lateral);
    const slip = Math.hypot(to.x - from.x, to.y - from.y);
    if (slip < 0.08) continue;
    const shade = rng();
    const pad = downsample + SHEAR_WIDTH / 2;
    if (clip && (Math.min(from.x, to.x) > clip.x + clip.width + pad ||
        Math.max(from.x, to.x) < clip.x - pad ||
        Math.min(from.y, to.y) > clip.y + clip.height + pad ||
        Math.max(from.y, to.y) < clip.y - pad)) continue;
    ctx.fillStyle = rgba(0x2c2014,
      Math.min(0.16, 0.025 + slip * 0.045) * (0.88 + shade * 0.24) * TREAD_OPACITY_SCALE);
    stampSweptRect(ctx, from, to, slip, SHEAR_WIDTH, downsample);
  }
}

function treadPoint(pose, longitudinal, lateral) {
  const cos = Math.cos(pose.facing);
  const sin = Math.sin(pose.facing);
  return {
    x: pose.x + longitudinal * cos - lateral * sin,
    y: pose.y + longitudinal * sin + lateral * cos,
  };
}

function stampSweptRect(ctx, from, to, length, width, downsample) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  ctx.save();
  ctx.translate((from.x + to.x) / (2 * downsample), (from.y + to.y) / (2 * downsample));
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillRect(-length / (2 * downsample), -width / (2 * downsample),
    length / downsample, width / downsample);
  ctx.restore();
}

function shortestAngleDelta(from, to) {
  let delta = (to - from + Math.PI) % (Math.PI * 2);
  if (delta < 0) delta += Math.PI * 2;
  return delta - Math.PI;
}

function positiveModulo(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

function lerp(from, to, t) {
  return from + (to - from) * t;
}
