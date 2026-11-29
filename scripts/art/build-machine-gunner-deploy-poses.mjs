import fs from 'node:fs';
import { evaluateRig, axisAngle } from './rifleman-shadow-rig.mjs';
import { V, Q, solve, armToPalm, weaponQ, bakePose } from './human-model/pose-tools.mjs';
import { exportGlb } from './human-model/gltf.mjs';
const root='client/assets/rigs/machine-gunner-c-ne-sw-v1';
const read=p=>JSON.parse(fs.readFileSync(root+'/'+p));
const model=read('references/bind-model.json'), idle=read('references/poses/idle.json').frames[0], prone=read('references/poses/prone.json').frames[0];
const v=a=>new V(...a),q=a=>new Q(...a),bone=n=>model.bones.findIndex(b=>b.name===n);
const initial=evaluateRig(model,idle.rotations,idle.rootTranslation),end=evaluateRig(model,prone.rotations,prone.rootTranslation);
const shoulder=bone('upper_arm.R'),socket=model.weapon.socket;
const gripLocal=v(model.weapon.localToModel.origin).add(new V(0,-.052,.34)).sub(v(model.bones[socket].position));
const worldGrip=(state)=>v(state[socket].position).add(gripLocal.clone().applyQuaternion(q(state[socket].rotation)));
const initialOffset=worldGrip(initial).sub(v(initial[shoulder].position)),endOffset=worldGrip(end).sub(v(end[shoulder].position));
const poses=[
 {title:'Lower onto one knee',pitch:.18,hip:[-.08,0,.70],feet:[[.22,.20,.09],[-.43,-.20,.08]],pole:[.4,0,.18]},
 {title:'Both knees down, bring gun forward',pitch:.52,hip:[-.22,0,.47],feet:[[-.54,.22,.07],[-.59,-.22,.07]],pole:[.38,0,.05]},
 {title:'Lower chest and elbows, extend legs',pitch:1.02,hip:[-.27,0,.34],feet:[[-.86,.23,.06],[-.91,-.23,.06]],pole:[-.1,0,.03]},
 {title:'Settle prone and open bipod',pitch:1.43,hip:[-.22,0,.22],feet:[[-1.032,.22,.055],[-1.032,-.22,.055]],pole:[-.58,0,.01]},
];
const frames=[],records=[];
for(let i=0;i<poses.length;i++){
 const s=poses[i],t=(i+1)/5,r={root:axisAngle([0,1,0],s.pitch),spine:axisAngle([0,1,0],-.18*t),neck:axisAngle([0,1,0],-s.pitch+.18*t+.1*t)};
 const hipBone=model.bones.find(b=>b.name==='pelvis')??model.bones.find(b=>b.name==='hips');
 if(!hipBone)throw Error('Missing pelvis');
 const rootTranslation=v(s.hip).sub(v(hipBone.position).applyQuaternion(q(r.root))).toArray();
 for(const [j,side]of ['L','R'].entries())solve(model,r,rootTranslation,'thigh.'+side,'shin.'+side,'foot.'+side,s.feet[j],[s.pole[0],s.feet[j][1],s.pole[2]],new Q().setFromAxisAngle(new V(0,1,0),Math.PI*t).toArray());
 let state=evaluateRig(model,r,rootTranslation),S=v(state[shoulder].position),gunQ=q(initial[socket].rotation).slerp(q(end[socket].rotation),t),grip=S.clone().add(initialOffset.clone().lerp(endOffset,t));
 const palm=grip.clone().sub(gripLocal.clone().applyQuaternion(gunQ));
 armToPalm(model,r,rootTranslation,'R',palm.toArray(),[0,1,0],[S.x+.05,S.y-.28,Math.max(.06,S.z-.3)]);
 state=evaluateRig(model,r,rootTranslation);r.mg42_socket=q(state[bone('hand.R')].rotation).invert().multiply(gunQ).normalize().toArray();
 const SL=v(state[bone('upper_arm.L')].position),left=grip.clone().add(new V(-.10,.14,-.015));
 armToPalm(model,r,rootTranslation,'L',left.toArray(),[0,0,1],[SL.x+.08,SL.y+.25,Math.max(.07,SL.z-.3)]);
 for(const side of ['L','R'])r['mg42_bipod.'+side]=new Q().slerp(q(prone.rotations['mg42_bipod.'+side]),Math.max(0,(t-.5)*2)).toArray();
 const posed=bakePose(model,r,rootTranslation,s.title),minZ=Math.min(...posed.parts.flatMap(p=>p.vertices.map(v=>v[2])));
 if(minZ<0){rootTranslation[2]-=minZ;}
 const fixed=bakePose(model,r,rootTranslation,s.title),file='references/models/deploy-'+i+'.glb';
 fs.writeFileSync(root+'/'+file,exportGlb(fixed));frames.push({time:t,rotations:r,rootTranslation,file});
 const p=evaluateRig(model,r,rootTranslation);let error=0;for(let j=0;j<model.bones.length;j++){const b=model.bones[j];if(b.parent===null)continue;error=Math.max(error,Math.abs(v(b.position).distanceTo(v(model.bones[b.parent].position))-v(p[j].position).distanceTo(v(p[b.parent].position))));}
 if(error>1e-8)throw Error('Bone length drift');records.push({frame:i,title:s.title,maxLengthError:error,minZ:Math.min(...fixed.parts.flatMap(p=>p.vertices.map(v=>v[2])))});
}
fs.writeFileSync(root+'/references/poses/deploy.json',JSON.stringify({action:'deploy',frames},null,2));const previous=fs.existsSync(root+'/references/deploy-verification.json')?read('references/deploy-verification.json'):{};fs.writeFileSync(root+'/references/deploy-verification.json',JSON.stringify({preservedBaseLayerSha256:previous.preservedBaseLayerSha256,preservedIdleLayerSha256:previous.preservedIdleLayerSha256,referenceIdleHashes:previous.referenceIdleHashes,referenceIdleOrigins:previous.referenceIdleOrigins,records,method:'Fixed-length IK; progressive knee/chest lowering; reverse sequence for getting up; standing and prone endpoints reused'},null,2));console.log(records);
