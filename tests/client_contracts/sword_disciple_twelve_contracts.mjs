import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {STRIP} from '../../client/src/renderer/rigs/sword_disciple_twelve_metadata.js';
import {KIND,STATE,WEAPON_KIND} from '../../client/src/protocol.js';
import {frameStripFrameIndex,frameStripSpriteOffset} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {_experimentalRiflemanFrameStrip as route} from '../../client/src/renderer/experimental_graphics.js';
const root=new URL('../../client/assets/rigs/sword-disciple-twelve-v1/',import.meta.url),rigs=new URL('../',root),read=(f,r=root)=>JSON.parse(fs.readFileSync(new URL(f,r))),mapping=read('generated/registration.json').sourceMapping;
assert.deepEqual(STRIP,read('generated/strip.json'));assert.equal(STRIP.worldScale,.5);assert.equal(STRIP.frameCount,120);assert.equal(STRIP.reviewFrameSequence,undefined);
for(const name of ['sword-disciple-twelve-v1','sword-disciple-intermediate-candidate-v2','sword-disciple-intermediate-ene-ssw-candidate-v1']){
 const r=new URL(name+'/',rigs),a=read('approval.json',r);assert.equal(a.status,'user-approved');
 for(const[f,hash]of Object.entries(a.sourceAndRuntimeHashes))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(f,r))).digest('hex'),hash,`${name}/${f}`);
}
const names=[...new Set(mapping.map(m=>m.source))],sources=Object.fromEntries(names.map(name=>[name,{strip:read(`${name}/generated/strip.json`,rigs),layers:Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,PNG.sync.read(fs.readFileSync(new URL(`${name}/generated/${l}.png`,rigs)))]))}]));
const layers=Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,PNG.sync.read(fs.readFileSync(new URL(`generated/${l}.png`,root)))]));
assert.equal(mapping.filter(m=>m.source==='sword-disciple-ready-motion-v1').length,80);assert.equal(new Set(mapping.map(m=>m.heading)).size,12);
for(const m of mapping){
 const old=sources[m.source],s=old.strip,i=m.frame,f=m.sourceFrame,[cx,cy]=m.cropOffset;
 assert.deepEqual(STRIP.frameOrigins[i],s.frameOrigins[f].map((v,j)=>v-m.cropOffset[j]));
 assert.deepEqual(STRIP.groundContactPointsByFrame[i],s.groundContactPointsByFrame[f]);
 assert.equal(STRIP.groundContactFacingByFrame[i],s.groundContactFacingByFrame[f]);
 const b=s.poseGeometry.frameBounds[f];assert.deepEqual(STRIP.poseGeometry.frameBounds[i],{...b,x:b.x-cx,y:b.y-cy});
 // Same body placement after padding-only crop, including Rifleman lower-bound alignment.
 const a=frameStripSpriteOffset(STRIP,i),o=frameStripSpriteOffset(s,f);
 for(const axis of ['x','y']){const j=axis==='x'?0:1,size=axis==='x'?'frameWidth':'frameHeight',anchor=axis==='x'?'anchorX':'anchorY';assert(Math.abs((m.cropOffset[j]-s[size]*s[anchor])*s.worldScale+o[axis]-(-STRIP[size]*STRIP[anchor]*STRIP.worldScale+a[axis]))<1e-9,'crop preserves world-pixel registration');}
 for(const l of Object.keys(layers)){
  const p=old.layers[l],q=layers[l];assert(q.width<=2048&&q.height<=2048);
  for(let y=0;y<192;y++)for(let x=0;x<192;x++){
   const at=((Math.floor(f/s.frameColumns)*192+y)*p.width+(f%s.frameColumns)*192+x)*4;
   if(x<cx||x>=cx+160||y<cy||y>=cy+192){assert.equal(p.data[at+3],0,'only fully transparent padding discarded');continue;}
   const to=((Math.floor(i/12)*192+y-cy)*q.width+(i%12)*160+x-cx)*4;
   for(let c=0;c<4;c++)assert.equal(q.data[to+c],p.data[at+c],`${l}/${i}/${x},${y}/${c}`);
  }
 }
}
const bearings=STRIP.directional.storedDirections;
const actor={kind:KIND.WARRIOR,state:STATE.IDLE};
const entity=bearing=>({...actor,facing:-Math.PI/2+bearing*Math.PI/8,weaponFacing:-Math.PI/2+bearing*Math.PI/8});
for(let slot=0;slot<12;slot++){
 const e=entity(bearings[slot]);assert.equal(frameStripFrameIndex(STRIP,e,{frameStripMoving:false}),slot);
 assert.equal(frameStripFrameIndex(STRIP,e,{frameStripMoving:false,swordReadyNearEnemy:true}),108+slot);
 for(let p=0;p<4;p++){
  assert.equal(frameStripFrameIndex(STRIP,e,{frameStripMoving:true,swordReadyNearEnemy:true,now:p*200}),12+slot*4+p);
  assert.equal(frameStripFrameIndex(STRIP,e,{frameStripMoving:true,swordReadyNearEnemy:true,recoilProgress:1,recoilPhase:(p+.1)/4,recoilWeaponKind:WEAPON_KIND.WARRIOR_SWORD}),60+p*12+slot);
 }
}
// Every continuous heading, including wrap and absent bearings, picks nearest approved art.
for(let step=-128;step<=256;step++){
 const bearing=step/16,wrapped=(bearing%16+16)%16;
 let slot=0,best=Infinity;for(let i=0;i<bearings.length;i++){const d=Math.abs(wrapped-bearings[i]),distance=Math.min(d,16-d);if(distance<best){best=distance;slot=i;}}
 assert.equal(frameStripFrameIndex(STRIP,entity(bearing),{frameStripMoving:false}),slot);
}
let loaded=false;const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor:()=>loaded?{}:null};assert.equal(route.call(renderer,actor),null);loaded=true;assert.equal(route.call(renderer,actor).strip,STRIP);assert.equal(route.call(renderer,actor,{occupiedTrench:true}),null);renderer._experimentalGraphicsEnabled=false;assert.equal(route.call(renderer,actor),null);
console.log('Sword Disciple twelve-heading contracts passed (120 exact visible cells, world registration, nearest bearing, run/fire/guard priority)');
