// One unapproved pose for user review. Does not select art for production rendering.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {composeTeamPaintRgba} from '../client/src/renderer/rigs/team_paint.js';
const root=new URL('../client/assets/rigs/mg-prone-55-candidate-v2/',import.meta.url);
const file='sources/ne-prone-55-candidate.png',raw=fs.readFileSync(new URL(file,root)),src=PNG.sync.read(raw);
const w=src.width,h=src.height,size=256,anchor=[128,128],abdomen=[665,545];
// Registration is a technical size match, not visual acceptance of the generated anatomy.
const helmetSpanSourcePx=170,helmetSpanTexturePx=22,sizeAdjustment=.70,scale=helmetSpanTexturePx/helmetSpanSourcePx*sizeAdjustment;
const ox=anchor[0]-abdomen[0]*scale,oy=anchor[1]-abdomen[1]*scale;
const smooth=(lo,hi,v)=>{const t=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));return t*t*(3-2*t);};
const material=(r,g,b)=>smooth(.008,.04,b-g)*smooth(.03,.10,r-g);
const valid=(p,a)=>{const i=p*4;return src.data[i+3]>=a&&!(src.data[i]>180&&src.data[i+1]<100&&src.data[i+2]<110);};
const neighbours=p=>{const x=p%w,y=Math.floor(p/w);return [x?p-1:-1,x+1<w?p+1:-1,y?p-w:-1,y+1<h?p+w:-1].filter(n=>n>=0);};
const seen=new Uint8Array(w*h);let core=[];
for(let p=0;p<seen.length;p++){
 if(seen[p]||!valid(p,64))continue;const component=[p];seen[p]=1;
 for(let k=0;k<component.length;k++)for(const n of neighbours(component[k]))if(!seen[n]&&valid(n,64)){seen[n]=1;component.push(n);}
 if(component.length>core.length)core=component;
}
if(core.length<1000)throw Error('Missing candidate body');
const body=[...core],mask=new Uint8Array(w*h);for(const p of body)mask[p]=1;
for(let k=0;k<body.length;k++)for(const n of neighbours(body[k]))if(!mask[n]&&valid(n,8)){mask[n]=1;body.push(n);}
const sums=new Float64Array(size*size*6);let clipped=0,paintSource=0;
for(const p of body){
 const i=p*4,r=src.data[i]/255,g=src.data[i+1]/255,b=src.data[i+2]/255,a=src.data[i+3]/255,m=material(r,g,b),pa=a*m,fa=a-pa;
 const layers=[(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa];paintSource+=pa;
 const x0=(p%w)*scale+ox,y0=Math.floor(p/w)*scale+oy,x1=x0+scale,y1=y0+scale;
 if(x0<1||y0<1||x1>size-1||y1>size-1)clipped++;
 for(let y=Math.max(0,Math.floor(y0));y<Math.min(size,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(size,Math.ceil(x1));x++){
  const area=Math.max(0,Math.min(x1,x+1)-Math.max(x0,x))*Math.max(0,Math.min(y1,y+1)-Math.max(y0,y)),j=(y*size+x)*6;
  for(let c=0;c<6;c++)sums[j+c]+=layers[c]*area;
 }
}
if(clipped||paintSource<100)throw Error('Invalid candidate pack: '+JSON.stringify({clipped,paintSource}));
const fixed=new PNG({width:size,height:size}),paint=new PNG({width:size,height:size}),coverage=new PNG({width:size,height:size});
for(let p=0;p<size*size;p++){
 const i=p*6,j=p*4,fa=sums[i+3],pa=sums[i+5];if(fa+pa<=0)continue;
 fixed.data.set([fa?Math.round(sums[i]/fa*255):0,fa?Math.round(sums[i+1]/fa*255):0,fa?Math.round(sums[i+2]/fa*255):0,Math.round((pa<1?fa/(1-pa):0)*255)],j);
 const light=pa?Math.round(sums[i+4]/pa*255):0;paint.data.set([light,light,light,Math.round(pa*255)],j);
 coverage.data.set([255,255,255,Math.round((fa+pa)*255)],j);
}
const neutral=new PNG({width:size,height:size});neutral.data.set(composeTeamPaintRgba(fixed.data,paint.data,0xffffff));
let maxCoverageError=0;
for(const color of [0xffffff,0x0072b2,0xd55e00]){
 const rgba=composeTeamPaintRgba(fixed.data,paint.data,color);
 for(let i=3;i<rgba.length;i+=4)maxCoverageError=Math.max(maxCoverageError,Math.abs(rgba[i]-coverage.data[i]));
}
if(maxCoverageError>1)throw Error('Coverage differs after layer reconstruction: '+maxCoverageError);
let left=size,top=size,right=-1,bottom=-1;
for(let p=0;p<size*size;p++)if(coverage.data[p*4+3]>=8){const x=p%size,y=Math.floor(p/size);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
const manifest={status:'candidate-awaiting-user-size-review',visualReview:{reviewer:'user',appearance:'User accepted the center sprite appearance and requested it be shrunk to the proper size.',size:'Uniform 30 percent reduction applied; awaiting user size review.'},liveRenderingSelected:false,heading:'ne',pose:'prone-aim',camera:{elevationAboveGroundDegrees:55,tiltFromVerticalDegrees:35,projection:'orthographic'},source:file,sourceSha256:crypto.createHash('sha256').update(raw).digest('hex'),frameWidth:size,frameHeight:size,frameCount:1,anchor,sourceAbdomen:abdomen,sourceHelmetSpanPx:helmetSpanSourcePx,initialHelmetSpanTexturePx:helmetSpanTexturePx,targetHelmetSpanTexturePx:helmetSpanTexturePx*sizeAdjustment,sizeAdjustmentRelativeToFirstPreview:sizeAdjustment,scale,worldScale:.495,scaleRelativeToRifleman:1.1,normalization:'User-requested uniform 30 percent reduction from the first in-game candidate, preserving abdomen anchor, proportions and worldScale. No nonuniform stretch or rotation.',frameBounds:{x:left,y:top,width:right-left+1,height:bottom-top+1},sourceCorePixels:core.length,sourceSoftBoundaryPixels:body.length,clipped,maxCoverageError,processing:'Source-resolution magenta material split; one premultiplied area downsample; fixed/paint source-over reconstruction. Zero-alpha RGB does not contribute.'};
const outputs=new Map(Object.entries({fixed,paint,neutral,coverage}).map(([name,png])=>['review/'+name+'.png',PNG.sync.write(png)]));
outputs.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
for(const [name,bytes]of outputs){const path=new URL(name,root);if(process.argv.includes('--check')){if(!fs.readFileSync(path).equals(bytes))throw Error('Stale candidate output: '+name);}else fs.writeFileSync(path,bytes);}
console.log(JSON.stringify({status:manifest.status,frames:1,clipped,maxCoverageError,deterministic:process.argv.includes('--check')}));
