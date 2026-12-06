import fs from 'node:fs';import path from 'node:path';import {PNG} from 'pngjs';
import {extractCell,materialMask,standingLandmarks} from '../../../../../scripts/art/infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../../../src/renderer/rigs/team_paint.js';
const root=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..'),out=root+'/generated';fs.mkdirSync(out,{recursive:true});
const raw=PNG.sync.read(fs.readFileSync(root+'/sources/lowered-idle-four.png')),size=128,width=512,height=256,factor=.18;
const fixed=new PNG({width,height}),paint=new PNG({width,height}),origins=[],bounds=[],registration=[];
// Running anchors use the source pelvis/sash landmark and the posed model's pelvis height,
// rather than treating whichever raised boot is lowest as the entity's ground position.
const previous=path.resolve(root,'../sword-disciple-eight-candidate-v1');const oldStrip=JSON.parse(fs.readFileSync(previous+'/generated/strip.json'));const oldReg=JSON.parse(fs.readFileSync(previous+'/generated/registration.json'));for(const [name,png]of Object.entries({fixed,paint})){const prior=PNG.sync.read(fs.readFileSync(previous+'/generated/'+name+'.png'));PNG.bitblt(prior,png,0,128,512,128,0,128);}
const headings=['ne','se','sw','nw'];
for(let frame=0;frame<4;frame++){
 const col=frame,row=0,cell=extractCell(raw,{column:frame%2,row:Math.floor(frame/2),columns:2,rows:2});const feet=standingLandmarks(cell,'rifleman'),pivot=[feet.pivot.x,feet.pivot.y],method='Mean planted sole contacts, relaxed idle';
 // A single family scale; padding may move the atlas origin without changing its world anchor.
 const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];for(const p of cell.body){const x=p%cell.w,y=Math.floor(p/cell.w);lo[0]=Math.min(lo[0],(x-pivot[0])*factor);lo[1]=Math.min(lo[1],(y-pivot[1])*factor);hi[0]=Math.max(hi[0],(x+1-pivot[0])*factor);hi[1]=Math.max(hi[1],(y+1-pivot[1])*factor);}
 const origin=lo.map((v,a)=>Math.max(3-v,Math.min(size-3-hi[a],a===0?64:106)));origins.push(origin);
 const sums=new Float64Array(size*size*6);let clipped=0;
 for(const p of cell.body){const i=p*4,r=cell.rgba[i]/255,g=cell.rgba[i+1]/255,b=cell.rgba[i+2]/255,a=cell.rgba[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa,layers=[(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],x0=(p%cell.w-pivot[0])*factor+origin[0],y0=(Math.floor(p/cell.w)-pivot[1])*factor+origin[1],x1=x0+factor,y1=y0+factor;
  if(x0<0||y0<0||x1>size||y1>size)clipped++;
  for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;}
 }
 if(clipped)throw Error('Clipped frame '+frame);let left=128,top=128,right=0,bottom=0;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*6,j=((row*size+y)*width+col*size+x)*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);if(fa+pa>=8/255){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}}
 bounds.push({x:left,y:top,width:right-left+1,height:bottom-top+1});registration.push({frame,heading:headings[frame],state:'standing',pivot,method,factor,origin,clipped});
}
for(let i=4;i<8;i++){origins.push(oldStrip.frameOrigins[i]);bounds.push(oldStrip.poseGeometry.frameBounds[i]);registration.push(oldReg.registration[i]);}
for(const [name,png]of Object.entries({fixed,paint})){const prior=PNG.sync.read(fs.readFileSync(previous+'/generated/'+name+'.png'));if(!png.data.subarray(128*512*4).equals(prior.data.subarray(128*512*4)))throw Error('Running pixels changed: '+name);}
const neutral=new PNG({width,height});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));for(const[name,png]of Object.entries({fixed,paint,neutral}))fs.writeFileSync(out+'/'+name+'.png',PNG.sync.write(png));
const url='/assets/rigs/sword-disciple-lowered-idle-candidate-v2/generated/';const strip={enabled:true,unit:'warrior',image:url+'neutral.png',imageVersion:'sword-disciple-lowered-idle-review-2',frameWidth:size,frameHeight:size,frameColumns:4,frameCount:8,worldScale:.5,anchorX:.5,anchorY:.828125,uprightBillboard:true,groundContactShadow:true,suppressNativeShadow:true,fps:1,directional:{directionCount:4,firstFacing:-Math.PI/4,runFrames:1,runStart:4},frameDirections:[0,1,2,3,0,1,2,3],frameOrigins:origins,poseGeometry:{frameBounds:bounds},teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'},targetColorAdjustment:{brightness:90,saturation:90,hue:100}};
fs.writeFileSync(out+'/strip.json',JSON.stringify(strip,null,2));fs.writeFileSync(out+'/registration.json',JSON.stringify({status:'local-review-only',processing:'Existing material mask; fixed/paint split at source resolution; shared 0.18 idle scale (new source resolution); prior running pixels and metadata copied unchanged; premultiplied area reduction; runtime nearest sampling; original generated sheet preserved',registration},null,2));fs.writeFileSync(out+'/strip.js','export const STRIP = '+JSON.stringify(strip)+';\n');fs.writeFileSync(path.resolve(root,'../../../src/renderer/rigs/sword_disciple_lowered_candidate_metadata.js'),'export const STRIP = '+JSON.stringify(strip)+';\n');console.log('Packed four new idle frames; four running frames exactly unchanged; no clipping');
