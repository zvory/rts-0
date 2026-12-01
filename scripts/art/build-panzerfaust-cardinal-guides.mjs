import fs from 'node:fs';
import {PNG} from 'pngjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
import {animationPoseModel} from './infantry-animation-poses.mjs';
const root='client/assets/rigs/panzerfaust-cardinal-keyposes-v1/references',headings=['north','east','south','west'],roles=['idle','run-2','equip-unsling','launcher-aim'],size=512,ppu=120,sheet=new PNG({width:size*4,height:size*4});
const manifest={status:'candidate-guides',headings,roles,camera:{elevationAboveGround:55,tiltFromVertical:35},pixelsPerMetre:ppu,cellSize:size,anchor:[256,size*470/1024],cells:[]};
for(let row=0;row<4;row++)for(let col=0;col<4;col++){const model=animationPoseModel('panzerfaust',roles[col]);fs.writeFileSync(`${root}/models/${roles[col]}.json`,JSON.stringify(model,null,2));const view=renderGuide(model,{heading:headings[row],size,pixelsPerUnit:ppu,padding:8,elevationAboveGround:55});PNG.bitblt(view.png,sheet,0,0,size,size,col*size,row*size);manifest.cells.push({row,column:col,heading:headings[row],role:roles[col],bounds:view.bounds});}
fs.writeFileSync(root+'/keypose-guide.png',PNG.sync.write(sheet));fs.writeFileSync(root+'/guide-manifest.json',JSON.stringify(manifest,null,2));
