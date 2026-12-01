import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PNG} from 'pngjs';
import {extractCell} from './infantry-static-review-pixels.mjs';
const root='client/assets/rigs/anti-tank-cardinal-candidate-v1';
// Register the east upper component once against named assembled-context
// breech/muzzle landmarks; preserve aspect ratio and the fixed carriage anchor.
const eastRegistration={sourceBreech:[158,219],assembledBreech:[236,217],sourceMuzzleX:437,assembledMuzzleX:500};
function registerEastUpper(cell){
 const n=cell.w,png=new PNG({width:n,height:n}),r=eastRegistration;
 const scale=(r.assembledMuzzleX-r.assembledBreech[0])/(r.sourceMuzzleX-r.sourceBreech[0]);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const sx=(x+.5-r.assembledBreech[0])/scale+r.sourceBreech[0]-.5;
  const sy=(y+.5-r.assembledBreech[1])/scale+r.sourceBreech[1]-.5;
  const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
  let alpha=0;const rgb=[0,0,0];
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
   const xx=ix+dx,yy=iy+dy;if(xx<0||yy<0||xx>=n||yy>=n)continue;
   const i=(yy*n+xx)*4,w=(dx?fx:1-fx)*(dy?fy:1-fy),a=cell.rgba[i+3]/255;
   alpha+=a*w;for(let c=0;c<3;c++)rgb[c]+=cell.rgba[i+c]*a*w;
  }
  const j=(y*n+x)*4;for(let c=0;c<3;c++)png.data[j+c]=alpha?Math.round(rgb[c]/alpha):0;png.data[j+3]=Math.round(alpha*255);
 }
 return extractCell(png);
}
export function buildRecoilComposite({check=false}={}){
for(const pair of ['ns','ew']){
const source=PNG.sync.read(fs.readFileSync(root+'/sources/'+pair+'-layers.png'));
const size=source.width/3;
if(!Number.isInteger(size)||source.height!==size*2)throw Error('Layer sheet must be 3x2 square cells');
const output=new PNG({width:size*4,height:size*2}),records=[];
function over(target,cell,dx,dy,bx,by){
 for(const p of cell.body){
  const x=p%cell.w+dx,y=Math.floor(p/cell.w)+dy;
  if(x<0||y<0||x>=size||y>=size)throw Error('Component clips');
  const i=p*4,j=((by+y)*target.width+bx+x)*4,a=cell.rgba[i+3]/255,b=target.data[j+3]/255,total=a+b*(1-a);
  for(let c=0;c<3;c++)target.data[j+c]=total?Math.round((cell.rgba[i+c]*a+target.data[j+c]*b*(1-a))/total):0;
  target.data[j+3]=Math.round(total*255);
 }
}
let changedOutsideAssembly=0;
for(let d=0;d<2;d++){
 const base=extractCell(source,{columns:3,rows:2,column:1,row:d}),rawUpper=extractCell(source,{columns:3,rows:2,column:2,row:d}),upper=pair==='ew'&&d===0?registerEastUpper(rawUpper):rawUpper,angle=(pair==='ns'?-Math.PI/2:0)+d*Math.PI,reference=new PNG({width:size,height:size});
 over(reference,base,0,0,0,0);over(reference,upper,0,0,0,0);
 for(let phase=0;phase<4;phase++){
  const metres=[0,.22,.12,0][phase],dx=Math.round(-Math.cos(angle)*metres*70*size/512),dy=Math.round(-Math.sin(angle)*Math.sin(55*Math.PI/180)*metres*70*size/512),frame=new PNG({width:size,height:size}),mask=new Uint8Array(size*size);
  over(frame,base,0,0,0,0);over(frame,upper,dx,dy,0,0);
  for(const p of upper.body){mask[p]=1;mask[(Math.floor(p/upper.w)+dy)*size+p%upper.w+dx]=1;}
  for(let p=0;p<mask.length;p++)if(!mask[p])for(let c=0;c<4;c++)if(frame.data[p*4+c]!==reference.data[p*4+c])changedOutsideAssembly++;
  PNG.bitblt(frame,output,0,0,size,size,phase*size,d*size);
  records.push({heading:(pair==='ns'?['north','south']:['east','west'])[d],phase,assemblyBackMetres:metres,assemblyOffsetSourcePixels:[dx,dy],...(pair==='ew'&&d===0?{componentRegistration:eastRegistration}:{})});
 }
}
if(changedOutsideAssembly)throw Error('Recoil changed fixed-carriage pixels');
const files=new Map([['fire-composite.png',PNG.sync.write(output)],['recoil-verification.json',Buffer.from(JSON.stringify({method:'Identical fixed carriage/legs plus translated upper assembly, source-over composition',changedPixelsOutsideAssemblyFootprint:changedOutsideAssembly,records},null,2)+'\n')]]);
for(const[name,bytes]of files){const file=root+'/generated/'+pair+'-'+name;if(check){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale recoil composition '+name);}else fs.writeFileSync(file,bytes);}
console.log(JSON.stringify({pair,frames:8,changedPixelsOutsideAssemblyFootprint:changedOutsideAssembly}));
}

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)buildRecoilComposite({check:process.argv.includes('--check')});
