import { projectedBodyPoints } from './machine-gunner-body-points.mjs';
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function maskFor(cell){const mask=new Uint8Array(cell.w*cell.h);for(const p of cell.core)mask[p]=1;return mask;}
function boundary(cell,mask){return cell.core.filter(p=>{const x=p%cell.w,y=Math.floor(p/cell.w);return !x||!y||x===cell.w-1||y===cell.h-1||!mask[p-1]||!mask[p+1]||!mask[p-cell.w]||!mask[p+cell.w];}).map(p=>[p%cell.w,Math.floor(p/cell.w)]);}
function at(mask,cell,x,y){x=Math.round(x);y=Math.round(y);return x<0||y<0||x>=cell.w||y>=cell.h?0:mask[y*cell.w+x];}
export function matchBodyOutlineLandmarks(model,frame,heading,guide,source){
 const gm=maskFor(guide),sm=maskFor(source),gb=boundary(guide,gm),sb=boundary(source,sm),joints=projectedBodyPoints(model,frame,heading);
 // Whole-mask measurements select a local correspondence search window only.
 // They never determine the final actor size; the named point fit does that.
 const coarseScale=(source.stats.width/guide.stats.width+source.stats.height/guide.stats.height)/2;
 const project=p=>[source.stats.cx+(p[0]-guide.stats.cx)*coarseScale,source.stats.cy+(p[1]-guide.stats.cy)*coarseScale];
 const seeds=[['spike',joints.spike,6],['toe.L',joints['toe.L'],8],['toe.R',joints['toe.R'],8],['elbow.L',joints['elbow.L'],22],['elbow.R',joints['elbow.R'],22],['shoulder.L',joints['shoulder.L'],22],['shoulder.R',joints['shoulder.R'],22]];
 const matches=[],omitted=[];
 for(const[name,seed,radius]of seeds){
  const outward=seed.map((v,a)=>v-joints.pelvis[a]),length=Math.hypot(...outward)||1;
  const candidates=gb.filter(p=>distance(p,seed)<=radius&&(name==='spike'||name.startsWith('toe')||(p[0]-seed[0])*outward[0]+(p[1]-seed[1])*outward[1]>=-2*length));
  candidates.sort((a,b)=>distance(a,seed)-distance(b,seed));const target=candidates[0];
  if(!target||matches.some(m=>distance(m.guide,target)<7)){omitted.push({name,reason:'No distinct visible outline near this anatomical point'});continue;}
  const prior=project(target),search=sb.filter(p=>distance(p,prior)<22*coarseScale);let best;
  for(const candidate of search){let mismatch=0,count=0;
   for(let y=-5;y<=5;y++)for(let x=-5;x<=5;x++){mismatch+=Math.abs(at(gm,guide,target[0]+x,target[1]+y)-at(sm,source,candidate[0]+x*coarseScale,candidate[1]+y*coarseScale));count++;}
   const patchMismatch=mismatch/count,score=patchMismatch+.001*distance(candidate,prior)**2/coarseScale**2;
   if(!best||score<best.score)best={source:candidate,score,patchMismatch,prior};
  }
  if(!best||best.patchMismatch>.4){omitted.push({name,reason:'Source outline does not match the anatomical outline patch'});continue;}
  matches.push({name,source:best.source,guide:target,weight:1,method:'Named anatomical outline point; local alpha-shape correspondence',correspondence:{prior:best.prior,patchMismatch:best.patchMismatch,searchScale:coarseScale},guideJoint:seed});
 }
 const hasHead=matches.some(p=>p.name==='spike'),hasFoot=matches.some(p=>p.name.startsWith('toe')),hasArm=matches.some(p=>p.name.startsWith('elbow')||p.name.startsWith('shoulder'));
 if(matches.length<4||!hasHead||!hasFoot||!hasArm)throw Error('Insufficient visible body coverage '+heading+': '+JSON.stringify({matches:matches.map(p=>p.name),omitted}));
 return{matches,omitted};
}
