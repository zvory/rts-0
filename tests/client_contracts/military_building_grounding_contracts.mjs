import assert from 'node:assert/strict';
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
    Texture: { from() { creates++; return { source: {}, destroy() { releases++; } }; } },
    Sprite: class { constructor(texture) { this.texture = texture; } position = { set() {} }; },
  };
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
  assert.equal(barracks.width, 160); assert.equal(training.width, 176);
  assert.equal(training.alpha, .5, 'caller opacity applies to ground as well as body');
  for (const [id, kind, span] of [[4, 'factory', 256], [5, 'steelworks', 208], [6, 'engineering_complex', 224]]) {
    drawMilitaryBuildingGrounding(renderer, { id, kind, x: 0, y: 0 });
    const sprite = slots.get(`militaryYard:${id}`).rtsMilitaryGround.sprite;
    assert.equal(sprite.width, span);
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
