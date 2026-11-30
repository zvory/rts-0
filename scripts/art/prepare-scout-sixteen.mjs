import fs from 'node:fs';
import {PNG} from 'pngjs';
import {buildGuideFiles,parseArgs}from './render-unit-pose-guide.mjs';
const root='client/assets/rigs/kriegsia-scout-sixteen-v1';
const odd=['nne','ene','ese','sse','ssw','wsw','wnw','nnw'];
const headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'];
for(const part of ['body','machine_gun','mount','assembled']){
 const dir=`${root}/references/${part}`;
 const result=buildGuideFiles(parseArgs(['--model',`${dir}/posed-model.json`,'--heading',headings.join(','),'--size','1024','--elevation-above-ground','55']));
 for(const[name,bytes]of result.files){const file=`${dir}/${name}`;if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(Buffer.from(bytes)))throw Error(`Stale guide: ${file}`);}else fs.writeFileSync(file,bytes);}
 const atlas=new PNG({width:2048,height:1024});
 for(const[i,h]of odd.entries()){const p=PNG.sync.read(result.files.get(`guide-${h}.png`));for(let y=0;y<512;y++)for(let x=0;x<512;x++){const si=(y*2*1024+x*2)*4,di=((Math.floor(i/4)*512+y)*2048+i%4*512+x)*4;atlas.data.set(p.data.subarray(si,si+4),di);}}
 const file=`${dir}/intermediate-guide.png`,bytes=PNG.sync.write(atlas);if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(bytes))throw Error(`Stale guide: ${file}`);}else fs.writeFileSync(file,bytes);
}
console.log('Scout generation guides: 16 headings, fixed model/camera/scale');
