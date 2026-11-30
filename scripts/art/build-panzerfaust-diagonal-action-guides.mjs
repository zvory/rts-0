import fs from 'node:fs';
import crypto from 'node:crypto';
import {PNG} from 'pngjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';

const root='client/assets/rigs/panzerfaust-diagonal-actions-v1/references';
const read=name=>JSON.parse(fs.readFileSync(`${root}/models/${name}.json`));
const heads=['ne','se','sw','nw'],size=512,pixelsPerUnit=120;
const same=(a,b)=>a.every((v,i)=>v===b[i]),olive=[138,112,69];
const idle=read('seed-idle'),breathe=structuredClone(idle);
for(const p of breathe.primitives.slice(8))for(const key of ['center','start','end'])if(p[key])p[key][2]+=.008;
const release=read('launcher-release');
release.primitives=release.primitives.filter(p=>!(same(p.color,olive)&&p.shape==='ellipsoid'));
const recover=read('launcher-recover');
recover.primitives=recover.primitives.filter(p=>!(same(p.color,olive)&&p.shape==='ellipsoid'));
// Lower the tube and its supporting arms together around the shoulder. The torso
// and planted feet remain fixed; the spent warhead never reappears.
for(const p of recover.primitives.slice(-8))for(const key of ['center','start','end'])if(p[key]){
 const v=p[key],x=v[0],z=v[2]-1.36,a=-.5;
 v[0]=x*Math.cos(a)-z*Math.sin(a);v[2]=1.36+x*Math.sin(a)+z*Math.cos(a)-.12;
}
const sheets={idle:[['idle',idle],['idle-breathe',breathe],['unsling',read('seed-equip-unsling')],['launcher-aim',read('seed-launcher-aim')]],launcher:[['reach',read('launcher-reach')],['shoulder',read('launcher-shoulder')],['empty-release',release],['empty-lower',recover]]};
const manifest={status:'geometry-only-not-appearance-approval',headings:heads,camera:{elevationAboveGround:55,fromVertical:35},pixelsPerUnit,cellSize:size,sheets:{}};
for(const [activity,poses]of Object.entries(sheets)){
 const png=new PNG({width:2048,height:2048}),cells=[];
 for(let row=0;row<4;row++)for(let column=0;column<4;column++){
  const [role,model]=poses[column],view=renderGuide(model,{heading:heads[row],size,pixelsPerUnit,padding:8,elevationAboveGround:55});
  fs.writeFileSync(`${root}/models/action-${role}.json`,JSON.stringify(model,null,2)+'\n');
  PNG.bitblt(view.png,png,0,0,size,size,column*size,row*size);
  cells.push({row,column,heading:heads[row],role,bounds:view.bounds});
 }
 const bytes=PNG.sync.write(png);fs.writeFileSync(`${root}/diagonal-${activity}-guide.png`,bytes);
 manifest.sheets[activity]={sha256:crypto.createHash('sha256').update(bytes).digest('hex'),cells};
}
fs.writeFileSync(`${root}/action-guide-manifest.json`,JSON.stringify(manifest,null,2)+'\n');
console.log('Rendered 32 diagonal idle/launcher geometry cells; empty-tube release and lower omit warheads.');
