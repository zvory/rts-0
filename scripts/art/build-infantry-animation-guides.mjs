import fs from 'node:fs';import crypto from 'node:crypto';import {PNG} from 'pngjs';
import {HEADINGS,renderGuide} from './unit-pose-guide/geometry.mjs';import {animationPoseModel,ANIMATION_ROLES} from './infantry-animation-poses.mjs';
const check=process.argv.includes('--check');
const put=(file,bytes)=>{if(check){if(!fs.readFileSync(file).equals(Buffer.from(bytes)))throw Error('Stale guide '+file);}else fs.writeFileSync(file,bytes);};
const root=new URL('../../client/assets/rigs/infantry-animation-55-v1/',import.meta.url),size=384,ppu=85,hash=b=>crypto.createHash('sha256').update(b).digest('hex'),manifest={camera:{elevationAboveGround:55,tiltFromVertical:35},headingOrder:HEADINGS,units:{},poseSourceSha256:hash(fs.readFileSync(new URL('./infantry-animation-poses.mjs',import.meta.url))),rebuildGeneratorSha256:hash(Buffer.concat(['./build-infantry-animation-guides.mjs','./infantry-animation-poses.mjs','./unit-pose-guide/models.mjs','./unit-pose-guide/geometry.mjs'].map(file=>fs.readFileSync(new URL(file,import.meta.url)))))};
for(const[unit,roles]of Object.entries(ANIMATION_ROLES)){
 const rows=Math.ceil(roles.length/4),models=roles.map(role=>animationPoseModel(unit,role));
 models.forEach((m,i)=>put(new URL(`references/models/${unit}-${roles[i]}.json`,root),JSON.stringify(m,null,2)+'\n'));
 manifest.units[unit]={roles,columns:4,rows,cellSize:size,pixelsPerUnit:ppu,views:[]};
 for(const heading of HEADINGS){const png=new PNG({width:size*4,height:size*rows}),frames=[];
  models.forEach((model,i)=>{const v=renderGuide(model,{heading,size,pixelsPerUnit:ppu,padding:8,elevationAboveGround:55});PNG.bitblt(v.png,png,0,0,size,size,i%4*size,Math.floor(i/4)*size);frames.push({role:roles[i],anchor:[size/2,size*470/1024],bounds:v.bounds,projectedForward:v.projectedForward});});
  const file=`references/guides/${unit}-${heading}.png`,bytes=PNG.sync.write(png);put(new URL(file,root),bytes);manifest.units[unit].views.push({heading,file,sha256:hash(bytes),frames});
 }
}
put(new URL('references/guide-manifest.json',root),JSON.stringify(manifest,null,2)+'\n');console.log(check?'48 geometry sheets verified':'48 geometry sheets written');
