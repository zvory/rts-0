import {registration} from './measure-at-ssw-registration.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {extractCell,pointStats} from './infantry-static-review-pixels.mjs';
import {rasterizeInfantryFrame} from './infantry-packing.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {STRIPS as MODEL_GEOMETRY} from '../../client/src/renderer/rigs/anti_tank_sixteen_review_metadata.js';
import {tires} from './at-gun-painted-wheel-features.mjs';

const root='client/assets/rigs/anti-tank-all-painted-candidate-v1',check=process.argv.includes('--check');
const sswRoot='client/assets/rigs/anti-tank-ssw-candidate-v2';
const alignment=registration(sswRoot+'/sources/layers.png');
const replacement=PNG.sync.read(fs.readFileSync(sswRoot+'/sources/layers.png'));
const sswProvenance=JSON.parse(fs.readFileSync(sswRoot+'/provenance.json'));
for(const request of sswProvenance.records){
 if(crypto.createHash('sha256').update(fs.readFileSync(sswRoot+'/'+request.prompt)).digest('hex')!==request.promptSha256)throw Error('SSW prompt changed');
 for(const ref of request.references)if(crypto.createHash('sha256').update(fs.readFileSync(ref.path)).digest('hex')!==ref.sha256)throw Error('SSW reference changed');
 if(crypto.createHash('sha256').update(fs.readFileSync(sswRoot+'/'+request.output)).digest('hex')!==request.sha256)throw Error('SSW native source changed');
}
const camera=JSON.parse(fs.readFileSync(root+'/references/camera.json'));
const headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
const sources=new Map(),records=[],strips=[];
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const provenance=JSON.parse(fs.readFileSync(root+'/cartoon-provenance.json'));
for(const request of provenance.records){
 if(sha(fs.readFileSync(root+'/'+request.prompt))!==request.promptSha256)throw Error('Prompt provenance mismatch');
 for(const ref of request.references)if(sha(fs.readFileSync(ref.path))!==ref.sha256)throw Error('Reference provenance mismatch '+ref.path);
 if(request.status==='generated-candidate'&&sha(fs.readFileSync(root+'/'+request.output))!==request.sha256)throw Error('Native output provenance mismatch');
}
const approvedRoot='client/assets/rigs/anti-tank-pair-candidate-v2';
const approvedProvenance=JSON.parse(fs.readFileSync(approvedRoot+'/provenance.json'));
for(const request of approvedProvenance.requests)if(sha(fs.readFileSync(approvedRoot+'/'+request.output))!==request.sha256)throw Error('Approved original source changed');
for(const [pair,names]of Object.entries(camera.pairs)){
 const sourceRoot=pair==='nesw'?'client/assets/rigs/anti-tank-pair-candidate-v2':root;
 const layersPath=sourceRoot+'/sources/'+(pair==='nesw'?'layers.png':pair+'-cartoon-layers.png');
 const setupPath=sourceRoot+'/sources/'+(pair==='nesw'?'setup.png':pair+'-cartoon-setup.png');
 const bytes=fs.readFileSync(layersPath),layers=PNG.sync.read(bytes);
 const setupBytes=fs.readFileSync(setupPath),setup=PNG.sync.read(setupBytes);
 if(layers.width!==layers.height*1.5||setup.width!==setup.height)throw Error('Wrong source grid '+pair);
 for(const [row,heading]of names.entries()){
  const angle=-Math.PI/2+headings.indexOf(heading)*Math.PI/8;
  const selectedLayers=heading==='ssw'?replacement:layers;
  const base=extractCell(selectedLayers,{columns:3,rows:2,column:1,row});let upper=extractCell(selectedLayers,{columns:3,rows:2,column:2,row});
  if(heading==='ssw'){const aligned=new PNG({width:upper.w,height:upper.h});over(aligned,upper,...alignment.upperToBase);upper=extractCell(aligned,{columns:1,rows:1,column:0,row:0});}
  const wheels=tires(base,angle),diameter=Math.max(...wheels.map(w=>w.diameter));
  const axle=[0,1].map(axis=>(wheels[0].center[axis]+wheels[1].center[axis])/2);
  const pivot=[axle[0],axle[1]+diameter*.5*Math.cos(55*Math.PI/180)];
  const selectedSetup=heading==='ssw'?PNG.sync.read(fs.readFileSync(sswRoot+'/sources/setup.png')):setup;
  const setupCells=Array.from({length:8},(_,phase)=>{const i=row*8+phase;return extractCell(selectedSetup,{columns:4,rows:4,column:i%4,row:Math.floor(i/4)});});
  // This sheet paints SSE rubber highlights brighter; include that gray band
  // in the tire feature instead of measuring only its dark lower arc.
  const setupWheels=setupCells.map(c=>{try{return tires(c,angle,false,heading==='sse'?100:65);}catch{return null;}});
  const validWheels=setupWheels.filter(Boolean);
  if(validWheels.length<4)throw Error('Insufficient setup wheel landmarks '+heading);
  const median=values=>{values.sort((a,b)=>a-b);return (values[Math.floor((values.length-1)/2)]+values[Math.ceil((values.length-1)/2)])/2;};
  const setupDiameter=median(validWheels.map(w=>Math.max(...w.map(t=>t.diameter))));
  const setupAxle=[0,1].map(axis=>median(validWheels.map(w=>(w[0].center[axis]+w[1].center[axis])/2)));
  const setupPivot=[setupAxle[0],setupAxle[1]+setupDiameter*.5*Math.cos(55*Math.PI/180)];
  const setupPivots=setupCells.map(()=>setupPivot);
  const forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)];
  const projection=p=>(p%upper.w)*forward[0]+Math.floor(p/upper.w)*forward[1];
  const projections=upper.core.map(projection),low=Math.min(...projections),high=Math.max(...projections);
  const stats=pointStats(upper.core.filter(p=>projection(p)>low+(high-low)*.5),upper.w);
  const expected=Math.atan2(forward[1],forward[0])*180/Math.PI;
  const error=(stats.principalAngleDegrees-expected+270)%180-90;
  if(Math.abs(error)>3)throw Error('Barrel projection differs from the model guide '+heading);
  sources.set(heading,{base,upper,angle,diameter,pivot,setupCells,setupDiameter,setupPivots});
  records.push({heading,pair,row,layersSha256:heading==='ssw'?sha(fs.readFileSync(sswRoot+'/sources/layers.png')):sha(bytes),setupSha256:heading==='ssw'?sha(fs.readFileSync(sswRoot+'/sources/setup.png')):sha(setupBytes),wheelFeatures:wheels,wheelDiameterSourcePixels:diameter,sourceGroundPivot:pivot,sourceStatus:pair==='nesw'?'approved-original-art-recalibrated':'fresh-painted-candidate',layersPath:heading==='ssw'?sswRoot+'/sources/layers.png':layersPath,setupPath:heading==='ssw'?sswRoot+'/sources/setup.png':setupPath,setupWheelDiameterSourcePixels:setupDiameter,setupRubberShadeThreshold:heading==='sse'?100:65,setupLandmarkFrames:setupWheels.map((w,i)=>w?i:null).filter(v=>v!==null),setupPivots,barrelAxisErrorDegrees:error,worldWheelDiameterAfterRequestedScale:1.04*14*.75});
 }
}

function over(target,cell,dx=0,dy=0){
 for(const p of cell.body){const x=p%cell.w+dx,y=Math.floor(p/cell.w)+dy;if(x<0||y<0||x>=cell.w||y>=cell.h)throw Error('Source component clips');
  const i=p*4,j=(y*target.width+x)*4,a=cell.rgba[i+3]/255,b=target.data[j+3]/255,total=a+b*(1-a);
  for(let c=0;c<3;c++)target.data[j+c]=total?Math.round((cell.rgba[i+c]*a+target.data[j+c]*b*(1-a))/total):0;
  target.data[j+3]=Math.round(total*255);
 }
}
let changedOutsideUpper=0,maxAlphaError=0;
const preview=new PNG({width:1024,height:1024});
for(let page=0;page<4;page++){
 const size=256,columns=8,width=2048,height=1792,target=Object.fromEntries(['fixed','paint','coverage'].map(k=>[k,new PNG({width,height})]));
 const bounds=[],origins=[],muzzles=[],directions=[];
 for(let d=0;d<4;d++){
  const heading=headings[d*4+page],s=sources.get(heading),nativeSize=s.base.w;
  const reference=new PNG({width:nativeSize,height:nativeSize});over(reference,s.base);over(reference,s.upper);
  for(const action of ['setup','fire'])for(let phase=0;phase<(action==='setup'?8:4);phase++){
   const frame=(action==='setup'?8:40)+d*(action==='setup'?8:4)+phase;
   let cell,pivot,diameter;
   if(action==='setup'){cell=s.setupCells[phase];pivot=s.setupPivots[phase];diameter=s.setupDiameter;}
   else{
    const metres=[0,.22,.12,0][phase],dx=Math.round(-Math.cos(s.angle)*metres*s.diameter/1.04),dy=Math.round(-Math.sin(s.angle)*Math.sin(55*Math.PI/180)*metres*s.diameter/1.04);
    const png=new PNG({width:nativeSize,height:nativeSize}),mask=new Uint8Array(nativeSize*nativeSize);over(png,s.base);over(png,s.upper,dx,dy);
    for(const p of s.upper.body){mask[p]=1;mask[(Math.floor(p/nativeSize)+dy)*nativeSize+p%nativeSize+dx]=1;}
    for(let p=0;p<mask.length;p++)if(!mask[p])for(let c=0;c<4;c++)if(png.data[p*4+c]!==reference.data[p*4+c])changedOutsideUpper++;
    cell=extractCell(png,{columns:1,rows:1,column:0,row:0});pivot=s.pivot;diameter=s.diameter;
   }
   // User-approved option C: mean neighboring packed bounds area; keep deployed size.
   const candidateFactor=Math.sqrt(((55*115+104*78)/2)/(107*155));
   const reviewScale=heading==='ssw'&&action==='setup'?candidateFactor+(1-candidateFactor)*phase/7:1;
   const units=1.04*14/diameter*reviewScale;
   const packed=rasterizeInfantryFrame({cell,sourceWorldUnitsPerPixel:units,sourcePivot:pivot,texturePivot:[128,128],target,frame,columns,frameWidth:size});
   if(packed.clipped||cell.border||cell.paint.length<20)throw Error('Invalid painted cell '+heading+'/'+action+'/'+phase);
   bounds[frame]=packed.bounds;origins[frame]=[128,128];directions[frame]=d;
   const forward=[Math.cos(s.angle),Math.sin(s.angle)*Math.sin(55*Math.PI/180)];
   const metal=cell.core.filter(p=>{const[r,g,b]=cell.rgba.subarray(p*4,p*4+3);return Math.max(r,g,b)<180&&Math.max(r,g,b)-Math.min(r,g,b)<35;});
   metal.sort((a,b)=>(b%cell.w-a%cell.w)*forward[0]+(Math.floor(b/cell.w)-Math.floor(a/cell.w))*forward[1]);
   const tip=metal[0];if(tip==null)throw Error('Missing tip');muzzles[frame]={x:(tip%cell.w-pivot[0])*units,y:(Math.floor(tip/cell.w)-pivot[1])*units};
  }
 }
 function copy(from,to){for(const key of Object.keys(target))PNG.bitblt(target[key],target[key],from%columns*size,Math.floor(from/columns)*size,size,size,to%columns*size,Math.floor(to/columns)*size);for(const list of [bounds,origins,muzzles,directions])list[to]=list[from];}
 for(let d=0;d<4;d++){copy(40+d*4,15+d*8);copy(8+d*8,d);copy(40+d*4,4+d);}
 const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0xffffff));
 for(const team of [0xffffff,0x0072b2,0xd55e00]){const pixels=composeTeamPaintRgba(target.fixed.data,target.paint.data,team);for(let i=3;i<pixels.length;i+=4)maxAlphaError=Math.max(maxAlphaError,Math.abs(pixels[i]-target.coverage.data[i]));}
 const base='/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p'+page+'/';
 const strip={...MODEL_GEOMETRY[page],image:base+'neutral.png',imageVersion:page===1?'all-painted-ssw-size-c-4-p1':'all-painted-calibrated-2-p'+page,frameOrigins:origins,frameDirections:directions,poseGeometry:{frameBounds:bounds,muzzleByFrame:muzzles},teamPaint:{baseImage:base+'fixed.png',paintImage:base+'paint.png'},modelReferenceHeadings:[]};
 strips.push(strip);
 const colored=new PNG({width,height});colored.data.set(composeTeamPaintRgba(target.fixed.data,target.paint.data,0x0072b2));
 for(let d=0;d<4;d++){const index=d*4+page;PNG.bitblt(colored,preview,(4+d)%columns*size,0,size,size,index%4*size,Math.floor(index/4)*size);}
 const outputs=new Map([['fixed.png',PNG.sync.write(target.fixed)],['paint.png',PNG.sync.write(target.paint)],['neutral.png',PNG.sync.write(neutral)],['strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n')]]);
 if(!check)fs.mkdirSync(root+'/generated/p'+page,{recursive:true});
 for(const[file,bytes]of outputs){const path=root+'/generated/p'+page+'/'+file;if(check){if(!fs.readFileSync(path).equals(bytes))throw Error('Stale '+path);}else fs.writeFileSync(path,bytes);}
}
if(changedOutsideUpper||maxAlphaError>1)throw Error('Recoil/alpha invariant failed');
const manifest={sswPackedScaleCorrection:{factor:Math.sqrt(((55*115+104*78)/2)/(107*155)),setupInterpolation:'linear to unchanged deployed scale',approval:'option C, 2026-12-04'},sswRegistration:alignment,status:'candidate-user-visual-review-required',headings,freshPaintedDirections:14,preservedApprovedDirections:['ne','sw'],approvedArtRecalibrated:true,approvedScaleCorrections:records.filter(r=>['ne','sw'].includes(r.heading)).map(r=>({heading:r.heading,previousWorldWheelDiameter:r.wheelDiameterSourcePixels*14/75*.75,targetWorldWheelDiameter:1.04*14*.75,scaleFactor:1.04*75/r.wheelDiameterSourcePixels})),modelSubstitutions:0,frames:224,camera,globalRuntimeSizeFactor:.75,changedPixelsOutsideUpper:changedOutsideUpper,maxAlphaError,calibration:'Physical 1.04m tire major axis; shared setup scale per direction, axle ground registration. No whole-outline fitting.',records};
const outputs=new Map([['generated/manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n')],['generated/directions-review.png',PNG.sync.write(preview)],['../../../../client/src/renderer/rigs/anti_tank_all_painted_metadata.js',Buffer.from('export const STRIPS = '+JSON.stringify(strips)+';\n')]]);
for(const[file,bytes]of outputs){const path=root+'/'+file;if(check){if(!fs.readFileSync(path).equals(bytes))throw Error('Stale '+path);}else fs.writeFileSync(path,bytes);}
console.log(JSON.stringify({directions:16,freshDirections:14,preservedApprovedDirections:2,frames:224,pages:4,maxAlphaError,changedOutsideUpper,barrelErrors:records.map(r=>[r.heading,+r.barrelAxisErrorDegrees.toFixed(2)])}));
