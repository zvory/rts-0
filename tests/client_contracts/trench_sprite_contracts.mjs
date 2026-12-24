import { makeTrenchBase } from "../../client/src/renderer/trench_batch.js";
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

  _mapTiltDegrees: 35,
  app: { renderer: { screen: { width: 800, height: 600 }, resolution: 2 } },
  // A tilted camera centers the screen in the doubled world sheet.
  world: { x: 400, y: 300, scale: { x: 1 } },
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
assert.equal(grassLip.corners, undefined, "an empty trench needs no lip projection");
assert.equal(grass.visible, true);
assert.equal(grassLip.visible, false, "empty trench draws just its base");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.visible, true);
assert.deepEqual(grass.corners, grassLip.corners);
const firstLip = grassLip.corners;
assert(grassLip.zIndex > 16);
assert.equal(sprites.drawOccupant(1, { y: 16 }, true), true);
assert.equal(grassLip.corners, firstLip, "a texture swap keeps the same projection");
assert.equal(grassLip.texture.frame.y, 52, "the reduced shadow keeps the same rim mesh");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.texture.frame.y, 26, "the next occupant restores the regular shadow");
assert.equal(sprites.drawOccupant(5, { y: 16 }), false, "unsupported terrain retains its procedural lip");

sprites.beginOccupants();
assert.equal(grassLip.visible, false);
assert.equal(grass.visible, true, "the excavation persists after its occupant leaves");
assert.equal(sprites.draw([...trenches], map, 32), painted);
assert.equal(meshes.length, 4, "identical trenches reuse existing painted meshes");

sprites.drawOccupant(1, { y: 16 });
renderer.world.x = -1200;
const originalBase = grass.corners;
assert.equal(sprites.draw(trenches, map, 32), painted, "offscreen trenches stay excluded from procedural paint");
assert.equal(grass.visible, false);
assert.equal(grass.corners, originalBase, "offscreen trenches skip mesh updates");
assert.equal(sprites.drawOccupant(1, { y: 16 }), true);
assert.equal(grassLip.visible, false, "offscreen occupancy does not show a lip");
renderer.world.x = 345;
sprites.draw(trenches, map, 32);
assert.equal(grass.visible, true, "a partially visible trench renders on re-entry");
assert.notDeepEqual(grass.corners, originalBase);
assert.equal(grassLip.corners, firstLip);
sprites.beginOccupants();
sprites.drawOccupant(1, { y: 16 });
assert.deepEqual(grass.corners, grassLip.corners, "a returning occupant gets the latest camera projection");
assert.equal(sandLip.corners, undefined, "an unoccupied lip stays untouched during camera motion");

renderer._mapTiltDegrees = 0;
sprites.draw(trenches, map, 32);
sprites.beginOccupants();
sprites.drawOccupant(1, { y: 16 });
sprites.drawOccupant(3, { y: 16 });
for (const mesh of [grass, grassLip, sand, sandLip]) {
  assert.deepEqual(mesh.corners, [-16.5, -15, 18, -15, 18, 11.25, -16.5, 11.25],
    "both layers scale to 75% around the trench center");
}

sprites.draw([trenches[1]], map, 32);
assert.equal(grass.destroyed, true, "fog-filtered trench removal releases both meshes");
assert.equal(grassLip.destroyed, true);
assert.equal(sand.destroyed, undefined);
const moved = { ...trenches[1], x: 49 };
sprites.draw([moved], map, 32);
assert.equal(sand.destroyed, true, "a changed coordinate replaces the base even when the id is unchanged");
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

// Pixi 8.19 keeps base batches separate across interleaved ground stamps.
{
  const layer = { children: [], addChild(child) { this.children.push(child); } };
  const submitted = [], updated = [], released = [];
  const gpu = { renderPipes: {
    blendMode: { pushBlendMode() {}, popBlendMode() {} },
    batch: { addToBatch(mesh) {
      submitted.push(mesh);
      mesh._batcher = { updateElement(item) { updated.push(item); } };
    } },
  } };
  const pixi = {
    Container: class {
      destroy() { layer.children.splice(layer.children.indexOf(this), 1); }
    },
    BatchableMesh: class {
      setTexture(texture) { this.texture = texture; }
      reset() { this.visible = false; released.push(this); }
    },
    Matrix: class {
      constructor(a, b, c, d, x, y) { Object.assign(this, { x, y }); }
      appendFrom(local) { Object.assign(this, local); }
    },
    PerspectivePlaneGeometry: class {
      constructor(options) { assert.deepEqual([options.verticesX, options.verticesY], [3, 3]); }
      setCorners(...points) { this.points = points; }
      destroy() { this.destroyed = true; }
    },
  };
  const add = trench => makeTrenchBase(pixi, layer, gpu, reduced, trench);
  const a = add(trenches[0]), b = add(trenches[1]);
  const stamp = {};
  layer.addChild(stamp);
  const c = add(trenches[2]);
  assert.equal(layer.children.length, 3);
  const [run, , last] = layer.children;
  a.visible = c.visible = true;
  run.collectRenderablesSimple({});
  last.collectRenderablesSimple({});
  assert.deepEqual(submitted.map(m => m.transform.x), [16, 80]);
  const pipe = gpu.renderPipes.rtsTrenches;
  a.setCorners(...originalBase);
  assert.equal(pipe.validateRenderable(run), false);
  pipe.updateRenderable(run);
  assert.deepEqual(updated, [submitted[0]]);
  assert.deepEqual(updated[0].geometry.points, originalBase);
  b.visible = true;
  assert.equal(pipe.validateRenderable(run), true);
  run.collectRenderablesSimple({});
  assert.deepEqual(submitted.slice(-2).map(m => m.transform.x), [16, 48]);
  a.destroy();
  assert.equal(pipe.validateRenderable(run), true);
  b.destroy();
  c.destroy();
  assert.deepEqual(layer.children, [stamp]);
  assert.equal(released.length, 3);
  assert(released.every(m => m.geometry.destroyed));
}
