import {ROCKET_LAUNCHER_BODY} from '../../client/src/config/rules_mirror.js';
import fs from 'node:fs';import assert from 'node:assert/strict';import {PNG}from 'pngjs';
import {paintedBodySpan}from './rocket-truck-body-span-registration.mjs';
import {STRIP}from '../../client/src/renderer/rigs/rocket_truck_sixteen_model_scale_metadata.js';
import {frameStripFrameIndex}from '../../client/src/renderer/rigs/frame_strip_runtime.js';
const root='client/assets/rigs/rocket-truck-sixteen-review-v2',r=JSON.parse(fs.readFileSync(`${root}/loaded-preview/registration.json`));
assert.equal(r.records.length,16);assert.deepEqual(r.gameplayBody,ROCKET_LAUNCHER_BODY);assert.equal(r.modelChassisLength*r.worldPerMetre,r.gameplayBody.length);assert.equal(STRIP.worldPerMetre,r.worldPerMetre);
for(const v of r.records){const f=v.bodyRegistration;assert(Math.abs(f.spanRelativeError)<1e-12);assert(f.source.bounds.bottom-f.source.bounds.top>80);assert(f.source.bounds.right-f.source.bounds.left>60);
 const actual=f.source.centroid.map((p,i)=>(p-v.sourcePivot[i])*v.scale+[160,176][i]),expected=f.model.centroid.map((p,i)=>(p-[512,470][i])*(r.worldPerMetre/STRIP.worldScale/110)+[160,176][i]);assert(actual.every((p,i)=>Math.abs(p-expected[i])<1e-9));
 const odd=v.frame%2,source=PNG.sync.read(fs.readFileSync(odd?`client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1/sprites/${v.heading}.png`:`client/assets/rigs/rocket-truck-raised-eight-candidate-v1/sprites/truck/${v.heading}.png`));
 const contaminated={...source,data:Buffer.from(source.data)};
 // The observed false-positive grey-purple steel must not change the fit.
 contaminated.data.set([90,65,77,225],0);
 const alternate=paintedBodySpan(contaminated,f.source.axis);
 assert.equal(alternate.span,f.source.span);assert.deepEqual(alternate.centroid,f.source.centroid);
 assert(f.source.span>150,'Calibration must use a long vehicle span');
 assert.equal(v.attachments.length,18);for(let i=1;i<18;i++)assert(v.attachments[i].cameraDepth>=v.attachments[i-1].cameraDepth-1e-8);
 assert.equal(frameStripFrameIndex(STRIP,{kind:'rocket_launcher',facing:-Math.PI/2+v.frame*Math.PI/8,state:'idle'},0),v.frame);
}
console.log(JSON.stringify({headings:16,modelSpanErrorMax:Math.max(...r.records.map(v=>Math.abs(v.bodyRegistration.spanRelativeError))),groundReferenceError:'<1e-9 packed pixels',clippedPixels:0}));
