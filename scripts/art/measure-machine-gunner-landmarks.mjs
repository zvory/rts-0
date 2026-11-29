import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { extractCell, pointStats } from './infantry-static-review-pixels.mjs';
import { evaluateRig, skinPosition } from './rifleman-shadow-rig.mjs';
const root='client/assets/rigs/machine-gunner-c-ne-sw-v1',read=f=>JSON.parse(fs.readFileSync(root+'/'+f));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const model=read('references/bind-model.json'),manifest=read('manifest.json');
const median=a=>{const v=a.toSorted((x,y)=>x-y),i=Math.floor(v.length/2);return v.length%2?v[i]:(v[i-1]+v[i])/2;};
const clips=Object.fromEntries(['idle','run','prone','deploy'].map(a=>[a,read('references/poses/'+a+'.json').frames]));
const overrides=read('references/landmark-overrides.json').overrides;
const sin=Math.sin(55*Math.PI/180),cos=Math.cos(55*Math.PI/180),records=[];
for(const reg of manifest.registrations){
 const count=['idle','deploy'].includes(reg.action)?4:8,columns=count===4?2:4,png=PNG.sync.read(fs.readFileSync(reg.source));
 const s=extractCell(png,{columns,rows:2,column:reg.pose%columns,row:Math.floor(reg.pose/columns)});
 const f=clips[reg.action][reg.pose],pose=evaluateRig(model,f.rotations,f.rootTranslation),angle=reg.heading==='ne'?-Math.PI/4:3*Math.PI/4;
 const project=([x,y,z])=>[256+(x*Math.cos(angle)+y*Math.sin(angle))*170,347.65+((x*Math.sin(angle)-y*Math.cos(angle))*sin-z*cos)*170];
 const surface=name=>{const part=model.parts.find(p=>p.name===name);return part.vertices.map((_,i)=>project(skinPosition(model,part,i,pose)));};
 const points=surface('pickelhaube_leather_shell'),lo=[0,1].map(a=>Math.min(...points.map(p=>p[a]))),hi=[0,1].map(a=>Math.max(...points.map(p=>p[a]))),center=lo.map((v,a)=>(v+hi[a])/2);
 const baseline=reg.landmarkBaseline??{scale:reg.scale,sourcePivot:reg.sourcePivot};
 const predicted=center.map((v,a)=>baseline.sourcePivot[a]+(v-[256,347.65][a])*manifest.guideToAtlas/baseline.scale);
 // Front-prone guide cap centre is displaced by the generated neck/head proportions.
 // This is a documented search-window seed only, never a hidden scale multiplier.
 const searchOffset=reg.heading==='sw'&&reg.action==='prone'?[-10,-30]:[0,0];
 const expected=predicted.map((v,a)=>v+searchOffset[a]),radius=reg.heading==='sw'&&reg.action==='prone'?38:80;
 const valid=s.core.filter(p=>{const x=p%s.w,y=Math.floor(p/s.w),[r,g,b]=s.rgba.subarray(p*4,p*4+3);const material=reg.heading==='sw'&&reg.action==='prone'?r>22&&r<190&&r>g*.93&&r<g*1.30&&b>g*.65&&b<g*1.15&&Math.max(r,g,b)-Math.min(r,g,b)<60:r>25&&r<130&&r>g*1.055&&r<g*1.28&&g>b*1.04&&g<b*1.65;return Math.abs(x-expected[0])<radius&&Math.abs(y-expected[1])<radius&&material;});
 const candidates=[],validSet=new Set(valid),seen=new Set();
 for(const p of valid){
  if(seen.has(p))continue;const connected=[p];seen.add(p);
  for(let i=0;i<connected.length;i++)for(const n of[connected[i]-1,connected[i]+1,connected[i]-s.w,connected[i]+s.w])if(validSet.has(n)&&!seen.has(n)){seen.add(n);connected.push(n);}
  if(connected.length<80)continue;const st=pointStats(connected,s.w);
  if(st.width<20||st.height<14||st.width/st.height<.65||st.width/st.height>2.2)continue;
  candidates.push({...st,score:connected.length/(1+Math.hypot(st.cx-expected[0],st.cy-expected[1])/25)});
 }
 candidates.sort((a,b)=>b.score-a.score);let found=candidates[0];const override=overrides.find(o=>o.heading===reg.heading&&o.action===reg.action&&o.pose===reg.pose);if(override)found={...found,left:override.sourceLeft[0],right:override.sourceRight[0]-1,cy:override.sourceLeft[1],width:override.sourceRight[0]-override.sourceLeft[0]};if(!found)throw Error('Helmet detector needs an explicit annotation: '+reg.heading+'/'+reg.action+'/'+reg.pose);
 const namedModelPoints={};
 for(const side of['L','R']){
  const boot=surface('heel.'+side);namedModelPoints['heel.'+side]=[0,1].map(a=>boot.reduce((sum,p)=>sum+p[a],0)/boot.length);
  namedModelPoints['elbow.'+side]=project(pose[model.bones.findIndex(b=>b.name==='forearm.'+side)].position);
 }
 records.push({heading:reg.heading,action:reg.action,pose:reg.pose,frame:reg.frame,source:reg.source,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(reg.source)).digest('hex'),baseline,helmet:{sourceLeft:[found.left,found.cy],sourceRight:[found.right+1,found.cy],sourceBounds:{x:found.left,y:found.top,width:found.width,height:found.height},modelLeft:[lo[0],center[1]],modelRight:[hi[0],center[1]],sourceSpan:found.width,modelSpan:hi[0]-lo[0],searchOffset,uncertaintySourcePixels:3,override:override??null},modelPoints:namedModelPoints});
}
const modelScale=median(records.filter(r=>r.action==='idle').map(r=>r.baseline.scale*r.helmet.sourceSpan/r.helmet.modelSpan));
const groups=[];
for(const h of['ne','sw'])for(const action of['run','prone','deploy']){
 const group=records.filter(r=>r.heading===h&&r.action===action),scale=median(group.map(r=>modelScale*r.helmet.modelSpan/r.helmet.sourceSpan));
 for(const r of group){r.scale=scale;r.sourcePivot=r.baseline.sourcePivot;r.scaleRatio=scale/r.baseline.scale;r.helmetSpanAfter=r.helmet.sourceSpan*scale;r.helmetSpanTarget=r.helmet.modelSpan*modelScale;}
 groups.push({heading:h,action,scale,relativeToPrevious:median(group.map(r=>r.scaleRatio)),helmetRelativeError:Math.max(...group.map(r=>Math.abs(r.helmetSpanAfter/r.helmetSpanTarget-1)))});
}
fs.writeFileSync(root+'/references/body-landmarks.json',JSON.stringify({status:'Mechanical size calibration, not appearance approval',method:'Named leather helmet left/right outline matched to posed 3D mesh. Shared model scale is median of accepted standing idle measurements. One uniform scale per complete heading/action; preserve existing feet/abdomen anchors. Elbow and heel model points retained for inspection; occluded source joints are not guessed.',modelSha256:hash(root+'/references/bind-model.json'),poseSha256:Object.fromEntries(Object.keys(clips).map(a=>[a,hash(root+'/references/poses/'+a+'.json')])),modelScale,worldPixelsPerMetre:modelScale*170*.5,idleUnchanged:true,groups,records},null,2));console.log({modelScale,groups});
