import { createTreeModel } from './tree_model.js';
import { TREE_ART } from './tree_art.js';
import { createWorkerSafeCanvas } from './raster_primitives.js';
import { shadowSunModel } from './unified_gpu_shadows.js';

// Flat art has its own invisible casters. Tilted shadows use the same planes as the visible
// crowns and only need rebuilding when the sun or the caster family changes.
export class TreeCardShadows {
  constructor({ pixi, loadTexture, trackAsset, models = TREE_ART, atlasPath = species => `/assets/doodads/trees-v2/${species}/cards.png` }) {
    this.pixi = pixi;
    this.models = models;
    this.atlases = new Map();
    this.shadows = new Map();
    this.destroyed = false;
    this.maxExtent = 0;
    this.assetIds = [];
    const loads = new Map();
    this.ready = Promise.all(Object.keys(this.models).map(async species => {
      const id = `tree-shadow:${species}`;
      this.assetIds.push(id);
      const path = atlasPath(species);
      if (!loads.has(path)) {
        loads.set(path, Promise.resolve(loadTexture(pixi, path)).then(texture => {
          if (!texture) throw new Error(`Tree shadow atlas ${path} did not decode.`);
          if (this.destroyed) releaseTexture(texture);
          return texture;
        }));
      }
      return trackAsset(id, loads.get(path).then(texture => {
        if (!this.destroyed) this.atlases.set(species, texture);
        return texture;
      }), { kind: `tree.${species}`, source: 'doodad-shadow' });
    }));
  }

  tiltedModels = new Map();

  tiltedModel(key) {
    let entry = this.tiltedModels.get(key);
    if (!entry) {
      entry = createTreeModel(this.pixi, key);
      this.tiltedModels.set(key, entry);
    }
    return entry;
  }

  sync(sun, tilted = false) {
    if (this.destroyed || this.atlases.size !== Object.keys(this.models).length) return false;
    const light = shadowSunModel(sun);
    const key = `${tilted}:${light.directionX}:${light.directionY}:${light.slope}`;
    if (key === this.sunKey) return false;
    const next = new Map();
    try {
      for (const [species, atlas] of this.atlases) {
        const { model, texture } = tilted ? this.tiltedModel(species)
          : { model: this.models[species], texture: atlas };
        next.set(species, renderTreeCardShadow(this.pixi, model, texture.source.resource, light));
      }
    } catch (error) {
      for (const entry of next.values()) releaseTexture(entry.texture);
      throw error;
    }
    const previous = this.shadows;
    this.shadows = next;
    this.sunKey = key;
    this.maxExtent = Math.max(...[...next.values()].map(v => v.extent));
    // Keep the previous textures alive until all sprites have switched to the new cache.
    this.retired = previous;
    return true;
  }

  apply(instance, parent) {
    const entry = this.shadows.get(instance.treeVariantKey || instance.record.typeId.slice(5));
    if (!entry) return;
    if (!instance.cardShadow) {
      instance.shadow?.parent?.removeChild(instance.shadow);
      instance.shadow?.destroy();
      instance.shadow = new this.pixi.Sprite(entry.texture);
      // Opaque silhouettes union in an isolated target. Applying opacity to each sprite
      // would darken the same patch of ground again for every overlapping tree.
      instance.shadow.alpha = 1;
      instance.cardShadow = true;
      if (!this.coverageLayer) {
        this.coverageLayer = new this.pixi.Container();
        this.softEdge = new this.pixi.BlurFilter({ strength: 1.5, quality: 3 });
        this.opacity = new this.pixi.AlphaFilter({ alpha: 0.32 });
        this.coverageLayer.filters = [this.softEdge, this.opacity];
        parent.addChild(this.coverageLayer);
      }
      this.coverageLayer.addChild(instance.shadow);
    }
    instance.shadow.texture = entry.texture;
    instance.shadow.anchor.set(-entry.minX / entry.width, -entry.minY / entry.height);
    instance.shadow.width = entry.width * instance.variation;
    instance.shadow.height = entry.height * instance.variation;
    const root = instance.forestRoot ?? instance.record;
    instance.shadow.position.set(root.x, root.y);
  }

  finishSync() {
    for (const entry of this.retired?.values() || []) releaseTexture(entry.texture);
    this.retired = null;
  }

  destroy() {
    this.destroyed = true;
    this.finishSync();
    this.coverageLayer?.parent?.removeChild(this.coverageLayer);
    this.coverageLayer?.destroy({ children: false });
    this.softEdge?.destroy();
    this.opacity?.destroy();
    for (const entry of this.shadows.values()) releaseTexture(entry.texture);
    for (const texture of new Set(this.atlases.values())) releaseTexture(texture);
    for (const { texture } of this.tiltedModels.values()) releaseTexture(texture);
    this.tiltedModels.clear();
    this.shadows.clear();
    this.atlases.clear();
  }
}

export function projectedTreeCards(model, light) {
  const rotation = 35 * Math.PI / 180;
  const scale = model.modelScale;
  const project = ([x, y, z]) => {
    const worldX = (x * Math.cos(rotation) - z * Math.sin(rotation)) * scale;
    const worldY = (x * Math.sin(rotation) + z * Math.cos(rotation)) * scale;
    const distance = Math.max(0, y) * scale / light.slope;
    return [worldX - light.directionX * distance, worldY - light.directionY * distance];
  };
  return model.cards.map(card => {
    const [x, y, z] = card.center;
    const angle = card.index * Math.PI / 4;
    const point = (u, v) => (card.horizontal ?? card.index === 4)
      ? [x + u * card.width, y, z + v * card.height]
      : [x + u * card.width * Math.cos(angle), y - v * card.height,
        z - u * card.width * Math.sin(angle)];
    return [project(point(-0.5, -0.5)), project(point(0.5, -0.5)), project(point(-0.5, 0.5))];
  });
}

export function renderTreeCardShadow(pixi, model, atlas, light) {
  const points = projectedTreeCards(model, light);
  const all = points.flatMap(([a,b,c]) => [a,b,c,[b[0]+c[0]-a[0],b[1]+c[1]-a[1]]]);
  const minX = Math.floor(Math.min(0, ...all.map(p => p[0]))) - 2;
  const minY = Math.floor(Math.min(0, ...all.map(p => p[1]))) - 2;
  const width = Math.ceil(Math.max(0, ...all.map(p => p[0]))) + 2 - minX;
  const height = Math.ceil(Math.max(0, ...all.map(p => p[1]))) + 2 - minY;
  // Bound raster allocation even for a sun nearly on the horizon; preserve world extent.
  const resolution = Math.min(2, 1024 / Math.max(width, height));
  const canvas = createWorkerSafeCanvas(Math.ceil(width * resolution), Math.ceil(height * resolution));
  const ctx = canvas.getContext('2d');
  points.forEach(([a,b,c], i) => {
    ctx.setTransform((b[0]-a[0])*resolution/256, (b[1]-a[1])*resolution/256,
      (c[0]-a[0])*resolution/256, (c[1]-a[1])*resolution/256,
      (a[0]-minX)*resolution, (a[1]-minY)*resolution);
    ctx.drawImage(atlas, (i%4)*256, Math.floor(i/4)*256, 256,256, 0,0,256,256);
  });
  ctx.resetTransform();
  const pixels = ctx.getImageData(0,0,canvas.width,canvas.height);
  for (let i=0;i<pixels.data.length;i+=4) {
    pixels.data[i]=17; pixels.data[i+1]=23; pixels.data[i+2]=15;
    pixels.data[i+3]=pixels.data[i+3]>=128?255:0;
  }
  ctx.putImageData(pixels,0,0);
  const texture = pixi.Texture.from(canvas);
  return { texture, minX, minY, width, height,
    extent: Math.max(-minX,-minY,width+minX,height+minY) };
}

function releaseTexture(texture) {
  texture?.destroy(true);
}
