import assert from 'node:assert/strict';
import fs from 'node:fs';
import {getVisualProfile} from '../../client/src/visual_profiles.js';
import {STRIPS} from '../../client/src/renderer/rigs/bow_full16_candidate_metadata.js';
import {createLiveFrameStrips} from '../../client/src/renderer/rigs/frame_strip_routing.js';
import {selectFrameStripPage} from '../../client/src/renderer/rigs/frame_strip_page_selection.js';
import {frameStripFrameIndex} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
const override=getVisualProfile('bow-full16-candidate').frameStripOverrides[0];
assert.equal(override.directionalStrips,STRIPS);
assert(!STRIPS.includes(createLiveFrameStrips().get('bow_novice')),'candidate remains Lab-only');
const entry={directionalPages:STRIPS.map(strip=>({strip}))},reachable=new Set();
for(let d=0;d<16;d++){
 const facing=-Math.PI/2+d*Math.PI/8,entity={id:1,kind:'bow_novice',x:400,y:300,facing,weaponFacing:facing,state:'idle'},selected=selectFrameStripPage(entry,entity),strip=selected.strip,instance={strip};
 assert(strip.directional.storedDirections.includes(d));
 const frame=c=>frameStripFrameIndex(strip,entity,c,instance),base=(d%4)*10;
 assert.equal(frame({now:0}),base);reachable.add(d+':idle');
 const run=new Set();for(let now=0;now<1000;now+=40)run.add(frame({now,frameStripMoving:true}));assert.equal(run.size,4,'four real run phases reachable in '+d);
 for(const f of run){assert(f>=base+1&&f<=base+4);reachable.add(d+':'+f);}
 entity.targetId=99;entity.state='attack';for(const [now,phase]of [[1000,5],[1240,6],[1480,7]])assert.equal(frame({now,frameStripMoving:false}),base+phase);
 assert.equal(frame({now:1600,recoilProgress:1,recoilPhase:0}),base+8);assert.equal(frame({now:1700,recoilProgress:.2,recoilPhase:.9}),base+9);
 assert.equal(selectFrameStripPage(entry,{...entity,weaponFacing:facing+Math.PI},{frameStripMoving:true,recoilProgress:1}),selected,'moving body page ignores residual shot direction');
 assert(strip.shadowVolumesByFrame.every(x=>x.length>=20),'same posed model contributes body, limb and segmented bow shadow');
 const shadow=frameStripShadowOverrides({_rigRenderContextFor:()=>({now:1480}),_frameStripMovementVisual:()=>({moving:false}),_liveRigPools:{liveUnitRigs:new Map([[1,instance]])}},[entity],new Map([['bow_novice',entry]])).get(1);
 assert.equal(shadow.facing,0,'already rotated model volumes are not rotated twice');assert(shadow.volumes.length>=20);assert(shadow.groundOffsetY>0,'shadow shares rendered Bow ground anchor');
}
for(const strip of STRIPS){assert(strip.frameWidth*strip.frameColumns<=2048);assert(strip.frameHeight*Math.ceil(strip.frameCount/strip.frameColumns)<=2048);assert.equal(strip.frameCount,40);assert.equal(strip.frameDirections.length,40);}
const audit=JSON.parse(fs.readFileSync(new URL('../../client/assets/rigs/bow-disciple-full16-candidate-v1/generated/registration.json',import.meta.url)));
assert.equal(audit.frames.length,160);assert(audit.maxAlphaError<2/255);assert.equal(audit.frames.filter(x=>x.canonical).length,12);
for(const d of [8,9,12,13,14,15])assert(audit.frames.find(f=>f.phase==='release0'&&f.heading===['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][d]).source.includes('heading-defect-cutout'),'mixed release selection retains original correct cells');
console.log('Bow full16 candidate: Lab isolation, all headings, four run poses, draw/release feedback, model shadows and bounded atlases passed.');
