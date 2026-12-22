import {infantryFrameAlignmentY,infantryGroundAnchor} from '../client/src/renderer/rigs/infantry_ground_alignment.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {PANZERFAUST_COMBINED_PAGES as strips} from '../client/src/renderer/rigs/panzerfaust_combined_review.js';
import {selectPanzerfaustPage,panzerfaustLocalDirection,panzerfaustCardinalFrame} from '../client/src/renderer/rigs/panzerfaust_cardinal_animation.js';
const {getVisualProfile}=await import('../client/src/visual_profiles.js');
assert.equal(getVisualProfile('panzerfaust-sixteen-candidates').frameStripOverrides,undefined,'Lab uses the normal 70% route instead of overriding it with unscaled source strips');
const family={directionalPages:strips.map(strip=>({strip,texture:{}}))};
for(let h=0;h<16;h++){
 const e={state:'move',panzerfaustLoaded:true,facing:Math.PI/2+h*Math.PI/8};
 const context={frameStripMoving:true,now:0},page=selectPanzerfaustPage(family,e,context);
 assert.ok(page,'Intermediate heading must stay in combined family');
 const d=panzerfaustLocalDirection(page.strip,e,context);
 assert.equal(page.strip.panzerfaustHeadingIndices[d],h,'all sixteen headings have exact authored views');
 if(h%2===0)assert.equal(page.strip,strips[h%4===0?0:1]);
 assert.equal(panzerfaustCardinalFrame({strip:page.strip},e,context),d*15+1);
 assert.equal(page.strip.worldScale,.5);
 const aiming={...e,weaponFacing:e.facing+Math.PI/4,panzerfaustWindupProgress:.5};
 const expected=selectPanzerfaustPage(family,{state:'idle',facing:aiming.weaponFacing});
 assert.equal(selectPanzerfaustPage(family,aiming,context),expected);
}
assert.equal(new Set(strips.map(s=>s.panzerfaustFamilyId)).size,1);
console.log('Combined Panzerfaust: all sixteen exact source selections, windup and shared sampling passed');

// Normal experimental presentation must use the exact reviewed family, including
// after ammunition consumption, and wait for all atlas pages to be ready.
const {_experimentalRiflemanFrameStrip:route}=await import('../client/src/renderer/experimental_graphics.js');
let ready=false;
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor(key,strip){return strip.image===strips[1].image&&!ready?null:{page:strip.imageVersion};}};
const south={kind:'panzerfaust',panzerfaustLoaded:true,state:'idle',facing:Math.PI/2};
assert.equal(route.call(renderer,south),null,'an incomplete family must not become live');
ready=true;
for(let h=0;h<16;h++){
 const e={...south,state:'move',facing:Math.PI/2+h*Math.PI/8};
 const context={frameStripMoving:true};
 const actual=route.call(renderer,e,context),expected=selectPanzerfaustPage(family,e,context);
 assert.equal(actual.strip.image,expected.strip.image,'normal route keeps the approved artwork');
 assert.equal(actual.strip.worldScale,expected.strip.worldScale*(.7*1.1),'normal route applies the approved infantry enlargement');
 assert.equal(route.call(renderer,{...e,panzerfaustLoaded:false},context).strip,actual.strip,'spent loadout keeps the same family');
}
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,south),null,'default graphics remain unchanged');
console.log('Approved Panzerfaust normal routing: identical Lab pages, all-page readiness, spent loadout and opt-out passed');

// A visible shot can outlive its body instance (for example after viewport culling).
// Its fallback muzzle must use this family's heading and loaded/spent layout.
const {_drawMuzzleFlashes}=await import('../client/src/renderer/muzzle_feedback.js');
const {RecordingGraphics}=await import('./client_contracts/pixi_fakes.mjs');
for(const strip of strips)for(let d=0;d<4;d++)for(const loaded of [true,false]){
 const attacker={id:1,kind:'panzerfaust',state:'idle',x:100,y:200,
  facing:Math.PI/2+strip.panzerfaustHeadingIndices[d]*Math.PI/8,panzerfaustLoaded:loaded};
 const context={now:350,recoilProgress:1,recoilPhase:.1,recoilWeaponKind:'rifleman_rifle'};
 const g=new RecordingGraphics();
 _drawMuzzleFlashes.call({visualNow:()=>350,_feedbackGfx:g,
  _experimentalRiflemanFrameStrip:()=>({strip}),_unitRenderContexts:new Map([[1,context]])},
  {entityById:()=>attacker,liveMuzzleFlashes:()=>[{from:1,createdAt:350,weaponKind:'rifleman_rifle'}]});
 const frame=(loaded?d*15:60+d*9)+7,point=strip.poseGeometry.muzzleByFrame[frame];
 const [flash]=g.calls.filter(call=>call[0]==='drawCircle');
 assert.equal(flash[1],attacker.x+point.x);
 assert(Math.abs(flash[2]-(infantryGroundAnchor(attacker).y+point.y+infantryFrameAlignmentY(strip,frame)))<1e-8);
}
console.log('Combined Panzerfaust muzzle fallback: all pages and loadouts use the matching animation frame');

// Cumulative approval replaces every diagonal placeholder while preserving the
// previous loaded run/rifle pixels and their world anchors exactly.
const {PANZERFAUST_PREVIOUS_PAGES:previous}=await import('../client/src/renderer/rigs/panzerfaust_combined_review.js');
assert.equal(strips[0].image,previous[0].image,'cardinal art is unchanged');
assert.equal(strips[1].frameCount,100);
const artRoot=new URL('../client/assets/rigs/panzerfaust-diagonal-actions-v1/',import.meta.url);
const manifest=JSON.parse(fs.readFileSync(new URL('generated/manifest.json',artRoot)));
assert.equal(new Set(manifest.registrations.map(r=>`${r.source}/${r.heading}/${r.column}`)).size,64);
assert.ok(manifest.maxAlphaError<=1);
for(const layer of ['fixed','paint']){
 const old=PNG.sync.read(fs.readFileSync(new URL(`../client/assets/rigs/panzerfaust-rifleman-motion-v1/generated/${layer}.png`,import.meta.url)));
 const current=PNG.sync.read(fs.readFileSync(new URL(`generated/${layer}.png`,artRoot)));
 for(let d=0;d<4;d++)for(let pose=1;pose<=8;pose++){
  const frame=d*15+pose,x=frame%12*160,y=Math.floor(frame/12)*160;
  for(let row=0;row<160;row++){
   const i=((y+row)*old.width+x)*4;
   assert.deepEqual(current.data.subarray(i,i+640),old.data.subarray(i,i+640));
  }
  assert.deepEqual(strips[1].frameOrigins[frame],previous[1].frameOrigins[frame]);
 }
}
const reached=new Set();
for(let d=0;d<4;d++){
 const strip=strips[1],entity={state:'idle',panzerfaustLoaded:true,facing:Math.PI/2+strip.panzerfaustHeadingIndices[d]*Math.PI/8};
 for(const now of [0,650])reached.add(panzerfaustCardinalFrame({strip},entity,{now}));
 assert.equal(panzerfaustCardinalFrame({strip},entity,{now:650}),d*15);
 for(const progress of [0,.25,.5,.75])reached.add(panzerfaustCardinalFrame({strip},{...entity,panzerfaustWindupProgress:progress},{now:0}));
 for(const phase of [.1,.8])reached.add(panzerfaustCardinalFrame({strip},{...entity,panzerfaustLoaded:false},{now:0,recoilProgress:1,recoilPhase:phase,recoilWeaponKind:'panzerfaust_loaded_shot'}));
 for(const now of [0,180,360,540])reached.add(panzerfaustCardinalFrame({strip},{...entity,state:'move',panzerfaustLoaded:false},{now,frameStripMoving:true}));
 const target={...entity,panzerfaustLoaded:false,targetId:20},state={strip};
 reached.add(panzerfaustCardinalFrame(state,target,{now:0}));
 reached.add(panzerfaustCardinalFrame(state,target,{now:150}));
 for(const phase of [.1,.5,.9])reached.add(panzerfaustCardinalFrame({strip},target,{now:0,recoilProgress:1,recoilPhase:phase,recoilWeaponKind:'rifleman_rifle'}));
}
for(const registration of manifest.registrations.filter(r=>!['spent-idle','idle-breathe'].includes(r.role)))assert.ok(reached.has(registration.frame),`New frame ${registration.frame} must be reachable`);
const approval=JSON.parse(fs.readFileSync(new URL('approval.json',artRoot)));
assert.equal(approval.status,'user-approved-cumulative-eight-view-family');
for(const asset of approval.assets){
 const bytes=fs.readFileSync(new URL('../'+asset.file,import.meta.url));
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),asset.sha256,asset.file);
}
console.log('Cumulative Panzerfaust: active action cells reachable; idle-breathe assets retained without playback, prior run/fire pixels preserved, and reviewed hashes intact');

// The remaining eight views must keep every approved source cell represented,
// with no generated clipping and exact source/layer bytes from the reviewed Lab.
assert.equal(strips.length,4);
assert.deepEqual([...new Set(strips.flatMap(s=>s.panzerfaustHeadingIndices))].sort((a,b)=>a-b),Array.from({length:16},(_,i)=>i));
const intermediateRoot=new URL('../client/assets/rigs/panzerfaust-intermediate-eight-v1/',import.meta.url);
let intermediateCells=0;
for(const [index,group] of ['a','b'].entries()){
 const strip=strips[index+2],m=JSON.parse(fs.readFileSync(new URL('generated/'+group+'/manifest.json',intermediateRoot)));
 const cells=new Set(m.registrations.map(r=>`${r.source}/${r.heading}/${r.column}`));
 assert.equal(cells.size,96);intermediateCells+=cells.size;assert.ok(m.maxAlphaError<=1);
 assert.ok(m.registrations.every(r=>r.clipped===0));
 assert.equal(strip.frameCount,100);
 for(let f=0;f<100;f++){
  assert.equal(strip.frameOrigins[f].length,2);
  assert.ok(strip.poseGeometry.frameBounds[f].height>0);
  assert.ok(Number.isFinite(strip.poseGeometry.muzzleByFrame[f].x));
 }
}
assert.equal(intermediateCells,192);
const intermediateApproval=JSON.parse(fs.readFileSync(new URL('approval.json',intermediateRoot)));
assert.equal(intermediateApproval.status,'user-approved-sixteen-direction-family');
for(const asset of intermediateApproval.assets){
 const bytes=fs.readFileSync(new URL('../'+asset.file,import.meta.url));
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),asset.sha256,asset.file);
}
// Every page must be ready before the sixteen-view family becomes live.
for(const missing of strips){
 const incomplete={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor(key,strip){return strip.image===missing.image?null:{};}};
 assert.equal(route.call(incomplete,south),null);
}
console.log('Sixteen-direction Panzerfaust: 192 source cells, unclipped layers, four-page readiness and reviewed hashes passed');

// Both Lab loadouts share the original Panzerfaust body scale.
const { INFANTRY_MODEL_WORLD_PX_PER_METER } = await import('../client/src/renderer/rigs/infantry_visual_scale.js');
const { renderFrameStripUnit } = await import('../client/src/renderer/rigs/frame_strip_runtime.js');
assert.equal(INFANTRY_MODEL_WORLD_PX_PER_METER, 21.5 / 1.15);
const labRenderer = {
  _experimentalGraphicsEnabled: true,
  _panzerfaust3dExperiment: {render: () => 'launcher'},
  _rifleman3dExperiment: {render: () => 'rifle'},
};
const draw = (kind, panzerfaustLoaded, options = {}) => renderFrameStripUnit(
  labRenderer, {kind, panzerfaustLoaded}, strips[0], {}, {poolName:'units', layerName:'units', ...options},
);
assert.equal(draw('panzerfaust', true), 'launcher');
assert.equal(draw('panzerfaust', false), 'launcher');
assert.equal(draw('rifleman', false), 'rifle');
assert.equal(draw('panzerfaust', true, {silhouetteShadow:true}), null);
const trench = {renderContext:{occupiedTrench:true}};
assert.equal(draw('panzerfaust', true, trench), 'launcher');
assert.equal(draw('panzerfaust', false, trench), 'launcher');
assert.equal(draw('rifleman', true, trench), 'launcher');
assert.equal(draw('machine_gunner', false, trench), 'rifle');
assert.equal(draw('machine_gunner', false, {...trench, silhouetteShadow:true}), null);
labRenderer._experimentalGraphicsEnabled = false;
assert.equal(draw('panzerfaust', true), null);
