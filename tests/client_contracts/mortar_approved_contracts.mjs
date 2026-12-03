import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {STRIPS} from '../../client/src/renderer/rigs/mortar_approved_metadata.js';
import {Renderer} from '../../client/src/renderer/index.js';
import {_experimentalMortarFrameStrip} from '../../client/src/renderer/experimental_graphics.js';
import {frameStripFrameIndex,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';
import {PNG} from 'pngjs';

const root=new URL('../../client/assets/rigs/mortar-approved-five-v1/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root));
const registration=JSON.parse(read('registration.json')),approval=JSON.parse(read('approval.json'));
assert.ok(Math.abs(registration.worldPerMetre-7*1.15)<1e-12);
assert.deepEqual(STRIPS.map(s=>s.supportWeaponHeadingIndices[0]),[0,2,4,8,12]);
for(const[path,hash]of Object.entries(approval.sources))assert.equal(
 crypto.createHash('sha256').update(fs.readFileSync(new URL('../../'+path,import.meta.url))).digest('hex'),hash);
const cache=new Map(STRIPS.map(strip=>[`mortar-approved-five:${strip.imageVersion}`,{source:{},image:strip.image}]));
assert.equal(cache.size,5,'every heading needs a distinct loaded texture');
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextures:cache,
 _visualFrameStripTextureFor:Renderer.prototype._visualFrameStripTextureFor};
assert.equal(_experimentalMortarFrameStrip.call({...renderer,_experimentalGraphicsEnabled:false},{kind:'mortar_team'}),null);
assert.equal(_experimentalMortarFrameStrip.call(renderer,{kind:'rifleman'}),null);
const seen=new Set();
for(let h=0;h<16;h++)for(const moving of[false,true]){
 const entity={id:1,kind:'mortar_team',x:2000,y:1940,facing:-Math.PI/2+h*Math.PI/8,state:moving?'move':'idle'};
 const context={frameStripMoving:moving,now:300};
 const selected=_experimentalMortarFrameStrip.call(renderer,entity,context);
 const nearest=[0,2,4,8,12].reduce((best,n)=>{
  const d=x=>Math.min((x-h+16)%16,(h-x+16)%16);return d(n)<d(best)?n:best;
 });
 assert.equal(selected.strip.supportWeaponHeadingIndices[0],nearest);
 assert.equal(selected.texture.image,selected.strip.image,'selected page must show that page’s pixels');
 assert.equal(frameStripFrameIndex(selected.strip,entity,context),0);
 assert.equal(frameStripVisualFacing(selected.strip,entity,context),0,'never spin an oblique bitmap');
 seen.add(selected.texture);
 const shadows=frameStripShadowOverrides({_experimentalMortarFrameStrip:(e,c)=>_experimentalMortarFrameStrip.call(renderer,e,c),
  _rigRenderContextFor:()=>context,_frameStripMovementVisual:()=>({moving})},[entity],new Map(),{},{});
 assert.equal(shadows.get(1).facing,selected.strip.directional.firstFacing,'shadows follow snapped sprite bearing');
 assert.ok(shadows.get(1).volumes.length>0);
 const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:createInspectionPngPixiFactory()};
 const instance=renderFrameStripUnit(harness,entity,selected.strip,selected.texture,{poolName:'units',layerName:'units',renderContext:context});
 const strip=selected.strip,bounds=strip.poseGeometry.frameBounds[0];
 assert.ok(Math.abs(instance.visualTopY-(entity.y+(bounds.y-strip.frameOrigins[0][1])*strip.worldScale))<1e-8);
 instance.destroy();
}
assert.equal(seen.size,5);
for(const strip of STRIPS){
 const heading=strip.imageVersion.split('-').at(-1);
 const fixed=PNG.sync.read(read(`generated/${heading}-fixed.png`));
 const paint=PNG.sync.read(read(`generated/${heading}-paint.png`));
 const neutral=PNG.sync.read(read(`generated/${heading}-neutral.png`));
 assert.ok(fixed.width<=2048&&fixed.height<=2048);
 for(const color of[0xffffff,0x0072b2,0xd55e00]){
  const rgba=composeTeamPaintRgba(fixed.data,paint.data,color);
  for(let i=3;i<rgba.length;i+=4)assert.equal(rgba[i],neutral.data[i]);
 }
}
console.log('Approved mortar: five unique textures, 16 snapped bearings, +15% model scale, shadows, HP and palette alpha passed.');
