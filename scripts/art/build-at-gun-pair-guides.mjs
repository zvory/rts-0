import fs from 'node:fs';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {PNG} from 'pngjs';
import {renderGuide,projectPoint} from './unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/anti-tank-pair-candidate-v1';
const rig=JSON.parse(fs.readFileSync(root+'/references/rig.json'));
export function pose(setup=1,recoil=0){return {schemaVersion:1,name:rig.name,units:'metres',anchor:[0,0,0],pixelsPerUnit:75,primitives:rig.parts.map(p=>{
 if(p.group==='recoil'){const move=v=>v.map((x,i)=>x-(i===0?recoil:0));return p.shape==='tube'?{...p,start:move(p.start),end:move(p.end)}:{...p,center:move(p.center)};}
 if(!p.group.startsWith('trail-'))return p;
 const name=p.group.slice(6),a=(name==='left'?1:-1)*setup*Math.PI/6,pivot=rig.pivots[name];
 const move=v=>[pivot[0]+v[0]*Math.cos(a)-v[1]*Math.sin(a),pivot[1]+v[0]*Math.sin(a)+v[1]*Math.cos(a),pivot[2]+v[2]];
 return p.shape==='tube'?{...p,start:move(p.start),end:move(p.end)}:{...p,center:move(p.center),yaw:(p.yaw||0)+a};
})};}
export function buildGuides(){
const manifest={status:'candidate',modelApproval:'User accepted revision 2 on 2026-11-30: narrower base and wheel spacing, larger rear breech box. Approval covers model geometry only.',camera:{elevationAboveGround:55,tiltFromVertical:35},worldPixelsPerMetre:14,guidePixelsPerMetre:75,cellSize:512,headings:['ne','sw'],sheets:{}};
for(const action of ['setup','fire']){
 const count=action==='setup'?8:4,rows=count/2,sheet=new PNG({width:2048,height:rows*512}),cells=[];
 for(let d=0;d<2;d++)for(let phase=0;phase<count;phase++){
  const setup=action==='setup'?phase/7:1,recoil=action==='fire'?[0,.22,.12,0][phase]:0,heading=manifest.headings[d],model=pose(setup,recoil),settings={heading,size:512,pixelsPerUnit:75,elevationAboveGround:55},index=d*count+phase;
  const rendered=renderGuide(model,settings);
  PNG.bitblt(rendered.png,sheet,0,0,512,512,index%4*512,Math.floor(index/4)*512);
  cells.push({index,heading,phase,setup,recoil,anchor:[256,235],breech:projectPoint([-.41-recoil,0,1.1],settings).slice(0,2),muzzle:projectPoint([2.735-recoil,0,1.12],settings).slice(0,2)});
 }
 const bytes=PNG.sync.write(sheet);fs.writeFileSync(root+'/references/'+action+'-guide.png',bytes);manifest.sheets[action]={columns:4,rows,cells,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
}
fs.writeFileSync(root+'/references/guide-manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Built paired 8-frame setup and 4-frame firing guides from approved 3D geometry.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)buildGuides();
