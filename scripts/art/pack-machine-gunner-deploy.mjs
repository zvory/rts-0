import fs from 'node:fs';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { extractCell, materialMask, pointStats } from './infantry-static-review-pixels.mjs';
import { composeTeamPaintRgba } from '../../client/src/renderer/rigs/team_paint.js';
const root='client/assets/rigs/machine-gunner-c-ne-sw-v1',read=f=>JSON.parse(fs.readFileSync(root+'/'+f));
const calibration=fs.existsSync(root+'/references/body-landmarks.json')?read('references/body-landmarks.json'):null;
const manifest=read('manifest.json'),strip=read('generated/strip.json'),size=256,width=2048,height=1536;
const fixed=new PNG({width,height}),paint=new PNG({width,height});
for(const [name,png]of Object.entries({fixed,paint})){
 const old=PNG.sync.read(fs.readFileSync(root+'/generated/'+name+'.png'));old.data.copy(png.data,0,0,width*1280*4);
}
manifest.registrations=manifest.registrations.filter(r=>r.action!=='deploy');
for(const a of [strip.frameOrigins,strip.poseGeometry.frameBounds,strip.poseGeometry.muzzleByFrame])a.length=40;
const cells=file=>{const png=PNG.sync.read(fs.readFileSync(file));return Array.from({length:4},(_,i)=>extractCell(png,{columns:2,rows:2,column:i%2,row:Math.floor(i/2)}));};
const stats=s=>pointStats(s.paint,s.w),median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)];
for(const [d,h]of ['ne','sw'].entries()){
 const sourceFile=root+'/sources/deploy-'+h+'.png',source=cells(sourceFile),guide=cells(root+'/references/deploy-'+h+'-guide.png');
 const baselineFactor=manifest.guideToAtlas*median(guide.map((g,i)=>stats(g).height/stats(source[i]).height));
 const fitted=calibration?.records.filter(r=>r.heading===h&&r.action==='deploy');
 for(let n=0;n<4;n++){
  const factor=fitted?.length?fitted[n].scale:baselineFactor,s=source[n],g=stats(guide[n]),p=stats(s),frame=40+d*4+n;
  if(s.border)throw Error('Source touches cell border '+h+'/'+n);
  const baselinePivot=[p.cx-(g.cx-256)*manifest.guideToAtlas/baselineFactor,p.cy-(g.cy-347.65)*manifest.guideToAtlas/baselineFactor];const pivot=fitted?.length?fitted[n].sourcePivot:baselinePivot;if(fitted?.length&&fitted[n].sourceSha256!==crypto.createHash('sha256').update(fs.readFileSync(sourceFile)).digest('hex'))throw Error('Stale deployment landmarks');
  const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];
  for(const p of s.body){const xy=[p%s.w,Math.floor(p/s.w)];for(let a=0;a<2;a++){lo[a]=Math.min(lo[a],(xy[a]-pivot[a])*factor);hi[a]=Math.max(hi[a],(xy[a]+1-pivot[a])*factor);}}
  if(hi.some((v,a)=>v-lo[a]>size-4))throw Error('Sprite exceeds cell');
  const origin=lo.map((v,a)=>Math.max(2-v,Math.min(size-2-hi[a],a===0?128:192)));
  const ox=origin[0]-pivot[0]*factor,oy=origin[1]-pivot[1]*factor,sums=new Float64Array(size*size*6);let clipped=0;
  for(const p of s.body){
   const i=p*4,r=s.rgba[i]/255,g=s.rgba[i+1]/255,b=s.rgba[i+2]/255,a=s.rgba[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa;
   const layers=[(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],x0=p%s.w*factor+ox,y0=Math.floor(p/s.w)*factor+oy,x1=x0+factor,y1=y0+factor;
   if(x0<0||y0<0||x1>size||y1>size)clipped++;
   for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){
    const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;
    for(let k=0;k<6;k++)sums[j+k]+=layers[k]*area;
   }
  }
  if(clipped)throw Error('Clipped '+h+'/'+n);
  let left=size,top=size,right=0,bottom=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const i=(y*size+x)*6,j=((Math.floor(frame/8)*size+y)*width+frame%8*size+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;
   fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
   const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);
   if(fa+pa>=8/255){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  }
  strip.frameOrigins[frame]=origin;strip.poseGeometry.frameBounds[frame]={x:left,y:top,width:right-left+1,height:bottom-top+1};strip.poseGeometry.muzzleByFrame[frame]={x:0,y:0};
  manifest.registrations.push({heading:h,action:'deploy',pose:n,frame,sourcePivot:pivot,texturePivot:origin,scale:factor,source:sourceFile,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(sourceFile)).digest('hex'),clipped:0,...(calibration?{landmarkBaseline:{scale:baselineFactor,sourcePivot:baselinePivot}}:{})});
 }
}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
for(const[name,p]of Object.entries({fixed,paint,neutral}))fs.writeFileSync(root+'/generated/'+name+'.png',PNG.sync.write(p));
strip.frameCount=48;strip.imageVersion=calibration?'mg-human-ne-sw-body-points-4':'mg-human-ne-sw-deploy-2';strip.directional.setupStart=40;strip.directional.setupFrames=4;
if(fs.existsSync(root+'/generated/shadows.json'))strip.shadowVolumesByFrame=read('generated/shadows.json').volumes;
manifest.deployment={framesPerHeading:4,sequence:'Standing endpoint, one knee, both knees, chest/elbows lowering, settling on bipod, prone endpoint. Reverse for recovery.',registration:'Actual source anatomical outline correspondences, per-frame uniform scale plus translation to the same projected actor and camera; endpoint body-span continuity checked; no rotation or limb stretching.',status:'candidate, user appearance review pending'};
fs.writeFileSync(root+'/manifest.json',JSON.stringify(manifest,null,2));fs.writeFileSync(root+'/generated/strip.json',JSON.stringify(strip,null,2));fs.writeFileSync('client/src/renderer/rigs/machine_gunner_human_metadata.js','export const STRIP = '+JSON.stringify(strip)+';\n');console.log({frames:48,newFrames:8,clipped:0});
