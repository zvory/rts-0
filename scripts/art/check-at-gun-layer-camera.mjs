import fs from 'node:fs';
import {PNG} from 'pngjs';
import {extractCell,pointStats} from './infantry-static-review-pixels.mjs';
const root='client/assets/rigs/anti-tank-pair-candidate-v2',png=PNG.sync.read(fs.readFileSync(root+'/sources/layers.png'));
const expected=-Math.atan(Math.sin(55*Math.PI/180))*180/Math.PI,measurements=[];
for(let d=0;d<2;d++){
 const cell=extractCell(png,{columns:3,rows:2,column:2,row:d}),angle=d===0?-Math.PI/4:3*Math.PI/4;
 const axis=[Math.cos(angle),Math.sin(angle)*Math.sin(55*Math.PI/180)];
 const projection=p=>(p%cell.w)*axis[0]+Math.floor(p/cell.w)*axis[1];
 const values=cell.core.map(projection),low=Math.min(...values),high=Math.max(...values);
 const forwardHalf=cell.core.filter(p=>projection(p)>low+(high-low)*.5),stats=pointStats(forwardHalf,cell.w);
 const error=(stats.principalAngleDegrees-expected+270)%180-90;
 measurements.push({heading:['ne','sw'][d],expectedBarrelAxisDegrees:expected,sourceBarrelAxisDegrees:stats.principalAngleDegrees,errorDegrees:error});
 if(Math.abs(error)>3)throw Error('Barrel projection deviates from guide: '+JSON.stringify(measurements.at(-1)));
}
const bytes=Buffer.from(JSON.stringify({camera:{elevationAboveGround:55,tiltFromVertical:35},method:'Principal axis of the isolated forward barrel half; independent check of guide projection, not visual approval or a full camera reconstruction.',toleranceDegrees:3,measurements},null,2)+'\n');
const file=root+'/generated/camera-registration.json';
if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale camera registration');}else fs.writeFileSync(file,bytes);
console.log(JSON.stringify({barrelAxisErrorsDegrees:measurements.map(m=>m.errorDegrees)}));
