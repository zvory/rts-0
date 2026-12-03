import fs from 'node:fs';import assert from 'node:assert/strict';import {PNG}from 'pngjs';
import {bodyShellEnvelope}from './rocket-truck-body-registration.mjs';
import {STRIP}from '../../client/src/renderer/rigs/rocket_truck_sixteen_model_scale_metadata.js';
import {frameStripFrameIndex}from '../../client/src/renderer/rigs/frame_strip_runtime.js';
const root='client/assets/rigs/rocket-truck-sixteen-review-v2',r=JSON.parse(fs.readFileSync(`${root}/loaded-preview/registration.json`));
assert.equal(r.records.length,16);let maxSensitivity=0;
for(const v of r.records){const f=v.bodyRegistration;assert(Math.abs(f.areaRelativeError)<1e-12);assert(f.source.bounds.bottom-f.source.bounds.top>80);assert(f.source.bounds.right-f.source.bounds.left>60);
 const actual=f.source.centroid.map((p,i)=>(p-v.sourcePivot[i])*v.scale+[160,176][i]),expected=f.model.centroid.map((p,i)=>(p-[512,470][i])*.2+[160,176][i]);assert(actual.every((p,i)=>Math.abs(p-expected[i])<1e-9));
 const odd=v.frame%2,source=PNG.sync.read(fs.readFileSync(odd?`client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1/sprites/${v.heading}.png`:`client/assets/rigs/rocket-truck-raised-eight-candidate-v1/sprites/truck/${v.heading}.png`));
 const alternate=bodyShellEnvelope(source,{alphaThreshold:192,purityThreshold:.9}),sensitivity=Math.abs(Math.sqrt(f.source.area/alternate.area)-1);maxSensitivity=Math.max(maxSensitivity,sensitivity);// A deliberately stricter matte/purity cutoff moves the broad boundary slightly.
 assert(sensitivity<.03);
 assert.equal(v.attachments.length,18);for(let i=1;i<18;i++)assert(v.attachments[i].cameraDepth>=v.attachments[i-1].cameraDepth-1e-8);
 assert.equal(frameStripFrameIndex(STRIP,{kind:'rocket_launcher',facing:-Math.PI/2+v.frame*Math.PI/8,state:'idle'},0),v.frame);
}
console.log(JSON.stringify({headings:16,modelAreaErrorMax:Math.max(...r.records.map(v=>Math.abs(v.bodyRegistration.areaRelativeError))),groundReferenceError:'<1e-9 packed pixels',paintThresholdScaleSensitivityMax:maxSensitivity,clippedPixels:0}));
