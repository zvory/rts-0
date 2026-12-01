import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {extractCell} from './infantry-static-review-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {pose} from './build-at-gun-pair-guides.mjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
import {buildRecoilComposite} from './build-at-gun-recoil-composite.mjs';
const root='client/assets/rigs/anti-tank-pair-candidate-v2',check=process.argv.includes('--check');
const provenance=JSON.parse(fs.readFileSync(root+'/provenance.json'));
for(const request of provenance.requests){
 if(typeof request.prompt!=='string'||!fs.readFileSync(root+'/'+request.prompt,'utf8').startsWith('Use case:'))throw Error('Missing exact generation prompt: '+request.action);
 const actual=crypto.createHash('sha256').update(fs.readFileSync(root+'/'+request.output)).digest('hex');
 if(actual!==request.sha256)throw Error('Source provenance hash mismatch: '+request.action);
 for(const reference of request.referenceOrder)if(!fs.statSync(root+'/'+reference).isFile())throw Error('Missing generation reference: '+reference);
}
buildRecoilComposite({check});
const guide=JSON.parse(fs.readFileSync('client/assets/rigs/anti-tank-pair-candidate-v1/references/guide-manifest.json'));
const size=192,columns=7,width=size*columns,height=size*4,worldScale=.5;
const target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width,height})]));
const bounds=[],origins=[],muzzles=[],directions=[],shadows=[],registrations=[];
const sources=Object.fromEntries(['setup','fire'].map(k=>[k,PNG.sync.read(fs.readFileSync(root+(k==='fire'?'/generated/fire-composite.png':'/sources/setup.png')))]));
function breechLandmark(cell){
 const radius=Math.round(cell.w*.025),scores=[];let best=0;
 for(let y=Math.round(cell.h*.30);y<cell.h*.60;y++)for(let x=Math.round(cell.w*.36);x<cell.w*.64;x++){
  let score=0;for(let yy=y-radius;yy<=y+radius;yy++)for(let xx=x-radius;xx<=x+radius;xx++){
   const i=(yy*cell.w+xx)*4,[r,g,b,a]=cell.rgba.subarray(i,i+4);
   if(r>80&&b>55&&r>g*1.8&&b>g*1.8&&a>200)score++;
  }scores.push({x,y,score});best=Math.max(best,score);
 }
 const top=scores.filter(p=>p.score>=best*.985),sum=top.reduce((s,p)=>[s[0]+p.x,s[1]+p.y],[0,0]);
 if(!top.length||best<50)throw Error('Missing breech landmark');
 return sum.map(v=>v/top.length);
}
for(const action of ['setup','fire']){
 const spec=guide.sheets[action],count=action==='setup'?8:4;
 for(const g of spec.cells){
  const d=guide.headings.indexOf(g.heading),source=sources[action],cell=extractCell(source,{columns:4,rows:spec.rows,column:g.index%4,row:Math.floor(g.index/4)});
  if(cell.border||cell.paint.length<50)throw Error('Clipped or missing paint '+action+g.index);
  const ratio=source.width/2048,units=guide.worldPixelsPerMetre/(guide.guidePixelsPerMetre*ratio);
  const landmark=breechLandmark(cell),pivot=g.anchor.map(v=>v*ratio);
  const frame=(action==='setup'?4:20)+d*count+g.phase,texturePivot=[96,96];
  const packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:units,sourcePivot:pivot,texturePivot,target,frame,columns,frameWidth:size});
  bounds[frame]=packed.bounds;origins[frame]=texturePivot;directions[frame]=d;
  const angle=g.heading==='ne'?-Math.PI/4:Math.PI*3/4,forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)];
  const metal=cell.core.filter(p=>{const[r,gg,b]=cell.rgba.subarray(p*4,p*4+3);return Math.max(r,gg,b)<180&&Math.max(r,gg,b)-Math.min(r,gg,b)<35;});
  metal.sort((a,b)=>(b%cell.w-a%cell.w)*forward[0]+(Math.floor(b/cell.w)-Math.floor(a/cell.w))*forward[1]);
  const tip=metal[0];if(tip==null)throw Error('Missing barrel');
  muzzles[frame]={x:(tip%cell.w-pivot[0])*units,y:(Math.floor(tip/cell.w)-pivot[1])*units};
  const model=pose(g.setup,g.recoil),wanted=['axle-frame','breech','barrel','tire--1','tire-1','left-beam','right-beam'];
  shadows[frame]=model.primitives.filter(p=>wanted.includes(p.id)).map(p=>{
   if(p.shape==='box')return {id:p.id,center:p.center.map(x=>x*guide.worldPixelsPerMetre),size:p.size.map(x=>x*guide.worldPixelsPerMetre),yaw:p.yaw||0};
   const center=p.start.map((v,i)=>(v+p.end[i])/2),length=Math.hypot(...p.end.map((v,i)=>v-p.start[i]));
   return {id:p.id,center:center.map(x=>x*guide.worldPixelsPerMetre),size:[length,p.radius*2,p.radius*2].map(x=>x*guide.worldPixelsPerMetre),yaw:Math.atan2(p.end[1]-p.start[1],p.end[0]-p.start[0])};
  });
  registrations.push({frame,action,heading:g.heading,phase:g.phase,sourceCell:cell.sourceCell,sourcePivot:pivot,breechLandmark:landmark,sourceWorldUnitsPerPixel:units,clipped:packed.clipped});
 }
}
function copy(from,to){for(const key of Object.keys(target))PNG.bitblt(target[key],target[key],from%columns*size,Math.floor(from/columns)*size,size,size,to%columns*size,Math.floor(to/columns)*size);for(const list of [bounds,origins,muzzles,directions,shadows])list[to]=list[from];}
for(let d=0;d<2;d++){copy(20+d*4,11+d*8);copy(4+d*8,d);copy(20+d*4,2+d);}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
let maxAlphaError=0;for(const team of [0xffffff,0x0072b2,0xd55e00]){const pixels=composeTeamPaintRgba(target.fixed.data,target.paint.data,team);for(let i=3;i<pixels.length;i+=4)maxAlphaError=Math.max(maxAlphaError,Math.abs(pixels[i]-target.coverage.data[i]));}
if(maxAlphaError>1)throw Error('Alpha reconstruction error '+maxAlphaError);
const base='/assets/rigs/anti-tank-pair-candidate-v2/generated/',strip={enabled:true,unit:'anti_tank_gun',image:base+'neutral.png',imageVersion:'candidate-2-layered',frameWidth:size,frameHeight:size,frameColumns:columns,frameCount:28,worldScale,anchorX:.5,anchorY:.5,uprightBillboard:true,groundContactShadow:true,groundContactPoints:[-1,1].map(sign=>({x:0,y:sign*.76*14,rx:.16*14,ry:.13*14})),suppressNativeShadow:true,fps:8,wholeUnitRecoilPx:.8,firingWeaponKinds:['anti_tank_gun'],directional:{directionCount:2,firstFacing:-Math.PI/4,idleFrames:1,runFrames:0,runStart:2,deployedStart:2,setupStart:4,setupFrames:8,firingStart:20,firingFrames:4},frameDirections:directions,frameOrigins:origins,poseGeometry:{frameBounds:bounds,muzzleByFrame:muzzles},shadowVolumesByFrame:shadows,teamPaint:{baseImage:base+'fixed.png',paintImage:base+'paint.png'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
// Independent geometric reference: same poses, camera, anchor and metres-to-world scale.
const modelTarget=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width,height})])),modelBounds=[],modelMuzzles=[];
for(let frame=0;frame<28;frame++){
 const d=directions[frame],heading=['ne','sw'][d];
 const opening=frame<2?0:frame<4?1:frame<20?(frame-4-d*8)/7:1;
 const recoil=frame>=20?[0,.22,.12,0][(frame-20)%4]:0;
 const png=renderGuide(pose(opening,recoil),{heading,size:512,pixelsPerUnit:75,elevationAboveGround:55}).png;
 const cell=extractCell(png),packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:14/75,sourcePivot:[256,235],texturePivot:[96,96],target:modelTarget,frame,columns,frameWidth:size});
 modelBounds[frame]=packed.bounds;
 const sourceGuide=guide.sheets.fire.cells[d*4+(frame>=20?(frame-20)%4:0)];
 modelMuzzles[frame]={x:(sourceGuide.muzzle[0]-256)*14/75,y:(sourceGuide.muzzle[1]-235)*14/75};
}
const modelNeutral=new PNG({width,height});modelNeutral.data.set(composeTeamPaintRgba(modelTarget.fixed.data,modelTarget.paint.data,0xffffff));
const modelStrip={...strip,image:base+'model-neutral.png',imageVersion:'model-camera-55-v2',poseGeometry:{frameBounds:modelBounds,muzzleByFrame:modelMuzzles},teamPaint:{baseImage:base+'model-fixed.png',paintImage:base+'model-paint.png'}};
const manifest={status:'candidate-user-review-required',headings:guide.headings,camera:guide.camera,worldPixelsPerMetre:guide.worldPixelsPerMetre,calibration:{feature:'Model wheel diameter 1.04m and fixed guide-canvas anchor',guidePixelsPerMetre:75,registration:'One guide-derived scale and axle anchor per sheet; no frame-wise centroid fitting or silhouette fitting.'},maxAlphaError,sources:Object.fromEntries(['setup','fire'].map(k=>[k,sha(root+(k==='fire'?'/generated/fire-composite.png':'/sources/setup.png'))])),registrations};
const outputs=new Map([['generated/fixed.png',PNG.sync.write(target.fixed)],['generated/paint.png',PNG.sync.write(target.paint)],['generated/neutral.png',PNG.sync.write(neutral)],['generated/strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n')],['generated/manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n')]]);
for(const[key,png]of Object.entries({fixed:modelTarget.fixed,paint:modelTarget.paint,neutral:modelNeutral}))outputs.set('generated/model-'+key+'.png',PNG.sync.write(png));
outputs.set('../../../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js',Buffer.from('export const STRIP = '+JSON.stringify(strip)+';\nexport const MODEL_STRIP = '+JSON.stringify(modelStrip)+';\n'));
for(const [file,bytes] of outputs){const path=root+'/'+file;if(check){if(!fs.readFileSync(path).equals(bytes))throw Error('Stale '+file);}else fs.writeFileSync(path,bytes);}
console.log(JSON.stringify({frames:28,uniqueSourceFrames:24,maxAlphaError,atlas:[width,height],deterministic:check}));
