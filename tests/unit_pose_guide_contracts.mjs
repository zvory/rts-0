import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {HEADINGS,DEFAULT_ELEVATION_ABOVE_GROUND,projectPoint,renderGuide,validateModel} from '../scripts/art/unit-pose-guide/geometry.mjs';
import {machineGunnerProneModel} from '../scripts/art/unit-pose-guide/models.mjs';
import {parseArgs,loadGuideModel,buildGuideFiles,run} from '../scripts/art/render-unit-pose-guide.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
assert.equal(DEFAULT_ELEVATION_ABOVE_GROUND,55,'guide default follows the requested 55-degree experimental view');
assert.equal(HEADINGS.length,16);assert.equal(HEADINGS[0],'south');assert.equal(HEADINGS[10],'ne');
const settings={pixelsPerUnit:1,size:128,elevationAboveGround:55},origin=projectPoint([0,0,0],settings),s=Math.sin(55*Math.PI/180);
for(const [heading,expected]of [['south',[0,s]],['west',[-1,0]],['north',[0,-s]],['east',[1,0]],['ne',[Math.SQRT1_2,-Math.SQRT1_2*s]]]){
 const p=projectPoint([1,0,0],{...settings,heading});near(p[0]-origin[0],expected[0]);near(p[1]-origin[1],expected[1]);
}
for(let i=0;i<16;i++){
 const heading=HEADINGS[i],f=projectPoint([1,0,0],{...settings,heading}),r=projectPoint([0,1,0],{...settings,heading});
 const opposite=projectPoint([1,0,0],{...settings,heading:HEADINGS[(i+8)%16]});
 near(f[0]+opposite[0],origin[0]*2);near(f[1]+opposite[1],origin[1]*2);
 assert((f[0]-origin[0])*(r[1]-origin[1])-(f[1]-origin[1])*(r[0]-origin[0])>0,'heading rotation preserves anatomical handedness');
}
const anchor=[2,-3,.4];assert.deepEqual(projectPoint(anchor,{...settings,anchor}),projectPoint([0,0,0],settings));
assert.throws(()=>parseArgs(['--heading','bad']),/Unknown heading/);
assert.throws(()=>parseArgs(['--heading','ne,ne']),/unique/);
assert.throws(()=>parseArgs(['--model','x','--preset','mg-prone']),/Choose one/);
assert.throws(()=>parseArgs(['--elevation-above-ground','NaN']),/Invalid number/);
assert.throws(()=>parseArgs(['--tilt','55']),/Unknown option/,'ambiguous camera convention is not accepted');
assert.throws(()=>projectPoint([0,0,0],{elevationAboveGround:91}),/Elevation/);
const box={shape:'box',center:[0,0,1],size:[1,1,1],color:[200,0,0]};
const model={schemaVersion:1,anchor:[0,0,0],pixelsPerUnit:20,primitives:[box]};
assert.throws(()=>validateModel({...model,primitives:[{...box,size:[0,1,1]}]}),/size/);
assert.throws(()=>validateModel({...model,primitives:[{shape:'tube',start:[0,0,0],end:[0,0,0],radius:1,color:[0,0,0]}]}),/tube/);
assert.throws(()=>validateModel({...model,primitives:[{shape:'mesh',vertices:[[0,0,0],[1,0,0],[0,1,0]],faces:[[0,1,3]],color:[0,0,0]}]}),/triangle/);
const triangle={shape:'mesh',vertices:[[0,0,0],[1,0,0],[0,1,0]],faces:[[0,1,2]],color:[0,0,0]};
for(const center of [[0,0],['1',0,0],[NaN,0,0]])assert.throws(()=>validateModel({...model,primitives:[{...triangle,center}]}),/center/);
assert.throws(()=>validateModel({...model,primitives:[null]}),/primitive/);
assert.throws(()=>renderGuide(model,{pixelsPerUnit:1000,size:128}),/would clip/);
const top={...box,center:[0,0,3],color:[0,200,0]};
const first=renderGuide({...model,primitives:[box,top]},{size:128,elevationAboveGround:90}),second=renderGuide({...model,primitives:[top,box]},{size:128,elevationAboveGround:90});
assert(first.png.data.equals(second.png.data),'depth resolves occlusion independently of primitive submission order');
const center=(Math.floor(128*470/1024)*128+64)*4;
assert.equal(first.png.data[center],0);assert(first.png.data[center+1]>0);assert.equal(first.png.data[3],0,'background stays truly transparent');
const posed=machineGunnerProneModel();assert(posed.primitives.length>20);
const {files,manifest}=buildGuideFiles(parseArgs(['--heading','all']));
assert.equal(manifest.views.length,16);assert.equal(manifest.camera.elevationAboveGroundDegrees,55);assert.equal(manifest.camera.tiltFromVerticalDegrees,35);
assert.equal(manifest.pixelsPerUnit,260);assert.equal(manifest.modelFile,'model.json');
for(const view of manifest.views){assert(view.coveredPixels>1000);assert(view.bounds.left>=16);assert(files.has(view.image));assert(files.get(`guide-${view.heading}.prompt.txt`).toString().includes('STYLE ONLY'));}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rts-pose-guide-contract-'));
try{
 const modelPath=path.join(temp,'posed.json');fs.writeFileSync(modelPath,files.get('model.json'));
 const custom=buildGuideFiles(parseArgs(['--model',modelPath,'--heading','ne']));
 assert(custom.files.get('guide-ne.png').equals(files.get('guide-ne.png')),'exported/editable model reproduces the preset geometry');
 const proxy=loadGuideModel(parseArgs(['--proxy-kind','panzerfaust']));assert.equal(proxy.source.kind,'existing-shadow-proxy');assert(proxy.model.primitives.every(p=>p.shape==='box'));
 const proxyView=renderGuide(proxy.model,{heading:'ne'});assert(proxyView.pixels>1000);
 const mesh=renderGuide({schemaVersion:1,primitives:[{shape:'mesh',vertices:[[-1,-1,0],[1,-1,0],[0,1,0]],faces:[[0,1,2]],center:[0,0,1],yaw:.2,pitch:.1,color:[160,160,160]}]},{size:128,pixelsPerUnit:20});assert(mesh.pixels>10);
 const out=path.join(temp,'review');const args=['--heading','ne','--out',out];run(args);run([...args,'--check']);
 fs.writeFileSync(path.join(out,'guide-ne.png'),Buffer.from('corrupt'));
 assert.throws(()=>run([...args,'--check']),/stale guide output/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('unit_pose_guide_contracts: camera, headings, editable poses, existing geometry, occlusion, clipping and deterministic CLI passed');

for(const unit of ["rifleman","machine-gunner","panzerfaust"])for(const pose of ["standing","prone"]){
 const result=buildGuideFiles(parseArgs(["--preset",unit+"-"+pose,"--heading","ne","--size","512","--pixels-per-unit","140"]));
 assert(result.files.has("guide-ne.png"));assert.equal(result.manifest.camera.elevationAboveGroundDegrees,55);
}
