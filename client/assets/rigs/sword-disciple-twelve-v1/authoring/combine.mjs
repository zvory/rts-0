import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), rigs=path.dirname(root), check=process.argv.includes('--check');
const names=['sword-disciple-ready-motion-v1','sword-disciple-intermediate-candidate-v2','sword-disciple-intermediate-ene-ssw-candidate-v1'];
const sources=names.map(name=>({name,strip:JSON.parse(fs.readFileSync(`${rigs}/${name}/generated/strip.json`)),layers:Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,PNG.sync.read(fs.readFileSync(`${rigs}/${name}/generated/${l}.png`))]))}));
const bearings=[0,1,2,3,4,5,6,8,9,10,12,14],headings=['n','nne','ne','ene','e','ese','se','s','ssw','sw','w','nw'],states=['idle','ready','run3','run5','run8','run10','attack3','attack4','attack5','attack6'];
const width=160,height=192,crop=[16,0],columns=12,count=120,output=Object.fromEntries(['fixed','paint','neutral'].map(l=>[l,new PNG({width:1920,height:1920})])),mapping=[];
const frameState=i=>i<12?'idle':i<60?states[2+(i-12)%4]:i<108?states[6+Math.floor((i-60)/12)]:'ready';
const frameSlot=i=>i<12?i:i<60?Math.floor((i-12)/4):i<108?(i-60)%12:i-108;
const sourceIndex=(source,bearing,state)=>{
 if(source===0){const d=bearing/2;return state==='idle'?d:state==='ready'?72+d:state.startsWith('run')?8+d*4+states.indexOf(state)-2:40+(states.indexOf(state)-6)*8+d;}
 const d=sources[source].strip.frameDirections.slice(0,10).indexOf(bearing);assert(d>=0);return states.indexOf(state)*10+d;
};
const strip={...sources[0].strip,image:'/assets/rigs/sword-disciple-twelve-v1/generated/neutral.png',imageVersion:'sword-disciple-twelve-1',frameWidth:width,frameHeight:height,frameColumns:columns,frameCount:count,
 directional:{directionCount:16,storedDirections:bearings,firstFacing:-Math.PI/2,runFrames:4,runStart:12,firingStart:60,firingFrames:4,firingLayout:'phase-major',readyStart:108},frameDirections:[],frameOrigins:[],poseGeometry:{frameBounds:[]},groundContactPointsByFrame:[],groundContactFacingByFrame:[],teamPaint:{baseImage:'/assets/rigs/sword-disciple-twelve-v1/generated/fixed.png',paintImage:'/assets/rigs/sword-disciple-twelve-v1/generated/paint.png'}};
for(let i=0;i<count;i++){
 const slot=frameSlot(i),bearing=bearings[slot],state=frameState(i),source=bearing%2===0?0:[1,5].includes(bearing)?1:2,old=sourceIndex(source,bearing,state),s=sources[source],ox=old%s.strip.frameColumns*192,oy=Math.floor(old/s.strip.frameColumns)*192,dx=i%columns*width,dy=Math.floor(i/columns)*height;
 for(const layer of Object.keys(output)){
  const p=s.layers[layer],dest=output[layer];
  for(let y=0;y<192;y++)for(let x=0;x<192;x++){
   const a=((oy+y)*p.width+ox+x)*4,inside=x>=crop[0]&&x<crop[0]+width&&y>=crop[1]&&y<crop[1]+height;
   if(!inside){assert.equal(p.data[a+3],0,`Visible crop ${s.name}/${old}/${layer}/${x},${y}`);continue;}
   const b=((dy+y-crop[1])*dest.width+dx+x-crop[0])*4;p.data.copy(dest.data,b,a,a+4);
  }
 }
 const bounds=s.strip.poseGeometry.frameBounds[old];
 strip.frameDirections.push(bearing);strip.frameOrigins.push(s.strip.frameOrigins[old].map((v,j)=>v-crop[j]));strip.poseGeometry.frameBounds.push({...bounds,x:bounds.x-crop[0],y:bounds.y-crop[1]});
 strip.groundContactPointsByFrame.push(s.strip.groundContactPointsByFrame[old]);strip.groundContactFacingByFrame.push(s.strip.groundContactFacingByFrame[old]);
 mapping.push({frame:i,heading:headings[slot],bearing,state,source:s.name,sourceFrame:old,cropOffset:crop});
}
const products=Object.fromEntries(Object.entries(output).map(([l,p])=>[`generated/${l}.png`,PNG.sync.write(p)]));
products['generated/strip.json']=Buffer.from(JSON.stringify(strip,null,2)+'\n');products['generated/registration.json']=Buffer.from(JSON.stringify({cropOffset:crop,losslessVisiblePixelCrop:true,sourceMapping:mapping},null,2)+'\n');
products['../../../src/renderer/rigs/sword_disciple_twelve_metadata.js']=Buffer.from('export const STRIP = '+JSON.stringify(strip)+';\n');
for(const [file,data]of Object.entries(products)){const p=path.resolve(root,file);if(check)assert.deepEqual(fs.readFileSync(p),data,file);else{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);}}
console.log(`${check?'Verified':'Built'}120 cells; approved80 +40, lossless visible pixels, 1920x1920, no estimator fallback`);
