import { TERRAIN } from '../protocol.js';

// Sand is the renderer's DIRT_C material. Clip every covered tile, including
// neighboring roads under the yard fringe, rather than testing the building center.
// Clamp the mask to the authoritative map bounds even when the sprite overlaps an edge.
export function soilTileRects(map, x, y, span) {
  const size = map?.tileSize || 32;
  const rects = [];
  if (!map?.terrain) return rects;
  const left = Math.max(0, Math.floor((x - span / 2) / size));
  const right = Math.min(map.width, Math.ceil((x + span / 2) / size));
  const top = Math.max(0, Math.floor((y - span / 2) / size));
  const bottom = Math.min(map.height, Math.ceil((y + span / 2) / size));
  for (let ty = top; ty < bottom; ty++) {
    let start = null;
    for (let tx = left; tx <= right; tx++) {
      const code = tx < right ? map.terrain[ty * map.width + tx] : null;
      const allowed = code === TERRAIN.GRASS || code === TERRAIN.DIRT_C;
      if (allowed && start === null) start = tx;
      if (!allowed && start !== null) {
        rects.push([start * size, ty * size, (tx - start) * size, size]);
        start = null;
      }
    }
  }
  return rects;
}

export function maskBuildingSoil(renderer, slot, sprite, entity, span) {
  const rects = soilTileRects(renderer._map, entity.x, entity.y, span);
  const key = JSON.stringify(rects);
  if (slot.rtsSoilMaskKey === key) return;
  if (!slot.rtsSoilMask) {
    slot.rtsSoilMask = new PIXI.Graphics();
    slot.addChild(slot.rtsSoilMask);
    sprite.mask = slot.rtsSoilMask;
  }
  const mask = slot.rtsSoilMask;
  mask.clear();
  for (const rect of rects) mask.rect(...rect);
  mask.fill(0xffffff);
  sprite.visible = rects.length > 0;
  slot.rtsSoilMaskKey = key;
}
