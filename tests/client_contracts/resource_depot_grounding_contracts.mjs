import assert from 'node:assert/strict';
import { dryHardpackPixels, drawResourceDepotDirtYard } from '../../client/src/renderer/resource_depot_dirt_yard.js';
import { RESOURCE_DEPOT_VISUAL_SCALE } from '../../client/src/renderer/rigs/resource_depot_visual_scale.js';
const field=dryHardpackPixels(4181);
assert.equal(RESOURCE_DEPOT_VISUAL_SCALE,1.32);
for(let y=-64;y<=64;y+=4)for(let x=-64;x<=64;x+=4){
  const px=Math.floor((x+112)*1024/224),py=Math.floor((y+112)*1024/224);
  assert.equal(field.pixels[(py*1024+px)*4+3],255,'hardpack must fill gameplay footprint');
}
assert.equal(field.pixels[3],0,'native terrain must show beyond irregular margins');
const previous={PIXI:globalThis.PIXI,OffscreenCanvas:globalThis.OffscreenCanvas};
let created=0,released=0;
try {
 globalThis.OffscreenCanvas=class{constructor(w,h){this.width=w;this.height=h;}getContext(){return {createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}};}};
 globalThis.PIXI={Texture:{from(){created++;return {source:{},destroy(){released++;}};}},Sprite:class{constructor(texture){this.texture=texture;this.position={set(){}};}}};
 const slots=new Map();
 const renderer={_staticSlot(layer,id){if(!slots.has(id))slots.set(id,{position:{set(){}},addChild(){},destroy(){}});return slots.get(id);}};
 drawResourceDepotDirtYard(renderer,{id:1,x:0,y:0});
 drawResourceDepotDirtYard(renderer,{id:2,x:128,y:0});
 assert.equal(created,1,'depots share one material');
 assert.equal(slots.get('warehouseYard:1').rtsDirtMaterial.sprite.texture,slots.get('warehouseYard:2').rtsDirtMaterial.sprite.texture);
 slots.get('warehouseYard:1').destroy();assert.equal(released,0);
 slots.get('warehouseYard:2').destroy();assert.equal(released,1);
 drawResourceDepotDirtYard(renderer,{id:3,x:256,y:0});assert.equal(created,2,'last teardown releases cached material');
 slots.get('warehouseYard:3').destroy();assert.equal(released,2);
}finally{globalThis.PIXI=previous.PIXI;globalThis.OffscreenCanvas=previous.OffscreenCanvas;}
console.log('resource depot footprint and material lifecycle passed');
