import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {extractCell} from './infantry-static-review-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {PAIRS,ANGLES} from './at-gun-remaining-spec.mjs';
import {pose} from './build-at-gun-pair-guides.mjs';
import {buildRecoilComposite} from './build-at-gun-remaining-recoil.mjs';
const root='client/assets/rigs/anti-tank-remaining-model-review-v1',check=process.argv.includes('--check');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
buildRecoilComposite({check});
for(const [pair,headings] of Object.entries(PAIRS)){
if(!check)fs.mkdirSync(root+'/generated/'+pair,{recursive:true});

const size=256,columns=7,width=size*columns,height=size*4,worldScale=.5,ppm=14;
const target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width,height})]));
const bounds=[],origins=[],muzzles=[],directions=[],shadows=[],contacts=[],registrations=[];
const rig=JSON.parse(fs.readFileSync(root+'/references/rig.json'));

function geometry(opening,recoil){
 const model=pose(opening,recoil),wanted=['axle-frame','breech','barrel','tire--1','tire-1'];
 const parts=model.primitives.filter(p=>wanted.includes(p.id)).map(p=>{
  if(p.shape==='box')return {id:p.id,center:p.center.map(x=>x*ppm),size:p.size.map(x=>x*ppm),yaw:p.yaw||0};
  return {id:p.id,center:p.start.map((v,i)=>(v+p.end[i])*ppm/2),size:[Math.hypot(...p.end.map((v,i)=>v-p.start[i])),p.radius*2,p.radius*2].map(x=>x*ppm),yaw:Math.atan2(p.end[1]-p.start[1],p.end[0]-p.start[0])};
 });
 const feet=[-1,1].map(sign=>({x:0,y:sign*.76*ppm,rx:.16*ppm,ry:.13*ppm}));
 for(const name of ['left','right']){
  const foot=model.primitives.find(p=>p.id===name+'-spade'),beam=model.primitives.find(p=>p.id===name+'-beam'),hinge=rig.pivots[name];
  const dx=hinge[0]-foot.center[0],dy=hinge[1]-foot.center[1],dz=hinge[2]-.07,horizontal=Math.hypot(dx,dy);
  parts.push({id:name+'-beam',center:[(hinge[0]+foot.center[0])*ppm/2,(hinge[1]+foot.center[1])*ppm/2,(hinge[2]+.07)*ppm/2],size:[Math.hypot(horizontal,dz)*ppm,beam.size[1]*ppm,beam.size[2]*ppm],yaw:Math.atan2(dy,dx),pitch:Math.atan2(dz,horizontal)});
  parts.push({id:name+'-grounded-spade',center:[foot.center[0]*ppm,foot.center[1]*ppm,.035*ppm],size:[foot.size[0]*ppm,foot.size[1]*ppm,.07*ppm],yaw:foot.yaw||0});
  feet.push({x:foot.center[0]*ppm,y:foot.center[1]*ppm,rx:foot.size[0]*ppm*.24,ry:foot.size[1]*ppm*.24});
 }
 return {parts,feet};
}
for(let d=0;d<2;d++)for(const action of ['setup','fire']){
 const row=d,count=action==='setup'?8:4;
 const source=PNG.sync.read(fs.readFileSync(root+(action==='setup'?'/references/'+pair+'-setup-guide.png':'/generated/'+pair+'-fire-composite.png')));
 const ratio=source.width/2048,units=14/(70*ratio),pivot=[256*ratio,235*ratio],angle=ANGLES[headings[d]];
 for(let phase=0;phase<count;phase++){
  const index=row*count+phase,frame=(action==='setup'?4:20)+d*count+phase;
  const cell=extractCell(source,{columns:4,rows:action==='setup'?4:2,column:index%4,row:Math.floor(index/4)});
  if(cell.border||cell.paint.length<20)throw Error('Clipped or missing paint '+d+'/'+action+'/'+phase);
  const packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:units,sourcePivot:pivot,texturePivot:[128,128],target,frame,columns,frameWidth:size});
  if(packed.clipped)throw Error('Packed frame clips');
  bounds[frame]=packed.bounds;origins[frame]=[128,128];directions[frame]=d;
  const forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)];
  const metal=cell.core.filter(p=>{const[r,g,b]=cell.rgba.subarray(p*4,p*4+3);return Math.max(r,g,b)<180&&Math.max(r,g,b)-Math.min(r,g,b)<35;});
  metal.sort((a,b)=>(b%cell.w-a%cell.w)*forward[0]+(Math.floor(b/cell.w)-Math.floor(a/cell.w))*forward[1]);
  const tip=metal[0];if(tip==null)throw Error('Missing muzzle');
  muzzles[frame]={x:(tip%cell.w-pivot[0])*units,y:(Math.floor(tip/cell.w)-pivot[1])*units};
  const g=geometry(action==='setup'?phase/7:1,action==='fire'?[0,.22,.12,0][phase]:0);
  shadows[frame]=g.parts;contacts[frame]=g.feet;
  registrations.push({frame,heading:headings[d],action,phase,sourcePivot:pivot,sourceWorldUnitsPerPixel:units,clipped:packed.clipped});
 }
}
function copy(from,to){for(const key of Object.keys(target))PNG.bitblt(target[key],target[key],from%columns*size,Math.floor(from/columns)*size,size,size,to%columns*size,Math.floor(to/columns)*size);for(const list of [bounds,origins,muzzles,directions,shadows,contacts])list[to]=list[from];}
for(let d=0;d<2;d++){copy(20+d*4,11+d*8);copy(4+d*8,d);copy(20+d*4,2+d);}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
let maxAlphaError=0;for(const team of [0xffffff,0x0072b2,0xd55e00]){const pixels=composeTeamPaintRgba(target.fixed.data,target.paint.data,team);for(let i=3;i<pixels.length;i+=4)maxAlphaError=Math.max(maxAlphaError,Math.abs(pixels[i]-target.coverage.data[i]));}
if(maxAlphaError>1)throw Error('Alpha reconstruction error');
const base='/assets/rigs/anti-tank-remaining-model-review-v1/generated/'+pair+'/';
const strip={enabled:true,unit:'anti_tank_gun',image:base+'neutral.png',imageVersion:'remaining-model-reference-1',frameWidth:size,frameHeight:size,frameColumns:columns,frameCount:28,worldScale,anchorX:.5,anchorY:.5,uprightBillboard:true,groundContactShadow:true,groundContactPoints:contacts[2],groundContactPointsByFrame:contacts,suppressNativeShadow:true,fps:8,wholeUnitRecoilPx:.8,firingWeaponKinds:['anti_tank_gun'],directional:{directionCount:2,firstFacing:ANGLES[headings[0]],idleFrames:1,runFrames:0,runStart:2,deployedStart:2,setupStart:4,setupFrames:8,firingStart:20,firingFrames:4},frameDirections:directions,frameOrigins:origins,poseGeometry:{frameBounds:bounds,muzzleByFrame:muzzles},shadowVolumesByFrame:shadows,teamPaint:{baseImage:base+'fixed.png',paintImage:base+'paint.png'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const outputs=new Map([['generated/'+pair+'/fixed.png',PNG.sync.write(target.fixed)],['generated/'+pair+'/paint.png',PNG.sync.write(target.paint)],['generated/'+pair+'/neutral.png',PNG.sync.write(neutral)],['generated/'+pair+'/strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n')],['generated/'+pair+'/manifest.json',Buffer.from(JSON.stringify({status:'model-reference-only-generation-blocked',headings,camera:{elevationAboveGround:55,tiltFromVertical:35},worldPixelsPerMetre:14,guidePixelsPerMetre:70,calibration:'Fixed guide axle anchor and model wheel diameter 1.04m; no outline fitting or frame-wise rescaling.',maxAlphaError,guideSha256:sha(root+'/references/'+pair+'-setup-guide.png'),registrations},null,2)+'\n')]]);
for(const [file,bytes]of outputs){if(check){if(!fs.readFileSync(root+'/'+file).equals(bytes))throw Error('Stale '+file);}else fs.writeFileSync(root+'/'+file,bytes);}
console.log(JSON.stringify({frames:28,pair,maxAlphaError,atlas:[width,height],deterministic:check}));

}
