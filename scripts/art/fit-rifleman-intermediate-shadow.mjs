const sin=Math.sin(55*Math.PI/180),cos=Math.cos(55*Math.PI/180);
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)];
// Project the actual occluder corners, not just the source model's head marker.
export function projectedBodyBounds(volumes,facing){
 const points=[];
 for(const part of volumes)for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
  const px=x*part.size[0]*Math.cos(part.pitch)-z*part.size[2]*Math.sin(part.pitch),pz=x*part.size[0]*Math.sin(part.pitch)+z*part.size[2]*Math.cos(part.pitch),lx=part.center[0]+px*Math.cos(part.yaw)-y*part.size[1]*Math.sin(part.yaw),ly=part.center[1]+px*Math.sin(part.yaw)+y*part.size[1]*Math.cos(part.yaw),height=Math.max(0,part.center[2]+pz);
  points.push([lx*Math.cos(facing)-ly*Math.sin(facing),(lx*Math.sin(facing)+ly*Math.cos(facing))*sin-height*cos]);
 }
 const lo=[0,1].map(a=>Math.min(...points.map(p=>p[a]))),hi=[0,1].map(a=>Math.max(...points.map(p=>p[a])));
 return{x:lo[0],y:lo[1],width:hi[0]-lo[0],height:hi[1]-lo[1],bottom:hi[1],cx:(lo[0]+hi[0])/2};
}
export function fitShadowCycles(volumes,registrations,strip){
 const evidence=[];
 for(const heading of [...new Set(registrations.map(r=>r.heading))])for(const action of ['idle','run','shoot']){
  const frames=registrations.filter(r=>r.heading===heading&&r.action===action),facing=5*Math.PI/8+['ssw','wsw','wnw','nnw','nne','ene','ese','sse'].indexOf(heading)*Math.PI/4;
  const measurements=frames.map(r=>{const b=strip.poseGeometry.frameBounds[r.frame],origin=strip.frameOrigins?.[r.frame]||[strip.frameWidth*strip.anchorX,strip.frameHeight*strip.anchorY],target={x:(b.x-origin[0])*strip.worldScale,y:(b.y-origin[1])*strip.worldScale,width:b.width*strip.worldScale,height:b.height*strip.worldScale};target.cx=target.x+target.width/2;target.bottom=target.y+target.height;return {frame:r.frame,target,before:projectedBodyBounds(volumes[r.frame],facing)};});
  // A single conservative scale for the complete cycle, never per-frame resizing.
  const scale=.98*Math.min(...measurements.flatMap(m=>[m.target.width/m.before.width,m.target.height/m.before.height]));
  const resized=measurements.map(m=>({m,parts:volumes[m.frame].map(p=>({...p,center:p.center.map(v=>v*scale),size:p.size.map(v=>v*scale)}))}));
  const dx=median(resized.map(({m,parts})=>m.target.cx-projectedBodyBounds(parts,facing).cx)),dy=median(resized.map(({m,parts})=>(m.target.bottom-projectedBodyBounds(parts,facing).bottom)/sin)),forward=dx*Math.cos(facing)+dy*Math.sin(facing),right=-dx*Math.sin(facing)+dy*Math.cos(facing);
  for(const {m,parts}of resized){volumes[m.frame]=parts.map(p=>({...p,center:p.center.map((v,a)=>v+(a===0?forward:a===1?right:0))}));m.after=projectedBodyBounds(volumes[m.frame],facing);if(m.after.width>m.target.width+1e-6||m.after.height>m.target.height+1e-6)throw Error('Shadow body exceeds sprite dimensions at frame '+m.frame);}
  evidence.push({heading,action,scale,translation:[dx,dy],constantThroughCycle:true,measurements});
 }
 return evidence;
}
