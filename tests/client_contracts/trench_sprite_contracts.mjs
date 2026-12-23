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
class PerspectiveMesh {
  constructor({ texture }) {
    this.texture = texture;
    this.position = { set: (x, y) => { this.x = x; this.y = y; } };
  }
  setCorners(...corners) { this.corners = corners; }
  destroy() { this.destroyed = true; }
}

const atlas = new Texture({});
Object.assign(atlas, { width: 828, height: 630, source: {} });
const meshes = [];
const renderer = {
  _experimentalGraphicsEnabled: true,
  _mapTiltDegrees: 35,
  app: { renderer: { screen: { width: 800, height: 600 } } },
  world: { x: 0, y: 0, scale: { x: 1 } },
  layers: {
    trenches: { addChild: mesh => meshes.push(mesh) },
    units: { addChild: mesh => meshes.push(mesh) },
  },
  _trackVisualAsset(_name, promise) { return promise; },
};
const sprites = new TrenchSpriteLayer({
  renderer, normalize: normalizedTrenches,
  pixi: { Texture, Rectangle, PerspectiveMesh },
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
const [grass, grassLip, sand, sandLip] = meshes;
assert.deepEqual([grass.texture.frame.y, grassLip.texture.frame.y, sand.texture.frame.y, sandLip.texture.frame.y], [0, 26, 0, 26]);
assert.deepEqual(grass.corners, grassLip.corners);
assert.equal(grass.visible, true);
assert.equal(grassLip.visible, false, "empty trench draws just its base");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.visible, true);
assert(grassLip.zIndex > 16);
assert.equal(sprites.drawOccupant(1, { y: 16 }, true), true);
assert.equal(grassLip.texture.frame.y, 52, "the reduced shadow keeps the same rim mesh");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.texture.frame.y, 26, "the next occupant restores the regular shadow");
assert.equal(sprites.drawOccupant(5, { y: 16 }), false, "unsupported terrain retains its procedural lip");

sprites.beginOccupants();
assert.equal(grassLip.visible, false);
assert.equal(grass.visible, true, "the excavation persists after its occupant leaves");
assert.equal(sprites.draw([...trenches], map, 32), painted);
assert.equal(meshes.length, 4, "identical trenches reuse existing painted meshes");

renderer._mapTiltDegrees = 0;
sprites.draw(trenches, map, 32);
for (const mesh of [grass, grassLip, sand, sandLip]) {
  assert.deepEqual(mesh.corners, [-16.5, -15, 18, -15, 18, 11.25, -16.5, 11.25],
    "both layers scale to 75% around the trench center");
}

sprites.draw([trenches[1]], map, 32);
assert.equal(grass.destroyed, true, "fog-filtered trench removal releases both meshes");
assert.equal(grassLip.destroyed, true);
assert.equal(sand.destroyed, undefined);
renderer._experimentalGraphicsEnabled = false;
assert.equal(sprites.draw(trenches, map, 32), null);
assert.equal(sand.destroyed, true);
const frameTextures = [...sprites.cells];
sprites.destroy();
assert.equal(reduced.destroyedWithSource, true);
assert.equal(atlas.destroyedWithSource, true);
assert(frameTextures.every(texture => texture.destroyedWithSource === false));
