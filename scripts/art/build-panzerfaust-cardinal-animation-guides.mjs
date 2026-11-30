import fs from 'node:fs';
import {PNG} from 'pngjs';
import {renderGuide} from './unit-pose-guide/geometry.mjs';
import {animationPoseModel} from './infantry-animation-poses.mjs';
const root='client/assets/rigs/panzerfaust-cardinal-animations-v1/references',headings=['north','east','south','west'],size=512,ppu=120;
const roles={run:['right-contact','right-pass','left-contact','left-pass'],rifle:['raise','aim','recoil','bolt'],launcher:['reach','shoulder','release','recover']};
function modelFor(activity,slot){
 if(activity==='run'){
  // Same original anatomy, with four evenly spaced gait phases, never per-cell fitting.
  const model=animationPoseModel('panzerfaust','idle'),phase=slot*Math.PI/2;
  for(let leg=0;leg<2;leg++){const angle=Math.cos(phase+leg*Math.PI)*.65;for(const p of model.primitives.slice(2+leg*3,5+leg*3))for(const key of ['center','start','end'])if(p[key]){const v=p[key],d=.86-v[2];v[0]+=Math.sin(angle)*d;v[2]=.86-Math.cos(angle)*d;if(v[2]<.5){const lift=.14*Math.max(0,Math.sin(phase+leg*Math.PI));v[2]+=lift;v[0]-=lift*.6;}}}
  for(const p of model.primitives.slice(8))for(const key of ['center','start','end'])if(p[key]){p[key][0]+=.035;p[key][2]+=.025*Math.cos(phase*2);}
  return model;
 }
 if(activity==='launcher')return animationPoseModel('panzerfaust',['equip-reach','equip-shoulder','launcher-release','launcher-recover'][slot]);
 const model=animationPoseModel('panzerfaust',slot===2?'rifle-shot':'rifle-aim');
 if(slot===0){for(const p of model.primitives.slice(-11))for(const key of ['center','start','end'])if(p[key])p[key][2]-=.18;}
 if(slot===3){const arm=model.primitives.at(-2);if(arm?.end){arm.end=[.20,.18,1.38];}const hand=model.primitives.at(-1);if(hand?.center)hand.center=[.20,.18,1.38];}
 return model;
}
const manifest={status:'geometry-guides-not-art-approval',headings,roles,camera:{elevationAboveGround:55,tiltFromVertical:35},pixelsPerMetre:ppu,cellSize:size,anchor:[256,size*470/1024],sheets:{}};
for(const [activity,activityRoles]of Object.entries(roles)){const sheet=new PNG({width:size*4,height:size*4});const cells=[];for(let row=0;row<4;row++)for(let col=0;col<4;col++){const model=modelFor(activity,col);fs.writeFileSync(`${root}/models/${activity}-${activityRoles[col]}.json`,JSON.stringify(model,null,2));const view=renderGuide(model,{heading:headings[row],size,pixelsPerUnit:ppu,padding:8,elevationAboveGround:55});PNG.bitblt(view.png,sheet,0,0,size,size,col*size,row*size);cells.push({row,column:col,heading:headings[row],role:activityRoles[col],bounds:view.bounds});}fs.writeFileSync(`${root}/${activity}-guide.png`,PNG.sync.write(sheet));manifest.sheets[activity]=cells;}
fs.writeFileSync(root+'/guide-manifest.json',JSON.stringify(manifest,null,2));
