import fs from 'node:fs';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {buildGuideFiles,parseArgs} from './render-unit-pose-guide.mjs';
const root='client/assets/rigs/mortar-approved-sixteen-v1',check=process.argv.includes('--check');
const groups=[['remaining-eight',['nne','ene','ese','se','sse','ssw','sw','wsw'],4],['remaining-three',['wnw','nw','nnw'],3]];
const write=(path,data)=>{if(check)assert.ok(fs.readFileSync(path).equals(Buffer.from(data)),path);else{fs.mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});fs.writeFileSync(path,data);}};
for(const[name,headings,columns]of groups){
 const size=1152,result=buildGuideFiles(parseArgs(['--model',root+'/references/posed-model.json','--heading',headings.join(','),'--pixels-per-unit','240','--size',String(size),'--padding','16','--elevation-above-ground','55','--out',root+'/references/'+name]));
 for(const[file,bytes]of result.files)write(`${root}/references/${name}/${file}`,bytes);
 const sheet=new PNG({width:size*columns,height:size*Math.ceil(headings.length/columns)});
 for(const[i,h]of headings.entries())PNG.bitblt(PNG.sync.read(result.files.get(`guide-${h}.png`)),sheet,0,0,size,size,i%columns*size,Math.floor(i/columns)*size);
 write(`${root}/references/${name}/guide-sheet.png`,PNG.sync.write(sheet));
 write(`${root}/references/${name}/layout.json`,JSON.stringify({headings,columns,rows:Math.ceil(headings.length/columns),cellSize:size,camera:result.manifest.camera,pixelsPerUnit:240},null,2)+'\n');
}
console.log(JSON.stringify({check,groups:groups.map(([name,headings])=>({name,headings}))}));
