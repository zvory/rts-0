import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { TANK_EIGHT_STRIP as strip } from '../client/src/renderer/rigs/tank_eight_metadata.js';
import { extractCell } from '../scripts/art/kriegsia-angle-candidate-pixels.mjs';
import { projectPoint } from '../scripts/art/unit-pose-guide/geometry.mjs';

const root='client/assets/rigs/kriegsia-tank-sixteen-candidate-v2';
const old='client/assets/rigs/kriegsia-tank-eight-review-v1';
const packing=JSON.parse(fs.readFileSync(`${root}/packing.json`));
const approval=JSON.parse(fs.readFileSync(`${root}/approval.json`));
const landmarks=JSON.parse(fs.readFileSync(`${root}/landmarks.json`));
const newHullSource=PNG.sync.read(fs.readFileSync(`${root}/sources/hull-eight.png`));
const historical=JSON.parse(fs.readFileSync(`${old}/packing.json`));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
assert.equal(approval.approvedBy,'user');
for(const part of ['hull','turret'])assert.equal(hash(`${root}/sources/${part}-eight.png`),approval.sourceHashes[part]);
for(const row of JSON.parse(fs.readFileSync(`${old}/generation-results.json`)).records){
 assert.equal(hash(`${old}/${row.source}`),row.sourceSha256,'original approved source pixels remain unchanged');
}
assert.deepEqual(strip,JSON.parse(fs.readFileSync(`${root}/review/strip.json`)));
assert.equal(strip.directional.directionCount,16);
assert.equal(strip.frameCount,32);
assert.equal(strip.frameOrigins.length,32);
assert.equal(strip.muzzleOffsets.length,16);
assert.deepEqual(strip.rotationPivot,[.25,0,1.56]);
assert.equal(strip.worldPerMetre,11);
assert.equal(packing.records.length,32);
const targetArea=5.8*2.95*Math.sin(55*Math.PI/180)*11**2;
for(const row of packing.records){
 assert.equal(row.clipped,0);
 assert(row.scale>0&&Number.isFinite(row.scale));
 assert.equal(row.registration.background,'source-alpha-only-no-color-key');
 if(row.part==='hull'){
  assert(Math.abs(row.registration.packedDeckAreaWorldPixels-targetArea)<1e-7);
  const ring=projectPoint([.25,0,1.56],{heading:row.heading,pixelsPerUnit:22,elevationAboveGround:55});
  const previous=historical.records.find(r=>r.part==='hull'&&r.heading===row.heading);
  const cell=previous?.sourceCell??{left:Math.round(landmarks.hull[row.heading].sourceCellIndex%4*newHullSource.width/4),top:Math.round(Math.floor(landmarks.hull[row.heading].sourceCellIndex/4)*newHullSource.height/2)};
  for(const axis of [0,1])assert(Math.abs((row.registration.calculatedRingSource[axis]-[cell.left,cell.top][axis]-row.sourcePivot[axis])*row.scale-(ring[axis]-(axis?470:512)))<1e-8,'ring follows the model rather than an independently annotated pivot');
 }else assert.equal(row.registration.method,'model-body-envelope-area-and-centroid');
}
for(const name of ['fixed','paint','neutral']){
 const png=PNG.sync.read(fs.readFileSync(`${root}/review/tank-${name}.png`));
 assert.equal(png.width,1920);assert.equal(png.height,1920);
}
// Regression: opaque reddish armor must not be mistaken for a background key.
const fixture=new PNG({width:32,height:32});
for(let y=4;y<28;y++)for(let x=4;x<28;x++)fixture.data.set(x>8&&x<23&&y>8&&y<23?[200,55,105,255]:[180,40,150,255],(y*32+x)*4);
const extracted=extractCell(fixture,{rejectRed:false});
assert.equal(extracted.body.length,24*24);
assert.equal(extracted.body.filter(p=>extracted.rgba[p*4]>180).length,14*14);
// The actual source pixel that previously packed at alpha 14 must retain opacity.
const raw=PNG.sync.read(fs.readFileSync(`${old}/sources/hull-eight.png`));
const before=historical.records.find(r=>r.part==='hull'&&r.heading==='ne');
const current=packing.records.find(r=>r.part==='hull'&&r.heading==='ne');
const source=[685,538],sourceAlpha=raw.data[(source[1]*raw.width+source[0])*4+3];
const packed=PNG.sync.read(fs.readFileSync(`${root}/review/tank-neutral.png`));
const x=Math.floor(160+(source[0]-before.sourceCell.left-current.sourcePivot[0])*current.scale);
const y=Math.floor(176+(source[1]-before.sourceCell.top-current.sourcePivot[1])*current.scale);
const alpha=packed.data[((Math.floor(current.frame/strip.frameColumns)*320+y)*packed.width+current.frame%strip.frameColumns*320+x)*4+3];
assert.equal(sourceAlpha,252);assert.equal(alpha,sourceAlpha);
console.log('tank size/alpha contracts passed: 32 views, model registration, original hashes, and source alpha preserved');
