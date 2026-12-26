import { fitForest } from "./forest_fit.js";
import { TREE_VARIANTS, TREE_VARIANT_BY_ID, TREE_SHADOW_MODELS, treeShadowAtlasPath,
  treeVariantLayout } from './tree_variants.js';
import { TreeCardShadows } from './tree_card_shadows.js';
import { TreeCanopies } from "./tree_canopies.js";
import { loadWorkerSafeTexture } from "./raster_primitives.js";
import {
  DOODAD_MANIFEST,
  DOODAD_TYPE_IDS,
  MAX_DOODADS,
  doodadManifestEntry,
} from "./doodad_manifest.js";
import { applyWorldYDepth } from "./world_y_depth.js";
import { doodadSizeVariation } from "../config.js";

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MIN_CULL_MARGIN_CSS_PX = 140;
const CANOPY_BUCKET_PX = 128;
const MAX_SIZE_VARIATION = 1.08;
const ALL_DOODAD_GEOMETRY = [...Object.values(DOODAD_MANIFEST), ...TREE_VARIANTS];
const MAX_DOODAD_WIDTH_PX = Math.max(...ALL_DOODAD_GEOMETRY.map((entry) => entry.widthPx))
  * MAX_SIZE_VARIATION;
const MAX_DOODAD_HEIGHT_PX = Math.max(...ALL_DOODAD_GEOMETRY.map((entry) => entry.heightPx))
  * MAX_SIZE_VARIATION;

/** Worker-owned static vegetation sprites shared by live matches and the Map Editor. */
export class DoodadLayer {
  constructor({
    pixi,
    understoryLayer,
    canopyLayer,
    trackAsset = (_id, promise) => promise,
    loadTexture = loadWorkerSafeTexture,
  }) {
    if (!pixi?.Sprite || !pixi?.Graphics || !understoryLayer || !canopyLayer) {
      throw new TypeError("DoodadLayer requires Pixi sprite/graphics support and two world layers.");
    }
    this.pixi = pixi;
    this.understoryLayer = understoryLayer;
    this.canopyLayer = canopyLayer;
    this.canopyLayer.sortableChildren = true;
    this.trackAsset = trackAsset;
    this.loadTexture = loadTexture;
    this.textures = new Map();
    this.instances = new Map();
    this.records = new Map();
    this.canopyBuckets = new Map();
    this.assetIds = new Set();
    this.loadPromises = [];
    this.destroyed = false;
    this.treeShadows = new TreeCardShadows({pixi, loadTexture, trackAsset,
      models: TREE_SHADOW_MODELS, atlasPath: treeShadowAtlasPath});
    this.canopies = new TreeCanopies(pixi, this.treeShadows);
    for (const id of this.treeShadows.assetIds) this.assetIds.add(id);
    this.loadPromises.push(this.treeShadows.ready);
    this._loadTextures();
  }

  _loadTextures() {
    const entries = [
      ...DOODAD_TYPE_IDS.map(typeId => ({ typeId, key: typeId, ...DOODAD_MANIFEST[typeId] })),
      ...TREE_VARIANTS.map(entry => ({ typeId: `tree.${entry.species}`, key: entry.id,
        image: `/assets/doodads/trees-v3/${entry.id}/sprite.png` })),
    ];
    for (const entry of entries) {
      const { typeId, key } = entry;
      const assetId = `doodad:${key}`;
      this.assetIds.add(assetId);
      const load = Promise.resolve(this.loadTexture(this.pixi, entry.image)).then((texture) => {
        if (!texture) throw new Error(`Doodad texture ${entry.image} did not decode.`);
        texture.rtsRendererOwnedTexture = true;
        if (this.destroyed) {
          destroyTexture(texture);
          return null;
        }
        this.textures.set(key, texture);
        return texture;
      });
      this.loadPromises.push(this.trackAsset(assetId, load, {
        kind: typeId,
        source: "doodad",
      }));
    }
  }

  async ready() {
    await Promise.all(this.loadPromises);
    if (this.destroyed) throw new Error("Doodad assets finished after renderer teardown.");
    if (this.treeShadows.atlases.size !== Object.keys(TREE_SHADOW_MODELS).length) throw new Error("Tree shadow atlases did not decode.");
    const missing = [...DOODAD_TYPE_IDS, ...TREE_VARIANTS.map(entry => entry.id)].filter((typeId) => !this.textures.has(typeId));
    if (missing.length) throw new Error(`Doodad assets failed: ${missing.join(", ")}`);
    return true;
  }

  replace(records) {
    if (this.destroyed) return 0;
    const normalized = normalizeDoodads(records);
    const nextIds = new Set(normalized.map((record) => record.id));
    for (const id of this.instances.keys()) {
      if (!nextIds.has(id)) this._remove(id);
    }
    for (const record of normalized) this._upsert(record);
    this.records = new Map(normalized.map((record) => [record.id, record]));
    this._rebuildCanopyIndex();
    return normalized.length;
  }

  patch({ upserts = [], removedIds = [] } = {}) {
    if (this.destroyed) return 0;
    for (const id of removedIds || []) {
      if (!Number.isSafeInteger(id) || id <= 0) continue;
      this.records.delete(id);
      this._remove(id);
    }
    for (const record of normalizeDoodads(upserts, { max: MAX_DOODADS })) {
      if (!this.records.has(record.id) && this.records.size >= MAX_DOODADS) break;
      this.records.set(record.id, record);
      this._upsert(record);
    }
    this._rebuildCanopyIndex();
    return this.records.size;
  }

  updateVisibility(camera = null, renderer = null) {
    if (this.destroyed) return 0;
    const tilted = !!renderer?._mapTiltDegrees;
    const fitMap = tilted ? renderer._map : null;
    const refit = this.fitMap !== fitMap;
    if (refit) {
      this.fitMap = fitMap;
      fitForest(fitMap || {}, this.instances, this.treeShadows);
      this._indexCanopyBounds();
      this.canopies.invalidate();
    }
    if (renderer?._map && (this.treeShadows.sync(renderer._map.castSun ?? renderer._map.sun, tilted) || refit)) {
      for (const instance of this.instances.values()) this.treeShadows.apply(instance, this.understoryLayer);
      this.treeShadows.finishSync();
      this.canopies.invalidate();
    }
    const projectedExtent = camera?.projectedExtent?.(
      { x: 0, y: 0, heightPx: 0 },
      Math.max(MAX_DOODAD_WIDTH_PX, this.treeShadows.maxExtent * 2 * MAX_SIZE_VARIATION),
      Math.max(MAX_DOODAD_HEIGHT_PX, this.treeShadows.maxExtent * 2 * MAX_SIZE_VARIATION),
    );
    const cullMargin = Math.max(
      MIN_CULL_MARGIN_CSS_PX,
      finiteNonNegative(projectedExtent?.width),
      finiteNonNegative(projectedExtent?.height),
    );
    let visible = 0;
    for (const instance of this.instances.values()) {
      const root = instance.forestRoot ?? instance.record;
      const inView = typeof camera?.containsProjected !== "function"
        || camera.containsProjected({
          x: root.x,
          y: root.y,
          heightPx: 0,
        }, cullMargin);
      const modeled = tilted && instance.treeVariantKey;
      if (modeled && instance.inView !== inView) this.canopies.invalidate();
      instance.inView = inView;
      instance.display.visible = inView && !modeled;
      if (instance.shadow) instance.shadow.visible = inView;
      if (!inView) continue;
      visible += 1;
    }
    this.canopies.update(renderer, this.instances);
    return visible;
  }

  /** Presentation-only overlap query against nearby visible canopies. */
  occludesUnit(entity, radiusPx = 0) {
    const x = Number(entity?.x);
    const y = Number(entity?.y);
    const radius = Math.max(0, Number(radiusPx) || 0);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const candidates = new Set();
    for (let bucketY = bucketAt(y - radius); bucketY <= bucketAt(y + radius); bucketY += 1) {
      for (let bucketX = bucketAt(x - radius); bucketX <= bucketAt(x + radius); bucketX += 1) {
        for (const id of this.canopyBuckets.get(bucketKey(bucketX, bucketY)) || []) candidates.add(id);
      }
    }
    for (const id of candidates) {
      const instance = this.instances.get(id);
      if (!instance || (instance.forestRoot ?? instance.record).y <= y
        || (instance.display.visible === false && !instance.canopySprite?.visible)) continue;
      const bounds = canopyBounds(instance);
      if (
        x + radius >= bounds.left
        && x - radius <= bounds.right
        && y + radius >= bounds.top
        && y - radius <= bounds.bottom
      ) return true;
    }
    return false;
  }

  _upsert(record) {
    const existing = this.instances.get(record.id);
    if (existing && existing.record.typeId === record.typeId) {
      existing.record = record;
      positionInstance(existing);
      return;
    }
    if (existing) this._remove(record.id);
    const manifest = doodadManifestEntry(record.typeId);
    const texture = this.textures.get(record.typeId);
    if (!manifest || !texture) return;
    const display = new this.pixi.Sprite(texture);
    display.anchor?.set?.(0.5, manifest.anchorY);
    display.width = manifest.widthPx * doodadSizeVariation(record.id);
    display.height = manifest.heightPx * doodadSizeVariation(record.id);
    display.tint = manifest.tintable && record.color ? colorNumber(record.color) : 0xffffff;
    const parent = manifest.layer === "canopy" ? this.canopyLayer : this.understoryLayer;
    parent.addChild(display);
    let shadow = null;
    if (manifest.shadow) {
      shadow = new this.pixi.Graphics();
      this.understoryLayer.addChild(shadow);
    }
    const instance = {
      record,
      variation: doodadSizeVariation(record.id),
      manifest,
      display,
      shadow,
    };
    this.treeShadows.apply(instance, this.understoryLayer);
    positionInstance(instance);
    this.instances.set(record.id, instance);
  }

  _rebuildCanopyIndex() {
    this.fitMap = undefined;
    this.canopies.invalidate();
    const variants = treeVariantLayout(this.records.values());
    for (const instance of this.instances.values()) {
      const key = variants.get(instance.record.id);
      if (key) this._applyTreeVariant(instance, key);
    }
    this._indexCanopyBounds();
  }

  _indexCanopyBounds() {
    this.canopyBuckets.clear();
    for (const instance of this.instances.values()) {
      if (instance.manifest.layer !== "canopy") continue;
      const bounds = canopyBounds(instance);
      for (let bucketY = bucketAt(bounds.top); bucketY <= bucketAt(bounds.bottom); bucketY += 1) {
        for (let bucketX = bucketAt(bounds.left); bucketX <= bucketAt(bounds.right); bucketX += 1) {
          const key = bucketKey(bucketX, bucketY);
          const ids = this.canopyBuckets.get(key) || [];
          ids.push(instance.record.id);
          this.canopyBuckets.set(key, ids);
        }
      }
    }
  }

  _applyTreeVariant(instance, variantId) {
    if (instance.treeVariantId === variantId) return;
    const base = doodadManifestEntry(instance.record.typeId);
    const alternate = TREE_VARIANT_BY_ID.get(variantId);
    const key = alternate ? variantId : instance.record.typeId;
    const texture = this.textures.get(key);
    if (!texture) return;
    instance.treeVariantId = variantId;
    instance.treeVariantKey = alternate ? variantId : instance.record.typeId.slice(5);
    instance.manifest = alternate ? { ...base, widthPx: alternate.widthPx,
      heightPx: alternate.heightPx, anchorY: alternate.anchorY } : base;
    instance.display.texture = texture;
    instance.display.anchor.set(0.5, instance.manifest.anchorY);
    instance.display.width = instance.manifest.widthPx * instance.variation;
    instance.display.height = instance.manifest.heightPx * instance.variation;
    this.treeShadows.apply(instance, this.understoryLayer);
  }

  _remove(id) {
    const instance = this.instances.get(id);
    if (!instance) return;
    this.canopies.remove(instance);
    instance.display.parent?.removeChild?.(instance.display);
    instance.display.destroy?.({ texture: false, textureSource: false });
    if (instance.shadow) {
      instance.shadow.parent?.removeChild?.(instance.shadow);
      instance.shadow.destroy?.();
    }
    this.instances.delete(id);
  }

  diagnostics() {
    return Object.freeze({
      records: this.records.size,
      instances: this.instances.size,
      textures: this.textures.size,
      understoryChildren: this.understoryLayer?.children?.length || 0,
      canopyChildren: [...this.instances.values()].filter((instance) => instance.manifest.layer === "canopy").length,
    });
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const id of [...this.instances.keys()]) this._remove(id);
    this.fitMap = null;
    this.canopies.destroy();
    this.treeShadows.destroy();
    this.records.clear();
    this.canopyBuckets.clear();
    for (const texture of this.textures.values()) destroyTexture(texture);
    this.textures.clear();
    this.loadPromises = [];
  }
}

function normalizeDoodads(records, { max = MAX_DOODADS } = {}) {
  if (!Array.isArray(records)) return [];
  const result = [];
  const seen = new Set();
  for (const value of records) {
    if (result.length >= max) break;
    const id = Number(value?.id);
    const typeId = typeof value?.typeId === "string" ? value.typeId : "";
    const x = Number(value?.x);
    const y = Number(value?.y);
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
    if (!doodadManifestEntry(typeId) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const record = { id, typeId, x, y };
    if (COLOR_RE.test(value?.color || "") && doodadManifestEntry(typeId)?.tintable) {
      record.color = value.color.toLowerCase();
    }
    seen.add(id);
    result.push(Object.freeze(record));
  }
  return result;
}

function positionInstance(instance) {
  const { record, manifest, display, shadow } = instance;
  display.position?.set?.(record.x, record.y);
  applyWorldYDepth(display, record);
  display.tint = manifest.tintable && record.color ? colorNumber(record.color) : 0xffffff;
  if (shadow) shadow.position?.set?.(record.x, record.y + manifest.shadow.offsetY);
}

function canopyBounds(instance) {
  const root = instance.forestRoot ?? instance.record;
  const variation = doodadSizeVariation(instance.record.id);
  const width = instance.manifest.widthPx * variation;
  const height = instance.manifest.heightPx * variation;
  return {
    left: root.x - width / 2,
    right: root.x + width / 2,
    top: root.y - height * instance.manifest.anchorY,
    bottom: root.y + height * (1 - instance.manifest.anchorY),
  };
}

function bucketAt(value) {
  return Math.floor(value / CANOPY_BUCKET_PX);
}

function bucketKey(x, y) {
  return `${x}:${y}`;
}

function colorNumber(color) {
  return Number.parseInt(color.slice(1), 16);
}

function finiteNonNegative(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function destroyTexture(texture) {
  if (!texture || texture.destroyed) return;
  texture.destroy?.(true);
  texture.source?.destroy?.();
}
