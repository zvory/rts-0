import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PNG} from 'pngjs';
import {KIND} from '../../client/src/protocol.js';
import {createBuildingPngRigAtlases, tankTrapAtlasVariant, experimentalTankTrapReady} from '../../client/src/renderer/rigs/building_png.js';
import {TANK_TRAP_SHADOW_PARTS, TANK_TRAP_ANGLES, TANK_TRAP_SCALES} from '../../client/src/renderer/rigs/tank_trap_shadow_geometry.js';
import {drawTankTrapContactPatches, tankTrapContactPatches} from '../../client/src/renderer/tank_trap_contact_patches.js';
const root=new URL('../../client/assets/rigs/tank-trap-grounded-v2/',import.meta.url);
const model=JSON.parse(fs.readFileSync(new URL('model.json',root))),contacts=JSON.parse(fs.readFileSync(new URL('contacts.json',root))).contacts;
assert.equal(contacts.length,3);
for(const contact of contacts)for(const edge of contact.edge)assert(Math.abs(edge[2])<1e-9,'all three supporting edges lie on ground');
for(const part of TANK_TRAP_SHADOW_PARTS){
 const mesh=model.primitives.find(p=>p.id===part.id);assert(mesh);
 for(const vertex of mesh.vertices){
  const q=vertex.map((v,i)=>v-part.center[i]),c=Math.cos(part.yaw),s=Math.sin(part.yaw),x=q[0]*c+q[1]*s,y=-q[0]*s+q[1]*c;
  const cp=Math.cos(part.pitch),sp=Math.sin(part.pitch),local=[x*cp+q[2]*sp,y,-x*sp+q[2]*cp];
  local.forEach((v,i)=>assert(Math.abs(v)<=part.size[i]/2+1e-9,`${part.id} model vertex stays inside shadow box`));
 }
}
const atlas=createBuildingPngRigAtlases().get(KIND.TANK_TRAP),pixels=PNG.sync.read(fs.readFileSync(new URL('atlas.png',root)));
for(let variant=0;variant<4;variant++){
 const selected=tankTrapAtlasVariant(atlas,variant);assert.equal(selected,tankTrapAtlasVariant(atlas,variant+4));
 assert.equal(selected.sprites[0].frame.x,variant*256);assert.equal(selected.sprites[0].tintSlot,'fixed');
 let left=256,right=0,top=256,bottom=0;for(let y=0;y<256;y++)for(let x=0;x<256;x++)if(pixels.data[(y*1024+variant*256+x)*4+3]>64){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 assert.equal((right-left+1)/selected.sprites[0].frame.pixelsPerUnitX,32,'every view spans a full tile without changing footprint');
 assert(left>0&&right<255&&top>0&&bottom<255,'all beam tips retain a transparent border without atlas clipping');
 const feet=tankTrapContactPatches({id:variant,x:100,y:200});
 contacts.forEach((contact,i)=>{
  const [x,y]=contact.center,a=TANK_TRAP_ANGLES[variant],scale=TANK_TRAP_SCALES[variant];
  assert(Math.abs(feet[i].x-100-(x*Math.cos(a)-y*Math.sin(a))*scale)<1e-9);
  assert(Math.abs(feet[i].y-200-(x*Math.sin(a)+y*Math.cos(a))*scale)<1e-9);
 });
}
assert.equal(experimentalTankTrapReady({_experimentalGraphicsEnabled:false,_buildingPngRigAtlasTextures:new Map([[KIND.TANK_TRAP,{}]])}),false);
assert.equal(experimentalTankTrapReady({_experimentalGraphicsEnabled:true,_buildingPngRigAtlasTextures:new Map()}),false);
assert.equal(experimentalTankTrapReady({_experimentalGraphicsEnabled:true,_buildingPngRigAtlasTextures:new Map([[KIND.TANK_TRAP,{}]])}),true);
let polygons=0,creases=0;const g={position:{set(){}},poly(){polygons++;return this;},fill(){return this;},moveTo(){return this;},lineTo(){return this;},stroke(){creases++;return this;}};
const renderer={visualNow(){throw Error('approved grounding must never blink');},_staticSlot(){g.rtsStaticRedraw=true;return g;}};
drawTankTrapContactPatches(renderer,{id:21,x:528,y:432});assert.equal(polygons,12);assert.equal(creases,3);
console.log('tank_trap_grounding_contracts: ok');
