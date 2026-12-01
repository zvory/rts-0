import {INFANTRY_WORLD_UNITS_PER_TEXEL,infantryAtlasScale,rasterizeInfantryFrame,validateInfantryAtlas} from './infantry-packing.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {extractCell,materialMask,standingLandmarks,pointStats} from './infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
const root=new URL('../../client/assets/rigs/panzerfaust-cardinal-animations-v1/',import.meta.url),check=process.argv.includes('--check');
const read=file=>PNG.sync.read(fs.readFileSync(new URL(file,root))),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const reference=JSON.parse(fs.readFileSync(new URL('references/approved-registration.json',root))),seed=read('references/approved-cardinal-seed.png'),worldScale=INFANTRY_WORLD_UNITS_PER_TEXEL,size=160,columns=12,width=size*columns,height=size*8;
const sources={seed,run:read('sources/run.png'),rifle:read('sources/rifle.png'),launcher:read('sources/launcher.png'),'spent-run':read('sources/spent-run.png'),'spent-rifle':read('sources/spent-rifle.png')};
const guide=read('references/approved-seed-guide.png'),guides={run:read('references/run-guide.png'),rifle:read('references/rifle-guide.png'),launcher:read('references/launcher-guide.png')};
const median=a=>{const b=a.toSorted((a,b)=>a-b),m=Math.floor(b.length/2);return b.length%2?b[m]:(b[m-1]+b[m])/2;};
const cache=new Map(),cell=(key,row,col)=>{const k=key+'/'+row+'/'+col;if(!cache.has(k))cache.set(k,extractCell(sources[key],{column:col,row,columns:4,rows:4}));return cache.get(k);};
const guideSpans=[0,1,2,3].map(row=>{const g=extractCell(guide,{column:0,row,columns:4,rows:4});const f=standingLandmarks(g,'panzerfaust');return g.stats.bottom-f.headTop;});
const sourceWorldUnitsPerPixel=reference.sharedScale*reference.worldScale;
const guideToWorld=median(reference.seedSpans)*sourceWorldUnitsPerPixel/median(guideSpans);
validateInfantryAtlas({width,height,worldScale});
const fixed=new PNG({width,height}),paint=new PNG({width,height}),coverage=new PNG({width,height}),origins=[],frameBounds=[],muzzles=[],registrations=[];
const headingOrder=['south','west','north','east'],rows=[2,3,0,1];
const loaded=[['seed',0,'idle'],['run',0,'run-right-contact'],['run',1,'run-right-pass'],['run',2,'run-left-contact'],['run',3,'run-left-pass'],['rifle',0,'rifle-raise'],['rifle',1,'rifle-aim'],['rifle',2,'rifle-recoil'],['rifle',3,'rifle-bolt'],['launcher',0,'launcher-reach'],['seed',2,'launcher-unsling'],['launcher',1,'launcher-shoulder'],['seed',3,'launcher-aim'],['launcher',2,'launcher-release'],['launcher',3,'launcher-recover']];
const spent=[['spent-rifle',0,'idle-low-ready'],['spent-run',0,'run-right-contact'],['spent-run',1,'run-right-pass'],['spent-run',2,'run-left-contact'],['spent-run',3,'run-left-pass'],['spent-rifle',0,'rifle-raise'],['spent-rifle',1,'rifle-aim'],['spent-rifle',2,'rifle-recoil'],['spent-rifle',3,'rifle-bolt']];
for(const [loadout,entries,base]of [['loaded',loaded,0],['spent',spent,60]])for(let d=0;d<4;d++)for(let pose=0;pose<entries.length;pose++){
 const [key,col,role]=entries[pose],row=rows[d],heading=headingOrder[d],frame=base+d*entries.length+pose,s=cell(key,row,col),factor=infantryAtlasScale(sourceWorldUnitsPerPixel*seed.height/sources[key].height);
 if(s.paint.length<20||s.border)throw Error('Missing paint or clipped source '+key+'/'+row+'/'+col);
 const prone=false,unit='panzerfaust';
 const legacy=standingLandmarks(s,'panzerfaust');let pivot=[legacy.pivot.x,s.stats.bottom];
 if(key.endsWith('run')){const g=extractCell(guides.run,{column:col,row,columns:4,rows:4}),sp=pointStats(s.paint,s.w),gp=pointStats(g.paint,g.w);pivot=[sp.cx-(gp.cx-g.w/2)*guideToWorld/worldScale/factor,sp.cy-(gp.cy-g.h*470/1024)*guideToWorld/worldScale/factor];}
   const b=s.stats,lo=[(b.left-pivot[0])*factor,(b.top-pivot[1])*factor],hi=[(b.right+1-pivot[0])*factor,(b.bottom+1-pivot[1])*factor],margin=3;
   if(hi.some((v,a)=>v-lo[a]>size-margin*2))throw Error(`Frame too large ${unit}/${heading}/${role}: ${hi.map((v,a)=>v-lo[a])}`);
   const texturePivot=[0,1].map(a=>Math.max(margin-lo[a],Math.min(size-margin-hi[a],a===0?size/2:size*.875)));
   const packed=rasterizeInfantryFrame({cell:s,sourceWorldUnitsPerPixel:sourceWorldUnitsPerPixel*seed.height/sources[key].height,sourcePivot:pivot,texturePivot,target:{fixed,paint,coverage},frame,columns,frameWidth:size});
   const {x:left,y:top,width:boundWidth,height:boundHeight}=packed.bounds,clipped=packed.clipped;
   const angle=Math.PI/2+d*Math.PI/2,forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)],launcherPose=role.startsWith('launcher-');
   const material=s.core.filter(p=>{const[r,g,b]=s.rgba.subarray(p*4,p*4+3);return launcherPose?r>45&&r<220&&g>40&&r>=g*.9&&r<=g*1.4&&g>=b*1.3:r<125&&g<125&&b<125&&Math.abs(r-g)<23&&Math.abs(b-g)<23;});
   if(!material.length)throw Error('Missing muzzle material '+key+'/'+heading+'/'+role);
   const p=material.toSorted((a,b)=>(b%s.w-a%s.w)*forward[0]+(Math.floor(b/s.w)-Math.floor(a/s.w))*forward[1])[0];
   muzzles[frame]={x:(p%s.w-pivot[0])*factor*worldScale,y:(Math.floor(p/s.w)-pivot[1])*factor*worldScale};origins[frame]=texturePivot;frameBounds[frame]={x:left,y:top,width:boundWidth,height:boundHeight};
   const file=key==='seed'?'references/approved-cardinal-seed.png':'sources/'+key+'.png';
   registrations.push({frame,heading,loadout,pose,role,file,sourceSha256:hash(fs.readFileSync(new URL(file,root))),sourceCell:s.sourceCell,sourcePivot:pivot,texturePivot,scale:factor,worldScale,sourceBorderPixels:s.border,clipped,scaleMethod:'Approved physical source size retained; shared infantry texel density; actual atlas scale recomputed; whole-canvas height resolution compensation only. No per-frame or per-direction size fitting.',anchorMethod:key.endsWith('run')?'Paint centroid translation against same-scale posed model, preserving gait ground origin':'Visible boot sole baseline; brown component detector supplies horizontal translation only'});
}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));let error=0;for(const team of[0xffffff,0x0072b2,0xd55e00]){const c=composeTeamPaintRgba(fixed.data,paint.data,team);for(let i=3;i<c.length;i+=4)error=Math.max(error,Math.abs(c[i]-coverage.data[i]));}if(error>1)throw Error('Alpha coverage reconstruction '+error);
const base='/assets/rigs/panzerfaust-cardinal-animations-v1/generated/',version='cardinal-animation-density-05-2',strip={enabled:true,unit:'panzerfaust',image:base+'neutral.png?v='+version,imageVersion:version,frameWidth:size,frameHeight:size,frameColumns:columns,frameCount:96,idleFrame:0,worldScale,anchorX:.5,anchorY:.5,directional:{firstFacing:Math.PI/2,directionCount:4},panzerfaustCardinalAnimation:true,uprightBillboard:true,poseSequence:true,fps:5.5,trenchOccupant:true,groundContactShadow:false,frameOrigins:origins,poseGeometry:{frameBounds,muzzleByFrame:muzzles,topByDirection:[0,1,2,3].map(d=>frameBounds[d*15].y)},teamPaint:{baseImage:base+'fixed.png?v='+version,paintImage:base+'paint.png?v='+version},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const manifest={status:'animation-candidates-awaiting-user-review',headingOrder,frameCount:96,approvedReferenceSampling:{atlasScale:reference.sharedScale,worldUnitsPerTexel:reference.worldScale},sourceWorldUnitsPerPixel,guideToWorld,worldScale,maxAlphaError:error,loadedLayout:{base:0,stride:15},spentLayout:{base:60,stride:9},notes:'Four-phase gait plus ready/aim/recoil/bolt and launcher handling/release/recovery. Each activity generated four directions together. New artwork is not covered by seed approval.',registrations};
const outputs=new Map(Object.entries({fixed,paint,neutral}).map(([name,p])=>['generated/'+name+'.png',PNG.sync.write(p)]));outputs.set('generated/strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n'));outputs.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));outputs.set('../../../../client/src/renderer/rigs/panzerfaust_cardinal_animation_metadata.js',Buffer.from('export const STRIP = '+JSON.stringify(strip)+';\n'));
for(const[name,bytes]of outputs){const p=new URL(name,root);if(check){if(!fs.readFileSync(p).equals(bytes))throw Error('Stale '+name);}else fs.writeFileSync(p,bytes);}
console.log(JSON.stringify({frames:96,uniqueSourceCells:new Set(registrations.map(r=>r.file+'/'+r.sourceCell.left+'/'+r.sourceCell.top)).size,maxAlphaError:error,worldUnitsPerTexel:worldScale,sourceWorldUnitsPerPixel,deterministic:check}));
