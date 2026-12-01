import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/panzerfaust-intermediate-eight-v1/references';
const source='client/assets/rigs/panzerfaust-diagonal-actions-v1/references/models';
const groups={a:['nne','ese','ssw','wnw'],b:['ene','sse','wsw','nnw']};
const roles={idle:['idle','idle-breathe','unsling','launcher-aim'],launcher:['reach','shoulder','empty-release','empty-lower']};
const manifest={status:'geometry-not-art-approval',camera:{elevationAboveGround:55,fromVertical:35},pixelsPerUnit:120,cellSize:512,groups,sheets:{}};
for(const[group,heads]of Object.entries(groups))for(const[action,states]of Object.entries(roles)){
 fs.mkdirSync(`${root}/${group}`,{recursive:true});
 const sheet=new PNG({width:2048,height:2048}),cells=[];
 for(let row=0;row<4;row++)for(let column=0;column<4;column++){
  const file=`${source}/action-${states[column]}.json`,model=JSON.parse(fs.readFileSync(file));
  const view=renderGuide(model,{heading:heads[row],size:512,pixelsPerUnit:120,padding:8,elevationAboveGround:55});
  PNG.bitblt(view.png,sheet,0,0,512,512,column*512,row*512);
  cells.push({heading:heads[row],row,column,role:states[column],model:file,modelSha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),bounds:view.bounds});
 }
 const file=`${root}/${group}/${action}-guide.png`,bytes=PNG.sync.write(sheet);fs.writeFileSync(file,bytes);
 manifest.sheets[group+'-'+action]={file,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),cells};
}
fs.writeFileSync(root+'/action-guide-manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Rendered 64 intermediate idle/launcher guide cells from unchanged approved action models.');
