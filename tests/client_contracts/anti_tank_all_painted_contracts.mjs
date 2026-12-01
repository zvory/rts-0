import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {STRIPS} from '../../client/src/renderer/rigs/anti_tank_all_painted_metadata.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {scaleAntiTankStrip} from '../../client/src/renderer/rigs/anti_tank_visual_scale.js';
import {SETUP} from '../../client/src/protocol.js';

const pages=STRIPS.map(strip=>({strip:scaleAntiTankStrip(strip)})),entry={directionalPages:pages};
assert.equal(pages.length,4);
assert.equal(new Set(pages.map(p=>p.strip.imageVersion)).size,4,'each atlas page has its own texture cache identity');
for(let h=0;h<16;h++){
 const facing=-Math.PI/2+h*Math.PI/8,entity={facing,weaponFacing:facing,setupState:SETUP.DEPLOYED};
 const page=selectFrameStripPage(entry,entity),local=page.strip.supportWeaponHeadingIndices.indexOf(h);
 assert(local>=0);assert.equal(page.strip.worldScale,.375);
 assert.equal(frameStripFrameIndex(page.strip,entity,{}),4+local);
 for(const setupState of [SETUP.SETTING_UP,SETUP.TEARING_DOWN])for(let phase=0;phase<8;phase++){
  const e={...entity,facing:facing+Math.PI/8,weaponFacing:facing+Math.PI/4,setupState,setupFacing:facing};
  assert.equal(selectFrameStripPage(entry,e,{frameStripMoving:true}),page,'page follows setupFacing during transitions');
  assert.equal(frameStripFrameIndex(page.strip,e,{setupVisual:{frameProgress:(phase+.5)/8}}),8+local*8+phase);
 }
 for(let phase=0;phase<4;phase++){
  const c={recoilProgress:1,recoilPhase:(phase+.5)/4,recoilWeaponKind:'anti_tank_gun',frameStripMoving:true};
  const e={...entity,facing:facing+Math.PI/8};assert.equal(selectFrameStripPage(entry,e,c),page,'firing follows weaponFacing');
  assert.equal(frameStripFrameIndex(page.strip,e,c),40+local*4+phase);
 }
 assert.equal(frameStripFrameIndex(page.strip,{...entity,setupState:SETUP.PACKED},{}),local);
}
// The fourteen views the user liked must not change when calibrating NE/SW.
const root='client/assets/rigs/anti-tank-all-painted-candidate-v1';
const baseline=JSON.parse(fs.readFileSync(root+'/fourteen-preserved-pixels.json')),cache=new Map();
for(const record of baseline.records)for(const layer of ['fixed','paint','neutral']){
 const key=record.page+'/'+layer;if(!cache.has(key))cache.set(key,PNG.sync.read(fs.readFileSync(root+'/generated/p'+record.page+'/'+layer+'.png')));
 const png=cache.get(key),hash=crypto.createHash('sha256');for(const f of record.frames)for(let y=0;y<256;y++){const start=((Math.floor(f/8)*256+y)*png.width+f%8*256)*4;hash.update(png.data.subarray(start,start+1024));}
 assert.equal(hash.digest('hex'),record.sha256[layer],'a previously shown direction changed');
}
const approved='client/assets/rigs/anti-tank-pair-candidate-v2';
for(const request of JSON.parse(fs.readFileSync(approved+'/provenance.json')).requests){const bytes=fs.readFileSync(approved+'/'+request.output);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),request.sha256,'approved native art changed');}
const manifest=JSON.parse(fs.readFileSync(root+'/generated/manifest.json'));
assert.equal(manifest.freshPaintedDirections,14);assert.equal(manifest.modelSubstitutions,0);assert.equal(manifest.changedPixelsOutsideUpper,0);assert(manifest.maxAlphaError<=1);
assert.deepEqual(manifest.preservedApprovedDirections,['ne','sw']);assert.equal(manifest.approvedArtRecalibrated,true);
for(const h of ['ne','sw']){const record=manifest.records.find(r=>r.heading===h);assert.equal(record.sourceStatus,'approved-original-art-recalibrated');assert(record.layersPath.startsWith(approved));assert(record.setupPath.startsWith(approved));}
assert.equal(STRIPS.flatMap(s=>s.modelReferenceHeadings).length,0);
assert.equal(manifest.records.length,16);assert(manifest.records.every(r=>Math.abs(r.barrelAxisErrorDegrees)<=3));
assert(manifest.records.every(r=>Math.abs(r.worldWheelDiameterAfterRequestedScale-10.92)<1e-9));
console.log('Painted AT16: all heading/setup/recoil routes, physical scale, fixed-leg recoil unchanged fourteen views, and approved native-art preservation passed');
