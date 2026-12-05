import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const rigs=path.dirname(root),out=path.join(root,'generated');
const attackRoot=path.join(rigs,'sword-disciple-attack-sequence-review-v1/generated');
const runRoot=path.join(rigs,'sword-disciple-run-cycle-review-v1/generated-moving');
const attack=JSON.parse(fs.readFileSync(path.join(attackRoot,'strip.json')));
const run=JSON.parse(fs.readFileSync(path.join(runRoot,'strip.json')));
const size=192,columns=8,count=72,width=size*columns,height=size*count/columns;
if(attack.frameWidth!==size||run.frameWidth!==size||attack.worldScale!==run.worldScale)
  throw Error('Expected matching source cell size and physical scale');
fs.mkdirSync(out,{recursive:true});
const mapping=[...Array.from({length:8},(_,i)=>({family:'attack',frame:i})),
  ...Array.from({length:32},(_,i)=>({family:'run',frame:8+i})),
  ...Array.from({length:32},(_,i)=>({family:'attack',frame:16+i}))];
for(const layer of ['fixed','paint','neutral']) {
  const sources={attack:PNG.sync.read(fs.readFileSync(path.join(attackRoot,layer+'.png'))),
    run:PNG.sync.read(fs.readFileSync(path.join(runRoot,layer+'.png')))};
  const dest=new PNG({width,height});
  mapping.forEach(({family,frame},i)=>PNG.bitblt(sources[family],dest,
    frame%columns*size,Math.floor(frame/columns)*size,size,size,i%columns*size,Math.floor(i/columns)*size));
  fs.writeFileSync(path.join(out,layer+'.png'),PNG.sync.write(dest));
}
const sources={attack,run};
const extract=key=>mapping.map(({family,frame})=>sources[family][key][frame]);
const url='/assets/rigs/sword-disciple-motion-v1/generated/';
const strip={...attack,image:url+'neutral.png',imageVersion:'sword-disciple-motion-1',frameCount:count,fps:5,
  directional:{...attack.directional,runStart:8,runFrames:4,firingStart:40},
  frameOrigins:extract('frameOrigins'),poseGeometry:{frameBounds:mapping.map(({family,frame})=>sources[family].poseGeometry.frameBounds[frame])},
  groundContactPointsByFrame:extract('groundContactPointsByFrame'),
  frameDirections:mapping.map(({family,frame})=>family==='run'?Math.floor((frame-8)/4):attack.frameDirections[frame]),
  groundContactFacingByFrame:mapping.map(({family,frame})=>family==='run'
    ?run.directional.firstFacing+Math.floor((frame-8)/4)*Math.PI/4:attack.groundContactFacingByFrame[frame]),
  teamPaint:{baseImage:url+'fixed.png',paintImage:url+'paint.png'}};
for(const key of Object.keys(strip))if(/^review/.test(key))delete strip[key];
fs.writeFileSync(path.join(out,'strip.json'),JSON.stringify(strip,null,2)+'\n');
fs.writeFileSync(path.resolve(root,'../../../src/renderer/rigs/sword_disciple_motion_metadata.js'),
  'export const STRIP = '+JSON.stringify(strip)+';\n');
fs.writeFileSync(path.join(out,'registration.json'),JSON.stringify({
  modelRunFrames:[3,5,8,10],runFramesPerSecond:5,runLayout:'direction-major',
  idleAndAttackSource:'../../sword-disciple-attack-sequence-review-v1/generated',
  runSource:'../../sword-disciple-run-cycle-review-v1/generated-moving',
  sourceMapping:mapping,retainedSourcePixelsOriginsBoundsScaleAndContactsExactly:true,
  shadowFacing:'Preserve horizontal idle footprint and attack registration; run headings match approved ordinary movement preview.'},null,2)+'\n');
console.log('Combined 8 idle + 32 run + 32 attack cells without changing source pixels, origins, bounds or physical scale.');
