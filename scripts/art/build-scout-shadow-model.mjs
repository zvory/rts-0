import fs from 'node:fs';
import crypto from 'node:crypto';
import {modelTriangles}from './unit-pose-guide/geometry.mjs';
const root='client/assets/rigs/kriegsia-scout-sixteen-v1',file=`${root}/references/body/posed-model.json`;
const body=JSON.parse(fs.readFileSync(file));
const groups=[
 ['running-gear',p=>/^(chassis|tire-|hub-|bumper-|front-fender|rear-fender)/.test(p.id)],
 ['body-shell',p=>/^(floor|hood|nose-grille|left-side|right-side|rear-panel|front-headlight|open-rear-wood-floor)$/.test(p.id)],
 ['cabin',p=>/^(windshield|front-seat|front-seat-back|steering-wheel)$/.test(p.id)],
];
const parts=groups.map(([id,predicate])=>{
 const primitives=body.primitives.filter(predicate);if(!primitives.length)throw Error(`Empty shadow group ${id}`);
 const points=modelTriangles({...body,primitives}).flatMap(t=>t.points),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}
 const clean=n=>Math.round(n*1e6)/1e6;
 return{id,group:'body',center:lo.map((n,k)=>clean((n+hi[k])/2)),size:lo.map((n,k)=>clean(hi[k]-n)),yaw:0,pitch:0,sourcePrimitiveIds:primitives.map(p=>p.id)};
});
const contact=body.primitives.find(p=>p.id==='chassis');
const model={schemaVersion:1,units:'metres',purpose:'Three conservative body-only boxes derived from the actual scout generation model. No gun or pole shadow.',source:{file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')},contact:{center:contact.center,size:contact.size},parts};
const runtime={contact:model.contact,parts:parts.map(({id,group,center,size,yaw,pitch})=>({id,group,center,size,yaw,pitch}))};
const outputs=new Map([[`${root}/shadow-model.json`,JSON.stringify(model,null,2)+'\n'],['client/src/renderer/rigs/scout_shadow_metadata.js','// Generated from the scout BODY pose model by scripts/art/build-scout-shadow-model.mjs.\nexport const SCOUT_SHADOW_MODEL = '+JSON.stringify(runtime,null,2)+';\n']]);
for(const[path,text]of outputs)if(process.argv.includes('--check')){if(fs.readFileSync(path,'utf8')!==text)throw Error(`Stale shadow model: ${path}`);}else fs.writeFileSync(path,text);
console.log(JSON.stringify({boxes:parts.length,sourcePrimitiveCounts:parts.map(p=>p.sourcePrimitiveIds.length),weaponShadows:false}));
