import fs from 'node:fs';
import {PNG} from 'pngjs';
import {buildGuideFiles,parseArgs} from './render-unit-pose-guide.mjs';
const root='client/assets/rigs/kriegsia-command-sixteen-v1';
const headings=['nne','ene','ese','sse','ssw','wsw','wnw','nnw'];
const {files}=buildGuideFiles(parseArgs(['--model',root+'/references/posed-model.json','--heading',headings.join(','),'--size','1024','--elevation-above-ground','55']));
const write=(file,b)=>{if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(b))throw Error('Stale guide '+file);}else fs.writeFileSync(file,b);};
for(const[name,bytes]of files)write(root+'/references/intermediates/'+name,bytes);
const sheet=new PNG({width:2048,height:1024});
for(const[i,h]of headings.entries()){
 const p=PNG.sync.read(files.get('guide-'+h+'.png'));
 // Four source pixels contribute to each preview pixel, premultiplied to retain the matte.
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const d=((Math.floor(i/4)*512+y)*2048+i%4*512+x)*4;let a=0;const rgb=[0,0,0];
  for(let yy=0;yy<2;yy++)for(let xx=0;xx<2;xx++){const s=((y*2+yy)*1024+x*2+xx)*4,alpha=p.data[s+3];a+=alpha;for(let k=0;k<3;k++)rgb[k]+=p.data[s+k]*alpha;}
  for(let k=0;k<3;k++)sheet.data[d+k]=a?Math.round(rgb[k]/a):0;sheet.data[d+3]=Math.round(a/4);
 }
}
// The exact original input sheet is retained as a historical image-generation reference.
// This deterministic area-filtered sheet is for future reproduction, not a relabeled prompt input.
write(root+'/references/intermediate-sheet-rebuilt.png',PNG.sync.write(sheet));
console.log('Command Car guides: eight intermediate bearings, fixed 55-degree camera and shared model scale');
