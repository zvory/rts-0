import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {STRIP} from '../../client/src/renderer/rigs/machine_gunner_sixteen_metadata.js';
import {SETUP, WEAPON_KIND} from '../../client/src/protocol.js';
const root='client/assets/rigs/machine-gunner-joint-sixteen-v1';
const old='client/assets/rigs/machine-gunner-joint-eight-v1';
const read=p=>JSON.parse(fs.readFileSync(p));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const portable=p=>p.replace(/^.*(?=\/client\/)/,'').replace(/^\//,'');
const manifest=read(root+'/manifest.json'),runtime=read(root+'/runtime-manifest.json');
const strip=read(root+'/generated/strip.json'),approved=read(old+'/generated/strip.json');
const approval=read(root+'/approval.json');
assert.deepEqual(STRIP,strip,'generated metadata must match the runtime atlas');
assert.equal(approval.status,'user-approved');
assert.equal(manifest.approved,true);
assert.equal(runtime.status,'user-approved');
assert.equal(strip.directional.directionCount,16);
assert.equal(strip.frameCount,160);
assert.equal(new Set(runtime.registrations.map(r=>r.frame)).size,160);
assert.equal(manifest.selectedInvocationRecords.length,12);
assert.equal(hash('client/assets/rigs/machine-gunner-joint-seed-ne-sw-v1/sources/seed.png'),manifest.canonicalSeedSha256);
for(const name of manifest.selectedInvocationRecords){
 const invocation=read(root+'/'+name);
 const sheet=name.split('/').at(-1).replace(/-(corrected|invocation)(?=\.json$)/,'').replace('.json','.png');
 assert.equal(hash(root+'/sources/'+sheet),invocation.sha256);
 assert(invocation.referenced_image_paths.some(p=>p.endsWith('/machine-gunner-joint-seed-ne-sw-v1/sources/seed.png')),'retain original NE/SW seed in every request');
 assert(invocation.referenced_image_paths.some(p=>p.endsWith('/approved-animation-contacts.png')),'retain original NE/SW running and lowering contacts');
 assert.equal(invocation.referenced_image_paths.length,invocation.inputSha256.length);
 invocation.referenced_image_paths.forEach((p,i)=>assert.equal(hash(portable(p)),invocation.inputSha256[i],name+': reference '+i));
}
const seen=new Set();
for(let d=0;d<16;d++){
 const facing=Math.PI/2+d*Math.PI/8,e={kind:'machine_gunner',facing,weaponFacing:facing,setupState:SETUP.PACKED};
 assert.equal(frameStripFrameIndex(strip,e,{now:0}),d);
 assert.equal(frameStripFrameIndex(strip,e,{now:0,recoilProgress:1,recoilWeaponKind:WEAPON_KIND.MACHINE_GUNNER_MG}),d,'no hip fire');
 assert.equal(frameStripFrameIndex(strip,{...e,facing:facing+2*Math.PI,weaponFacing:facing+2*Math.PI},{now:0}),d);
 seen.add(d);
 const fire=frameStripFrameIndex(strip,{...e,setupState:SETUP.DEPLOYED},{now:0});assert.equal(fire,80+d);seen.add(fire);
 for(let i=0;i<4;i++){
  const f=frameStripFrameIndex(strip,e,{now:i*1000/5.5+.01,frameStripMoving:true});assert.equal(f,16+d*4+i);seen.add(f);
 }
 for(const state of [SETUP.SETTING_UP,SETUP.TEARING_DOWN])for(let step=0;step<=100;step++){
  const f=frameStripFrameIndex(strip,{...e,setupState:state},{setupVisual:{frameProgress:step/100}});
  assert(f===d||f===80+d||(f>=96+d*4&&f<100+d*4));seen.add(f);
 }
}
assert.equal(seen.size,160,'native dispatcher reaches every frame');
for(const r of runtime.registrations){
 assert.equal(r.clipped,0);assert.equal(hash(r.source),r.sourceSha256);
 const b=strip.poseGeometry.frameBounds[r.frame];assert(b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.x+b.width<=156&&b.y+b.height<=156);
 assert(strip.frameOrigins[r.frame].every(Number.isFinite));
 assert(Object.values(strip.poseGeometry.muzzleByFrame[r.frame]).every(Number.isFinite));
 assert.equal(strip.shadowVolumesByFrame[r.frame].length,13);
 for(const box of strip.shadowVolumesByFrame[r.frame]){assert(box.center.every(Number.isFinite));assert(box.size.every(n=>Number.isFinite(n)&&n>0));}
}
const retained=runtime.registrations.filter(r=>r.approvedSourceFrame!=null);
assert.equal(retained.length,80);
assert.equal(new Set(retained.map(r=>r.approvedSourceFrame)).size,80);
for(const r of retained){
 assert.deepEqual(strip.poseGeometry.muzzleByFrame[r.frame],approved.poseGeometry.muzzleByFrame[r.approvedSourceFrame]);
 assert.deepEqual(strip.shadowVolumesByFrame[r.frame],approved.shadowVolumesByFrame[r.approvedSourceFrame]);
}
for(const layer of ['fixed','paint','neutral']){
 assert.equal(hash(root+'/generated/'+layer+'.png'),approval.reviewedLayerSha256[layer],'match the exact user-reviewed Lab layer');
 const a=PNG.sync.read(fs.readFileSync(old+'/generated/'+layer+'.png')),b=PNG.sync.read(fs.readFileSync(root+'/generated/'+layer+'.png'));
 assert(b.width<=2048&&b.height<=2048);
 for(const r of retained){
  const af=r.approvedSourceFrame,bf=r.frame,dx=approved.frameOrigins[af][0]-strip.frameOrigins[bf][0],dy=approved.frameOrigins[af][1]-strip.frameOrigins[bf][1];assert(Number.isInteger(dx)&&Number.isInteger(dy));
  for(let y=0;y<approved.frameHeight;y++)for(let x=0;x<approved.frameWidth;x++){
   const ai=((Math.floor(af/approved.frameColumns)*approved.frameHeight+y)*a.width+af%approved.frameColumns*approved.frameWidth+x)*4;
   if(!a.data[ai+3])continue;
   const xx=x-dx,yy=y-dy;assert(xx>=0&&xx<strip.frameWidth&&yy>=0&&yy<strip.frameHeight,'approved pixel clipped');
   const bi=((Math.floor(bf/strip.frameColumns)*strip.frameHeight+yy)*b.width+bf%strip.frameColumns*strip.frameWidth+xx)*4;
   assert.deepEqual(b.data.subarray(bi,bi+4),a.data.subarray(ai,ai+4),'approved pixels and world origins remain exact');
  }
 }
}
console.log('MG16: all160 frames, original seed/input hashes, exact reviewed layers, retained80-cell pixels/anchors/muzzles/shadows, no clipping/hip fire, <=2048 textures passed');
