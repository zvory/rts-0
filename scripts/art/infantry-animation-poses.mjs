import {infantryGuideModel} from './unit-pose-guide/models.mjs';
export const ANIMATION_ROLES={
 rifleman:['idle','ready','run-1','run-2','run-3','run-4','run-5','run-6','raise-low','raise-mid','raise-high','aim','shot','recoil','bolt','lower'],
 panzerfaust:['idle','rifle-aim','run-1','run-2','run-3','run-4','run-5','run-6','equip-reach','equip-unsling','equip-shoulder','launcher-aim','launcher-release','launcher-recover','launcher-stow','rifle-shot'],
 machine_gunner:['idle','run-1','run-2','run-3','run-4','run-5','run-6','lower','kneel-bipod','half-prone','prone-aim','prone-shot','trench-raise','trench-bipod','trench-aim','trench-shot'],
};
const metal=[62,65,64],wood=[125,78,39],skin=[216,164,120],cloth=[205,36,185],launcher=[138,112,69];
const same=(a,b)=>a.every((v,i)=>v===b[i]);
export function animationPoseModel(unit,role){
 let model=infantryGuideModel(unit,'standing');
 if(unit==='machine_gunner'&&['half-prone','prone-aim','prone-shot','prone-recover'].includes(role)){
  model=infantryGuideModel(unit,'prone');
  if(role==='half-prone')for(const p of model.primitives)for(const key of ['center','start','end'])if(p[key]){p[key][0]*=.78;p[key][2]+=.18*Math.max(0,(p[key][0]+1.3)/2.7);}
  if(role==='prone-shot'||role==='prone-recover')for(const p of model.primitives)for(const key of ['center','start','end'])if(p[key]&&p[key][0]>.2)p[key][0]-=role==='prone-shot'?.035:.016;
 }else if(role.startsWith('run-')){
  const phase=(Number(role.slice(4))-1)*Math.PI/3;
  for(let leg=0;leg<2;leg++){
   const angle=Math.sin(phase+leg*Math.PI)*.65;
   for(const p of model.primitives.slice(2+leg*3,5+leg*3))for(const key of ['center','start','end'])if(p[key]){const v=p[key],d=.86-v[2];v[0]+=Math.sin(angle)*d;v[2]=.86-Math.cos(angle)*d;if(v[2]<.5){const lift=.14*Math.max(0,Math.cos(phase+leg*Math.PI));v[2]+=lift;v[0]-=lift*.6;}}
  }
  for(const p of model.primitives.slice(8))for(const key of ['center','start','end'])if(p[key]){p[key][0]+=.035;p[key][2]+=.025*Math.cos(phase*2);}
 }else{
  const mg=unit==='machine_gunner',pf=unit==='panzerfaust';
  const aimed=mg?role.startsWith('trench-'):pf?['rifle-aim','rifle-shot'].includes(role):['ready','raise-low','raise-mid','raise-high','aim','shot','recoil','bolt','lower'].includes(role);
  const equipped=pf&&role.startsWith('launcher-')||pf&&role.startsWith('equip-');
  if(aimed||equipped){
   model.primitives.splice(-6);
   model.primitives=model.primitives.filter(p=>!same(p.color,metal)&&!same(p.color,wood)&&!(equipped&&same(p.color,launcher)));
   let z=1.42;
   if(role==='raise-low'||role==='lower'||role==='equip-reach')z=1.05;
   if(role==='raise-mid'||role==='equip-unsling'||role==='trench-raise')z=1.22;
   const t=(start,end,radius,color)=>model.primitives.push({shape:'tube',start,end,radius,color});
   const hand=(center)=>model.primitives.push({shape:'ellipsoid',center,radii:[.065,.052,.055],color:skin});
   const recoil=['shot','recoil','rifle-shot','launcher-release','launcher-recover','trench-shot'].includes(role)?-.035:0;
   const gunColor=equipped?launcher:metal;
   t([-.10+recoil,.12,z],[.36+recoil,.12,z],equipped?.055:.035,equipped?launcher:wood);
   t([.36+recoil,.12,z],[mg?1.0:.91+recoil,.12,z],equipped?.055:mg?.033:.016,gunColor);
   if(equipped)model.primitives.push({shape:'ellipsoid',center:[.99+recoil,.12,z],radii:[.17,.11,.11],color:launcher});
   for(const side of [-1,1]){const end=[side===1?.22:.62,.12,z-.04],elbow=[.10,side*.31,z-.25];t([.02,side*.22,1.36],elbow,.07,cloth);t(elbow,end,.06,cloth);hand(end);}
   if(mg)for(const side of [-1,1])t([.78,.12,z],[.84,.12+side*.18,z-.27],.015,metal);
  }
  if(mg&&['lower','kneel-bipod','rise'].includes(role)){
   const compression=role==='kneel-bipod'?.57:.78;
   for(const p of model.primitives)for(const key of ['center','start','end'])if(p[key]){p[key][2]*=compression;p[key][0]+=(1-compression)*.2;}
  }
 }
 model.name=unit+'-'+role;model.description='Animation pose geometry reference; appearance approval is separate';
 return model;
}
