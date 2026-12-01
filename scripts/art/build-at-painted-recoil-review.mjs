import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PNG} from 'pngjs';
import {extractCell} from './infantry-static-review-pixels.mjs';
const root='client/assets/rigs/anti-tank-painted-redo-v1';
const calibration=JSON.parse(fs.readFileSync(root+'/review/wheel-calibration.json'));
export function buildRecoilComposite({check=false}={}){
const source=PNG.sync.read(fs.readFileSync(root+'/sources/nwse-layers.png'));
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
 const base=extractCell(source,{columns:3,rows:2,column:1,row:d}),upper=extractCell(source,{columns:3,rows:2,column:2,row:d}),angle=d===0?-3*Math.PI/4:Math.PI/4,reference=new PNG({width:size,height:size});
 const heading=['nw','se'][d],feature=calibration.records.find(r=>r.heading===heading),pixelsPerMetre=feature.measuredWheelMajorAxisPixels/1.04;
 over(reference,base,0,0,0,0);over(reference,upper,0,0,0,0);
 for(let phase=0;phase<4;phase++){
  const metres=[0,.22,.12,0][phase],dx=Math.round(-Math.cos(angle)*metres*pixelsPerMetre),dy=Math.round(-Math.sin(angle)*Math.sin(55*Math.PI/180)*metres*pixelsPerMetre),frame=new PNG({width:size,height:size}),mask=new Uint8Array(size*size);
  over(frame,base,0,0,0,0);over(frame,upper,dx,dy,0,0);
  for(const p of upper.body){mask[p]=1;mask[(Math.floor(p/upper.w)+dy)*size+p%upper.w+dx]=1;}
  for(let p=0;p<mask.length;p++)if(!mask[p])for(let c=0;c<4;c++)if(frame.data[p*4+c]!==reference.data[p*4+c])changedOutsideAssembly++;
  PNG.bitblt(frame,output,0,0,size,size,phase*size,d*size);
  records.push({heading,pixelsPerMetre,phase,assemblyBackMetres:metres,assemblyOffsetSourcePixels:[dx,dy]});
 }
}
if(changedOutsideAssembly)throw Error('Recoil changed fixed-carriage pixels');
const files=new Map([['fire-composite.png',PNG.sync.write(output)],['recoil-verification.json',Buffer.from(JSON.stringify({method:'Identical fixed carriage/legs plus translated upper assembly, source-over composition',changedPixelsOutsideAssemblyFootprint:changedOutsideAssembly,records},null,2)+'\n')]]);
for(const[name,bytes]of files){const file=root+'/review/'+name;if(check){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale recoil composition '+name);}else fs.writeFileSync(file,bytes);}
console.log(JSON.stringify({frames:8,changedPixelsOutsideAssemblyFootprint:changedOutsideAssembly}));

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)buildRecoilComposite({check:process.argv.includes('--check')});
