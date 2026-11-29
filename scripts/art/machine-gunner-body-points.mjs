import { evaluateRig, skinPosition } from './rifleman-shadow-rig.mjs';
export const POINT_NAMES=['spike','shoulder.L','shoulder.R','elbow.L','elbow.R','pelvis','ankle.L','ankle.R','toe.L','toe.R'];
export function projectedBodyPoints(model,frame,heading){
 const state=evaluateRig(model,frame.rotations,frame.rootTranslation),angle=heading==='ne'?-Math.PI/4:3*Math.PI/4,elevation=55*Math.PI/180;
 const project=([x,y,z])=>[256+(x*Math.cos(angle)+y*Math.sin(angle))*170,347.65+((x*Math.sin(angle)-y*Math.cos(angle))*Math.sin(elevation)-z*Math.cos(elevation))*170];
 const bone=name=>state[model.bones.findIndex(b=>b.name===name)];
 const part=name=>{const mesh=model.parts.find(p=>p.name===name);return mesh.vertices.map((_,i)=>skinPosition(model,mesh,i,state));};
 const helmet=part('pickelhaube_leather_shell').map(project),left=helmet.toSorted((a,b)=>a[0]-b[0])[0],right=helmet.toSorted((a,b)=>b[0]-a[0])[0];
 const out={'helmet.L':left,'helmet.R':right,spike:project(part('pickelhaube_spike').toSorted((a,b)=>b[2]-a[2])[0]),pelvis:project(bone('pelvis').position)};
 for(const side of['L','R']){
  out['shoulder.'+side]=project(bone('upper_arm.'+side).position);out['elbow.'+side]=project(bone('forearm.'+side).position);out['ankle.'+side]=project(bone('foot.'+side).position);
  const ankle=bone('foot.'+side).position,points=part('boot_foot.'+side),toe=points.toSorted((a,b)=>Math.hypot(...b.map((v,i)=>v-ankle[i]))-Math.hypot(...a.map((v,i)=>v-ankle[i])))[0];out['toe.'+side]=project(toe);
 }
 return out;
}
