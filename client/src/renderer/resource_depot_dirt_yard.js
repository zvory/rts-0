import { RESOURCE_DEPOT_SOIL_SCALE } from './rigs/resource_depot_visual_scale.js';
import { maskBuildingSoil } from './building_soil_mask.js';
import { loadWorkerSafeTexture } from './raster_primitives.js';

// Exact lossless bake of the approved seed; the source lives in scripts/art/resource-depot-dirt-pixels.mjs.
const EXTENT = 112 * RESOURCE_DEPOT_SOIL_SCALE;
const MATERIALS = new WeakMap();
const ASSET = '/assets/terrain/resource-depot-dry-hardpack.png?v=seed-4181';

export function preloadResourceDepotDirtYard(renderer, { loadTexture = loadWorkerSafeTexture } = {}) {
  const existing = MATERIALS.get(renderer);
  if (existing) return existing.ready;
  const shared = { texture: null, destroyed: false, ready: null };
  MATERIALS.set(renderer, shared);
  shared.ready = Promise.resolve(loadTexture(PIXI, ASSET)).then(texture => {
    if (!texture) throw new Error('Resource Depot hardpack texture failed to decode.');
    if (shared.destroyed || renderer._destroyed) {
      texture.destroy(true);
      return null;
    }
    texture.source.scaleMode = 'linear';
    shared.texture = texture;
    return texture;
  });
  return shared.ready;
}

export function destroyResourceDepotDirtYard(renderer) {
  const shared = MATERIALS.get(renderer);
  if (!shared || shared.destroyed) return;
  shared.destroyed = true;
  shared.texture?.destroy(true);
  shared.texture = null;
  MATERIALS.delete(renderer);
}

function createMaterial(renderer) {
  const shared = MATERIALS.get(renderer);
  if (!shared?.texture) throw new Error('Resource Depot hardpack must be ready before rendering.');
  const sprite = new PIXI.Sprite(shared.texture);
  sprite.width = EXTENT * 2;
  sprite.height = EXTENT * 2;
  return { sprite };
}

export function drawResourceDepotDirtYard(renderer, entity, alpha = 1) {
  const key = `depot-dry-hardpack|${entity.x}|${entity.y}|${alpha}`;
  const g = renderer._staticSlot('buildingShadows', `warehouseYard:${entity.id}`, key);
  g.position.set(0, 0);
  if (!g.rtsDirtMaterial) {
    const material = createMaterial(renderer);
    g.rtsDirtMaterial = material;
    g.addChild(material.sprite);
    const destroy = g.destroy.bind(g);
    g.destroy = options => destroy({ ...options, children: true });
  }
  g.rtsDirtMaterial.sprite.position.set(entity.x - EXTENT, entity.y - EXTENT);
  g.rtsDirtMaterial.sprite.alpha = alpha;
  maskBuildingSoil(renderer, g, g.rtsDirtMaterial.sprite, entity, EXTENT * 2);
  g.rtsStaticRenderKey = key;
}
