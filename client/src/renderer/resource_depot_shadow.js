import { RESOURCE_DEPOT_SHADOW_PARTS } from './rigs/resource_depot_shadow_geometry.js';
import { RESOURCE_DEPOT_MODEL_SCALE } from './rigs/resource_depot_visual_scale.js';
import { projectedProxyPolygon, shadowSunModel } from './unified_gpu_shadows.js';
import { gfxFill, gfxNoFill, gfxPoly, gfxStroke } from './native_graphics.js';

export function resourceDepotShadowPolygons(entity, sun) {
  const light = shadowSunModel(sun);
  return RESOURCE_DEPOT_SHADOW_PARTS.map(part => projectedProxyPolygon({
    ...part, x: entity.x, y: entity.y,
    center: part.center.map(value => value * RESOURCE_DEPOT_MODEL_SCALE),
    size: part.size.map(value => value * RESOURCE_DEPOT_MODEL_SCALE),
  }, [light.directionX, light.directionY], light.slope));
}

// Entity-owned flat ground-plane shadow, independent of the moving-unit preference.
// Separate from upright body art so the open yard can receive projected coverage.
export function drawResourceDepotShadow(renderer, entity) {
  const sun = renderer._map?.sun;
  const key = `warehouseShadow|${RESOURCE_DEPOT_MODEL_SCALE}|${entity.x}|${entity.y}|${sun?.azimuthDegrees}|${sun?.elevationDegrees}`;
  const g = renderer._staticSlot('buildingShadows', `warehouseCast:${entity.id}`, key);
  g.position.set(0, 0);
  g.alpha = .25;
  if (g.rtsStaticRedraw === false) return;
  g.cacheAsTexture(false);
  gfxStroke(g, 0);
  // Opaque union in a cached texture, then one opacity: overlapping boxes never darken twice.
  gfxFill(g, 0x141310, 1);
  for (const polygon of resourceDepotShadowPolygons(entity, sun)) gfxPoly(g, polygon);
  gfxNoFill(g);
  g.cacheAsTexture({resolution: 2});
  g.alpha = .25;
  g.rtsStaticRenderKey = key;
}
