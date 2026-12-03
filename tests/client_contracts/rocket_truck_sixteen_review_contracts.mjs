import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG}from 'pngjs';
import {STRIP}from '../../client/src/renderer/rigs/rocket_truck_sixteen_model_scale_metadata.js';
import {getVisualProfile}from '../../client/src/visual_profiles.js';
import {_experimentalTankFrameStrip}from '../../client/src/renderer/experimental_graphics.js';
import {composeTeamPaintRgba}from '../../client/src/renderer/rigs/team_paint.js';
import '../../scripts/art/check-rocket-truck-body-scale.mjs';
const root='client/assets/rigs/rocket-truck-sixteen-review-v2';
const integrated=JSON.parse(fs.readFileSync(root+'/integration.json'));
for(const[file,hash]of Object.entries(integrated.reviewedHashes))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(root+'/'+file)).digest('hex'),hash);
const profile=getVisualProfile('rocket-truck-model-scale-review');
assert.equal(profile.frameStripOverrides[0].strip,STRIP);assert.equal(profile.mapTiltDegrees,35);assert.equal(STRIP.frameCount,16);assert.equal(STRIP.suppressRocketRack,true);
assert.notEqual(_experimentalTankFrameStrip.call({_visualFrameStripTextureFor:()=>({source:{}})},{kind:'rocket_launcher'}).strip,STRIP);
const extent=JSON.parse(fs.readFileSync(root+'/extent-audit.json'));assert.equal(extent.records.length,16);
const registration=JSON.parse(fs.readFileSync(root+'/loaded-preview/registration.json'));
assert.deepEqual(extent.records.map(r=>r.heading),registration.records.map(r=>r.heading));
for(const [i,record]of registration.records.entries()){
 const fit=record.bodyRegistration,conversion=fit.targetPixelsPerMetre/fit.modelPixelsPerMetre;
 for(const [dimension,low,high]of [['width','left','right'],['height','top','bottom']]){
  const actual=(fit.source.bounds[high]-fit.source.bounds[low])*record.scale;
  const expected=(fit.model.bounds[high]-fit.model.bounds[low])*conversion;
  assert(Math.abs(extent.records[i][dimension+'RelativeError']-(actual/expected-1))<1e-12,`${record.heading} ${dimension} audit must match registration`);
 }
}
const fixed=PNG.sync.read(fs.readFileSync(root+'/loaded-preview/fixed.png')),paint=PNG.sync.read(fs.readFileSync(root+'/loaded-preview/paint.png'));
assert.equal(fixed.width,1280);assert.equal(fixed.height,1280);assert.equal(paint.width,fixed.width);assert.equal(paint.height,fixed.height);
const blue=composeTeamPaintRgba(fixed.data,paint.data,0x0072b2),orange=composeTeamPaintRgba(fixed.data,paint.data,0xd55e00);let fixedPixels=0,paintPixels=0;
for(let i=0;i<blue.length;i+=4){assert.equal(blue[i+3],orange[i+3]);if(paint.data[i+3]===0&&fixed.data[i+3]>128){assert.deepEqual(blue.subarray(i,i+4),orange.subarray(i,i+4));fixedPixels++;}if(paint.data[i+3]>128&&blue[i]!==orange[i])paintPixels++;}assert(fixedPixels>1000&&paintPixels>1000);
console.log('Rocket Truck sixteen-view Lab contracts passed: hashes, routing, frames, depth, palette coverage and gameplay chassis size and disclosed projection limitations');
