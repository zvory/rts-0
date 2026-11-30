import fs from 'node:fs';
import {modelTriangles,renderGuide} from './unit-pose-guide/geometry.mjs';
import {PNG} from 'pngjs';
const dir=new URL('../../client/assets/rigs/anti-tank-pair-candidate-v1/references/',import.meta.url),write=(n,v)=>fs.writeFileSync(new URL(n,dir),v);
const paint=[204,30,162],steel=[65,71,79],rubber=[30,32,36],hub=[105,112,121];
const parts=[];
function box(id,center,size,color,group='carriage',yaw=0){parts.push({shape:'box',id,center,size,color,group,yaw});}
function tube(id,start,end,radius,color,group='carriage'){parts.push({shape:'tube',id,start,end,radius,color,group});}
// Metres, x forward, y right, z up. The axle midpoint is the ground anchor.
box('axle-frame',[0,0,.57],[.62,1.2,.23],paint);
tube('axle',[0,-.87,.52],[0,.87,.52],.095,steel);
for(const s of [-1,1]){
 tube(`tire-${s}`,[0,s*.76-.13,.52],[0,s*.76+.13,.52],.52,rubber);
 tube(`rim-${s}`,[0,s*.76-.145,.52],[0,s*.76+.145,.52],.32,steel);
 tube(`hub-${s}`,[0,s*.76-.17,.52],[0,s*.76+.17,.52],.14,hub);
 box(`cradle-upright-${s}`,[-.08,s*.29,.88],[.4,.16,.56],paint);
 tube(`trunnion-${s}`,[-.02,s*.26,1.05],[-.02,s*.43,1.05],.14,steel);
}
box('breech',[-.41,0,1.1],[.72,.5,.46],paint,'recoil');
box('breech-block',[-.81,0,1.1],[.08,.34,.31],steel,'recoil');
tube('barrel',[-.04,0,1.12],[2.5,0,1.12],.085,steel,'recoil');
tube('barrel-root',[-.02,0,1.12],[.92,0,1.12],.15,steel,'recoil');
for(const s of [-1,1])tube(`recoil-cylinder-${s}`,[-.38,s*.19,1.16],[.95,s*.19,1.16],.09,steel,'recoil');
// Open muzzle brake: four walls rather than a solid capped cylinder.
box('brake-top',[2.56,0,1.23],[.35,.25,.05],steel,'recoil');
box('brake-bottom',[2.56,0,1.01],[.35,.25,.05],steel,'recoil');
for(const s of [-1,1])box(`brake-side-${s}`,[2.56,s*.11,1.12],[.35,.035,.2],steel,'recoil');
box('muzzle-interior',[2.4,0,1.12],[.015,.18,.17],[12,13,15],'recoil');
tube('elevation-handwheel',[-.28,.44,.91],[-.28,.5,.91],.17,steel);
const pivots={left:[-.24,-.31,.59],right:[-.24,.31,.59]};
for(const [name,s] of [['left',-1],['right',1]]){
 const group='trail-'+name;
 tube(name+'-hinge',[-.24,s*.31,.46],[-.24,s*.31,.72],.13,steel);
 // Local trail geometry points aft; assembly rotates at the actual hinge.
 box(name+'-beam',[-1.06,0,-.19],[2.12,.16,.2],paint,group);
 box(name+'-spade',[-2.14,0,-.48],[.3,.48,.11],steel,group);
 box(name+'-spade-upright',[-2.08,0,-.34],[.12,.34,.31],steel,group);
 tube(name+'-handle-a',[-1.44,-.06,-.08],[-1.44,-.06,.03],.025,steel,group);
 tube(name+'-handle-b',[-1.16,-.06,-.08],[-1.16,-.06,.03],.025,steel,group);
 tube(name+'-handle',[-1.44,-.06,.03],[-1.16,-.06,.03],.025,steel,group);
}
const rig={name:'anti-tank-gun-model-candidate-v2',units:'metres',axes:'+x forward, +y right, +z up',camera:{elevationAboveGround:55,tiltFromVertical:35},dimensions:{wheelDiameter:1.04,barrelBoreAxisHeight:1.12},pivots,setup:{closedAngleDegrees:0,openAngleDegrees:30},parts};
write('rig.json',JSON.stringify(rig,null,2));
function assembled(t){return {schemaVersion:1,name:rig.name,units:'metres',anchor:[0,0,0],pixelsPerUnit:150,primitives:parts.map(p=>{
 if(!p.group.startsWith('trail-'))return p;
 const name=p.group.slice(6),sign=name==='left'?1:-1,a=sign*t*Math.PI/6,pivot=pivots[name];
 const transform=v=>[pivot[0]+v[0]*Math.cos(a)-v[1]*Math.sin(a),pivot[1]+v[0]*Math.sin(a)+v[1]*Math.cos(a),pivot[2]+v[2]];
 return p.shape==='tube'?{...p,start:transform(p.start),end:transform(p.end)}:{...p,center:transform(p.center),yaw:(p.yaw||0)+a};
 })};}
const model=assembled(1);write('model.json',JSON.stringify(model,null,2));
for(const heading of ['ne','sw','north','east'])write(`guide-${heading}.png`,PNG.sync.write(renderGuide(model,{heading,size:1024,pixelsPerUnit:150}).png));
write('guide-folded-ne.png',PNG.sync.write(renderGuide(assembled(0),{heading:'ne',size:1024,pixelsPerUnit:150}).png));
// Portable glTF: separately named mesh nodes parented to real setup/recoil pivots.
const chunks=[],views=[],accessors=[],meshes=[],nodes=[],materials=[];let byteOffset=0;
function acc(values,type){const b=Buffer.from(new Float32Array(values).buffer);chunks.push(b);views.push({buffer:0,byteOffset,byteLength:b.length});byteOffset+=b.length;const a={bufferView:views.length-1,componentType:5126,count:values.length/3,type};if(type==='VEC3'){a.min=[0,1,2].map(k=>Math.min(...values.filter((_,i)=>i%3===k)));a.max=[0,1,2].map(k=>Math.max(...values.filter((_,i)=>i%3===k)));}accessors.push(a);return accessors.length-1;}
const root=nodes.push({name:'anti-tank-gun',children:[]})-1;
const groups={};for(const group of ['carriage','recoil','trail-left','trail-right']){
 const name=group.slice(6),trail=group.startsWith('trail-'),angle=trail?(name==='left'?1:-1)*Math.PI/6:0;
 groups[group]=nodes.push({name:group,children:[],translation:trail?pivots[name]:[0,0,0],rotation:[0,0,Math.sin(angle/2),Math.cos(angle/2)]})-1;nodes[root].children.push(groups[group]);
}
for(const p of parts){const tri=modelTriangles({schemaVersion:1,primitives:[p]}),positions=[],normals=[];
 for(const t of tri){const [a,b,c]=t.points,u=b.map((v,i)=>v-a[i]),v=c.map((x,i)=>x-a[i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],len=Math.hypot(...n)||1;positions.push(...a,...b,...c);for(let i=0;i<3;i++)normals.push(...n.map(x=>x/len));}
 const key=p.color.join(','),mi=materials.findIndex(m=>m.name===key);let material=mi;if(mi<0){material=materials.length;materials.push({name:key,pbrMetallicRoughness:{baseColorFactor:[...p.color.map(x=>x/255),1],metallicFactor:.05,roughnessFactor:.8},doubleSided:true});}
 meshes.push({name:p.id,primitives:[{attributes:{POSITION:acc(positions,'VEC3'),NORMAL:acc(normals,'VEC3')},material}]});
 const ni=nodes.push({name:p.id,mesh:meshes.length-1})-1;nodes[groups[p.group]].children.push(ni);
}
// glTF Y-up root conversion from authored Z-up.
nodes[root].rotation=[-Math.SQRT1_2,0,0,Math.SQRT1_2];
const gltf={asset:{version:'2.0',generator:'anti-tank editable geometry authoring'},scene:0,scenes:[{nodes:[root]}],nodes,meshes,materials,buffers:[{byteLength:byteOffset,uri:'data:application/octet-stream;base64,'+Buffer.concat(chunks).toString('base64')}],bufferViews:views,accessors};
write('anti-tank-gun.gltf',JSON.stringify(gltf));
write('README.txt','Editable 3D MODEL CANDIDATE, not approved art.\nOpen anti-tank-gun.gltf in Blender or another glTF editor. Named carriage, recoil, trail-left and trail-right nodes retain separate geometry and trail hinge pivots.\nFrom the repository root edit scripts/art/build-at-gun-model.mjs and run node scripts/art/build-at-gun-model.mjs to regenerate the rig, glTF and four 55-degree orthographic views.\nTrail rotations run from zero (folded) to +30 / -30 degrees about local Z (deployed). No setup or firing animation clips authored yet.\nDimensions are proposed proportions for review, not a historical weapon specification.\n');
console.log(JSON.stringify({parts:parts.length,meshes:meshes.length,triangles:modelTriangles(model).length,output:dir.pathname}));
