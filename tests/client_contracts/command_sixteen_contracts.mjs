import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {COMMAND_SIXTEEN_STRIP as all,COMMAND_ACCEPTED_EIGHT_STRIP as accepted} from '../../client/src/renderer/rigs/command_sixteen_metadata.js';
import {_experimentalTankFrameStrip} from '../../client/src/renderer/experimental_graphics.js';
import {frameStripFrameIndex,frameStripSpriteOffset,renderFrameStripUnit} from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {frameStripShadowOverrides} from '../../client/src/renderer/frame_strip_shadow_overrides.js';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {createInspectionPngPixiFactory,FakeContainer} from '../helpers/rig_inspection_pixi.mjs';
import {modelTriangles} from '../../scripts/art/unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/kriegsia-command-sixteen-v1';
const packing=JSON.parse(fs.readFileSync(root+'/packing.json'));
const shadow=JSON.parse(fs.readFileSync(root+'/shadow-model.json'));
const approval=JSON.parse(fs.readFileSync(root+'/approval.json'));
for(const [layer,expected]of Object.entries(approval.acceptedEightLayerHashes))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(`${root}/sources/accepted-eight-${layer}.png`)).digest('hex'),expected);
for(const [layer,expected]of Object.entries(approval.sixteenViewApproval.reviewedLayerHashes))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(`${root}/review/command-${layer}.png`)).digest('hex'),expected);
assert.equal(all.frameCount,16);assert.equal(accepted.frameCount,8);
assert.equal(packing.records.length,16);assert.ok(packing.alphaCoverageErrorMax<=1);
const renderer={_experimentalGraphicsEnabled:true,_visualFrameStripTextureFor:()=>({})};
assert.equal(_experimentalTankFrameStrip.call(renderer,{kind:'command_car'}).strip,all,'normal experimental graphics must select the exact user-approved sixteen-view family');
renderer._experimentalGraphicsEnabled=false;assert.equal(_experimentalTankFrameStrip.call(renderer,{kind:'command_car'}),null);
renderer._experimentalGraphicsEnabled=true;renderer._visualFrameStripTextureFor=()=>null;assert.equal(_experimentalTankFrameStrip.call(renderer,{kind:'command_car'}),null,'texture-pending route must preserve legacy/loading fallback');
const factory=createInspectionPngPixiFactory();
const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:factory};
let instance;
for(let d=0;d<16;d++){
 const a=-Math.PI/2+d*Math.PI/8,entity={id:9,kind:'command_car',x:300,y:400,facing:a,weaponFacing:null};
 assert.equal(frameStripFrameIndex(all,entity),d);
 assert.equal(frameStripFrameIndex(all,{...entity,facing:a+8*Math.PI}),d);
 instance=renderFrameStripUnit(harness,entity,all,{source:{}},{poolName:'units',layerName:'units',renderContext:{teamColor:0x0072b2}});
 assert.equal(instance.sprite.texture,instance.frameTextures[d]);
 assert.equal(instance.groundAnchor,entity);
 assert.ok(Number.isFinite(instance.visualTopY));
 const b=all.poseGeometry.frameBounds[d],offset=frameStripSpriteOffset(all,d);
 assert.ok(Math.abs(instance.visualTopY-(entity.y+(b.y-all.anchorY*all.frameHeight)*all.worldScale+offset.y))<1e-8,'HP clearance must include complete antenna bounds');
 const contextRenderer={_experimentalTankFrameStrip:()=>({strip:all}),_rigRenderContextFor:()=>({}),_frameStripMovementVisual:()=>({moving:false})};
 const volumes=frameStripShadowOverrides(contextRenderer,[entity],new Map(),{},new Map()).get(entity.id);
 assert.ok(Math.abs(volumes.facing-a)<1e-10);assert.equal(volumes.volumes.length,5);
 assert.deepEqual(volumes.volumes,all.shadowVolumesByFrame[d]);
 const record=packing.records[d];assert.equal(record.clipped,0);
 if(d%2)assert.ok(Math.abs(record.measuredLinearRatio-packing.gameBodyLengthRatio)<1e-10,'ignore antennas in body-size calibration');
 else assert.equal(record.preservedExactly,true);
}
instance.destroy();
for(const[file,hash]of Object.entries(packing.sources))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash);
for(const name of ['fixed','paint']){
 const old=PNG.sync.read(fs.readFileSync(`${root}/sources/accepted-eight-${name}.png`)),full=PNG.sync.read(fs.readFileSync(`${root}/review/command-${name}.png`));
 assert.ok(full.width<=2048&&full.height<=2048);
 for(let d=0;d<8;d++)for(let y=0;y<400;y++){
  const si=((Math.floor(d/4)*400+y)*old.width+d%4*400)*4,frame=d*2,di=((Math.floor(frame/4)*400+y)*full.width+frame%4*400)*4;
  assert.ok(old.data.subarray(si,si+1600).equals(full.data.subarray(di,di+1600)),'accepted frame bytes changed');
 }
}
const fixed=PNG.sync.read(fs.readFileSync(`${root}/review/command-fixed.png`)),paint=PNG.sync.read(fs.readFileSync(`${root}/review/command-paint.png`));
const blue=composeTeamPaintRgba(fixed.data,paint.data,0x0072b2),orange=composeTeamPaintRgba(fixed.data,paint.data,0xd55e00);
let fixedPixels=0,paintedPixels=0;
for(let i=0;i<blue.length;i+=4){
 assert.equal(blue[i+3],orange[i+3]);
 if(paint.data[i+3]===0&&fixed.data[i+3]>128){assert.deepEqual(blue.subarray(i,i+4),orange.subarray(i,i+4));fixedPixels++;}
 if(paint.data[i+3]>128&&blue[i]!==orange[i])paintedPixels++;
}
assert.ok(fixedPixels>1000&&paintedPixels>1000);
const model=JSON.parse(fs.readFileSync(shadow.source.file));
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(shadow.source.file)).digest('hex'),shadow.source.sha256);
for(const part of shadow.parts){
 const primitives=model.primitives.filter(p=>part.sourcePrimitiveIds.includes(p.id));assert.ok(primitives.length);
 for(const point of modelTriangles({...model,primitives}).flatMap(t=>t.points))for(let k=0;k<3;k++)assert.ok(Math.abs(point[k]-part.center[k])<=part.size[k]/2+1e-8);
}
console.log('Command Car contracts passed: 16 reachable headings, 8 immutable accepted frames, body sizing, model shadows and palette invariance');
