import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
const out=fileURLToPath(new URL('.',import.meta.url));
const rigs=fileURLToPath(new URL('../../',import.meta.url));
const base=rigs+'sword-disciple-eight-candidate-v1/references/kinemiq/KinemIQ_Mannequin.glb';
const clips=rigs+'sword-disciple-ready-candidate-v1/references/';
const v=(x,y,z)=>new T.Vector3(x,y,z);
async function load(file, strip=false){
 let b=fs.readFileSync(file);
 if(strip){
  const n=b.readUInt32LE(12), j=JSON.parse(b.subarray(20,20+n));
  delete j.images;delete j.textures;delete j.samplers;
  j.materials=j.materials.map(()=>({}));
  const json=JSON.stringify(j), size=Math.ceil(json.length/4)*4;
  const head=Buffer.alloc(20+size,32);
  b.copy(head,0,0,20);
  head.writeUInt32LE(size,12); head.write(json,20);
  b=Buffer.concat([head,b.subarray(20+n)]);b.writeUInt32LE(b.length,8);
 }
 return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
}
async function pose(clip, time){
 const body=(await load(base,true)).scene;
 const anim=(await load(clips+clip+'.glb')).animations[0];
 const mixer=new T.AnimationMixer(body);
 mixer.clipAction(anim).play(); mixer.setTime(time);
 body.updateMatrixWorld(true);
 return body;
}
const p=(scene,name)=>scene.getObjectByName(name).getWorldPosition(v());
if(process.argv.includes('--inspect')){
 for(const name of ['Idle_relaxed','Idle_with_a_sword','Sword_slash']){
  const body=await pose(name,0.1);
  body.traverse(o=>{if(o.isBone&&/upperarm|lowerarm|hand|Head|spine|pelvis|foot|ball|clavicle|thigh|calf|middle_01|index_01/i.test(o.name)) console.log(o.name,p(body,o.name).toArray().map(x=>x.toFixed(3)).join(' '));if(o.isMesh)console.log(o.name,o.geometry.attributes.position.count);});
 }
}

const iron='#1b242c', steel='#3d4a55', edge='#b62b88', gold='#e650af', dark='#18222a';
const team='#eb27b4', red='#8b2434', silk='#db3e49', pale='#c8e5e4', jade='#57cdc3';
const up=v(0,1,0), front=v(0,0,1);
const mid=(a,b,t=.5)=>a.clone().lerp(b,t);
function aim(scene,bone,child,target){
 const joint=scene.getObjectByName(bone);
 const dir=p(scene,child).sub(p(scene,bone)).normalize();
 const goal=target.clone().sub(p(scene,bone)).normalize();
 const world=new T.Quaternion().setFromUnitVectors(dir,goal).multiply(joint.getWorldQuaternion(new T.Quaternion()));
 joint.quaternion.copy(joint.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(world));
 scene.updateMatrixWorld(true);
}
function solveLimb(body,a,b,c,wrist,pole){
 const shoulder=p(body,a), upper=p(body,b).distanceTo(shoulder), fore=p(body,c).distanceTo(p(body,b));
 const reach=wrist.clone().sub(shoulder), distance=reach.length();
 if(distance>upper+fore)throw Error('Unreachable joint '+c+' '+distance);
 const axis=reach.normalize();
 const along=(upper**2-fore**2+distance**2)/(2*distance);
 const bend=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize();
 const elbow=shoulder.clone().addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(upper**2-along**2));
 aim(body,a,b,elbow);aim(body,b,c,wrist);
 const solvedUpper=p(body,a).distanceTo(p(body,b));
 const solvedFore=p(body,b).distanceTo(p(body,c));
 const wristError=p(body,c).distanceTo(wrist);
 if(Math.abs(solvedUpper-upper)>1e-6||Math.abs(solvedFore-fore)>1e-6||wristError>1e-6){
  throw Error('Limb length or target position changed at '+c);
 }
 console.log(c,{upper,solvedUpper,fore,solvedFore,wristError});
}
function orientGrip(body,side,axis,knuckles){
 const hand=body.getObjectByName('hand_'+side);
 const origin=p(body,hand.name);
 const forward=p(body,'middle_01_'+side).sub(origin).normalize();
 const across=p(body,'index_01_'+side).sub(p(body,'pinky_01_'+side)).normalize();
 const basis=(a,b)=>{
  const y=b.clone().addScaledVector(a,-a.dot(b)).normalize();
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(a,y,a.clone().cross(y)));
 };
 const world=basis(knuckles,axis).multiply(basis(forward,across).invert()).multiply(hand.getWorldQuaternion(new T.Quaternion()));
 hand.quaternion.copy(hand.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(world));
 body.updateMatrixWorld(true);
}
function kit(scene){
 function add(name,geometry,pos,color,rotation){
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.52,metalness:0,side:T.DoubleSide,flatShading:true}));
  mesh.name=name;mesh.position.copy(pos);if(rotation)mesh.quaternion.copy(rotation);
  scene.add(mesh);return mesh;
 }
 function orb(name,pos,scale,color,rotation){
  const mesh=add(name,new T.SphereGeometry(1,12,8),pos,color,rotation);mesh.scale.set(...scale);return mesh;
 }
 function rod(name,a,b,r1,r2,color,sides=10){
  const delta=b.clone().sub(a);
  return add(name,new T.CylinderGeometry(r2,r1,delta.length(),sides),mid(a,b),color,new T.Quaternion().setFromUnitVectors(up,delta.normalize()));
 }
 function plate(name,pos,outline,depth,color,rotation,bevel=.012){
  const shape=new T.Shape(outline.map(([x,y])=>new T.Vector2(x,y)));
  const g=new T.ExtrudeGeometry(shape,{depth,steps:1,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1});
  g.translate(0,0,-depth/2);return add(name,g,pos,color,rotation);
 }
 return {add,orb,rod,plate};
}
function bakeBody(body,scene){
 body.updateMatrixWorld(true);
 body.traverse(o=>{
  if(!o.isMesh)return;
  const g=o.geometry.clone(), a=g.getAttribute('position');
  const bodyMesh=o.name==='SuperHero_Male';
  if(bodyMesh){
   const joints=g.attributes.skinIndex, weights=g.attributes.skinWeight;
   const boneNames=o.skeleton.bones.map(bone=>bone.name);
   const regionWeight=(i,region)=>[0,1,2,3].reduce((n,k)=>
    n+(region.test(boneNames[joints.getComponent(i,k)])?weights.getComponent(i,k):0),0);
   const cloth=[],skin=[],trousers=[];
   for(let i=0;i<g.index.count;i+=3){
    const face=[g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)];
    const weight=region=>face.reduce((n,j)=>n+regionWeight(j,region),0);
    const group=weight(/^Head$/)>1.55?skin:weight(/^(thigh_[lr]|pelvis)$/)>1.45?trousers:cloth;
    group.push(...face);
   }
   g.setIndex([...cloth,...skin,...trousers]);
   g.clearGroups();
   g.addGroup(0,cloth.length,0);g.addGroup(cloth.length,skin.length,1);
   g.addGroup(cloth.length+skin.length,trousers.length,2);
  }
  for(let i=0;i<a.count;i++){
   const point=o.getVertexPosition(i,v()).applyMatrix4(o.matrixWorld);
   a.setXYZ(i,point.x,point.y,point.z);
  }
  for(const key of ['skinIndex','skinWeight','normal','uv','color','tangent'])g.deleteAttribute(key);
  g.computeVertexNormals();
  const material=color=>new T.MeshStandardMaterial({color,roughness:.9,flatShading:true});
  const mesh=new T.Mesh(g,bodyMesh?[material(dark),material('#bb805f'),material('#28292e')]:material(o.name==='Eyes'?'#afa18c':'#302620'));
  mesh.name=bodyMesh?'KinemIQ mannequin • exposed face and armor underlayer':o.name;
  scene.add(mesh);
 });
}
function shoulderGuard(scene,{side,shoulder,elbow,torso}){
 const {add,orb,rod}=kit(scene);
 const sign=side==='l'?1:-1;
 const wool='#292a31', leather='#252328', thread='#8a726c';
 const arm=elbow.clone().sub(shoulder).normalize();
 const drop=v(0,-1,0).lerp(arm,.36).normalize();
 const out=v(sign,0,0).applyQuaternion(torso);
 out.addScaledVector(drop,-out.dot(drop)).normalize();
 const forward=v(0,0,1).applyQuaternion(torso);
 forward.addScaledVector(drop,-forward.dot(drop)).addScaledVector(out,-forward.dot(out)).normalize();
 const top=shoulder.clone().add(v(0,.056,0)).addScaledVector(out,.003);
 const radius=d=>.064+.083*Math.sin(Math.min(1,Math.max(0,d/.147))*Math.PI/2)-Math.max(0,d-.16)*.15;
 const arc=(d,u,extra=0)=>{
  const angle=u*1.20;
  return top.clone().addScaledVector(drop,d).addScaledVector(out,(radius(d)+extra)*Math.cos(angle))
   .addScaledVector(forward,(.141+.010*Math.sin(d*14)+extra)*Math.sin(angle));
 };
 const sleeveEnd=mid(shoulder,elbow,.89);
 rod('Padded wool upper sleeve '+side,shoulder.clone().addScaledVector(arm,.012),
  sleeveEnd,.113,.079,wool,16);
 for(const [i,at] of [.63,.73,.83].entries()){
  const line=mid(shoulder,elbow,at);
  rod('Sleeve stitched crease '+side+i,line,line.clone().addScaledVector(arm,.006),
   .113-.035*at,.111-.035*at,i===1?thread:wool,16);
 }
 function lame(name,d,h,color,t,flare=0){
  const point=(u,height,outer)=>arc(d+height+(height>h*.5?.012*(u*u):0),u,
   flare*(height/h)+(outer?t:0));
  const vertices=[], triangles=[];
  const segments=18;
  for(let i=0;i<=segments;i++){
   const unscaled=2*i/segments-1;
   for(const [u,y,skin] of [[unscaled*.93,0,true],[unscaled,h,true],[unscaled*.93,0,false],[unscaled,h,false]]){
    vertices.push(...point(u,y,skin).toArray());
   }
  }
  const quad=(a,b,c,d)=>triangles.push(a,b,c,a,c,d);
  for(let i=0;i<segments;i++){
   const k=4*i;
   quad(k,k+4,k+5,k+1);
   quad(k+2,k+3,k+7,k+6);
   quad(k,k+2,k+6,k+4);
   quad(k+1,k+5,k+7,k+3);
  }
  quad(0,1,3,2);
  quad(segments*4,segments*4+2,segments*4+3,segments*4+1);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setIndex(triangles);
  g.computeVertexNormals();
  add(name,g,v(),color);
 }
 lame('Leather backing of sode '+side,.016,.251,leather,.004);
 lame('Curved upper shoulder shell '+side,.002,.159,iron,.017,.010);
 lame('Overlapping lower shoulder plate '+side,.145,.121,'#29353e',.012,.009);
}

// A thin metal skin over a shaped surface. The second skin closes the edges.
function curvedPlate(scene,name,point,color){
 const positions=[],indices=[],cols=18,rows=5,stride=cols+1,skin=stride*(rows+1);
 const quad=(a,b,c,d)=>indices.push(a,b,c,a,c,d);
 for(let face=0;face<2;face++)for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
  positions.push(...point(x/cols*2-1,y/rows,face).toArray());
 }
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const a=y*stride+x;
  quad(a,a+1,a+stride+1,a+stride);
  quad(a+skin,a+stride+skin,a+stride+1+skin,a+1+skin);
 }
 for(let x=0;x<cols;x++){
  const b=rows*stride+x;
  quad(x+1,x,x+skin,x+1+skin);
  quad(b,b+1,b+1+skin,b+skin);
 }
 for(let y=0;y<rows;y++){
  const a=y*stride,b=a+cols;
  quad(a,a+stride,a+stride+skin,a+skin);
  quad(b+stride,b,b+skin,b+stride+skin);
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setIndex(indices);geometry.computeVertexNormals();
 kit(scene).add(name,geometry,v(),color);
}

function armor(body,scene,ready){
 const {add,orb,rod,plate}=kit(scene);
 const bone=n=>p(body,n), rot=(x,y,z)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z));
 const pelvis=bone('pelvis'), chest=mid(bone('spine_03'),mid(bone('upperarm_l'),bone('upperarm_r')),.46);
 const trunkTilt=Math.atan2(bone('Head').z-pelvis.z,bone('Head').y-pelvis.y);
 const torso=rot(trunkTilt,ready?-.34:.04,0);
 const place=(center,x,y,z,q=torso)=>v(x,y,z).applyQuaternion(q).add(center);
 const cloth='#28292e', leather='#25262a';
 // Fit the do over a thin under-jacket with open armholes and a low neckline.
 orb('Padded jacket under cuirass',place(chest,0,-.035,0),[.201,.181,.111],cloth,torso);
 const cuirass=(side,u,t,layer=0)=>{
  const angle=1.53*u;
  const width=.168+.044*t;
  const depth=(side>0?.149+.031*t+.024*t**4:.121+.012*t);
  const armhole=.050*Math.pow(Math.abs(u),4)*t;
  const collarDip=.021*Math.exp(-u*u/.13)*t**5;
  const y=-.210+.374*t-armhole-collarDip;
  return place(chest,(width+layer)*Math.sin(angle),y,side*(depth+layer)*Math.cos(angle)**.72);
 };
 for(const side of [-1,1]){
  curvedPlate(scene,side>0?'Low fitted breastplate':'Fitted backplate',
   (u,t,f)=>cuirass(side,u,.33+.67*t,-f*.008),side>0?steel:iron);
  for(let i=0;i<3;i++){
   curvedPlate(scene,'Overlapping lower cuirass band '+side+' '+i,
    (u,t,f)=>cuirass(side,u,i*.13+t*.16,.008*(1-t)-f*.008),i===1?'#405663':iron);
  }
  curvedPlate(scene,'Bound neckline '+side,
   (u,t,f)=>cuirass(side,u,.969+.045*t,.007-f*.010),dark);
 }
 // Paired clavicle plates bridge the breastplate to the shoulder harness.
 for(const sign of [-1,1]){
  for(let band=0;band<2;band++){
   curvedPlate(scene,'Clavicle lame '+sign+' '+band,(u,t,f)=>{
    const across=(u+1)/2;
    const x=sign*(.045+.184*across+.026*t*across);
    const y=.140+.039*band+.044*t+.038*across-.024*across**3;
    const z=.194-.036*band-.039*t-.090*across**2-f*.009;
    return place(chest,x,y,z);
   },band===0?steel:'#333e47');
  }
  curvedPlate(scene,'Shoulder bridge '+sign,(u,t,f)=>{
   const across=(u+1)/2;
   const x=sign*(.112+.146*across);
   const y=.218+.022*Math.sin(Math.PI*t)-.026*across-f*.010;
   const z=.109-.215*t-.040*across**2;
   return place(chest,x,y,z);
  },iron);
 }
 for(const sign of [-1,1]){
  const at=sign*.128;
  const shoulderLoop=place(chest,at,.181,.038);
  const backFastener=place(chest,at,.136,-.118);
  rod('Leather cuirass back strap',shoulderLoop,backFastener,.015,.015,leather,8);
 }
 orb('Leather belt over padded skirt',place(pelvis,0,.011,0),[.193,.040,.128],leather,torso);
 plate('Gilt belt clasp',place(pelvis,0,.009,.126),[[-.043,.033],[.043,.033],[.050,0],[.036,-.032],[-.036,-.032],[-.050,0]],.021,edge,torso,.005);
 for(const side of ['l','r']){
  const sign=side==='l'?1:-1;
  const shoulder=bone('upperarm_'+side), elbow=bone('lowerarm_'+side), hand=bone('hand_'+side);
  const knee=bone('calf_'+side), foot=bone('foot_'+side), toe=bone('ball_'+side), hip=bone('thigh_'+side);
  shoulderGuard(scene,{side,shoulder,elbow,torso});
  orb('Rounded elbow cop '+side,elbow,[.084,.087,.077],iron);
  rod('Tapered vambrace '+side,mid(elbow,hand,.15),mid(elbow,hand,.84),.091,.061,steel,16);
  rod('Rolled vambrace cuff '+side,mid(elbow,hand,.80),mid(elbow,hand,.86),.066,.063,edge,16);
  orb('Armored glove plate '+side,mid(hand,bone('middle_01_'+side),.53),[.062,.050,.060],iron);
  const thigh= knee.clone().sub(hip).normalize();
  const thighFront=front.clone().addScaledVector(thigh,-front.dot(thigh)).normalize();
  const thighAcross=thigh.clone().cross(thighFront).normalize();
  // Each lame wraps around the posed leg axis, with a little overlap at the lower edge.
  for(let i=0;i<4;i++){
   curvedPlate(scene,'Fitted thigh lame '+side+i,(u,t,f)=>{
    const at=.11+i*.145+.182*t-.020*u*u;
    const a=u*1.16,r=.119-.046*at+.008*t-f*.010;
    return mid(hip,knee,at).addScaledVector(thighAcross,r*Math.sin(a))
     .addScaledVector(thighFront,(r+.010)*Math.cos(a));
   },i%2?iron:steel);
  }
  for(const at of [.15,.54]){
   rod('Leather thigh plate strap '+side,mid(hip,knee,at),mid(hip,knee,at+.025),
    .113-.038*at,.113-.038*at,leather,18);
  }
  const lower=foot.clone().sub(knee).normalize();
  const ahead=front.clone().addScaledVector(lower,-front.dot(lower)).normalize();
  const across=lower.clone().cross(ahead).normalize();
  for(const [start,thickness,color] of [[.15,.012,steel],[.82,.009,edge]]){
   curvedPlate(scene,'Shaped shin plate '+side+start,(u,t,f)=>{
    const at=start===.15?.15+.74*t:.82+.035*t;
    const a=u*1.48,r=.092-.023*at+(start===.15?0:.006)-f*thickness;
    return mid(knee,foot,at).addScaledVector(across,r*Math.sin(a))
     .addScaledVector(ahead,(r+.012*(1-u*u))*Math.cos(a));
   },color);
  }
  for(const at of [.31,.68]){
   rod('Leather greave strap '+side,mid(knee,foot,at),mid(knee,foot,at+.025),
    .096-.021*at,.096-.021*at,leather,16);
  }
  const kneeRot=rot(.16,sign*.10,0);
  orb('Rounded knee cop '+side,knee.clone().addScaledVector(ahead,.067),[.077,.084,.053],steel,kneeRot);
  orb('Low knee rivet '+side,knee.clone().addScaledVector(ahead,.117),[.012,.012,.008],edge,kneeRot);
  const footDir=toe.clone().sub(foot);footDir.y=0;footDir.normalize();
  const footRot=rot(0,Math.atan2(footDir.x,footDir.z),0);
  orb('Leather boot '+side,mid(foot,toe,.55).add(v(0,.001,0)),[.079,.064,.130],leather,footRot);
  for(let i=0;i<3;i++){
   const point=mid(foot,toe,.61+i*.19).add(v(0,.030-i*.007,0));
   curvedPlate(scene,'Overlapping toe plate '+side+i,(u,t,f)=>{
    const angle=u*1.43;
    return place(point,(.079-i*.005)*Math.sin(angle),
     (.046-i*.006-f*.007)*Math.cos(angle),-.029+.058*t,footRot);
   },i%2?iron:steel);
  }
 }
 const firstHelmetPart=scene.children.length;
 const head=bone('Head'), helm=head.clone().add(v(.002,.171,.018));
 const helmRot=rot(-.045,0,0);
 // A low, peaked oval crown keeps the shell close to the temples.
 const bands=[
  [0,-.041],[.100,-.041],[.114,-.035],[.113,-.015],
  [.105,.014],[.088,.044],[.062,.065],[.030,.077],[0,.080],
 ];
 const bowl=new T.LatheGeometry(bands.map(([radius,y])=>new T.Vector2(radius,y)),32);
 const vertices=bowl.attributes.position;
 for(let i=0;i<vertices.count;i++){
  const x=vertices.getX(i), y=vertices.getY(i), z=vertices.getZ(i);
  const crown=Math.max(0,Math.min(1,(y+.018)/.098));
  const ridge=.017*crown*Math.max(0,1-Math.abs(x)/.070);
  vertices.setXYZ(i,x,y+ridge,z*1.09-.020*crown);
 }
 bowl.computeVertexNormals();
 const shell=add('Peaked oval kabuto shell',bowl,helm,iron,helmRot);
 shell.material.flatShading=false;
 const brim=[[-.116,-.014],[-.076,.018],[0,.035],[.076,.018],[.116,-.014],[.080,-.020],[-.080,-.020]];
 plate('Angular swept peak',helm.clone().add(v(0,-.034,.103)),brim,.057,iron,rot(-.13,0,0),.004);
 // Two broad rear lames flare outward, leaving the cheeks and chin open.
 for(let band=0;band<2;band++){
  curvedPlate(scene,'Flared rear shikoro '+band,(u,t,f)=>{
   const angle=1.63*u;
   const spread=.113+.018*band+.023*t;
   const x=(spread-.008*f)*Math.sin(angle);
   const y=-.045-.037*band-.045*t+.024*Math.abs(u)**2;
   const z=-.020-(.108+.013*band+.020*t-.008*f)*Math.cos(angle);
   return v(x,y,z).applyQuaternion(helmRot).add(helm);
  },band?iron:'#2b3841');
 }
 for(const sign of [-1,1]){
  const flare=[[-.046,-.031],[.041,-.022],[.049,.018],[.020,.047],[-.039,.034]];
  const outline=flare.map(([x,y])=>[x*sign,y]);
  plate('Turned-back temple wing '+sign,helm.clone().add(v(sign*.100,-.036,.060)),
   outline,.018,'#2b3841',rot(-.12,sign*-.55,sign*.08),.004);
 }
 plate('Swept crescent crest',helm.clone().add(v(0,.015,.130)),
  [[-.108,.072],[-.069,.033],[0,.013],[.069,.033],[.108,.072],[.087,.019],[.053,-.003],[0,-.015],[-.053,-.003],[-.087,.019]],
  .013,team,helmRot,.004);
 if(ready){
  const faceYaw=new T.Quaternion().setFromAxisAngle(up,.37);
  for(const part of scene.children.slice(firstHelmetPart)){
   part.position.sub(head).applyQuaternion(faceYaw).add(head);
   part.quaternion.premultiply(faceYaw);
  }
 }
}
function spear(scene,base,axis){
 const {add,rod}=kit(scene);
 const shortenedBy=0;
 // Remove length ahead of both grips and preserve the size of the socket and blade.
 const at=d=>base.clone().addScaledVector(axis,d>=1.9?d-shortenedBy:d);
 rod('Lacquered ash spear shaft',at(.044),at(2.12),.015,.013,'#452a27',12);
 rod('Iron ground shoe',at(0),at(.105),.014,.017,steel,8);
 rod('Gilt spear socket',at(2.025),at(2.18),.022,.027,edge,8);
 for(const t of [.103,.17,1.92,1.98,2.09])rod('Socket band '+t,at(t),at(t+.021),.018,.019,gold,10);
 const width=v(1,0,0).addScaledVector(axis,-axis.x).normalize(), ridge=axis.clone().cross(width).normalize();
 const coords=[at(2.127),at(2.204).addScaledVector(width,-.030),at(2.49),at(2.204).addScaledVector(width,.030),at(2.224).addScaledVector(ridge,.011),at(2.224).addScaledVector(ridge,-.011)];
 const geo=(verts,indices)=>{
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts.flatMap(x=>x.toArray()),3));g.setIndex(indices);g.computeVertexNormals();return g;
 };
 add('Faceted willow-leaf spearhead',geo(coords,[0,1,4,1,2,4,2,3,4,3,0,4,0,5,1,1,5,2,2,5,3,3,5,0]),v(),pale);

}
globalThis.FileReader=class{
 readAsArrayBuffer(blob){blob.arrayBuffer().then(x=>{this.result=x;this.onloadend();});}
};
async function build(ready){
 const body=await pose(ready?'Idle_with_a_sword':'Idle_relaxed',.1);
 if(ready){
  const curled=await pose('Idle_relaxed',.1);
  body.traverse(bone=>{
   if(bone.isBone&&/^(index|middle|ring|pinky|thumb)_0[123]_l$/.test(bone.name)){
    bone.quaternion.copy(curled.getObjectByName(bone.name).quaternion);
   }
  });
  const head=body.getObjectByName('Head');
  const turn=new T.Quaternion().setFromAxisAngle(up,.50);
  const parent=head.parent.getWorldQuaternion(new T.Quaternion());
  head.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
  body.updateMatrixWorld(true);
 }
 const name=ready?'attack-ready':'planted-idle';
 const scene=new T.Scene();
 const stanceYaw=-25*Math.PI/180;
 const axis=ready?front.clone().applyAxisAngle(up,-stanceYaw):up.clone();
 const right=ready?v(-.24,.962,-.145).add(v(-.20,0,0).applyAxisAngle(up,-stanceYaw)):v(-.455,1.196,.285);
 const base=ready?right.clone().addScaledVector(axis,-.29):v(right.x,0,right.z);
 for(const [side,grip,knuckles,pole] of [
  ['r',right,ready?v(.13,.12,.98).addScaledVector(axis,-v(.13,.12,.98).dot(axis)).normalize():front.clone(),ready?v(-1,-.65,-1.2):v(-1,-1,-.6)],
  ...(ready?[['l',right.clone().addScaledVector(axis,.68),v(-.26,-.58,.78).addScaledVector(axis,-v(-.26,-.58,.78).dot(axis)).normalize(),v(1,-1,-.3)]]:[])
 ]){
  const wrist=grip.clone().addScaledVector(knuckles,-.13);
  solveLimb(body,'upperarm_'+side,'lowerarm_'+side,'hand_'+side,wrist,pole);
  orientGrip(body,side,side==='l'?axis.clone().negate():axis,knuckles);
  const {rod}=kit(scene);
  rod('Bound grip at '+side+' hand',grip.clone().addScaledVector(axis,-.078),grip.clone().addScaledVector(axis,.078),.017,.017,'#75634d',10);
 }
 bakeBody(body,scene);armor(body,scene,ready);
 for(const part of scene.children)part.position.y+=.045;
 if(ready)base.y+=.045;
 spear(scene,base,axis);
 if(ready){
  const yaw=new T.Quaternion().setFromAxisAngle(up,stanceYaw);
  for(const part of scene.children){
   part.position.applyQuaternion(yaw);
   part.quaternion.premultiply(yaw);
  }
  const left=p(body,'upperarm_l'),rightShoulder=p(body,'upperarm_r');
  const shoulders=left.sub(rightShoulder).applyQuaternion(yaw);
  console.log('Chest yaw from shoulder axis:',Math.atan2(-shoulders.z,shoulders.x)*180/Math.PI);
  console.log('Spear direction:',axis.clone().applyQuaternion(yaw).toArray());
 }
 // Lower perceived brightness of fixed materials while retaining the team-color markings.
 scene.traverse(part=>{
  if(!part.isMesh)return;
  for(const material of Array.isArray(part.material)?part.material:[part.material]){
   const {r,g,b}=material.color;
   const teamPaint=r>g*1.45 && b>g*1.35;
   if(!teamPaint)material.color.multiplyScalar(.72);
  }
 });
 const glb=await new GLTFExporter().parseAsync(scene,{binary:true});
 fs.writeFileSync(out+'/'+name+'.glb',Buffer.from(glb));
 scene.updateMatrixWorld(true);
 const model={schemaVersion:1,name:'War Adept '+name,units:'metres',pixelsPerUnit:255,anchor:[0,0,0],primitives:[]};
 scene.traverse(o=>{
  if(!o.isMesh)return;
  const g=o.geometry,positions=g.attributes.position,index=g.index;
  const vertices=Array.from({length:positions.count},(_,i)=>{const a=v().fromBufferAttribute(positions,i).applyMatrix4(o.matrixWorld);return [a.z,-a.x,a.y];});
  const groups=Array.isArray(o.material)?g.groups:[{start:0,count:index?.count??positions.count,materialIndex:0}];
  for(const group of groups){
   const mat=Array.isArray(o.material)?o.material[group.materialIndex]:o.material;
   const color=mat.color.getHex();
   const faces=Array.from({length:group.count/3},(_,i)=>[0,1,2].map(j=>index?index.getX(group.start+i*3+j):i*3+j));
   model.primitives.push({shape:'mesh',id:o.name,vertices,faces,color:[color>>16,(color>>8)&255,color&255]});
  }
 });
 fs.writeFileSync(out+'/'+name+'.json',JSON.stringify(model));
}
if(!process.argv.includes('--inspect'))for(const ready of [false,true])await build(ready);
