import { makeTrenchBase } from "./trench_batch.js";
import { TERRAIN } from "../protocol.js";
import { outsideSheet, visibleSheet } from "./map_tilt.js";
import { modelPixels } from "./model_pixels.js";
import { createWorkerSafeCanvas, loadWorkerSafeTexture } from "./raster_primitives.js";
import { uprightBodyCorners } from "./upright_unit_sprite.js";

const ATLAS_URL = "/assets/entrenchments/model-earthworks-v1.png?v=lower-shadow";
const SOURCE_WIDTH = 276;
const SOURCE_HEIGHT = 210;
const VARIANT_COUNT = 3;
const ATLAS_ROWS = 3;
const AUTHORED_DIAMETER = 24;
const TRENCH_MODEL_SCALE = 0.75;
const CELL_CORNERS = [[-22, -20], [24, -20], [24, 15], [-22, 15]];

// Six authored samples per world pixel. Resample each layer independently
// so color or alpha from adjacent variants cannot bleed into the rim.
const CELL_WIDTH = modelPixels(SOURCE_WIDTH / 6 * TRENCH_MODEL_SCALE);
const CELL_HEIGHT = modelPixels(SOURCE_HEIGHT / 6 * TRENCH_MODEL_SCALE);

function pixelateAtlas(pixi, atlas, createCanvas) {
  try {
    if (atlas.width !== SOURCE_WIDTH * VARIANT_COUNT || atlas.height !== SOURCE_HEIGHT * ATLAS_ROWS)
      throw new Error("Invalid trench sprite atlas dimensions.");
    const canvas = createCanvas(CELL_WIDTH * VARIANT_COUNT, CELL_HEIGHT * ATLAS_ROWS);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (let row = 0; row < ATLAS_ROWS; row++) {
      for (let col = 0; col < VARIANT_COUNT; col++) {
        ctx.drawImage(atlas.source.resource, col * SOURCE_WIDTH, row * SOURCE_HEIGHT, SOURCE_WIDTH, SOURCE_HEIGHT,
          col * CELL_WIDTH, row * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT);
      }
    }
    const texture = pixi.Texture.from(canvas);
    texture.source.scaleMode = "nearest";
    return texture;
  } finally {
    atlas.destroy(true);
  }
}

export function trenchSpriteCell(map, trench, tileSize) {
  const x = Math.floor(trench.x / tileSize);
  const y = Math.floor(trench.y / tileSize);
  if (!map?.terrain || x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  const terrain = map.terrain[y * map.width + x];
  if (terrain !== TERRAIN.GRASS && terrain !== TERRAIN.DIRT_C) return null;
  return {
    col: ((trench.id - 1) >>> 0) % VARIANT_COUNT,
    row: 0,
  };
}

function sameSprite(entry, trench, key) {
  return entry && entry.id === trench.id && entry.key === key &&
    entry.x === trench.x && entry.y === trench.y && entry.radius === trench.radius;
}

export class TrenchSpriteLayer {
  constructor({ renderer, pixi, normalize, loadTexture = loadWorkerSafeTexture, createCanvas = createWorkerSafeCanvas }) {
    this.createCanvas = createCanvas;
    this.renderer = renderer;
    this.pixi = pixi;
    this.normalize = normalize;
    this.loadTexture = loadTexture;
    this.entries = new Map();
    this.cells = [];
    this.drawnIds = new Set();
    this.visibleLips = [];
    this.atlas = null;
    this.loadPromise = null;
    this.destroyed = false;
  }

  draw(trenches, map, tileSize) {
    if (!this.atlas) {
      if (trenches?.length > 0 && !this.loadPromise) this.load();
      return null;
    }

    if (trenches !== this.snapshot || map !== this.map || tileSize !== this.tileSize) {
      const rows = this.normalize(trenches, tileSize);
      this.reconcile(rows, map, tileSize);
      this.normalized = rows;
      this.snapshot = trenches;
      this.map = map;
      this.tileSize = tileSize;
    }

    this.project();
    return this.drawnIds;
  }

  load() {
    this.loadPromise = this.renderer._trackVisualAsset("trench-sprites", this.loadTexture(this.pixi, ATLAS_URL)
      .then((atlas) => {
        if (this.destroyed) {
          atlas.destroy(true);
          return null;
        }
        atlas = pixelateAtlas(this.pixi, atlas, this.createCanvas);
        this.atlas = atlas;
        for (let row = 0; row < ATLAS_ROWS; row += 1) {
          for (let col = 0; col < VARIANT_COUNT; col += 1) {
            const frame = new this.pixi.Rectangle(col * CELL_WIDTH, row * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT);
            this.cells.push(new this.pixi.Texture({ source: atlas.source, frame }));
          }
        }
        return atlas;
      }), { source: "trenchSpriteAtlas", required: false });
  }

  reconcile(trenches, map, tileSize) {
    this.beginOccupants();
    // A fresh snapshot often has the same sorted sprite rows. Verify every
    // eligible row, including terrain, before reusing the exclusion set.
    if (this.matches(trenches, map, tileSize)) return;
    const ids = new Set();
    for (const trench of trenches) {
      const cell = trenchSpriteCell(map, trench, tileSize);
      if (!cell) continue;
      ids.add(trench.id);
      const key = cell.row * VARIANT_COUNT + cell.col;
      const entry = this.entries.get(trench.id);
      if (sameSprite(entry, trench, key)) continue;
      if (entry) this.remove(trench.id);
      this.entries.set(trench.id, {
        ...trench,
        key,
        base: this.makeMesh(this.renderer.layers.trenches, this.cells[key], trench),
        lip: this.makeMesh(this.renderer.layers.units, this.cells[key + VARIANT_COUNT], trench),
      });
      this.projectionKey = null;
    }
    for (const id of this.entries.keys()) {
      if (!ids.has(id)) this.remove(id);
    }
    // Keep the same Set while the procedural stamp exclusion list is unchanged.
    if (ids.size !== this.drawnIds.size || [...ids].some(id => !this.drawnIds.has(id))) this.drawnIds = ids;
  }

  matches(trenches, map, tileSize) {
    const entries = this.entries.values();
    for (const trench of trenches) {
      const cell = trenchSpriteCell(map, trench, tileSize);
      if (!cell) continue;
      if (!sameSprite(entries.next().value, trench, cell.row * VARIANT_COUNT + cell.col)) return false;
    }
    return entries.next().done;
  }

  makeMesh(layer, texture, trench) {
    const gpu = this.renderer.app.renderer;
    if (layer === this.renderer.layers.trenches && this.pixi.VERSION === "8.19.0" && gpu.renderPipes) {
      return makeTrenchBase(this.pixi, layer, gpu, texture, trench);
    }
    const mesh = new this.pixi.PerspectiveMesh({ texture, verticesX: 3, verticesY: 3 });
    mesh.position.set(trench.x, trench.y);
    mesh.visible = false;
    layer.addChild(mesh);
    return mesh;
  }

  project() {
    const { app, world, _mapTiltDegrees: tilt } = this.renderer;
    const { screen, resolution } = app.renderer;
    const zoom = world.scale.x;
    const key = `${world.x}|${world.y}|${zoom}|${screen.width}|${screen.height}|${tilt}|${resolution}`;
    if (key === this.projectionKey) return;
    this.projectionKey = key;
    const view = { viewW: screen.width, viewH: screen.height, mapTilt: tilt };
    const crop = tilt && visibleSheet(screen.width, screen.height, tilt, resolution);
    // Every base of the same radius uses identical offsets at this zoom.
    let radius, offsets, flat;
    for (const entry of this.entries.values()) {
      if (!offsets || entry.radius !== radius) {
        radius = entry.radius;
        const scale = radius * 2 / AUTHORED_DIAMETER * TRENCH_MODEL_SCALE;
        offsets = CELL_CORNERS.map(([x, y]) => ({ x: x * scale * zoom, y: y * scale * zoom }));
        if (!tilt) flat = offsets.flatMap(p => [p.x / zoom, p.y / zoom]);
      }
      const corners = tilt ? projectedTrenchCorners(entry, world, zoom, view, this.renderer, crop, offsets) : flat;
      entry.base.visible = Boolean(corners);
      // The lip uses this exact projection, but only an occupant can expose it.
      entry.pendingLipCorners = corners;
      if (corners) entry.base.setCorners(...corners);
      else entry.lip.visible = false;
    }
  }

  beginOccupants() {
    for (const lip of this.visibleLips) lip.visible = false;
    this.visibleLips.length = 0;
  }

  drawOccupant(id, entity, lowerShadow = false) {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (entry.base.visible) {
      if (entry.pendingLipCorners) {
        entry.lip.setCorners(...entry.pendingLipCorners);
        entry.pendingLipCorners = null;
      }
      // Draw just in front of this body, so a unit farther south can still cover the rim.
      entry.lip.zIndex = entity.y + 0.001;
      const row = lowerShadow ? 2 : 1;
      const texture = this.cells[entry.key + row * VARIANT_COUNT];
      if (entry.lip.texture !== texture) entry.lip.texture = texture;
      entry.lip.visible = true;
      this.visibleLips.push(entry.lip);
    }
    return true;
  }

  remove(id) {
    const entry = this.entries.get(id);
    entry.base.destroy();
    entry.lip.destroy();
    this.entries.delete(id);
  }

  reset() {
    this.beginOccupants();
    for (const id of this.entries.keys()) this.remove(id);
    this.drawnIds = new Set();
    this.normalized = null;
    this.snapshot = null;
    this.map = null;
    this.projectionKey = null;
  }

  destroy() {
    this.destroyed = true;
    const pipes = this.renderer.app.renderer.renderPipes;
    if (pipes) delete pipes.rtsTrenches;
    this.reset();
    for (const cell of this.cells) cell.destroy(false);
    this.cells = [];
    this.atlas?.destroy(true);
    this.atlas = null;
  }
}

function projectedTrenchCorners(trench, world, zoom, view, renderer, crop, offsets) {
  const anchor = {
    x: trench.x * zoom + world.x - view.viewW / 2,
    y: trench.y * zoom + world.y - view.viewH / 2,
  };
  const corners = uprightBodyCorners(view, anchor, offsets);
  if (!corners || outsideSheet(renderer, corners, crop)) return null;
  const points = trench.points ??= new Array(8);
  for (let i = 0; i < corners.length; i++) {
    points[2 * i] = (corners[i].x - anchor.x) / zoom;
    points[2 * i + 1] = (corners[i].y - anchor.y) / zoom;
  }
  return points;
}
