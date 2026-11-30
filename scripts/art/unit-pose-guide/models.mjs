// Editable mannequin geometry in metres: +x forward, +y anatomical right, +z up.
export function machineGunnerProneModel(){
 const primitives=[];
 const ellipsoid=(center,radii,color)=>primitives.push({shape:'ellipsoid',center,radii,color:[...color]});
 const tube=(start,end,radius,color)=>primitives.push({shape:'tube',start,end,radius,color:[...color]});
const cloth=[205,36,185],boots=[100,70,43],skin=[216,164,120],metal=[62,65,64],gold=[205,158,58];
ellipsoid([.10,0,.22],[.4,.23,.13],cloth);ellipsoid([-.35,0,.19],[.24,.20,.12],cloth);
for(const side of [-1,1]){
 tube([-.35,side*.13,.19],[-.8,side*.18,.095],.105,cloth);tube([-.8,side*.18,.095],[-1.2,side*.22,.10],.077,cloth);ellipsoid([-1.29,side*.22,.115],[.14,.09,.11],boots);
}
tube([.27,.20,.27],[.4,.38,.075],.075,cloth);tube([.4,.38,.075],[.63,.12,.27],.065,cloth);
tube([.27,-.20,.27],[.53,-.34,.075],.075,cloth);tube([.53,-.34,.075],[.91,.12,.27],.065,cloth);
ellipsoid([.63,.12,.27],[.07,.06,.06],skin);ellipsoid([.91,.12,.27],[.07,.06,.06],skin);
ellipsoid([.52,-.015,.34],[.16,.14,.16],skin);ellipsoid([.50,-.015,.44],[.185,.165,.115],[77,67,51]);
tube([.50,-.015,.50],[.50,-.015,.66],.035,gold);
for(const side of [-1,1]){
 tube([.28,side*.20,.33],[-.29,-side*.17,.30],.025,gold);
 for(let i=0;i<13;i++){const t=i/12;const f=.28-.57*t,r=side*(.20-.37*t),z=.33-.03*t;tube([f-.012,r-.023,z],[f+.012,r+.023,z+.018],.012,gold);}
}
tube([.23,.12,.29],[.54,.12,.285],.05,[125,78,39]);tube([.53,.12,.285],[.83,.12,.28],.055,metal);tube([.82,.12,.28],[1.39,.12,.27],.032,metal);
for(let i=0;i<8;i++)ellipsoid([.84+i*.06,.092,.286],[.012,.012,.012],[15,17,18]);
for(const side of [-1,1])tube([1.14,.12,.275],[1.18,.12+side*.22,.015],.016,metal);
return {schemaVersion:1,name:'machine-gunner-prone',description:'Posed mannequin/loadout guide; not final sprite artwork or visual approval',units:'metres',anchor:[0,0,0],pixelsPerUnit:260,primitives};
}

const COLORS={cloth:[205,36,185],skin:[216,164,120],boots:[100,70,43],metal:[62,65,64],wood:[125,78,39],gold:[205,158,58],helmet:[77,67,51],launcher:[138,112,69]};
function scaleModel(model,scale){
 for(const p of model.primitives){
  for(const key of ['center','start','end','radii','size'])if(p[key])p[key]=p[key].map(v=>v*scale);
  if(p.radius)p.radius*=scale;
 }
 return model;
}
export function infantryGuideModel(kind,pose){
 if(!['rifleman','machine_gunner','panzerfaust'].includes(kind)||!['standing','prone'].includes(pose))throw Error('Unknown infantry guide model');
 if(pose==='prone'){
  const model=machineGunnerProneModel();model.name=kind+'-prone';
  if(kind==='machine_gunner')return model;
  const same=(a,b)=>a.every((v,i)=>v===b[i]);
  model.primitives=model.primitives.filter(p=>!same(p.color,COLORS.gold)&&!same(p.color,COLORS.metal)&&!same(p.color,COLORS.wood)&&!same(p.color,[15,17,18]));
  for(const p of model.primitives){
   if(same(p.color,COLORS.helmet)){p.color=[...COLORS.cloth];p.radii=[.19,.175,.10];}
   for(const key of ['center','start','end'])if(p[key])p[key][1]*=.90;
   if(p.radii)p.radii[1]*=.90;
  }
  model.primitives.push({shape:'tube',start:[.16,.11,.285],end:[.70,.11,.28],radius:.035,color:COLORS.wood},{shape:'tube',start:[.70,.11,.28],end:[1.25,.11,.27],radius:.016,color:COLORS.metal});
  if(kind==='panzerfaust')model.primitives.push({shape:'tube',start:[-.83,-.22,.38],end:[.26,-.22,.38],radius:.055,color:COLORS.launcher},{shape:'ellipsoid',center:[.35,-.22,.38],radii:[.18,.10,.10],color:COLORS.launcher});
  return scaleModel(model,1/1.1);
 }
 const primitives=[],ellipsoid=(center,radii,color)=>primitives.push({shape:'ellipsoid',center,radii,color:[...color]}),tube=(start,end,radius,color)=>primitives.push({shape:'tube',start,end,radius,color:[...color]});
 const {cloth,skin,boots,metal,wood,gold,helmet,launcher}=COLORS,burly=kind==='machine_gunner',width=burly?1.16:1;
 ellipsoid([0,0,1.15],[.15,.22*width,.31],cloth);ellipsoid([0,0,.89],[.16,.19*width,.17],cloth);
 for(const side of [-1,1]){
  const f=side*.06;tube([0,side*.13,.86],[f*.5,side*.14,.47],burly?.10:.085,cloth);tube([f*.5,side*.14,.47],[f,side*.15,.12],burly?.077:.067,cloth);ellipsoid([f+.06,side*.15,.10],[.15,.085,.10],boots);
 }
 ellipsoid([.01,0,1.59],[.14,.13,.16],skin);ellipsoid([0,0,1.72],[.17,.16,.11],burly?helmet:cloth);ellipsoid([.025,0,1.68],[.19,.18,.026],burly?helmet:cloth);
 if(burly)tube([0,0,1.80],[0,0,1.95],.028,gold);
 let hands;
 if(kind==='machine_gunner'){
  hands=[[.15,.14,.97],[.60,.14,.86]];
  tube([-.20,.14,1.05],[.22,.14,.95],.045,wood);tube([.22,.14,.95],[.50,.14,.89],.05,metal);tube([.50,.14,.89],[1.0,.14,.75],.03,metal);tube([.72,.14,.79],[.95,.14,.74],.015,metal);
  for(const front of [-1,1])for(const side of [-1,1])tube([front*.14,side*.2,1.40],[front*.14,-side*.17,.92],.025,gold);
 }else if(kind==='panzerfaust'){
  hands=[[.10,.29,.76],[-.02,-.25,.75]];
  tube([-.02,.29,1.13],[.14,.29,.68],.032,wood);tube([.14,.29,.68],[.30,.29,.20],.015,metal);
  tube([-.18,-.22,.74],[-.18,-.22,1.80],.055,launcher);ellipsoid([-.18,-.22,1.92],[.11,.11,.17],launcher);
 }else{
  hands=[[.14,.12,.99],[.43,.12,.79]];
  tube([-.10,.12,1.15],[.46,.12,.79],.032,wood);tube([.46,.12,.79],[.89,.12,.48],.015,metal);
 }
 for(let i=0;i<2;i++){
  const side=i===0?1:-1,elbow=[i?.22:.05,side*.30,1.02];
  tube([.02,side*.22*width,1.36],elbow,burly?.083:.07,cloth);tube(elbow,hands[i],burly?.073:.06,cloth);ellipsoid(hands[i],[.065,.052,.055],skin);
 }
 const model={schemaVersion:1,name:kind+'-standing',description:'Standing transport/rest pose guide, not a firing frame',units:'metres',anchor:[0,0,0],pixelsPerUnit:260,primitives};
 return burly?scaleModel(model,1.06):model;
}
export const GUIDE_PRESETS=Object.freeze(['mg-prone','rifleman-standing','rifleman-prone','machine-gunner-standing','machine-gunner-prone','panzerfaust-standing','panzerfaust-prone']);
export function guidePreset(name){
 if(name==='mg-prone')return machineGunnerProneModel();
 const match=name.match(/^(rifleman|machine-gunner|panzerfaust)-(standing|prone)$/);if(!match)throw Error('Unknown preset: '+name);
 return infantryGuideModel(match[1].replace('-','_'),match[2]);
}
