import fs from 'node:fs';
import {PNG} from 'pngjs';
import {pose} from './build-at-gun-pair-guides.mjs';
import {projectPoint} from './unit-pose-guide/geometry.mjs';
import {STRIP} from '../../client/src/renderer/rigs/anti_tank_layered_candidate_metadata.js';
const ppm=14,rig=JSON.parse(fs.readFileSync('client/assets/rigs/anti-tank-pair-candidate-v1/references/rig.json'));
const atlas=PNG.sync.read(fs.readFileSync('client'+STRIP.image));
function rasterFoot(frame,part){
 const d=STRIP.frameDirections[frame],heading=['ne','sw'][d],point=projectPoint(part.center,{heading,size:192,pixelsPerUnit:28});
 point[1]+=96-192*470/1024;
 const candidates=[],excluded=[];
 for(let y=Math.max(0,Math.floor(point[1]-10));y<Math.min(192,Math.ceil(point[1]+10));y++)for(let x=Math.max(0,Math.floor(point[0]-10));x<Math.min(192,Math.ceil(point[0]+10));x++){
  const i=((Math.floor(frame/7)*192+y)*atlas.width+frame%7*192+x)*4,[r,g,b,a]=atlas.data.subarray(i,i+4);
  (a>180&&Math.max(r,g,b)<140&&Math.max(r,g,b)-Math.min(r,g,b)<25?candidates:excluded).push({x,y});
 }
 if(!candidates.length||!excluded.length)throw Error('Missing raster foot landmark '+frame+'/'+part.id);
 const scored=candidates.map(p=>({...p,distance:Math.min(...excluded.map(q=>Math.hypot(p.x-q.x,p.y-q.y)))}));
 const best=scored.toSorted((a,b)=>b.distance-a.distance||Math.hypot(a.x-point[0],a.y-point[1])-Math.hypot(b.x-point[0],b.y-point[1]))[0];
 const x=(best.x-96)*.5,y=(best.y-96)*.5/Math.sin(55*Math.PI/180),angle=-Math.PI/4+d*Math.PI;
 return {id:part.id+'-raster-contact',x:x*Math.cos(angle)+y*Math.sin(angle),y:-x*Math.sin(angle)+y*Math.cos(angle),rx:.55,ry:.55,sourceFrame:frame,sourcePoint:[best.x,best.y],interiorRadiusTexels:best.distance};
}
const frames=Array.from({length:STRIP.frameCount},(_,frame)=>{
 const d=STRIP.frameDirections[frame],opening=frame<2?0:frame<4?1:frame<20?(frame-4-d*8)/7:1;
 const model=pose(opening,0),feet=[],rasterFeet=[],slopedTrails=[],spades=[];
 for(const name of ['left','right']){
  const foot=model.primitives.find(p=>p.id===name+'-spade'),beam=model.primitives.find(p=>p.id===name+'-beam'),hinge=rig.pivots[name];
  if(!foot||!beam||!hinge)throw Error('Missing modeled support contact');
  feet.push({id:name+'-foot',x:foot.center[0]*ppm,y:foot.center[1]*ppm,rx:foot.size[0]*ppm*.24,ry:foot.size[1]*ppm*.24});
  rasterFeet.push(rasterFoot(frame,foot));
  const dx=hinge[0]-foot.center[0],dy=hinge[1]-foot.center[1],dz=hinge[2]-.07,horizontal=Math.hypot(dx,dy);
  slopedTrails.push({id:name+'-beam',center:[(hinge[0]+foot.center[0])*ppm/2,(hinge[1]+foot.center[1])*ppm/2,(hinge[2]+.07)*ppm/2],size:[Math.hypot(horizontal,dz)*ppm,beam.size[1]*ppm,beam.size[2]*ppm],yaw:Math.atan2(dy,dx),pitch:Math.atan2(dz,horizontal)});
  spades.push({id:name+'-grounded-spade',center:[foot.center[0]*ppm,foot.center[1]*ppm,.035*ppm],size:[foot.size[0]*ppm,foot.size[1]*ppm,.07*ppm],yaw:foot.yaw||0});
 }
 return {feet,rasterFeet,slopedTrails,spades};
});
const file='client/src/renderer/rigs/anti_tank_grounding_geometry.js',bytes=Buffer.from('// Derived from the accepted 3D model; authoring-only grounding comparisons.\nexport const GROUNDING_GEOMETRY = '+JSON.stringify(frames)+';\n');
if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale grounding geometry');}else fs.writeFileSync(file,bytes);
console.log(JSON.stringify({frames:frames.length,feetPerFrame:2,slopedTrailsPerFrame:2}));
