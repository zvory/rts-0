import {fitShadowCycles} from './fit-rifleman-intermediate-shadow.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {evaluateRig,skinPosition} from './rifleman-shadow-rig.mjs';
import {extractCell} from './infantry-static-review-pixels.mjs';
const eight=true,root=eight?'client/assets/rigs/rifleman-c-intermediate-cartoon-v1':'client/assets/rigs/rifleman-c-ne-se-candidates-v1',read=f=>JSON.parse(fs.readFileSync(root+'/'+f)),model=read('references/shadow-model/model.json'),manifest=read('manifest.json'),guides=read('references/guide-manifest.json'),clips=Object.fromEntries(['idle','run','shoot'].map(k=>[k,read('references/shadow-model/'+k+'.json')]));
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)],sin=Math.sin(55*Math.PI/180),cos=Math.cos(55*Math.PI/180);
const group=n=>n.startsWith('kar98k_')?'rifle':/head|neck|ear|nose|stahlhelm/.test(n)?'head':n.startsWith('greatcoat_panel')?n:n.endsWith('.L')?(/boot|heel/.test(n)?'boot.L':n.startsWith('trousers')?'leg.L':/palm|index|middle|ring|little|thumb/.test(n)?'hand.L':'arm.L'):n.endsWith('.R')?(/boot|heel/.test(n)?'boot.R':n.startsWith('trousers')?'leg.R':/palm|index|middle|ring|little|thumb/.test(n)?'hand.R':'arm.R'):'torso';
const sets=manifest.registrations.map(reg=>{
 const sample=clips[reg.action].frames[guides.states[reg.action].indices[reg.pose]],pose=evaluateRig(model,sample.rotations,sample.rootTranslation),groups=new Map();
 for(const part of model.parts){const id=group(part.name),points=groups.get(id)||[];for(let i=0;i<part.vertices.length;i++)points.push(skinPosition(model,part,i,pose).map((v,a)=>a===1?-v:v));groups.set(id,points);}
 const helmetParts=model.parts.filter(p=>p.name.startsWith('stahlhelm')),helmet=helmetParts.flatMap(part=>part.vertices.map((_,i)=>skinPosition(model,part,i,pose).map((v,a)=>a===1?-v:v))),top=Math.max(...helmet.map(p=>p[2])),crown=helmet.filter(p=>p[2]>top-.065),mean=[0,1,2].map(a=>crown.reduce((s,p)=>s+p[a],0)/crown.length);
 const png=PNG.sync.read(fs.readFileSync(root+'/sources/'+reg.action+'-'+reg.heading+'.png')),columns=reg.action==='idle'?2:4,cell=extractCell(png,{columns,rows:2,column:reg.pose%columns,row:Math.floor(reg.pose/columns)}),paintTop=Math.min(...cell.paint.map(p=>Math.floor(p/cell.w))),band=cell.paint.filter(p=>Math.floor(p/cell.w)<paintTop+(reg.heading==='ne'?30:reg.heading==='se'?38:34)),sourceHead=[band.reduce((s,p)=>s+p%cell.w,0)/band.length,band.reduce((s,p)=>s+Math.floor(p/cell.w),0)/band.length];
 // Registration entries keep the common world scale on the atlas, not individually.
 const target=sourceHead.map((v,a)=>(v-reg.sourcePivot[a])*reg.scale*.5),angle=5*Math.PI/8+['ssw','wsw','wnw','nnw','nne','ene','ese','sse'].indexOf(reg.heading)*Math.PI/4,wx=mean[0]*Math.cos(angle)-mean[1]*Math.sin(angle),wy=mean[0]*Math.sin(angle)+mean[1]*Math.cos(angle),screen=[wx,wy*sin-mean[2]*cos];
 return {reg,groups,screen,target,angle};
});
const ppm=median(sets.filter(s=>s.reg.action==='idle').map(s=>s.target[1]/s.screen[1]));
function box(id,points){
 const mean=[0,1,2].map(a=>points.reduce((s,p)=>s+p[a],0)/points.length),cov=Array.from({length:3},(_,a)=>Array.from({length:3},(_,b)=>points.reduce((s,p)=>s+(p[a]-mean[a])*(p[b]-mean[b]),0)/points.length));let axis=[0,0,0];axis[cov.map((row,i)=>row[i]).indexOf(Math.max(...cov.map((row,i)=>row[i])))]=1;
 for(let n=0;n<20;n++){const v=cov.map(row=>row.reduce((s,x,i)=>s+x*axis[i],0)),length=Math.hypot(...v);if(length<1e-12)break;axis=v.map(x=>x/length);}
 const yaw=Math.atan2(axis[1],axis[0]),pitch=Math.atan2(axis[2],Math.hypot(axis[0],axis[1])),cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),toLocal=p=>{const x=p[0]*cy+p[1]*sy,y=-p[0]*sy+p[1]*cy;return[x*cp+p[2]*sp,y,-x*sp+p[2]*cp];},local=points.map(toLocal),lo=[0,1,2].map(a=>Math.min(...local.map(p=>p[a]))),hi=[0,1,2].map(a=>Math.max(...local.map(p=>p[a]))),mid=lo.map((v,a)=>(v+hi[a])/2),x=mid[0]*cp-mid[2]*sp,z=mid[0]*sp+mid[2]*cp;
 return{id,center:[x*cy-mid[1]*sy,x*sy+mid[1]*cy,z],size:hi.map((v,a)=>Math.max(.005,v-lo[a])),yaw,pitch};
}
const volumes=Array.from({length:160},()=>null),evidence=[];
for(const {reg,groups,screen,target,angle}of sets){const dx=target[0]-screen[0]*ppm,dy=(target[1]-screen[1]*ppm)/sin,forward=dx*Math.cos(angle)+dy*Math.sin(angle),right=-dx*Math.sin(angle)+dy*Math.cos(angle);volumes[reg.frame]=[...groups].map(([id,points])=>{const b=box(id,points);return{...b,center:b.center.map((v,a)=>v*ppm+(a===0?forward:a===1?right:0)),size:b.size.map(v=>v*ppm)};});evidence.push({frame:reg.frame,action:reg.action,heading:reg.heading,pose:reg.pose,shapeCount:volumes[reg.frame].length,screenTranslation:[dx,dy*sin]});}
const fit=fitShadowCycles(volumes,manifest.registrations,read('generated/strip.json'));

fs.writeFileSync(root+'/generated/shadows.json',JSON.stringify({volumes,worldPixelsPerMetre:ppm,evidence,fit,sourceModelSha256:crypto.createHash('sha256').update(fs.readFileSync(root+'/references/shadow-model/model.json')).digest('hex'),method:'CPU skin original guide model at exact guide pose; fit oriented boxes to helmet/head, torso, coat panels, arms, hands, legs, boots and rifle. One physical scale from idle reference. Register projected crown to packed sprite. Fit actual projected occluder width and height to final sprite alpha bounds with one constant scale and placement per complete cycle. No oval contact shadow.'},null,2));console.log(JSON.stringify({ppm,frames:evidence.length,shapes:volumes.filter(Boolean)[0].length,fit:fit.map(f=>({heading:f.heading,action:f.action,scale:f.scale}))}));
