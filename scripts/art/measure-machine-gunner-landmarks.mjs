import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { extractCell } from './infantry-static-review-pixels.mjs';
import { matchBodyOutlineLandmarks } from './match-body-outline-landmarks.mjs';
import { projectedBodyPoints } from './machine-gunner-body-points.mjs';
import { fitBodyLandmarks,calibrateSharedBodyScale } from './fit-unit-body-landmarks.mjs';
const root='client/assets/rigs/machine-gunner-c-ne-sw-v1',read=f=>JSON.parse(fs.readFileSync(root+'/'+f)),hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const model=read('references/bind-model.json'),manifest=read('manifest.json'),annotations=read('references/anatomical-source-points.json');
const clips=Object.fromEntries(['idle','run','prone','deploy'].map(a=>[a,read('references/poses/'+a+'.json').frames])),cells=new Map();
function cell(a,h,n){const key=a+'/'+h+'/'+n;if(!cells.has(key)){const png=PNG.sync.read(fs.readFileSync(root+'/sources/'+a+'-'+h+'.png')),columns=clips[a].length===4?2:4;cells.set(key,extractCell(png,{columns,rows:2,column:n%columns,row:Math.floor(n/columns)}));}return cells.get(key);}
function trackPoint(base,current,point,shift){
 const radius=4,range=7,px=Math.round(point[0]),py=Math.round(point[1]),pred=point.map((v,i)=>v+shift[i]);let best;
 for(let dy=-range;dy<=range;dy++)for(let dx=-range;dx<=range;dx++){
  const cx=Math.round(pred[0])+dx,cy=Math.round(pred[1])+dy;if(cx<radius||cy<radius||cx>=current.w-radius||cy>=current.h-radius)continue;
  let error=0,count=0;for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
   const bx=px+x,by=py+y;if(bx<0||by<0||bx>=base.w||by>=base.h)continue;const i=(by*base.w+bx)*4,j=((cy+y)*current.w+cx+x)*4,ba=base.rgba[i+3]/255,ca=current.rgba[j+3]/255;
   for(let k=0;k<3;k++)error+=(base.rgba[i+k]*ba-current.rgba[j+k]*ca)**2/65025;error+=(ba-ca)**2;count+=4;
  }
  const score=error/count+.00002*(dx*dx+dy*dy);if(!best||score<best.score)best={xy:[cx,cy],score};
 }
 if(!best)throw Error('Joint tracking failed');return best;
}
const frames=[];
for(const reg of manifest.registrations){
 const source=cell(reg.action,reg.heading,reg.pose),f=clips[reg.action][reg.pose];
 const baseline=reg.landmarkBaseline??{scale:reg.scale,sourcePivot:reg.sourcePivot};
 if(reg.action!=='idle'||reg.heading==='ne'){
  const png=PNG.sync.read(fs.readFileSync(root+'/references/'+reg.action+'-'+reg.heading+'-guide.png')),columns=clips[reg.action].length===4?2:4;
  const guide=extractCell(png,{columns,rows:2,column:reg.pose%columns,row:Math.floor(reg.pose/columns)});
  const {matches,omitted}=matchBodyOutlineLandmarks(model,f,reg.heading,guide,source);
  frames.push({heading:reg.heading,action:reg.action,pose:reg.pose,frame:reg.frame,source:reg.source,sourceSha256:hash(reg.source),baseline,points:matches.map(p=>({...p,model:p.guide})),omitted});continue;
 }
 const explicit=annotations.records.find(r=>r.action==='idle'&&r.heading===reg.heading&&r.pose===reg.pose),baseAnnotation=explicit??annotations.records.find(r=>r.action==='idle'&&r.heading===reg.heading&&r.pose===0);
 if(hash(reg.source)!==baseAnnotation.sourceSha256)throw Error('Stale idle annotation');
 const first=cell('idle',reg.heading,0),modelPoints=projectedBodyPoints(model,f,reg.heading),points=[];
 for(const[name,p]of Object.entries(baseAnnotation.points)){
  let xy=p.xy.map(v=>v*source.w/512),tracking=null;
  if(!explicit){tracking=trackPoint(first,source,p.xy.map(v=>v*first.w/512),[source.stats.cx-first.stats.cx,source.stats.cy-first.stats.cy]);xy=tracking.xy;}
  points.push({name,source:xy,model:modelPoints[name],weight:1/(p.uncertainty**2),uncertaintySourcePixels:p.uncertainty*source.w/512,method:explicit?'source anatomical annotation':'local positional tracking of annotated anatomical point',tracking});
 }
 frames.push({heading:reg.heading,action:reg.action,pose:reg.pose,frame:reg.frame,source:reg.source,sourceSha256:hash(reg.source),baseline,points,omitted:baseAnnotation.omitted});
}
const idleGroups=new Map(['sw'].map(h=>[h,frames.filter(f=>f.heading===h&&f.action==='idle').flatMap(f=>f.points.map(p=>({name:p.name,source:p.model.map((v,a)=>v-[256,347.65][a]),target:p.source.map((v,a)=>(v-f.baseline.sourcePivot[a])*f.baseline.scale),weight:p.weight})))]));
const reference=calibrateSharedBodyScale(idleGroups),records=[];reference.origins.ne=[-reference.origins.sw[0],reference.origins.sw[1]];
for(const f of frames){
 const points=f.points.map(p=>({...p,target:p.model.map((v,a)=>(v-[256,347.65][a])*reference.scale+reference.origins[f.heading][a])}));
 const fit=f.action==='idle'&&f.heading==='sw'?null:fitBodyLandmarks(points);
 records.push({...f,...(fit?{scale:fit.scale,sourcePivot:fit.sourcePivot,rms:fit.rms}:{}),points:fit?fit.residuals:points});
}
const groups=[];
for(const h of['ne','sw'])for(const action of['run','prone','deploy']){const rs=records.filter(r=>r.heading===h&&r.action===action);groups.push({heading:h,action,scales:rs.map(r=>r.scale),rms:rs.map(r=>r.rms),visiblePointCounts:rs.map(r=>r.points.length)});}
const median=a=>{const b=a.toSorted((x,y)=>x-y),m=Math.floor(b.length/2);return b.length%2?b[m]:(b[m-1]+b[m])/2;};
for(const r of records){if(!r.scale)continue;const head=r.points.find(p=>p.name==='spike'),feet=r.points.filter(p=>p.name.startsWith('toe'));r.bodySizeRatios=feet.map(p=>Math.hypot(...p.actual.map((v,a)=>v-head.actual[a]))/Math.hypot(...p.target.map((v,a)=>v-head.target[a])));r.bodySizeRatio=median(r.bodySizeRatios);}
const joins=['ne','sw'].map(heading=>{const a=records.find(r=>r.heading===heading&&r.action==='deploy'&&r.pose===3),b=records.find(r=>r.heading===heading&&r.action==='prone'&&r.pose===0);return{heading,fromFrame:a.frame,toFrame:b.frame,bodySizeRatioBefore:a.bodySizeRatio,bodySizeRatioAfter:b.bodySizeRatio,jump:Math.abs(a.bodySizeRatio-b.bodySizeRatio)};});
for(const r of records.filter(r=>r.scale)){if(r.rms>3.2||Math.abs(r.bodySizeRatio-1)>.06||r.bodySizeRatios.some(v=>Math.abs(v-1)>.10))throw Error('Body fit exceeds tolerance: '+r.heading+'/'+r.action+'/'+r.pose);}
for(const join of joins)if(join.jump>.04)throw Error('Deployment body-size jump exceeds tolerance: '+join.heading);
const result={schemaVersion:2,status:'Multi-point anatomical size/registration candidate; user appearance review required',method:'Southwest standing idle supplies the fixed actor size from visible source anatomical annotations. Rendered 3D spike, elbow/shoulder outline and boot-tip landmarks are matched to actual source outline positions using local shape correspondences; hidden landmarks are omitted. Each frame fits multiple point locations with uniform scale and translation; no rotation, no limb stretching. Northeast idle is aligned to the same actor; southwest idle is unchanged. Residuals and omissions are retained.',modelSha256:hash(root+'/references/bind-model.json'),poseSha256:Object.fromEntries(Object.keys(clips).map(a=>[a,hash(root+'/references/poses/'+a+'.json')])),annotationsSha256:hash(root+'/references/anatomical-source-points.json'),modelScale:reference.scale,worldPixelsPerMetre:reference.scale*170*.5,referenceOrigins:reference.origins,idleUnchanged:false,referenceIdleUnchanged:true,preservedReferenceFrames:[4,5,6,7],joins,groups,records};
fs.writeFileSync(root+'/references/body-landmarks.json',JSON.stringify(result,null,2));console.log(JSON.stringify({modelScale:reference.scale,referenceOrigins:reference.origins,groups},null,2));
