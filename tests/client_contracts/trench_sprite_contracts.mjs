import assert from "node:assert/strict";
import { TERRAIN } from "../../client/src/protocol.js";
import { normalizedTrenches } from "../../client/src/renderer/trenches.js";
import { trenchSpriteCell, TrenchSpriteLayer } from "../../client/src/renderer/trench_sprites.js";

const map = { width: 3, height: 1, tileSize: 32, terrain: [TERRAIN.GRASS, TERRAIN.DIRT_C, TERRAIN.WATER] };
const trenches = [
  { id: 1, x: 16, y: 16 },
  { id: 3, x: 48, y: 16 },
  { id: 5, x: 80, y: 16 },
];
assert.deepEqual(trenchSpriteCell(map, trenches[0], 32), { col: 0, row: 0 });
assert.deepEqual(trenchSpriteCell(map, trenches[1], 32), { col: 2, row: 0 });
assert.deepEqual(trenchSpriteCell(map, { ...trenches[0], id: 4 }, 32), { col: 0, row: 0 });
assert.equal(trenchSpriteCell(map, trenches[2], 32), null);
assert.equal(trenchSpriteCell(map, { id: 1, x: 96, y: 16 }, 32), null);

const samples = [];
class Texture {
  static from(canvas) {
    assert.deepEqual([canvas.width, canvas.height], [105, 78]);
    return Object.assign(new Texture({}), {source:{}});
  }
  constructor({ frame }) { this.frame = frame; }
  destroy(destroySource) { this.destroyedWithSource = destroySource; }
}
class Rectangle {
  constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
}
class Sprite {
  constructor(texture) {
    this.texture = texture;
    this.writes = 0;
    this.position = { set: (x, y) => { this.x = x; this.y = y; this.writes++; } };
    this.anchor = { set: (x, y) => { this.ax = x; this.ay = y; this.writes++; } };
    this.scale = { set: (x, y) => { this.sx = x; this.sy = y; this.writes++; } };
  }
  destroy() { this.destroyed = true; }
}
function bounds(sprite) {
  const { frame } = sprite.texture;
  const width = frame.width * sprite.sx, height = frame.height * sprite.sy;
  const left = sprite.x - sprite.ax * width, top = sprite.y - sprite.ay * height;
  return [left, top, left + width, top + height];
}

const atlas = new Texture({});
Object.assign(atlas, { width: 828, height: 630, source: {} });
const bases = [], lips = [];
const renderer = {

  _mapTiltDegrees: 35,
  app: { renderer: { screen: { width: 800, height: 600 }, resolution: 2 } },
  // A tilted camera centers the screen in the doubled world sheet.
  world: { x: 400, y: 300, scale: { x: 1 } },
  layers: {
    trenches: { addChild: sprite => bases.push(sprite) },
    units: { addChild: sprite => lips.push(sprite) },
  },
  _trackVisualAsset(_name, promise) { return promise; },
};
const sprites = new TrenchSpriteLayer({
  renderer, normalize: normalizedTrenches,
  pixi: { Texture, Rectangle, Sprite },
  loadTexture: async () => atlas,
  createCanvas: (width, height) => ({width, height, getContext: () => ({
    drawImage(...args) { samples.push(args.slice(1)); }
  })}),
});
assert.equal(sprites.draw(trenches, map, 32), null, "the procedural layer still owns unready assets");
await sprites.loadPromise;
assert.equal(atlas.destroyedWithSource, true);
assert.equal(sprites.atlas.source.scaleMode, "nearest");
assert.equal(samples.length, 9);
assert.deepEqual(samples[8], [552,420,276,210,70,52,35,26]);
const reduced = sprites.atlas;
const painted = sprites.draw(trenches, map, 32);
assert.deepEqual([...painted], [1, 3]);
const [grass, sand] = bases, [grassLip, sandLip] = lips;
assert.deepEqual([grass.texture.frame.y, grassLip.texture.frame.y, sand.texture.frame.y, sandLip.texture.frame.y], [0, 26, 0, 26]);
assert.deepEqual(bounds(grass), [-0.5, 1, 34, 27.25], "the authored anchor scales around the trench center");
assert.equal(grass.visible, true);
assert.equal(grassLip.visible, false, "empty trench draws just its base");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.visible, true);
assert.deepEqual(bounds(grass), bounds(grassLip));
assert(grassLip.zIndex > 16);
assert.equal(sprites.drawOccupant(1, { y: 16 }, true), true);
assert.deepEqual(bounds(grassLip), bounds(grass), "a texture swap keeps the rim registered");
assert.equal(grassLip.texture.frame.y, 52, "the reduced shadow keeps the same rim sprite");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.texture.frame.y, 26, "the next occupant restores the regular shadow");
assert.equal(sprites.drawOccupant(5, { y: 16 }), false, "unsupported terrain retains its procedural lip");

sprites.beginOccupants();
assert.equal(grassLip.visible, false);
assert.equal(grass.visible, true, "the excavation persists after its occupant leaves");
assert.equal(sprites.draw([...trenches], map, 32), painted);
assert.deepEqual([bases.length, lips.length], [2, 2], "identical trenches reuse existing sprites");

sprites.drawOccupant(1, { y: 16 });
renderer.world.x = -1200;
assert.equal(sprites.draw(trenches, map, 32), painted, "offscreen trenches stay excluded from procedural paint");
assert.equal(grass.visible, false);
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.visible, false, "offscreen occupancy does not show a lip");
renderer.world.x = 345;
sprites.draw(trenches, map, 32);
assert.equal(grass.visible, true, "a partially visible trench renders on re-entry");
sprites.beginOccupants();
sprites.drawOccupant(1, { y: 16 });
assert.equal(grassLip.visible, true, "the rim returns on the very first frame");

renderer._mapTiltDegrees = 0;
renderer.world.scale.x = 2;
renderer.world.x = -67;
sprites.draw(trenches, map, 32);
assert.equal(grass.visible, true, "the final pixel of the base is still visible at double zoom");
renderer.world.x = -69;
sprites.draw(trenches, map, 32);
assert.equal(grass.visible, false);
assert.equal(grassLip.visible, false);
assert.equal(sand.visible, true);
for (const sprite of [...bases, ...lips]) {
  assert.equal(sprite.writes, 3, "panning, zooming and changing tilt leave sprite transforms untouched");
}
const larger = { ...trenches[1], radiusTiles: 0.75 };
sprites.draw([trenches[0], larger], map, 32);
assert.deepEqual(bounds(sprites.entries.get(larger.id).base), [15, -14, 84, 38.5]);
assert.deepEqual(bounds(sprites.entries.get(larger.id).lip), [15, -14, 84, 38.5]);

sprites.draw([trenches[1]], map, 32);
assert.equal(grass.destroyed, true, "fog-filtered trench removal releases both sprites");
assert.equal(grassLip.destroyed, true);
assert.equal(sand.destroyed, true, "a radius change replaces the base");
const restored = sprites.entries.get(3).base;
const moved = { ...trenches[1], x: 49 };
sprites.draw([moved], map, 32);
assert.equal(restored.destroyed, true, "a changed coordinate replaces the base even when the id is unchanged");
assert.equal(sprites.entries.get(moved.id).base.x, 49);
const changedMap = { ...map, terrain: [...map.terrain] };
changedMap.terrain[1] = TERRAIN.WATER;
assert.equal(sprites.draw([moved], changedMap, 32).size, 0, "terrain changes release the sprite exclusion");
assert.equal(sprites.normalized[0].id, moved.id, "the procedural fallback still receives this trench");
changedMap.terrain[1] = TERRAIN.GRASS;
assert.equal(sprites.draw([moved], changedMap, 32).has(moved.id), true);
const returned = sprites.entries.get(moved.id);
sprites.reset();
assert.equal(returned.base.destroyed, true);
assert.equal(sprites.normalized, null);
const frameTextures = [...sprites.cells];
sprites.destroy();
assert.equal(reduced.destroyedWithSource, true);
assert.equal(atlas.destroyedWithSource, true);
assert(frameTextures.every(texture => texture.destroyedWithSource === false));
