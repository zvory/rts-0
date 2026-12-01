import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PNG} from 'pngjs';
import {INFANTRY_WORLD_UNITS_PER_TEXEL,infantryAtlasScale,rasterizeInfantryFrame,validateInfantryAtlas} from '../scripts/art/infantry-packing.mjs';
import {composeTeamPaintRgba} from '../client/src/renderer/rigs/team_paint.js';

// Source-space classification must keep skin/metal fixed when one texel mixes them
// with magenta cloth and transparency. Filtering first would tint the fixed material.
const cell={w:2,h:2,body:[0,1,2,3],rgba:Uint8Array.from([
  255,0,255,255, 200,160,120,255,
  60,60,60,128, 255,255,255,0,
])};
const target={fixed:new PNG({width:2,height:2}),paint:new PNG({width:2,height:2}),coverage:new PNG({width:2,height:2})};
const result=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:.25,sourcePivot:[0,0],texturePivot:[0,0],target,frame:0,columns:1,frameWidth:2});
assert.deepEqual(result.bounds,{x:0,y:0,width:1,height:1});
assert.deepEqual([...target.paint.data.subarray(0,4)],[255,255,255,64]);
assert.deepEqual([...target.fixed.data.subarray(0,4)],[153,127,100,128]);
for(const color of[0xffffff,0x0072b2,0xd55e00]){
 const composed=composeTeamPaintRgba(target.fixed.data,target.paint.data,color);
 assert.ok(Math.abs(composed[3]-target.coverage.data[3])<=1,'source coverage must survive all team palettes');
}
assert.throws(()=>infantryAtlasScale(0),/calibration/);
assert.throws(()=>validateInfantryAtlas({width:2049,height:1,worldScale:INFANTRY_WORLD_UNITS_PER_TEXEL}),/texture limit/);
assert.throws(()=>validateInfantryAtlas({width:10,height:10,worldScale:.6}),/shared/);
for(const name of['rifleman-c-eight-cartoon-v1','rifleman-c-intermediate-cartoon-v1','rifleman-c-sixteen-cartoon-v1','machine-gunner-joint-eight-v1','machine-gunner-joint-sixteen-v1','panzerfaust-cardinal-animations-v1']){
 const root=new URL('../client/assets/rigs/'+name+'/generated/',import.meta.url);
 const strip=JSON.parse(fs.readFileSync(new URL('strip.json',root)));
 assert.equal(strip.worldScale,INFANTRY_WORLD_UNITS_PER_TEXEL,name+' must share the infantry pixel grid');
 const png=PNG.sync.read(fs.readFileSync(new URL('neutral.png',root)));
 validateInfantryAtlas({width:png.width,height:png.height,worldScale:strip.worldScale});
}
// Changing atlas density must not change the previously reviewed physical calibration.
const root=new URL('../client/assets/rigs/panzerfaust-cardinal-animations-v1/',import.meta.url);
const manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',root)));
const reference=JSON.parse(fs.readFileSync(new URL('references/approved-registration.json',root)));
const expected=reference.sharedScale*reference.worldScale;
assert.ok(Math.abs(manifest.sourceWorldUnitsPerPixel-expected)<1e-12);
const seed=PNG.sync.read(fs.readFileSync(new URL('references/approved-cardinal-seed.png',root)));
for(const r of manifest.registrations){
 const source=PNG.sync.read(fs.readFileSync(new URL(r.file,root)));
 const originalWorldScale=expected*seed.height/source.height;
 assert.ok(Math.abs(r.scale*r.worldScale-originalWorldScale)<1e-12,'physical size changed at frame '+r.frame);
}
console.log('Shared infantry packing: fixed density, source material separation, alpha, texture bounds and physical size preservation passed');
