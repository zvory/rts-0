import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import {extractCell, materialMask} from '../../../../../scripts/art/infantry-static-review-pixels.mjs';
import {composeTeamPaintRgba} from '../../../../src/renderer/rigs/team_paint.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const check=process.argv.includes('--check'), size=160, factor=.18;
const source=PNG.sync.read(fs.readFileSync(root+'/sources/cardinal-full-draw.png'));
// Manually annotated BODY landmarks, not bow/arrow or whole-image extrema.
const landmarks=[
 {heading:'n',crown:[367,196],pelvis:[358,322],sole:[431,520],pivot:[365,520]},
 {heading:'e',crown:[332,148],pelvis:[306,305],sole:[230,521],pivot:[308,521]},
 {heading:'s',crown:[344,120],pelvis:[337,270],sole:[437,513],pivot:[350,513]},
 {heading:'w',crown:[372,153],pelvis:[380,293],sole:[242,511],pivot:[339,511]},
];
const fixed=new PNG({width:size*4,height:size}),paint=new PNG({width:size*4,height:size});
const origins=[],bounds=[],frames=[];let maxAlphaError=0;
for(let frame=0;frame<4;frame++){
 const cell=extractCell(source,{column:frame%2,row:Math.floor(frame/2),columns:2,rows:2});
 if(cell.border)throw Error('Source cell touches border '+frame);
 const {pivot}=landmarks[frame],origin=[80,140];origins.push(origin);
 const sums=new Float64Array(size*size*6),coverage=new Float64Array(size*size);
 for(const p of cell.body){
  const i=p*4,[r,g,b,a8]=cell.rgba.subarray(i,i+4),a=a8/255,m=materialMask(r,g,b),pa=a*m,fa=a-pa;
  const layers=[(r-(r-g)*m)/255*fa,g/255*fa,(b-(b-g)*m)/255*fa,fa,Math.max(r,g,b)/255*pa,pa];
  const x0=(p%cell.w-pivot[0])*factor+origin[0],y0=(Math.floor(p/cell.w)-pivot[1])*factor+origin[1],x1=x0+factor,y1=y0+factor;
  if(x0<2||y0<2||x1>size-2||y1>size-2)throw Error('Clipped packed pixel '+frame);
  for(let y=Math.floor(y0);y<Math.ceil(y1);y++)for(let x=Math.floor(x0);x<Math.ceil(x1);x++){
   const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;
   for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;coverage[y*size+x]+=a*area;
  }
 }
 let left=size,top=size,right=0,bottom=0,paintPixels=0,bodyPixels=0;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=(y*size+x)*6,j=(y*size*4+frame*size+x)*4,fa=sums[i+3],pa=sums[i+5];
  if(fa+pa<=0)continue;
  fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
  const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);
  const composed=paint.data[j+3]/255+fixed.data[j+3]/255*(1-paint.data[j+3]/255);
  maxAlphaError=Math.max(maxAlphaError,Math.abs(composed-coverage[y*size+x]));
  if(composed>=8/255){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);bodyPixels++;}
  if(pa>=8/255)paintPixels++;
 }
 if(!paintPixels||!bodyPixels)throw Error('Empty material/body '+frame);
 bounds.push({x:left,y:top,width:right-left+1,height:bottom-top+1});frames.push({...landmarks[frame],bodyPixels,paintPixels,sourceCell:cell.sourceCell,removedComponents:cell.componentCount});
}
if(maxAlphaError>2/255)throw Error('Recomposed alpha mismatch '+maxAlphaError);
const neutral=new PNG({width:size*4,height:size});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
const url='/assets/rigs/bow-disciple-full-draw-v1/generated/';
const strip={enabled:true,unit:'bow_novice',image:url+'neutral.png',imageVersion:'bow-full-draw-cardinal-1',frameWidth:size,frameHeight:size,frameColumns:4,frameCount:4,worldScale:.5,anchorX:.5,anchorY:.875,uprightBillboard:true,bowDiscipleGroundAlignment:true,suppressNativeShadow:true,fps:1,directional:{directionCount:4,firstFacing:-Math.PI/2,runFrames:0},frameDirections:[0,1,2,3],frameOrigins:origins,poseGeometry:{frameBounds:bounds},teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'},targetColorAdjustment:{brightness:100,saturation:100,hue:100}};
const outputs=new Map(Object.entries({fixed,paint,neutral}).map(([name,png])=>['generated/'+name+'.png',PNG.sync.write(png)]));
outputs.set('generated/strip.json',Buffer.from(JSON.stringify(strip,null,2)+'\n'));
outputs.set('generated/registration.json',Buffer.from(JSON.stringify({status:'Lab-only packing and size review; not new appearance approval',scale:factor,worldScale:.5,annotationUncertaintyPixels:8,physicalScale:'one shared provisional scale, no per-heading fitting; crown/pelvis/sole annotations inspect body, not equipment; exact model-corrected size calibration remains future work',processing:'Existing connected-component cleanup and source-resolution magenta mask, premultiplied area reduction; no separate painted backgrounds or per-view team colors',shadow:'No model-derived drawn-bow shadow is authored; native shadow suppressed in this Lab-only hold review',maxAlphaError,frames},null,2)+'\n'));
outputs.set('../../../src/renderer/rigs/bow_disciple_full_draw_metadata.js',Buffer.from('export const STRIP = '+JSON.stringify(strip)+';\n'));
for(const [relative,bytes]of outputs){const file=path.resolve(root,relative);if(check){if(!fs.existsSync(file)||!fs.readFileSync(file).equals(bytes))throw Error('Rebuild differs: '+file);}else{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);}}
console.log('Bow full-draw pack '+(check?'verified':'written')+': 4 holds, no clipping, source-res team split, alpha error '+maxAlphaError.toFixed(5));
