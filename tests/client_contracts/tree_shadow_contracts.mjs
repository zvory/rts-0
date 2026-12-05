import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { TREE_ART } from '../../client/src/renderer/tree_art.js';
import { TREE_DOODAD_GEOMETRY } from '../../client/src/config/doodads.js';
import { projectedTreeCards } from '../../client/src/renderer/tree_card_shadows.js';
import { TREE_SHADOW_MODELS, TREE_VARIANTS, treeShadowAtlasPath } from '../../client/src/renderer/tree_variants.js';

for (const variant of TREE_VARIANTS) {
  const original = new URL(`../../client/assets/doodads/trees-v3/${variant.id}/cards.png`, import.meta.url);
  const shared = new URL(`../../client${treeShadowAtlasPath(variant.id)}`, import.meta.url);
  assert.deepEqual(fs.readFileSync(shared), fs.readFileSync(original),
    `${variant.id} shares only byte-identical shadow-card input; its geometry stays independent`);
}

for (const [species, model] of Object.entries(TREE_ART)) {
  const png = PNG.sync.read(fs.readFileSync(new URL(`../../client/assets/doodads/tree-${species}.png`,import.meta.url)));
  const geometry = TREE_DOODAD_GEOMETRY[`tree.${species}`];
  let canopyArea = 0;
  for(let y=0;y<280;y++)for(let x=0;x<png.width;x++)canopyArea+=png.data[(y*png.width+x)*4+3]/255;
  const worldArea = canopyArea*geometry.widthPx/png.width*geometry.heightPx/png.height;
  assert(Math.abs(worldArea-6400)<0.1, `${species} canopy area must stay normalized`);
  assert.equal(model.cards.length,5);
  const east=projectedTreeCards(model,{directionX:1,directionY:0,slope:1});
  const west=projectedTreeCards(model,{directionX:-1,directionY:0,slope:1});
  const high=projectedTreeCards(model,{directionX:1,directionY:0,slope:2});
  for(let i=0;i<5;i++)for(let j=0;j<3;j++){
    assert(east[i][j].every(Number.isFinite));
    assert.equal(east[i][j][1],west[i][j][1], 'east/west sun leaves lateral coordinates unchanged');
    assert(Math.abs((east[i][j][0]+west[i][j][0])/2-(2*high[i][j][0]-east[i][j][0]))<1e-8,
      'doubling sun slope halves the shadow displacement');
  }
  assert.notDeepEqual(east,west,'sun direction must affect the card shadow');
}
console.log('✅ tree_shadow_contracts.mjs: normalized coverage and directional card projection passed');

const {installFakePixi} = await import('./pixi_fakes.mjs');
const {TreeCardShadows} = await import('../../client/src/renderer/tree_card_shadows.js');
const restore = installFakePixi();
try {
  const cache = new TreeCardShadows({pixi:PIXI,trackAsset:(_id,p)=>p,
    loadTexture:async()=>{const texture=PIXI.Texture.from({});texture.source.resource={};return texture;}});
  await cache.ready;
  assert(cache.sync({azimuthDegrees:315,elevationDegrees:45}));
  const parent=new PIXI.Container();
  const a={record:{typeId:'tree.oak',x:10,y:20},variation:1};
  const b={record:{typeId:'tree.oak',x:40,y:50},variation:1.08};
  cache.apply(a,parent);cache.apply(b,parent);
  assert.equal(a.shadow.alpha, 1, 'tree coverage is opaque before shared opacity');
  assert.equal(a.shadow.parent, b.shadow.parent, 'overlapping trees share one isolated coverage layer');
  assert.equal(a.shadow.parent.parent, parent, 'coverage stays on the ground layer');
  assert.equal(cache.coverageLayer.filters[1].options.alpha, 0.32, 'opacity is applied once after union');
  assert.equal(cache.coverageLayer.filters[0].options.strength, 1.5, 'combined coverage gets a modest soft edge');
  assert.equal(a.shadow.texture,b.shadow.texture,'one species shares one shadow texture across trees');
  assert.equal(b.shadow.width,a.shadow.width*1.08,'sprite and caster retain matching variation');
  assert.equal(cache.sync({azimuthDegrees:315,elevationDegrees:45}),false,'unchanged sun reuses raster');
  const old=a.shadow.texture;
  assert(cache.sync({azimuthDegrees:45,elevationDegrees:25}));
  assert(!old.destroyed,'old texture survives until sprites switch');
  cache.apply(a,parent);cache.apply(b,parent);cache.finishSync();
  assert(old.destroyed,'replaced sun texture is released after reassignment');
  cache.destroy();assert(a.shadow.texture.destroyed,'renderer teardown releases shared shadow cache');

  const resolvers=[],lateTextures=[];
  const late=new TreeCardShadows({pixi:PIXI,trackAsset:(_id,p)=>p,
    loadTexture:()=>new Promise(resolve=>resolvers.push(resolve))});
  late.destroy();for(const resolve of resolvers){const texture=PIXI.Texture.from({});lateTextures.push(texture);resolve(texture);}
  await late.ready;assert(lateTextures.every(t=>t.destroyed),'late asset completion after teardown releases atlases');

  const loads = [], releases = new Map();
  const shared = new TreeCardShadows({ pixi: PIXI, models: TREE_SHADOW_MODELS,
    atlasPath: treeShadowAtlasPath, trackAsset: (_id, promise) => promise,
    async loadTexture(_pixi, path) {
      loads.push(path);
      const texture = PIXI.Texture.from({});
      const destroy = texture.destroy.bind(texture);
      texture.destroy = (...args) => { releases.set(path, (releases.get(path) || 0) + 1); destroy(...args); };
      return texture;
    },
  });
  await shared.ready;
  assert.equal(loads.length, 7, 'fifteen caster models decode only seven distinct card images');
  assert.equal(shared.atlases.size, 15, 'each variant retains its own model-to-atlas routing');
  assert.equal(shared.atlases.get('oak'), shared.atlases.get('oak-2'));
  assert.notEqual(shared.models.oak.modelScale, shared.models['oak-2'].modelScale,
    'sharing inputs must not collapse variant geometry');
  shared.destroy();
  assert.deepEqual([...releases.values()], Array(7).fill(1), 'shared atlas sources are destroyed exactly once');

  const pending = [], lateReleases = [];
  const sharedLate = new TreeCardShadows({ pixi: PIXI, models: TREE_SHADOW_MODELS,
    atlasPath: treeShadowAtlasPath, trackAsset: (_id, promise) => promise,
    loadTexture: () => new Promise(resolve => pending.push(resolve)),
  });
  sharedLate.destroy();
  for (const resolve of pending) {
    const texture = PIXI.Texture.from({});
    let count = 0;
    texture.destroy = () => { count++; };
    lateReleases.push(() => count);
    resolve(texture);
  }
  await sharedLate.ready;
  assert.deepEqual(lateReleases.map(count => count()), Array(7).fill(1),
    'teardown during a shared load releases each late source once');
  assert.equal(sharedLate.atlases.size, 0, 'late completion cannot restore destroyed atlas references');
} finally {restore();}
console.log('✅ tree shadow cache sharing, sun invalidation and late teardown passed');
