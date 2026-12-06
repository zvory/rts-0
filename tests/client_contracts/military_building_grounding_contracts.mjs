import assert from 'node:assert/strict';
import { soilTileRects, maskBuildingSoil } from '../../client/src/renderer/building_soil_mask.js';
import { TERRAIN } from '../../client/src/protocol.js';
import { militaryGroundPixels, drawMilitaryBuildingGrounding } from '../../client/src/renderer/military_building_grounding.js';

const field = militaryGroundPixels();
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
  terrain.terrain.fill(TERRAIN.ROAD_BARE);
  maskBuildingSoil({ _map: terrain }, maskSlot, maskedSprite, { x: 48, y: 16 }, 96);
  assert.equal(maskedSprite.visible, false, 'road-only yard has no visible soil');
  terrain.terrain.fill(TERRAIN.DIRT_C);
  maskBuildingSoil({ _map: terrain }, maskSlot, maskedSprite, { x: 48, y: 16 }, 96);
  assert.equal(maskedSprite.visible, true, 'terrain edits restore soil on sand');
  assert.equal(maskSlot.rtsSoilMask, firstMask, 'mask is reused across terrain edits');
  const slots = new Map();
  const renderer = { _staticSlot(layer, id) {
    if (!slots.has(id)) slots.set(id, { position: { set() {} }, addChild() {}, destroy() {} });
    return slots.get(id);
  } };
  drawMilitaryBuildingGrounding(renderer, { id: 1, kind: 'barracks', x: 0, y: 0 });
  drawMilitaryBuildingGrounding(renderer, { id: 2, kind: 'training_centre', x: 200, y: 0 }, .5);
  const barracks = slots.get('militaryYard:1').rtsMilitaryGround.sprite;
  const training = slots.get('militaryYard:2').rtsMilitaryGround.sprite;
  assert.equal(creates, 1, 'both building kinds share one texture per renderer');
  assert.equal(barracks.texture, training.texture);
  assert.equal(barracks.width, 160 * 4 / (178 / 32));
  assert.equal(training.width, 176 * 4 / (209 / 32));
  assert.equal(training.alpha, .5, 'caller opacity applies to ground as well as body');
  for (const [id, kind, span] of [[4, 'factory', 256 * 4 / (347 / 48)], [5, 'steelworks', 208 * 4 / (366 / 48)], [6, 'engineering_complex', 224 * 4 / (351 / 48)]]) {
    drawMilitaryBuildingGrounding(renderer, { id, kind, x: 0, y: 0 });
    const sprite = slots.get(`militaryYard:${id}`).rtsMilitaryGround.sprite;
    assert.ok(Math.abs(sprite.width - span) < 1e-9, `${kind} soil follows body resize`);
    assert.equal(sprite.texture, barracks.texture);
    slots.get(`militaryYard:${id}`).destroy();
  }
  assert.equal(creates, 1, 'all five kinds share one soil texture');
  slots.get('militaryYard:1').destroy(); assert.equal(releases, 0, 'live slot retains shared texture');
  slots.get('militaryYard:2').destroy(); assert.equal(releases, 1, 'last slot frees the GPU texture');
  slots.get('militaryYard:2').destroy(); assert.equal(releases, 1, 'release is idempotent');
  drawMilitaryBuildingGrounding(renderer, { id: 3, kind: 'barracks', x: 0, y: 0 });
  assert.equal(creates, 2, 'can reacquire after cleanup');
  slots.get('militaryYard:3').destroy(); assert.equal(releases, 2);
} finally {
  globalThis.PIXI = previous.PIXI; globalThis.OffscreenCanvas = previous.OffscreenCanvas;
}
console.log('military soil opacity, shared texture and lifecycle passed');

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
