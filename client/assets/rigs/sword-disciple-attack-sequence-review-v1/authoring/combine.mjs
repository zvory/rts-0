import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import {extractCell,standingLandmarks} from '../../../../../scripts/art/infantry-static-review-pixels.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const rigs=path.dirname(root),out=path.join(root,'generated');
const names=['sword-disciple-attack-frame-three-candidate-v1','sword-disciple-attack-frame-four-candidate-v1',
  'sword-disciple-attack-frame-five-candidate-v2','sword-disciple-attack-candidate-v1'];
const sources=names.map(name=>{
  const dir=path.join(rigs,name);
  return {name,strip:JSON.parse(fs.readFileSync(path.join(dir,'generated/strip.json'))),
    registration:JSON.parse(fs.readFileSync(path.join(dir,'generated/registration.json'))).registration,
    model:JSON.parse(fs.readFileSync(path.join(dir,'references/guide-manifest.json'))),
    raw:PNG.sync.read(fs.readFileSync(path.join(dir,'sources/attack-eight.png')))};
});
const base=sources[0].strip,size=192,width=1536,height=1152;
fs.mkdirSync(out,{recursive:true});
for(const layer of ['fixed','paint','neutral']) {
  const dest=new PNG({width,height});
  for(let phase=0;phase<4;phase++) {
    const src=PNG.sync.read(fs.readFileSync(path.join(rigs,names[phase],'generated',layer+'.png')));
    if(phase===0)PNG.bitblt(src,dest,0,0,width,size*2,0,0);
    PNG.bitblt(src,dest,0,size*2,width,size,0,size*(phase+2));
  }
  fs.writeFileSync(path.join(out,layer+'.png'),PNG.sync.write(dest));
}
const extract=key=>[...base[key].slice(0,16),...sources.flatMap(s=>s.strip[key].slice(16,24))];
const frameBounds=[...base.poseGeometry.frameBounds.slice(0,16),
  ...sources.flatMap(s=>s.strip.poseGeometry.frameBounds.slice(16,24))];
const contactsByFrame=Array.from({length:16},()=>[{x:0,y:0,rx:7,ry:2.5}]);
const contactRegistration=[];
for(let phase=0;phase<4;phase++)for(let d=0;d<8;d++) {
  const source=sources[phase],pose=source.model.poses[d],registration=source.registration[d];
  const cell=extractCell(source.raw,{column:d%4,row:Math.floor(d/4),columns:4,rows:2});
  const soles=standingLandmarks(cell,'rifleman').feet;
  const sole=soles.reduce((a,b)=>b.y>a.y?b:a);
  const ppm=registration.sourcePixelsPerMetre*registration.factor*source.strip.worldScale;
  const angle=-Math.PI/2+d*Math.PI/4,c=Math.cos(angle),s=Math.sin(angle);
  const sinElevation=Math.sin(55*Math.PI/180);
  const feet=pose.feet.filter(p=>p.center[1]<.16);
  if(!feet.length)throw Error(`Missing model foot contacts: ${source.name}/${pose.heading}`);
  const contacts=feet.map(p=>({x:p.center[2]*ppm,y:-p.center[0]*ppm,rx:.125*ppm,ry:.06*ppm}));
  const target=[(sole.x-registration.pivot[0])*registration.factor*source.strip.worldScale,
    (sole.y-registration.pivot[1])*registration.factor*source.strip.worldScale];
  const distance=p=>Math.hypot(p.x*c-p.y*s-target[0],(p.x*s+p.y*c)*sinElevation-target[1]);
  const near=contacts.reduce((best,p,i)=>distance(p)<distance(contacts[best])?i:best,0);
  const p=contacts[near];
  const dx=target[0]-(p.x*c-p.y*s),dy=target[1]/sinElevation-(p.x*s+p.y*c);
  const offset=[dx*c+dy*s,-dx*s+dy*c];
  contactsByFrame.push(contacts.map(p=>({...p,x:p.x+offset[0],y:p.y+offset[1]})));
  contactRegistration.push({frame:16+phase*8+d,source:source.name,modelFrame:phase+3,heading:pose.heading,
    modelBone:feet[near].name,sourcePlantedSole:[sole.x,sole.y],targetScreenOffset:target,
    modelContacts:contacts,localOffset:offset,uncertaintyWorldPixels:3*registration.factor*source.strip.worldScale});
}
const url='/assets/rigs/sword-disciple-attack-sequence-review-v1/generated/';
const strip={...base,image:url+'neutral.png',imageVersion:'sword-disciple-attack-sequence-1',frameCount:48,
  directional:{...base.directional,firingStart:16,firingFrames:4,firingLayout:'phase-major'},
  firingWeaponKinds:['warrior_sword'],frameOrigins:extract('frameOrigins'),poseGeometry:{frameBounds},
  groundContactPointsByFrame:contactsByFrame,
  groundContactFacingByFrame:Array.from({length:48},(_,i)=>i<16?0:-Math.PI/2+(i%8)*Math.PI/4),
  frameDirections:Array.from({length:48},(_,i)=>i%8),
  teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'}};
fs.writeFileSync(path.join(out,'strip.json'),JSON.stringify(strip,null,2)+'\n');
fs.writeFileSync(path.resolve(root,'../../../src/renderer/rigs/sword_disciple_attack_sequence_metadata.js'),
  'export const STRIP = '+JSON.stringify(strip)+';\n');
fs.writeFileSync(path.join(out,'registration.json'),JSON.stringify({
  status:'user-approved-attack-sequence-integration',modelFrames:[3,4,5,6],framePadding:32,
  retainedIdleRunPixelsExactly:true,retainedIdleRunWorldOffsetsExactly:true,
  contactMethod:'Original shared-model foot spacing/dimensions; each pair receives one rigid translation to the lowest visible planted boot sole detected by standingLandmarks. Sprite pixels, body scale and pivots are unchanged.',
  contactRegistration},null,2)+'\n');
console.log('Combined approved 3/4/5/6 attacks; prior pixels/origins retained; contacts registered without rescaling');
