import assert from 'node:assert/strict';
import { soilTileRects, maskBuildingSoil } from '../../client/src/renderer/building_soil_mask.js';
import { TERRAIN } from '../../client/src/protocol.js';
import { buildingSoilPixels, drawBuildingSoil } from '../../client/src/renderer/building_soil.js';

const field = buildingSoilPixels();
let maxAlpha = 0;
for (let i = 3; i < field.pixels.length; i += 4) maxAlpha = Math.max(maxAlpha, field.pixels[i]);
assert.ok(maxAlpha > 140 && maxAlpha < 210, 'soil stays visible while native terrain shows through');
for (const index of [0, field.width - 1, (field.height - 1) * field.width, field.width * field.height - 1]) {
  assert.equal(field.pixels[index * 4 + 3], 0, 'outer corners are fully transparent');
}

const previous = { PIXI: globalThis.PIXI, OffscreenCanvas: globalThis.OffscreenCanvas };
let creates = 0, releases = 0;
try {
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return {
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {},
    }; }
  };
  globalThis.PIXI = {
    Graphics: class { clear() { return this; } rect() { return this; } fill() { return this; } },
    Texture: { from() { creates++; return { source: {}, destroy() { releases++; } }; } },
    Sprite: class { constructor(texture) { this.texture = texture; } position = { set() {} }; },
  };
  const terrain = { width: 3, height: 1, tileSize: 32, terrain: [0, 3, 13] };
  const maskSlot = { addChild() {} }, maskedSprite = {};
  maskBuildingSoil({ _map: terrain }, maskSlot, maskedSprite, { x: 48, y: 16 }, 96);
  assert.equal(maskedSprite.visible, true);
  assert.equal(maskedSprite.mask, maskSlot.rtsSoilMask);
  const firstMask = maskSlot.rtsSoilMask;
  const firstRows = soilTileRects(terrain, 48, 16, 96);
  assert.equal(soilTileRects(terrain, 48, 16, 96, firstRows), firstRows, 'unchanged runs are retained');
  terrain.terrain[2] = TERRAIN.ROAD_BARE;
  const shorter = soilTileRects(terrain, 48, 16, 96, firstRows);
  assert.deepEqual(shorter, [[0, 0, 32, 32]], 'an edit can remove the last run');
  assert.equal(firstRows.length, 2, 'previous mask data remains intact until redraw succeeds');
  terrain.terrain[1] = TERRAIN.GRASS;
  assert.deepEqual(soilTileRects(terrain, 48, 16, 96, shorter), [[0, 0, 64, 32]],
    'an in-place edit may change width without changing the run count');
  terrain.terrain.fill(TERRAIN.ROAD_BARE);
  maskBuildingSoil({ _map: terrain }, maskSlot, maskedSprite, { x: 48, y: 16 }, 96);
  assert.equal(maskedSprite.visible, false, 'road-only yard has no visible soil');
  terrain.terrain.fill(TERRAIN.DIRT_C);
  maskBuildingSoil({ _map: terrain }, maskSlot, maskedSprite, { x: 48, y: 16 }, 96);
  assert.equal(maskedSprite.visible, true, 'terrain edits restore soil on sand');
  assert.equal(maskSlot.rtsSoilMask, firstMask, 'mask is reused across terrain edits');
  const edge = { _map: { width: 2, height: 2, tileSize: 32, terrain: Array(4).fill(TERRAIN.GRASS) } };
  const edgeSlot = { addChild() {} }, edgeSprite = {};
  maskBuildingSoil(edge, edgeSlot, edgeSprite, { x: 32, y: 32 }, 58);
  assert.equal(edgeSlot.rtsSoilMask, undefined, 'a fully covered new slot allocates no mask');
  const rows = edgeSlot.rtsSoilMaskRects;
  maskBuildingSoil(edge, edgeSlot, edgeSprite, { x: 28, y: 32 }, 58);
  assert.equal(edgeSlot.rtsSoilMaskRects, rows);
  assert(edgeSprite.mask, 'moving across the map edge needs a mask even with identical rows');

  const slots = new Map();
  const renderer = { _staticSlot(layer, id, key, parent, visible = true) {
    if (!slots.has(id)) slots.set(id, { position: { set() {} }, addChild() {}, destroy() {} });
    slots.get(id).visible = visible;
    return slots.get(id);
  } };
  drawBuildingSoil(renderer, { id: 1, kind: 'barracks', x: 0, y: 0 });
  drawBuildingSoil(renderer, { id: 2, kind: 'training_centre', x: 200, y: 0 }, .5);
  const barracks = slots.get('buildingSoil:1').rtsBuildingSoil.sprite;
  const training = slots.get('buildingSoil:2').rtsBuildingSoil.sprite;
  assert.equal(creates, 1, 'both building kinds share one texture per renderer');
  assert.equal(barracks.texture, training.texture);
  assert.equal(barracks.width, 160 * 4 / (178 / 32));
  assert.equal(training.width, 176 * 4 / (209 / 32));
  assert.equal(training.alpha, .5, 'caller opacity applies to ground as well as body');
  const yard = { id: 1, kind: 'barracks', x: 128, y: 128 };
  const slot = slots.get('buildingSoil:1');
  const bounds = { left: 128 + barracks.width / 2, top: 0, right: 512, bottom: 512 };
  renderer._map = { width: 8, height: 8, tileSize: 32, terrain: Array(64).fill(TERRAIN.GRASS) };
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert(slot.visible && barracks.visible, 'an edge touching the padded view still renders');
  assert.equal(barracks.mask, null, 'a fully covered yard needs no stencil');
  assert.equal(slot.rtsSoilMask.visible, false, 'a detached stencil must not draw as ordinary geometry');
  renderer._map.terrain[4 * 8 + 3] = TERRAIN.ROAD_BARE;
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert.equal(barracks.mask, slot.rtsSoilMask, 'a single interior road restores clipping');
  assert.equal(slot.rtsSoilMask.visible, true);
  renderer._map.terrain[4 * 8 + 3] = TERRAIN.DIRT_C;
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert.equal(barracks.mask, null, 'filling an interior gap removes the stencil again');
  bounds.left++;
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert(!slot.visible && barracks.visible, 'the whole soil slot leaves the view together');
  renderer._map.terrain.fill(TERRAIN.ROAD_BARE);
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert(!slot.visible && !barracks.visible, 'terrain edits still update a culled sprite');
  bounds.left = 0;
  drawBuildingSoil(renderer, yard, 1, bounds);
  assert(slot.visible && !barracks.visible, 'a returning slot retains its road exclusion');
  assert.equal(slot.rtsBuildingSoil.sprite, barracks);
  for (const [id, kind, span] of [[4, 'factory', 256 * 4 / (347 / 48)], [5, 'steelworks', 208 * 4 / (366 / 48)], [6, 'engineering_complex', 224 * 4 / (351 / 48)], [7, 'resource_depot', 224 * (384 / 368) / 1.32]]) {
    drawBuildingSoil(renderer, { id, kind, x: 0, y: 0 });
    const sprite = slots.get(`buildingSoil:${id}`).rtsBuildingSoil.sprite;
    assert.ok(Math.abs(sprite.width - span) < 1e-9, `${kind} soil follows body resize`);
    assert.equal(sprite.texture, barracks.texture);
    slots.get(`buildingSoil:${id}`).destroy();
  }
  assert.equal(creates, 1, 'all six kinds, including the depot, share one soil texture');
  slots.get('buildingSoil:1').destroy(); assert.equal(releases, 0, 'live slot retains shared texture');
  slots.get('buildingSoil:2').destroy(); assert.equal(releases, 1, 'last slot frees the GPU texture');
  slots.get('buildingSoil:2').destroy(); assert.equal(releases, 1, 'release is idempotent');
  drawBuildingSoil(renderer, { id: 3, kind: 'barracks', x: 0, y: 0 });
  assert.equal(creates, 2, 'can reacquire after cleanup');
  slots.get('buildingSoil:3').destroy(); assert.equal(releases, 2);
} finally {
  globalThis.PIXI = previous.PIXI; globalThis.OffscreenCanvas = previous.OffscreenCanvas;
}
console.log('building soil sizing, clipping, shared texture and lifecycle passed');

// Exercise every terrain code and a mixed edge: soil can never cover a road or
// other disallowed surface, even with a building centered on neighboring grass.
const codes = Object.values(TERRAIN);
const map = { width: codes.length, height: 1, tileSize: 32, terrain: codes };
assert.deepEqual(soilTileRects(map, codes.length * 16, 16, codes.length * 32),
  [[0, 0, 32, 32], [codes.indexOf(TERRAIN.DIRT_C) * 32, 0, 32, 32]]);
assert.deepEqual(soilTileRects({width:3,height:1,tileSize:32,terrain:[0,3,13]},48,16,96),
  [[0,0,32,32],[64,0,32,32]]);
assert.deepEqual(soilTileRects(null, 0, 0, 160), []);

// Every boundary and corner clips the soil mask, including patches larger than
// the map. This invariant applies to both military yards and depot hardpack.
for (const tileSize of [24, 32]) {
  const edgeMap = { width: 4, height: 3, tileSize, terrain: new Array(12).fill(TERRAIN.GRASS) };
  const width = 4 * tileSize, height = 3 * tileSize;
  for (const [x, y] of [[0,0], [width,0], [0,height], [width,height],
    [0,height/2], [width,height/2], [width/2,0], [width/2,height]]) {
    for (const span of [80, 180, 400]) {
      const rects = soilTileRects(edgeMap, x, y, span);
      assert.ok(rects.length > 0, 'overlapping yard keeps its in-map portion');
      for (const [rx, ry, rw, rh] of rects) {
        assert.ok(rx >= 0 && ry >= 0 && rx + rw <= width && ry + rh <= height,
          'no dirt mask rectangle extends off the map');
      }
    }
  }
  for (const [x,y] of [[-500,0],[width+500,0],[0,-500],[0,height+500]]) {
    assert.deepEqual(soilTileRects(edgeMap,x,y,80), [], 'fully off-map yards are invisible');
  }
}
