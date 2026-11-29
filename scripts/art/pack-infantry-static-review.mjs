import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {composeTeamPaintRgba} from '../../client/src/renderer/rigs/team_paint.js';
import {extractCell,materialMask,standingLandmarks} from './infantry-static-review-pixels.mjs';
const root=new URL('../../client/assets/rigs/infantry-static-55-review-v1/',import.meta.url),guide=JSON.parse(fs.readFileSync(new URL('references/guide-manifest.json',root))),check=process.argv.includes('--check');
const size=200,columns=10,width=2000,height=2000,worldScale=.45,cache=new Map(),read=file=>{if(!cache.has(file))cache.set(file,PNG.sync.read(fs.readFileSync(new URL(file,root))));return cache.get(file);};
const units=guide.units,poses=guide.poses,frameCount=96;
const guideCell=(heading,unit,pose)=>{const entry=guide.headings.find(h=>h.heading===heading),cell=entry.cells.find(c=>c.unit===unit&&c.pose===pose);return {cell,data:extractCell(read(entry.file),{column:cell.column,row:cell.row,columns:3,rows:2})};};
const rifleGuide=guideCell('ne','rifleman','standing'),rifleLandmark=standingLandmarks(rifleGuide.data,'rifleman');
const refPaint=extractCell(read('../rifleman-experimental-v3/paint-atlas.png'),{column:0,row:10,columns:16,rows:16});
const standingWorldPerGuidePixel=(112-refPaint.stats.top)*.45/rifleLandmark.span;
const approved=JSON.parse(fs.readFileSync(new URL('../mg-prone-55-candidate-v2/manifest.json',root))),approvedRaw=extractCell(read('../mg-prone-55-candidate-v2/'+approved.source));
const proneGuide=guideCell('ne','machine_gunner','prone');
const proneWorldPerGuidePixel=approvedRaw.stats.principalExtent*approved.scale*approved.worldScale/proneGuide.data.stats.principalExtent;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),coverage=new PNG({width,height}),registrations=[],bounds=[];let maxCoverageError=0;
for(let group=0;group<6;group++)for(let index=0;index<16;index++){
 const frame=group*16+index,unit=units[group%3],pose=poses[Math.floor(group/3)],heading=guide.headingOrder[index];
 const promptPath=`prompts/${heading}.json`,meta=JSON.parse(fs.readFileSync(new URL(promptPath,root)));
 if(meta.status!=='candidate-awaiting-user-review')throw Error('Unavailable heading '+heading+': '+meta.status);
 const isBaseline=unit==='machine_gunner'&&pose==='prone'&&heading==='ne';
 const source=isBaseline?'../mg-prone-55-candidate-v2/'+approved.source:meta.file;
 const src=isBaseline?approvedRaw:extractCell(read(source),{column:group%3,row:Math.floor(group/3),columns:3,rows:2});
 if(src.paint.length<30)throw Error('Missing team-material mask '+unit+' '+pose+' '+heading);
 const g=guideCell(heading,unit,pose);let sourcePivot,scale,registration;
 if(pose==='standing'){
  const from=standingLandmarks(src,unit),to=standingLandmarks(g.data,unit);
  scale=to.span/from.span*standingWorldPerGuidePixel/worldScale;sourcePivot=[from.pivot.x,from.pivot.y];registration={method:'Head/boot span against posed guide; two-boot contact pivot',source:from,guide:to};
 }else{
  const toGuide=g.data.stats.principalExtent/src.stats.principalExtent;
  scale=toGuide*proneWorldPerGuidePixel/worldScale;
  sourcePivot=[src.stats.cx+(g.cell.anchor[0]-g.data.stats.cx)/toGuide,src.stats.cy+(g.cell.anchor[1]-g.data.stats.cy)/toGuide];
  registration={method:'Uniform principal-extent registration; guide-corresponding abdomen pivot',sourcePrincipalAngle:src.stats.principalAngleDegrees,guidePrincipalAngle:g.data.stats.principalAngleDegrees};
  if(isBaseline){sourcePivot=[...approved.sourceAbdomen];scale=approved.scale*approved.worldScale/worldScale;registration.method='Reused user-reviewed NE raw source, original abdomen and exact world size';}
 }
 const padding=6,b=src.stats;
 const low=[(b.left-sourcePivot[0])*scale,(b.top-sourcePivot[1])*scale],high=[(b.right+1-sourcePivot[0])*scale,(b.bottom+1-sourcePivot[1])*scale];
 if(high[0]-low[0]>size-padding*2||high[1]-low[1]>size-padding*2)throw Error('Static frame exceeds atlas cell: '+[unit,pose,heading]);
 const pivot=[0,1].map(axis=>Math.max(padding-low[axis],Math.min(size-padding-high[axis],pose==='standing'&&axis===1?165:100)));
 const ox=pivot[0]-sourcePivot[0]*scale,oy=pivot[1]-sourcePivot[1]*scale,sums=new Float64Array(size*size*6);let clipped=0;
 for(const p of src.body){
  const i=p*4,r=src.rgba[i]/255,gc=src.rgba[i+1]/255,blue=src.rgba[i+2]/255,a=src.rgba[i+3]/255,m=materialMask(r*255,gc*255,blue*255),pa=a*m,fa=a-pa;
  const layers=[(r-(r-gc)*m)*fa,gc*fa,(blue-(blue-gc)*m)*fa,fa,Math.max(r,gc,blue)*pa,pa],x0=p%src.w*scale+ox,y0=Math.floor(p/src.w)*scale+oy,x1=x0+scale,y1=y0+scale;
  if(x0<0||y0<0||x1>size||y1>size)clipped++;
  for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){
   const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;
  }
 }
 if(clipped)throw Error('Output clipped '+unit+' '+pose+' '+heading+': '+clipped);
 const bx=frame%columns*size,by=Math.floor(frame/columns)*size;let left=size,top=size,right=-1,bottom=-1;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=(y*size+x)*6,j=((by+y)*width+bx+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;
  fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
  const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);coverage.data.set([255,255,255,Math.round((fa+pa)*255)],j);
  if(fa+pa>=8/255){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 }
 bounds.push({x:left,y:top,width:right-left+1,height:bottom-top+1});
 registrations.push({frame,group,unit,pose,heading,index,status:'candidate-awaiting-user-review',source,sourceCell:src.sourceCell,referencePoseReused:isBaseline,prompt:promptPath,sourceCorePixels:src.core.length,sourcePaintPixels:src.paint.length,sourceBorderPixels:src.border,sourcePivot,texturePivot:pivot,scale,worldScale,clipped,registration});
}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
for(const team of [0xffffff,0x0072b2,0xd55e00]){const composed=composeTeamPaintRgba(fixed.data,paint.data,team);for(let i=3;i<composed.length;i+=4)maxCoverageError=Math.max(maxCoverageError,Math.abs(composed[i]-coverage.data[i]));}
if(maxCoverageError>1)throw Error('Coverage reconstruction error '+maxCoverageError);
const spec={enabled:true,unit:'rifleman',image:'/assets/rigs/infantry-static-55-review-v1/review/neutral.png?v=static-55-1',imageVersion:'static-55-1',frameWidth:size,frameHeight:size,frameColumns:columns,frameCount,idleFrame:0,directional:{firstFacing:Math.PI/2,directionCount:16,runStart:0,runFrames:0,firingStart:0,firingFrames:0},poseSequence:true,uprightBillboard:true,fps:1,anchorX:.5,anchorY:.5,worldScale,groundContactShadow:false,poseGeometry:{frameBounds:bounds,topByDirection:bounds.map(b=>b.y),muzzleByDirection:bounds.map(()=>({x:0,y:0}))},previewReview:{texturePivots:registrations.map(r=>r.texturePivot)},teamPaint:{baseImage:'/assets/rigs/infantry-static-55-review-v1/review/fixed.png?v=static-55-1',paintImage:'/assets/rigs/infantry-static-55-review-v1/review/paint.png?v=static-55-1'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const manifest={schemaVersion:1,status:'candidates-for-user-review',liveRenderingSelected:false,units,poses,headingOrder:guide.headingOrder,camera:guide.camera,frameCount,layout:{frameWidth:size,frameHeight:size,columns,width,height},worldScale,scaleCalibration:{standingWorldPerGuidePixel,proneWorldPerGuidePixel,standingReference:'Existing experimental NE Rifleman body height',proneReference:'User-reviewed NE prone MG at its requested 70% size'},sourceSheets:guide.headingOrder.map(h=>({heading:h,file:`sources/${h}.png`,sha256:crypto.createHash('sha256').update(fs.readFileSync(new URL(`sources/${h}.png`,root))).digest('hex')})),frames:registrations,maxCoverageError,notes:'Static art study only. Rifleman/Panzerfaust prone poses do not implement gameplay. Technical checks do not approve appearance.'};
const outputs=new Map(Object.entries({fixed,paint,neutral,coverage}).map(([name,png])=>[`review/${name}.png`,PNG.sync.write(png)]));
outputs.set('review/strip.json',Buffer.from(JSON.stringify(spec,null,2)+'\n'));outputs.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
for(const [name,bytes]of outputs){const file=new URL(name,root);if(check){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale review file: '+name);}else fs.writeFileSync(file,bytes);}
console.log(JSON.stringify({frames:frameCount,sourceSheets:16,technicalClipping:0,sourceBorderWarnings:registrations.filter(r=>r.sourceBorderPixels).length,maxCoverageError,deterministic:check}));
