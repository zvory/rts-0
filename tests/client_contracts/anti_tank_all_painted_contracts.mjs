import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PNG} from 'pngjs';
import {STRIPS} from '../../client/src/renderer/rigs/anti_tank_all_painted_metadata.js';
import {STRIPS as ORIGINAL} from '../../client/src/renderer/rigs/anti_tank_sixteen_review_metadata.js';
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
// Approved NE/SW pixels and attachment registration must remain exact.
for(const key of ['baseImage','paintImage']){
 const old=PNG.sync.read(fs.readFileSync('client'+ORIGINAL[2].teamPaint[key])),current=PNG.sync.read(fs.readFileSync('client'+STRIPS[2].teamPaint[key]));
 for(const d of [0,2])for(const f of [d,4+d,...Array.from({length:8},(_,i)=>8+d*8+i),...Array.from({length:4},(_,i)=>40+d*4+i)]){
  for(let y=0;y<256;y++){const start=((Math.floor(f/8)*256+y)*old.width+f%8*256)*4;assert(old.data.subarray(start,start+1024).equals(current.data.subarray(start,start+1024)),'approved NE/SW pixels changed');}
  assert.deepEqual(STRIPS[2].frameOrigins[f],ORIGINAL[2].frameOrigins[f]);assert.deepEqual(STRIPS[2].poseGeometry.muzzleByFrame[f],ORIGINAL[2].poseGeometry.muzzleByFrame[f]);
 }
}
const root='client/assets/rigs/anti-tank-all-painted-candidate-v1';
const manifest=JSON.parse(fs.readFileSync(root+'/generated/manifest.json'));
assert.equal(manifest.freshPaintedDirections,14);assert.equal(manifest.modelSubstitutions,0);assert.equal(manifest.changedPixelsOutsideUpper,0);assert(manifest.maxAlphaError<=1);
assert.deepEqual(manifest.preservedApprovedDirections,['ne','sw']);
assert.equal(STRIPS.flatMap(s=>s.modelReferenceHeadings).length,0);
assert.equal(manifest.records.length,16);assert(manifest.records.every(r=>Math.abs(r.barrelAxisErrorDegrees)<=3));
assert(manifest.records.every(r=>Math.abs(r.worldWheelDiameterAfterRequestedScale-10.92)<1e-9));
console.log('Painted AT16: all heading/setup/recoil routes, physical scale, fixed-leg recoil and exact approved NE/SW preservation passed');
