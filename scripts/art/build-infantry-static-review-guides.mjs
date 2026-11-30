import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {HEADINGS} from './unit-pose-guide/geometry.mjs';
import {buildGuideFiles,parseArgs} from './render-unit-pose-guide.mjs';
const root=new URL('../../client/assets/rigs/infantry-static-55-review-v1/',import.meta.url),check=process.argv.includes('--check');
const units=['rifleman','machine_gunner','panzerfaust'],poses=['standing','prone'],cellSize=512,files=new Map(),cells=[];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
for(let row=0;row<2;row++)for(let col=0;col<3;col++){
 const unit=units[col],pose=poses[row],preset=unit.replace('_','-')+'-'+pose;
 const result=buildGuideFiles(parseArgs(['--preset',preset,'--heading','all','--size','512','--pixels-per-unit','140']));
 const modelFile=`references/models/${unit}-${pose}.json`;files.set(modelFile,result.files.get('model.json'));
 cells.push({unit,pose,row,column:col,modelFile,source:result});
}
const headings=[];
for(let index=0;index<16;index++){
 const heading=HEADINGS[index],png=new PNG({width:1536,height:1024}),entries=[];
 for(const cell of cells){
  const img=PNG.sync.read(cell.source.files.get(`guide-${heading}.png`));PNG.bitblt(img,png,0,0,512,512,cell.column*512,cell.row*512);
  const v=cell.source.manifest.views.find(v=>v.heading===heading);
  entries.push({unit:cell.unit,pose:cell.pose,column:cell.column,row:cell.row,modelFile:cell.modelFile,modelSha256:cell.source.manifest.modelSha256,generatorSha256:cell.source.manifest.generatorSha256,anchor:cell.source.manifest.canvas.origin,bounds:v.bounds,projectedForward:v.projectedForward,projectedForwardAngleDegrees:v.projectedForwardAngleDegrees});
 }
 const file=`references/guides/${heading}.png`,bytes=PNG.sync.write(png);files.set(file,bytes);headings.push({heading,index,file,sha256:hash(bytes),cells:entries});
}
const manifest={schemaVersion:1,status:'geometric-references-not-sprite-approval',camera:cells[0].source.manifest.camera,pixelsPerUnit:140,layout:{columns:3,rows:2,cellSize},units,poses,headingOrder:[...HEADINGS],headings};
files.set('references/guide-manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
for(const [name,bytes]of files){const file=new URL(name,root);if(check){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale guide file: '+name);}else fs.writeFileSync(file,bytes);}
console.log(JSON.stringify({guideSheets:16,posesPerSheet:6,camera:manifest.camera,deterministic:check}));
