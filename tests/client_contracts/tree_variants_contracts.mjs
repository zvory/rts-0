import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { DoodadLayer } from '../../client/src/renderer/doodad_layer.js';
import { TREE_VARIANTS, treeVariantLayout } from '../../client/src/renderer/tree_variants.js';
import { installFakePixi } from './pixi_fakes.mjs';

assert.equal(TREE_VARIANTS.length, 10);
for (const entry of TREE_VARIANTS) {
  const pixels = PNG.sync.read(fs.readFileSync(new URL(`../../client/assets/doodads/trees-v3/${entry.id}/sprite.png`, import.meta.url)));
  let area = 0;
  for (let y = 0; y < 280; y++) for (let x = 0; x < pixels.width; x++) area += pixels.data[(y * pixels.width + x) * 4 + 3] / 255;
  assert(Math.abs(area * entry.widthPx / 256 * entry.heightPx / 320 - 6400) < 0.1,
    `${entry.id} preserves normalized canopy area`);
}
const records = [
  { id: 2147499745, typeId: 'tree.oak', x: 4240, y: 3340 },
  { id: 2147499748, typeId: 'tree.oak', x: 4304, y: 3342 },
  { id: 2147499596, typeId: 'tree.oak', x: 4365, y: 3340 },
];
const layout = treeVariantLayout(records);
assert.equal(new Set(layout.values()).size, 3, 'foreground neighbors use all three appearances');
assert.deepEqual([...treeVariantLayout([...records].reverse())], [...layout], 'arrival order does not affect the layout');

const restore = installFakePixi();
try {
  const textures = [], tracked = new Set();
  const layer = new DoodadLayer({ pixi: PIXI, understoryLayer: new PIXI.Container(), canopyLayer: new PIXI.Container(),
    loadTexture: async (_pixi, image) => { const texture = PIXI.Texture.from(image); texture.source.resource = {}; textures.push(texture); return texture; },
    trackAsset: (id, promise) => { tracked.add(id); return promise; },
  });
  await layer.ready();
  assert.equal(tracked.size, 32, 'all fifteen tree sprites/casters and flowers are readiness-tracked by default');
  layer.replace(records);
  const camera = { containsProjected: () => true };
  const renderer = { _map: { sun: { azimuthDegrees: 315, elevationDegrees: 35 } } };
  layer.updateVisibility(camera, renderer);
  for (const record of records) {
    const instance = layer.instances.get(record.id), id = layout.get(record.id);
    assert.equal(instance.treeVariantId, id);
    const original = id.endsWith('-1');
    assert.equal(instance.display.texture, layer.textures.get(original ? 'tree.oak' : id));
    assert.equal(instance.shadow.texture, layer.treeShadows.shadows.get(original ? 'oak' : id).texture,
      'each sprite uses its selected matching model caster');
    assert.equal(instance.display.anchorY, original ? 310 / 320 : 280 / 320);
    assert.equal(instance.shadow.x, record.x);
    assert.equal(instance.shadow.y, record.y);
  }
  const shadow = layer.instances.get(records[0].id).shadow.texture;
  renderer._map.sun = { azimuthDegrees: 90, elevationDegrees: 45 };
  layer.updateVisibility(camera, renderer);
  assert(shadow.destroyed, 'sun changes release superseded variant rasters after reassignment');
  const firstTexture = layer.instances.get(records[0].id).display.texture;
  layer.replace([...records].reverse());
  assert.equal(layer.instances.get(records[0].id).display.texture, firstTexture, 'reordered maps keep their appearance');
  layer.patch({ removedIds: [records[1].id], upserts: [{ ...records[0], x: 4200 }] });
  assert.equal(layer.instances.size, 2);
  assert.equal(layer.instances.get(records[0].id).shadow.x, 4200);
  layer.destroy();
  assert(textures.every(texture => texture.destroyed), 'renderer teardown releases all loaded variant assets');
} finally { restore(); }
console.log('✅ tree variants: normalized coverage, normal routing, deterministic mixing, matched shadows, patches and teardown passed');
