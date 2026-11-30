import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {extractCell,materialMask,standingLandmarks} from './infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {STRIP as rifle} from '../../client/src/renderer/rigs/rifleman_sixteen_metadata.js';
import {ANIMATION_ROLES} from './infantry-animation-poses.mjs';
const root=new URL('../../client/assets/rigs/panzerfaust-cardinal-keyposes-v1/',import.meta.url),check=process.argv.includes('--check');
const read=file=>PNG.sync.read(fs.readFileSync(new URL(file,root))),size=128,worldScale=.6,width=2048,height=2048,hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const sheet=read('sources/cardinal-keyposes.png'),cardinalRows=[2,3,0,1],slotColumn=[0,0,1,1,1,1,1,1,2,2,2,3,3,3,2,0];
const cellCache=new Map();
const sample=(d,pose)=>{const row=cardinalRows[Math.round(d/4)%4],column=slotColumn[pose],key=row*4+column;if(!cellCache.has(key))cellCache.set(key,extractCell(sheet,{column,row,columns:4,rows:4}));return cellCache.get(key);};
const median=a=>a.toSorted((a,b)=>a-b).slice(1,3).reduce((a,b)=>a+b,0)/2;
const referenceSpans=[0,4,8,12].map(d=>{const f=d*4;return (rifle.poseGeometry.frameBounds[f].height-1)*rifle.worldScale});
// Brown cuffs can outrank soles in the legacy component detector. These upright
// key poses have boots as the lowest body pixels; use their visible sole baseline.
function bodyLandmarks(cell){const legacy=standingLandmarks(cell,'panzerfaust');return {...legacy,pivot:{x:legacy.pivot.x,y:cell.stats.bottom},span:cell.stats.bottom-legacy.headTop};}
const seedSpans=[0,4,8,12].map(d=>bodyLandmarks(sample(d,0)).span),sharedScale=median(referenceSpans)/median(seedSpans)/worldScale;
const all=[];
for(const[unit,roles]of Object.entries(ANIMATION_ROLES)){
 if(unit!=='panzerfaust')continue;
 const fixed=new PNG({width,height}),paint=new PNG({width,height}),coverage=new PNG({width,height}),registrations=[],frameBounds=[],muzzles=[],origins=[];let missing=0;
 for(let d=0;d<16;d++){
  const heading=['south','ssw','sw','wsw','west','wnw','nw','nnw','north','nne','ne','ene','east','ese','se','sse'][d],file='sources/cardinal-keyposes.png';
  const idle=sample(d,0),idleFeet=bodyLandmarks(idle),scale=sharedScale;
  for(let pose=0;pose<16;pose++){
   const frame=d*16+pose,s=sample(d,pose),role=roles[pose],prone=unit==='machine_gunner'&&pose>=9&&pose<=11;
   if(s.paint.length<20)throw Error('No team material '+unit+' '+heading+' '+role);
   const factor=scale;let pivot;
   if(role.startsWith('run-'))pivot=[s.stats.cx-(idle.stats.cx-idleFeet.pivot.x),idleFeet.pivot.y];
   else{const feet=bodyLandmarks(s).pivot;pivot=[feet.x,feet.y];}
   const b=s.stats,lo=[(b.left-pivot[0])*factor,(b.top-pivot[1])*factor],hi=[(b.right+1-pivot[0])*factor,(b.bottom+1-pivot[1])*factor],margin=3;
   if(hi.some((v,a)=>v-lo[a]>size-margin*2))throw Error(`Frame too large ${unit}/${heading}/${role}: ${hi.map((v,a)=>v-lo[a])}`);
   const texturePivot=[0,1].map(a=>Math.max(margin-lo[a],Math.min(size-margin-hi[a],prone||a===0?64:112))),ox=texturePivot[0]-pivot[0]*factor,oy=texturePivot[1]-pivot[1]*factor,sums=new Float64Array(size*size*6);let clipped=0;
   for(const p of s.body){const i=p*4,r=s.rgba[i]/255,gc=s.rgba[i+1]/255,blue=s.rgba[i+2]/255,a=s.rgba[i+3]/255,m=materialMask(r*255,gc*255,blue*255),pa=a*m,fa=a-pa,layers=[(r-(r-gc)*m)*fa,gc*fa,(blue-(blue-gc)*m)*fa,fa,Math.max(r,gc,blue)*pa,pa],x0=p%s.w*factor+ox,y0=Math.floor(p/s.w)*factor+oy,x1=x0+factor,y1=y0+factor;
    if(x0<0||y0<0||x1>size||y1>size)clipped++;
    for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;}
   }
   if(clipped)throw Error('Packed clipping '+unit+'/'+heading+'/'+role+': '+clipped);
   const bx=frame%16*size,by=Math.floor(frame/16)*size;let left=size,top=size,right=-1,bottom=-1;
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,j=((by+y)*width+bx+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);coverage.data.set([255,255,255,Math.round((fa+pa)*255)],j);if(fa+pa>=8/255){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
   const angle=Math.PI/2+d*Math.PI/8,forward=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)],launcherPose=unit==='panzerfaust'&&pose>=8&&pose<=14;
   // The launcher is olive/brass, unlike the slung rifle's dark steel.
   const materialPoints=s.core.filter(p=>{const[r,g,b]=s.rgba.subarray(p*4,p*4+3);return launcherPose?r>45&&r<210&&g>40&&r>=g*.9&&r<=g*1.35&&g>=b*1.4:r<120&&g<120&&b<120&&Math.abs(r-g)<20&&Math.abs(b-g)<20;});
   if(!materialPoints.length)throw Error('Missing muzzle material '+unit+'/'+heading+'/'+role);
   const muzzlePoint=materialPoints.sort((a,b)=>((b%s.w)-(a%s.w))*forward[0]+(Math.floor(b/s.w)-Math.floor(a/s.w))*forward[1])[0],muzzle={x:muzzlePoint%s.w,y:Math.floor(muzzlePoint/s.w)};muzzles[frame]={x:(muzzle.x-pivot[0])*factor*worldScale,y:(muzzle.y-pivot[1])*factor*worldScale};origins[frame]=texturePivot;frameBounds[frame]={x:left,y:top,width:right-left+1,height:bottom-top+1};
   registrations.push({frame,heading,pose,role,file,sourceSha256:hash(fs.readFileSync(new URL(file,root))),sourceCell:s.sourceCell,sourcePivot:pivot,texturePivot,scale:factor,worldScale,sourceBorderPixels:s.border,clipped,prone:false,muzzleMaterial:launcherPose?"launcher-olive":"weapon-steel",muzzleSourcePixel:muzzle});
  }
 }
 if(missing){console.log(JSON.stringify({unit,packed:registrations.length,missing}));continue;}
 const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));let error=0;for(const team of[0xffffff,0x0072b2,0xd55e00]){const c=composeTeamPaintRgba(fixed.data,paint.data,team);for(let i=3;i<c.length;i+=4)error=Math.max(error,Math.abs(c[i]-coverage.data[i]));}if(error>1)throw Error('Alpha coverage reconstruction '+error);
 const base=`/assets/rigs/panzerfaust-cardinal-keyposes-v1/generated/${unit}`,spec={enabled:true,unit:unit==='panzerfaust'?'rifleman':unit,image:base+'-neutral.png?v=cardinal-keyposes-candidate-1',imageVersion:unit+'-cardinal-keyposes-candidate-1',frameWidth:size,frameHeight:size,frameColumns:16,frameCount:256,idleFrame:0,directional:{firstFacing:Math.PI/2,directionCount:16},infantryAnimation:unit,posesPerDirection:16,uprightBillboard:true,poseSequence:true,anchorX:.5,anchorY:.5,worldScale,groundContactShadow:false,fps:11,trenchOccupant:true,frameOrigins:origins,poseGeometry:{frameBounds,topByDirection:Array.from({length:16},(_,d)=>Math.min(...frameBounds.slice(d*16,d*16+16).map(b=>b.y))),muzzleByFrame:muzzles},teamPaint:{baseImage:base+'-fixed.png?v=cardinal-keyposes-candidate-1',paintImage:base+'-paint.png?v=cardinal-keyposes-candidate-1'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
 const outputs=new Map([['fixed',fixed],['paint',paint],['neutral',neutral]].map(([name,png])=>[`generated/${unit}-${name}.png`,PNG.sync.write(png)]));
 outputs.set(`generated/${unit}-strip.json`,Buffer.from(JSON.stringify(spec,null,2)+'\n'));outputs.set(`generated/${unit}-registration.json`,Buffer.from(JSON.stringify({status:'candidate-keypose-preview-not-approved',uniqueDrawings:16,temporaryHolds:'One run key pose held during movement; missing equip and launch intermediates reuse nearest key; intermediate headings snap to cardinal art',referenceSpans,seedSpans,sharedScale,unit,roles:ANIMATION_ROLES[unit],frameCount:256,worldScale,maxAlphaError:error,registrations},null,2)+'\n'));
 for(const[name,bytes]of outputs){const p=new URL(name,root);if(check){if(!fs.readFileSync(p).equals(bytes))throw Error('Stale output '+name);}else fs.writeFileSync(p,bytes);}const moduleFile=new URL(`../../../../client/src/renderer/rigs/panzerfaust_cardinal_candidate_metadata.js`,root);const moduleBytes=Buffer.from('export const STRIP = '+JSON.stringify(spec)+';\n');if(check){if(!fs.readFileSync(moduleFile).equals(moduleBytes))throw Error('Stale runtime metadata '+unit);}else fs.writeFileSync(moduleFile,moduleBytes);all.push({unit,frameCount:256,error});console.log(JSON.stringify(all.at(-1)));
}
