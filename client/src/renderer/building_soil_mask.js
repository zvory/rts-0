import { TERRAIN } from '../protocol.js';

// Sand is the renderer's DIRT_C material. Clip every covered tile, including
// neighboring roads under the yard fringe, rather than testing the building center.
// Clamp the mask to the authoritative map bounds even when the sprite overlaps an edge.
export function soilTileRects(map, x, y, span, previous = null) {
  const size = map?.tileSize || 32;
  let rects = previous ?? [];
  let count = 0;
  if (!map?.terrain) return rects.length ? [] : rects;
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
        // Terrain may be edited in place. Compare exact runs during the scan
        // and allocate only from the first change onward.
        const leftPx = start * size, topPx = ty * size, widthPx = (tx - start) * size;
        const prior = rects[count];
        if (!prior || prior[0] !== leftPx || prior[1] !== topPx || prior[2] !== widthPx || prior[3] !== size) {
          if (rects === previous) rects = previous.slice(0, count);
          rects.push([leftPx, topPx, widthPx, size]);
        }
        count++;
        start = null;
      }
    }
  }
  return count === rects.length ? rects : rects.slice(0, count);
}

// The texture occupies a ground-aligned square. Only omit the stencil if
// uninterrupted eligible rows extend beyond all four edges, allowing two
// world pixels of slack for independent sprite and mask transforms.
function coversSoil(rects, entity, span) {
  const half = span / 2 + 2;
  let coveredY = entity.y - half;
  for (const [x, y, width, height] of rects) {
    if (x > entity.x - half || x + width < entity.x + half || y > coveredY) return false;
    coveredY = y + height;
  }
  return coveredY >= entity.y + half;
}

export function maskBuildingSoil(renderer, slot, sprite, entity, span) {
  const rects = soilTileRects(renderer._map, entity.x, entity.y, span, slot.rtsSoilMaskRects);
  // The same runs may cover a moved sprite differently near the map edge.
  const full = coversSoil(rects, entity, span);
  if (slot.rtsSoilMaskRects === rects && (sprite.mask == null) === full) return;
  if (full) {
    if (slot.rtsSoilMask) {
      // Detaching a Pixi stencil restores its ordinary drawing eligibility.
      slot.rtsSoilMask.visible = false;
      sprite.mask = null;
    }
  } else {
    if (!slot.rtsSoilMask) {
      slot.rtsSoilMask = new PIXI.Graphics();
      slot.addChild(slot.rtsSoilMask);
    }
    const mask = slot.rtsSoilMask;
    mask.clear();
    for (const rect of rects) mask.rect(...rect);
    mask.fill(0xffffff);
    mask.visible = true;
    sprite.mask = mask;
  }
  sprite.visible = rects.length > 0;
  slot.rtsSoilMaskRects = rects;
}
