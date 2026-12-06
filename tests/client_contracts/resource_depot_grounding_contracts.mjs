import assert from 'node:assert/strict';
import { drawResourceDepotDirtYard, preloadResourceDepotDirtYard, destroyResourceDepotDirtYard } from '../../client/src/renderer/resource_depot_dirt_yard.js';
import { dryHardpackPixels } from '../../scripts/art/resource-depot-dirt-pixels.mjs';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { RESOURCE_DEPOT_VISUAL_SCALE } from '../../client/src/renderer/rigs/resource_depot_visual_scale.js';
const field=dryHardpackPixels(4181);
const baked=PNG.sync.read(readFileSync(new URL('../../client/assets/terrain/resource-depot-dry-hardpack.png',import.meta.url)));
assert.equal(baked.width,field.width);assert.equal(baked.height,field.height);
assert.deepEqual(baked.data,Buffer.from(field.pixels),'lossless bake preserves every approved generator byte');
assert.equal(RESOURCE_DEPOT_VISUAL_SCALE,384/368);
for(let y=-64;y<=64;y+=4)for(let x=-64;x<=64;x+=4){
  const px=Math.floor((x+112)*1024/224),py=Math.floor((y+112)*1024/224);
  assert.equal(field.pixels[(py*1024+px)*4+3],255,'hardpack must fill gameplay footprint');
}
assert.equal(field.pixels[3],0,'native terrain must show beyond irregular margins');
const previous=globalThis.PIXI;
let loaded=0,released=0;
try {
 globalThis.PIXI={Graphics:class{clear(){return this;}rect(){return this;}fill(){return this;}},Sprite:class{constructor(texture){this.texture=texture;this.position={set(){}};}}};
 const slots=new Map();
 const renderer={_staticSlot(layer,id){if(!slots.has(id))slots.set(id,{position:{set(){}},addChild(){},destroy(){}});return slots.get(id);}};
 const texture={source:{},destroy(){released++;}};
 const loadTexture=async()=>{loaded++;return texture;};
 const ready=preloadResourceDepotDirtYard(renderer,{loadTexture});
 assert.equal(ready,preloadResourceDepotDirtYard(renderer,{loadTexture}),'startup calls coalesce');
 await ready;
 assert.equal(texture.source.scaleMode,'linear');
 drawResourceDepotDirtYard(renderer,{id:1,x:0,y:0});
 drawResourceDepotDirtYard(renderer,{id:2,x:128,y:0});
 assert.equal(loaded,1,'depots share one decoded material');
 assert.ok(Math.abs(slots.get('warehouseYard:1').rtsDirtMaterial.sprite.width - 224 * (384/368) / 1.32) < 1e-9);
 assert.ok(Math.abs(slots.get('warehouseYard:1').rtsDirtMaterial.sprite.height - 224 * (384/368) / 1.32) < 1e-9);
 assert.equal(slots.get('warehouseYard:1').rtsDirtMaterial.sprite.texture,slots.get('warehouseYard:2').rtsDirtMaterial.sprite.texture);
 slots.get('warehouseYard:1').destroy();assert.equal(released,0);
 slots.get('warehouseYard:2').destroy();assert.equal(released,0,'renderer retains baked material across depot visibility changes');
 drawResourceDepotDirtYard(renderer,{id:3,x:256,y:0});assert.equal(loaded,1);
 slots.get('warehouseYard:3').destroy();
 destroyResourceDepotDirtYard(renderer);assert.equal(released,1);
 destroyResourceDepotDirtYard(renderer);assert.equal(released,1,'teardown is idempotent');
 const cancelled={};let complete;
 const pending=preloadResourceDepotDirtYard(cancelled,{loadTexture:()=>new Promise(resolve=>{complete=resolve;})});
 destroyResourceDepotDirtYard(cancelled);complete(texture);assert.equal(await pending,null);assert.equal(released,2,'late decode is released after teardown');
}finally{globalThis.PIXI=previous;}
console.log('resource depot baked footprint and material lifecycle passed');
