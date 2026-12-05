// Neutral-id samples below verify authored phase order; formation timing is covered in frame_strip_runtime_contracts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {KIND,STATE,WEAPON_KIND} from '../../client/src/protocol.js';
import {STRIP} from '../../client/src/renderer/rigs/sword_disciple_motion_metadata.js';
import {STRIPS as LIVE_PAGES} from '../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';
const LIVE_STRIP=LIVE_PAGES[0];
import {STRIP as ATTACK} from '../../client/src/renderer/rigs/sword_disciple_attack_sequence_metadata.js';
import {_experimentalRiflemanFrameStrip as route} from '../../client/src/renderer/experimental_graphics.js';
import {frameStripFrameIndex,frameStripVisualFacing} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {sampleWeaponRecoilCycle} from '../../client/src/weapon_recoil_cycle.js';

const root=new URL('../../client/assets/rigs/sword-disciple-motion-v1/',import.meta.url);
const rigs=new URL('../',root);
const read=file=>JSON.parse(fs.readFileSync(new URL(file,root)));
const approval=read('approval.json'),registration=read('generated/registration.json');
assert.equal(approval.status,'user-approved');
assert.deepEqual(approval.modelRunFrames,[3,5,8,10]);
assert.deepEqual(STRIP,read('generated/strip.json'));
assert.equal(STRIP.worldScale,ATTACK.worldScale);
assert.equal(STRIP.frameCount,72);
assert.equal(STRIP.fps,5);
assert.equal(STRIP.reviewFrameSequence,undefined);
for(const [file,hash] of Object.entries(approval.sourceAndRuntimeHashes))
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file,root))).digest('hex'),hash,file);
for(const phase of [3,5,8,10]) {
  const source=new URL(`sword-disciple-run-frame-${phase}-candidate-v1/`,rigs);
  const approved=JSON.parse(fs.readFileSync(new URL('approval.json',source)));
  const provenance=JSON.parse(fs.readFileSync(new URL('provenance.json',source)));
  assert.equal(approved.status,'user-approved');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL('sources/run-eight.png',source))).digest('hex'),provenance.sha256);
  for(const [file,hash] of Object.entries(approved.sourceAndRuntimeHashes))
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file,source))).digest('hex'),hash);
}
const sourceRoots={attack:new URL('sword-disciple-attack-sequence-review-v1/generated/',rigs),
  run:new URL('sword-disciple-run-cycle-review-v1/generated-moving/',rigs)};
const sources={attack:ATTACK,run:JSON.parse(fs.readFileSync(new URL('strip.json',sourceRoots.run)))};
for(const layer of ['fixed','paint','neutral']) {
  const current=PNG.sync.read(fs.readFileSync(new URL(`generated/${layer}.png`,root)));
  const originals=Object.fromEntries(Object.entries(sourceRoots).map(([key,url])=>[key,PNG.sync.read(fs.readFileSync(new URL(`${layer}.png`,url)))]));
  assert.ok(current.width<=2048&&current.height<=2048,'atlas fits deployment texture bound');
  registration.sourceMapping.forEach(({family,frame},index)=>{
    const old=originals[family];
    for(let y=0;y<192;y++) {
      const a=((Math.floor(index/8)*192+y)*current.width+index%8*192)*4;
      const b=((Math.floor(frame/8)*192+y)*old.width+frame%8*192)*4;
      assert.deepEqual(current.data.subarray(a,a+192*4),old.data.subarray(b,b+192*4),`${layer} ${family}/${frame} retained exactly`);
    }
    assert.deepEqual(STRIP.frameOrigins[index],sources[family].frameOrigins[frame]);
    assert.deepEqual(STRIP.poseGeometry.frameBounds[index],sources[family].poseGeometry.frameBounds[frame]);
    assert.deepEqual(STRIP.groundContactPointsByFrame[index],sources[family].groundContactPointsByFrame[frame]);
    if(family==='attack')assert.equal(STRIP.groundContactFacingByFrame[index],ATTACK.groundContactFacingByFrame[frame]);
  });
}
const subject={id:1,kind:KIND.WARRIOR,state:STATE.IDLE,x:100,y:200};
for(let d=0;d<8;d++) {
  const facing=-Math.PI/2+d*Math.PI/4,entity={...subject,id:undefined,facing,weaponFacing:facing};
  assert.equal(frameStripFrameIndex(STRIP,entity,{frameStripMoving:false}),d);
  assert.equal(STRIP.groundContactFacingByFrame[d],0,'idle contact stays horizontal');
  for(const state of [STATE.IDLE,STATE.MOVE,STATE.ATTACK])for(let phase=0;phase<4;phase++)for(const loop of [0,1,100]) {
    const context={now:loop*800+phase*200,frameStripMoving:true};
    const frame=8+d*4+phase;
    assert.equal(frameStripFrameIndex(STRIP,{...entity,state},context),frame,'real movement/pursuit loops four approved phases in order');
    assert.equal(STRIP.frameDirections[frame],d);
    assert.equal(STRIP.groundContactFacingByFrame[frame],facing);
    assert.equal(frameStripVisualFacing(STRIP,entity,context),0);
  }
  for(const elapsed of [0,179,180,359,360,539,540,719]) {
    const cycle=sampleWeaponRecoilCycle(KIND.WARRIOR,elapsed,WEAPON_KIND.WARRIOR_SWORD);
    const context={now:elapsed,frameStripMoving:true,recoilProgress:cycle.progress,recoilPhase:cycle.phase,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD};
    assert.equal(frameStripFrameIndex(STRIP,entity,context),40+Math.floor(elapsed/180)*8+d,'approved one-pass attack takes priority over moving run loop');
  }
}
let ready=false;
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor:()=>ready?{source:{}}:null};
assert.equal(route.call(renderer,subject),null);
ready=true;
assert.equal(route.call(renderer,subject).strip.image,LIVE_STRIP.image);
assert.equal(route.call(renderer,subject,{occupiedTrench:true}),null);
for(const kind of [KIND.BOW_NOVICE,KIND.WIND_ADEPT,KIND.WAR_ADEPT,KIND.MAGIC_ADEPT])assert.equal(route.call(renderer,{...subject,kind}),null);
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,subject),null);
console.log('sword_disciple_motion_contracts: approved 32-frame run cycle, exact idle/attack preservation, 8-way ordinary motion and fallback routing passed');
