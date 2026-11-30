// Fixed local translations plus unit quaternions. No endpoint editing or scale.
const subtract=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]);
const multiply=([x,y,z,w],[a,b,c,d])=>[w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
const rotate=(q,p)=>multiply(multiply(q,[...p,0]),[-q[0],-q[1],-q[2],q[3]]).slice(0,3);
export function axisAngle(axis,angle){const n=Math.hypot(...axis);if(!n)throw Error('Zero rotation axis');return[...axis.map(v=>v/n*Math.sin(angle/2)),Math.cos(angle/2)];}
export function evaluateRig(model,rotations={},rootTranslation=[0,0,0]){
 const result=[];
 for(const b of model.bones){const local=rotations[b.name]||[0,0,0,1];if(local.length!==4||!local.every(Number.isFinite)||Math.abs(Math.hypot(...local)-1)>1e-8)throw Error('Non-unit joint rotation '+b.name);
  if(b.parent==null)result.push({position:add(b.position,rootTranslation),rotation:local});
  else{const parent=result[b.parent],offset=subtract(b.position,model.bones[b.parent].position);result.push({position:add(parent.position,rotate(parent.rotation,offset)),rotation:multiply(parent.rotation,local)});}
 }
 return result;
}
export function skinPosition(model,part,index,pose){const source=part.vertices[index],out=[0,0,0];for(let slot=0;slot<4;slot++){const weight=part.weights[index][slot];if(!weight)continue;const joint=part.joints[index][slot],v=add(pose[joint].position,rotate(pose[joint].rotation,subtract(source,model.bones[joint].position)));for(let a=0;a<3;a++)out[a]+=v[a]*weight;}return out;}
