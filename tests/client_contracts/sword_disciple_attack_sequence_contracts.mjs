import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {KIND,STATE,WEAPON_KIND} from '../../client/src/protocol.js';
import {_experimentalRiflemanFrameStrip as route} from '../../client/src/renderer/experimental_graphics.js';
import {STRIP} from '../../client/src/renderer/rigs/sword_disciple_attack_sequence_metadata.js';
import {STRIPS as LIVE_PAGES} from '../../client/src/renderer/rigs/sword_disciple_sixteen_metadata.js';
const LIVE=LIVE_PAGES[0];
import {STRIP as BEFORE} from '../../client/src/renderer/rigs/sword_disciple_cardinal_candidate_metadata.js';
import {frameStripFrameIndex,frameStripSpriteOffset,frameStripVisualFacing,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {sampleWeaponRecoilCycle} from '../../client/src/weapon_recoil_cycle.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';

const root=new URL('../../client/assets/rigs/sword-disciple-attack-sequence-review-v1/',import.meta.url);
const prior=new URL('../../client/assets/rigs/sword-disciple-cardinal-candidate-v1/',import.meta.url);
const approval=JSON.parse(fs.readFileSync(new URL('approval.json',root)));
const names=['sword-disciple-attack-frame-three-candidate-v1','sword-disciple-attack-frame-four-candidate-v1',
  'sword-disciple-attack-frame-five-candidate-v2','sword-disciple-attack-candidate-v1'];
assert.equal(approval.status,'user-approved');
assert.deepEqual(approval.modelFrames,[3,4,5,6]);
for(const[file,hash]of Object.entries(approval.sourceAndRuntimeHashes)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(file,root))).digest('hex'),hash,
    `integration preserves the approved ${file}`);
}
assert.deepEqual(STRIP,JSON.parse(fs.readFileSync(new URL('generated/strip.json',root))));
assert.equal(STRIP.worldScale,BEFORE.worldScale);
assert.equal(STRIP.reviewFrameSequence,undefined);
for(const name of ['fixed','paint','neutral']) {
  const current=PNG.sync.read(fs.readFileSync(new URL(`generated/${name}.png`,root)));
  const old=PNG.sync.read(fs.readFileSync(new URL(`generated/${name}.png`,prior)));
  const restored=new PNG({width:old.width,height:old.height});
  for(let row=0;row<2;row++)for(let d=0;d<8;d++) {
    PNG.bitblt(current,restored,d*192+32,row*192+32,128,128,d*128,row*128);
  }
  assert.deepEqual(restored.data,old.data,'all sixteen idle/run material cells are exactly preserved');
  for(let phase=0;phase<4;phase++) {
    const source=PNG.sync.read(fs.readFileSync(new URL(`../${names[phase]}/generated/${name}.png`,root)));
    assert.deepEqual(current.data.subarray((phase+2)*192*1536*4,(phase+3)*192*1536*4),
      source.data.subarray(2*192*1536*4),'each attack row retains its exact approved component pixels');
  }
}
for(let frame=0;frame<16;frame++) {
  const old=BEFORE.poseGeometry.frameBounds[frame],next=STRIP.poseGeometry.frameBounds[frame];
  const a=frameStripSpriteOffset(BEFORE,frame),b=frameStripSpriteOffset(STRIP,frame);
  for(const[x,y]of [[0,0],[old.x,old.y],[old.x+old.width,old.y+old.height]]) {
    assert.equal((x-BEFORE.anchorX*128)*BEFORE.worldScale+a.x,
      (x+32-STRIP.anchorX*192)*STRIP.worldScale+b.x,'idle/run world x is unchanged');
    assert.equal((y-BEFORE.anchorY*128)*BEFORE.worldScale+a.y,
      (y+32-STRIP.anchorY*192)*STRIP.worldScale+b.y,'idle/run world y is unchanged');
  }
  assert.equal(next.x,old.x+32);assert.equal(next.y,old.y+32);
  assert.equal(next.width,old.width);assert.equal(next.height,old.height);
  assert.equal(STRIP.groundContactFacingByFrame[frame],0,'idle/run contact ellipse keeps its old orientation');
}

const subject={id:7,kind:KIND.WARRIOR,state:STATE.IDLE,x:100,y:200,facing:0,weaponFacing:0};
let ready=false;
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor:()=>ready?{source:{}}:null};
assert.equal(route.call(renderer,subject),null,'pending textures retain normal fallback');
ready=true;
const recoil={recoilProgress:1,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD};
assert.equal(route.call(renderer,subject,recoil).strip.image,LIVE.image,'real sword feedback uses the approved family');
assert.equal(route.call(renderer,subject,{...recoil,occupiedTrench:true}),null);
assert.equal(route.call(renderer,{...subject,occupiedTrenchId:1},recoil),null);
for(const kind of [KIND.BOW_NOVICE,KIND.WIND_ADEPT,KIND.WAR_ADEPT,KIND.MAGIC_ADEPT]) {
  assert.equal(route.call(renderer,{...subject,kind},recoil),null,'other disciples keep existing art');
}
renderer._experimentalGraphicsEnabled=false;
assert.equal(route.call(renderer,subject,recoil),null,'normal graphics remains unchanged');

for(let d=0;d<8;d++) {
  const facing=-Math.PI/2+d*Math.PI/4;
  const entity={...subject,state:STATE.ATTACK,facing:facing+Math.PI/2,weaponFacing:facing};
  for(const[elapsed,phase]of [[0,0],[100,0],[180,1],[300,1],[360,2],[480,2],[540,3],[719,3]]) {
    const cycle=sampleWeaponRecoilCycle(KIND.WARRIOR,elapsed,WEAPON_KIND.WARRIOR_SWORD);
    const context={now:elapsed,frameStripMoving:true,recoilProgress:cycle.progress,recoilPhase:cycle.phase,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD};
    assert.equal(frameStripFrameIndex(STRIP,entity,context),16+phase*8+d,
      '3/4/5/6 advance once on real sword feedback, following weapon heading even during pursuit');
    assert.equal(frameStripVisualFacing(STRIP,entity,context),0,'attack images never rotate as flat bitmaps');
  }
  const cycle=sampleWeaponRecoilCycle(KIND.WARRIOR,721,WEAPON_KIND.WARRIOR_SWORD);
  const resting={now:1e9,frameStripMoving:false,recoilProgress:cycle.progress,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD};
  assert.equal(frameStripFrameIndex(STRIP,entity,resting),d,'expired feedback returns to matching idle without looping');
  assert.equal(frameStripFrameIndex(STRIP,{...entity,facing},{...resting,frameStripMoving:true}),8+d,
    'moving pursuit returns to the approved held run pose');
  assert.equal(frameStripFrameIndex(STRIP,entity,{...recoil,recoilWeaponKind:WEAPON_KIND.DISCIPLE_ARROW}),d,
    'unrelated weapon feedback never invents a sword strike');
}
// Existing directional families retain their direction-major firing layout.
assert.equal(frameStripFrameIndex({frameCount:16,directional:{directionCount:2,firstFacing:0,firingStart:8,firingFrames:4}},
  {...subject,weaponFacing:Math.PI},{recoilProgress:1,recoilPhase:.6}),14);

const registration=JSON.parse(fs.readFileSync(new URL('generated/registration.json',root)));
assert.equal(registration.contactRegistration.length,32);
for(const entry of registration.contactRegistration) {
  const frame=entry.frame,phase=Math.floor((frame-16)/8),d=frame%8;
  const model=JSON.parse(fs.readFileSync(new URL(`../${names[phase]}/references/guide-manifest.json`,root)));
  const feet=model.poses[d].feet.filter(p=>p.center[1]<.16),foot=feet.findIndex(p=>p.name===entry.modelBone);
  const p=STRIP.groundContactPointsByFrame[frame][foot],angle=STRIP.groundContactFacingByFrame[frame];
  const projected=[p.x*Math.cos(angle)-p.y*Math.sin(angle),
    (p.x*Math.sin(angle)+p.y*Math.cos(angle))*Math.sin(55*Math.PI/180)];
  projected.forEach((v,i)=>assert.ok(Math.abs(v-entry.targetScreenOffset[i])<1e-9));
  const contacts=STRIP.groundContactPointsByFrame[frame],original=entry.modelContacts;
  assert.ok(Math.abs((contacts[1].x-contacts[0].x)-(original[1].x-original[0].x))<1e-9);
  assert.ok(Math.abs((contacts[1].y-contacts[0].y)-(original[1].y-original[0].y))<1e-9);
  assert.equal(contacts[0].rx,original[0].rx);assert.equal(contacts[0].ry,original[0].ry);
}
const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},
  _rigPixiFactory:createInspectionPngPixiFactory()};
const options={poolName:'units',layerName:'units',renderContext:{now:0,frameStripMoving:false,teamColor:0x4488ff}};
const entity={...subject,weaponFacing:-Math.PI/2};
const instance=renderFrameStripUnit(harness,entity,STRIP,{source:{}},options);
assert.equal(instance.groundShadow.rotation,0);
instance.update(entity,{...options.renderContext,...recoil,recoilPhase:.9});
assert.equal(instance._frameIndex,40);
assert.equal(instance.groundShadow.rotation,-Math.PI/2,'attack contacts follow the snapped heading');
instance.update(entity,options.renderContext);
assert.equal(instance.groundShadow.rotation,0,'idle contact orientation returns after the strike');
instance.destroy();
console.log('sword_disciple_attack_sequence_contracts: exact approved pixels, idle/run anchors, one-pass sword clock and model contacts passed');
