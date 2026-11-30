import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG}from 'pngjs';
import {SCOUT_SIXTEEN_STRIP as strip}from '../../client/src/renderer/rigs/scout_sixteen_metadata.js';
import {SCOUT_SHADOW_MODEL}from '../../client/src/renderer/rigs/scout_shadow_metadata.js';
import {tankEightDirection,tankEightTurretOffset,tankEightMuzzle}from '../../client/src/renderer/rigs/tank_eight_animation.js';
import {experimentalTankShadowVolumes}from '../../client/src/renderer/tank_shadow_pose.js';
import {frameStripFrameIndex,renderFrameStripUnit}from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import {composeTeamPaintRgba}from '../../client/src/renderer/rigs/team_paint.js';
import {modelTriangles}from '../../scripts/art/unit-pose-guide/geometry.mjs';
import {createInspectionPngPixiFactory,FakeContainer}from '../helpers/rig_inspection_pixi.mjs';
const root='client/assets/rigs/kriegsia-scout-sixteen-v1';
const registration=JSON.parse(fs.readFileSync(`${root}/registration.json`));
const packing=JSON.parse(fs.readFileSync(`${root}/packing.json`));
const shadow=JSON.parse(fs.readFileSync(`${root}/shadow-model.json`));
assert.equal(strip.directional.directionCount,16);
assert.equal(strip.frameCount,32);
assert.equal(packing.records.length,32);
assert.equal(registration.views.length,16);
assert.equal(packing.alphaCoverageErrorMax,1);
for(const[key,hash]of Object.entries(registration.sources)){
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(`${root}/sources/${key}.png`)).digest('hex'),hash);
}
const factory=createInspectionPngPixiFactory();
const harness={_liveRigPools:{units:new Map()},_seen:{units:new Set()},layers:{units:new FakeContainer()},_rigPixiFactory:factory};
const texture={source:{}};
let instance;
for(let b=0;b<16;b++)for(let w=0;w<16;w++){
 const ba=-Math.PI/2+b*Math.PI/8,wa=-Math.PI/2+w*Math.PI/8;
 const entity={id:8,kind:'scout_car',x:100,y:200,facing:ba,weaponFacing:wa};
 assert.equal(tankEightDirection(ba+Math.PI*4,16),b);
 assert.equal(frameStripFrameIndex(strip,entity),b);
 instance=renderFrameStripUnit(harness,entity,strip,texture,{poolName:'units',layerName:'units',renderContext:{teamColor:0x0072b2}});
 assert.equal(instance.sprite.texture,instance.frameTextures[b]);
 assert.equal(instance.tankTurret.sprite.texture,instance.frameTextures[16+w]);
 assert.equal(instance.container.children.length,3);
 const record=packing.records[16+w],offset=tankEightTurretOffset(strip,entity);
 const actual=record.attachmentPoint.map((v,i)=>(v-record.sourcePivot[i])*record.scale*strip.worldScale+(strip.frameOrigins[16+w][i]-strip.frameWidth*.5)*strip.worldScale+[offset.x,offset.y][i]);
 const expected=[-1.2*Math.cos(ba)*strip.worldPerMetre,(-1.2*Math.sin(ba)*Math.sin(55*Math.PI/180)-1.01*Math.cos(55*Math.PI/180))*strip.worldPerMetre];
 assert.ok(Math.hypot(...actual.map((v,i)=>v-expected[i]))<1e-10,`mount drift body=${b} weapon=${w}`);
 const muzzle=tankEightMuzzle(strip,entity,'scout_car_mg');assert.ok(Number.isFinite(muzzle.x)&&Number.isFinite(muzzle.y));
 const volumes=experimentalTankShadowVolumes(entity);
 assert.equal(volumes.length,3);
 assert.ok(volumes.every(v=>Math.abs(v.facing-ba)<1e-10));
 assert.deepEqual(volumes,experimentalTankShadowVolumes({...entity,facing:ba+.04,weaponFacing:wa+1.1}),'body-only shadows snap with body art and ignore the gun');
}
const gunSprite=instance.tankTurret.sprite;instance.destroy();assert.equal(gunSprite.destroyed,true);
for(let d=0;d<16;d++){
 const record=packing.records[d],view=registration.views[d],a=-Math.PI/2+d*Math.PI/8;
 const center=view.bodyCorners.reduce((sum,p)=>sum.map((v,i)=>v+p[i]/4),[0,0]);
 const actual=center.map((v,i)=>(v-[record.sourceCell.left,record.sourceCell.top][i]-record.sourcePivot[i])*record.scale*strip.worldScale);
 const expected=[-1.2*Math.cos(a)*strip.worldPerMetre,(-1.2*Math.sin(a)*Math.sin(55*Math.PI/180)-.95*Math.cos(55*Math.PI/180))*strip.worldPerMetre];
 assert.ok(Math.hypot(...actual.map((v,i)=>v-expected[i]))<1e-10,`deck drift heading ${d}`);
 assert.ok(Math.abs(record.registration.sourceArea*record.scale**2-record.registration.targetArea)<1e-8);
 assert.equal(record.clipped,0);
}
const body=JSON.parse(fs.readFileSync(shadow.source.file));
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(shadow.source.file)).digest('hex'),shadow.source.sha256);
assert.deepEqual(SCOUT_SHADOW_MODEL.contact,shadow.contact);
for(const part of shadow.parts){
 assert.equal(part.group,'body');assert.ok(!part.sourcePrimitiveIds.some(id=>/pedestal|receiver|barrel|handle/.test(id)));
 const primitives=body.primitives.filter(p=>part.sourcePrimitiveIds.includes(p.id));
 for(const point of modelTriangles({...body,primitives}).flatMap(t=>t.points))for(let axis=0;axis<3;axis++){
  assert.ok(Math.abs(point[axis]-part.center[axis])<=part.size[axis]/2+1e-6,'proxy must contain every selected source vertex');
 }
}
const fixed=PNG.sync.read(fs.readFileSync(`${root}/review/scout-fixed.png`));
const paint=PNG.sync.read(fs.readFileSync(`${root}/review/scout-paint.png`));
assert.equal(fixed.width,1920);assert.equal(fixed.height,1920);
const blue=composeTeamPaintRgba(fixed.data,paint.data,0x0072b2),orange=composeTeamPaintRgba(fixed.data,paint.data,0xd55e00);
let invariantPixels=0,paintedPixels=0;
for(let i=0;i<blue.length;i+=4){
 assert.equal(blue[i+3],orange[i+3]);
 if(paint.data[i+3]===0&&fixed.data[i+3]>128){assert.deepEqual(blue.subarray(i,i+4),orange.subarray(i,i+4));invariantPixels++;}
 if(paint.data[i+3]>128&&blue[i]!==orange[i])paintedPixels++;
}
assert.ok(invariantPixels>1000&&paintedPixels>1000,'fixed materials and paint must both survive separation');
console.log('Scout sixteen contracts passed: 256 attachment pairs, 16 deck centers, body-only model shadows and team-color separation');
