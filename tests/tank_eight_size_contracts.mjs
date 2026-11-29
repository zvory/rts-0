import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { TANK_EIGHT_STRIP } from '../client/src/renderer/rigs/tank_eight_metadata.js';
import { tankEightTurretOffset } from '../client/src/renderer/rigs/tank_eight_animation.js';
import { projectPoint } from '../scripts/art/unit-pose-guide/geometry.mjs';

const root='client/assets/rigs/kriegsia-tank-eight-review-v1';
const packing=JSON.parse(fs.readFileSync(`${root}/packing.json`));
const landmarkFile=JSON.parse(fs.readFileSync(`${root}/references/hull-deck-landmarks.json`));
const model=JSON.parse(fs.readFileSync(`${root}/references/hull/posed-model.json`));
const deck=model.primitives.find(p=>p.id==='upper-hull');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const polygonArea=points=>Math.abs(points.reduce((sum,p,i)=>{
  const q=points[(i+1)%points.length];return sum+p[0]*q[1]-p[1]*q[0];
},0))/2;
const targetWorldArea=deck.size[0]*deck.size[1]*Math.sin(55*Math.PI/180)*11**2;
assert.equal(hash(`${root}/sources/hull-eight.png`),landmarkFile.provenance.sourceSha256);
const approved=JSON.parse(fs.readFileSync(`${root}/generation-results.json`));
for(const part of approved.records)assert.equal(hash(`${root}/${part.source}`),part.sourceSha256,'approved raw generation bytes remain unchanged');
assert.equal(packing.records.length,16);
assert(packing.hullDeckAreaSpreadBefore>0.25,'fixture exposes the original cross-heading size regression');
assert(packing.hullDeckAreaSpreadAfter<1e-10);
for(const row of packing.records){
 assert.equal(row.clipped,0);
 assert.equal(row.worldPerMetre,11);
 assert.equal(row.worldScale,0.5);
 assert(row.scale>0 && Number.isFinite(row.scale));
 if(row.part!=='hull')continue;
 const corners=landmarkFile.headings.find(h=>h.heading===row.heading).corners;
 const sourceArea=polygonArea(corners);
 const packedArea=sourceArea*(row.scale*row.worldScale)**2;
 assert(Math.abs(packedArea-targetWorldArea)<1e-7,`${row.heading} preserves the same physical top-deck area`);
 const ring=projectPoint([0.25,0,1.56],{heading:row.heading,pixelsPerUnit:22,elevationAboveGround:55});
 for(const axis of [0,1]){
  const actual=(row.attachmentPoint[axis]-row.sourcePivot[axis])*row.scale;
  assert(Math.abs(actual-(ring[axis]-(axis?470:512)))<1e-8,'model ring stays pinned while size changes');
 }
}
const strip=JSON.parse(fs.readFileSync(`${root}/review/strip.json`));
assert.deepEqual(TANK_EIGHT_STRIP,strip,'packed and runtime metadata are generated together');
assert.deepEqual(strip.rotationPivot,[0.25,0,1.56]);
assert.equal(strip.worldPerMetre,11);
assert(strip.image.includes('tank-eight-size-2'),'new pixel contents invalidate previous image caches');
for(const name of ['fixed','paint','neutral']){
 const p=PNG.sync.read(fs.readFileSync(`${root}/review/tank-${name}.png`));
 assert.equal(p.width,1280);assert.equal(p.height,1280);
}
for(let hull=0;hull<8;hull++)for(let weapon=0;weapon<8;weapon++){
 const offset=tankEightTurretOffset(strip,{facing:-Math.PI/2+hull*Math.PI/4,weaponFacing:-Math.PI/2+weapon*Math.PI/4});
 assert(Number.isFinite(offset.x)&&Number.isFinite(offset.y));
}
console.log(`tank size contracts passed: ${targetWorldArea.toFixed(3)} world-pixel deck area at all eight headings; ${(packing.hullDeckAreaSpreadBefore*100).toFixed(2)}% former spread removed`);
