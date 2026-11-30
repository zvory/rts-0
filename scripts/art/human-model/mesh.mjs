// Indexed surface meshes, in metres. Model-local +x forward, +y right, +z up.
export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const unit=v=>{const n=Math.hypot(...v);return n?v.map(x=>x/n):[0,0,0];};
export const rigid=joint=>()=>({joints:[joint,0,0,0],weights:[1,0,0,0]});
export function blend(a,b,t){t=Math.max(0,Math.min(1,t));return {joints:[a,b,0,0],weights:[1-t,t,0,0]};}
export function part(name,vertices,faces,material,skin){const influences=vertices.map(skin);return{name,vertices,faces,material,joints:influences.map(v=>v.joints),weights:influences.map(v=>v.weights)};}
export function loft(name,rings,material,skin,axis='z',sides=24){
 const vertices=[],faces=[];
 for(const ring of rings)for(let j=0;j<sides;j++){const a=j/sides*Math.PI*2,c=Math.cos(a),s=Math.sin(a),v=[...ring.center];if(axis==='z'){v[0]+=ring.radii[0]*c;v[1]+=ring.radii[1]*s;}else if(axis==='y'){v[0]+=ring.radii[0]*c;v[2]+=ring.radii[1]*s;}else{v[1]+=ring.radii[0]*c;v[2]+=ring.radii[1]*s;}if(ring.zWave)v[2]+=ring.zWave(a);vertices.push(v);}
 for(let r=0;r<rings.length-1;r++)for(let j=0;j<sides;j++){const a=r*sides+j,b=r*sides+(j+1)%sides,c=(r+1)*sides+(j+1)%sides,d=(r+1)*sides+j;faces.push([a,b,c],[a,c,d]);}
 const first=vertices.length;vertices.push(rings[0].center);const last=vertices.length;vertices.push(rings.at(-1).center);
 for(let j=0;j<sides;j++){faces.push([first,(j+1)%sides,j]);const k=(rings.length-1)*sides;faces.push([last,k+j,k+(j+1)%sides]);}
 if(axis==='y'&&rings.at(-1).center[1]>rings[0].center[1])for(const f of faces)[f[1],f[2]]=[f[2],f[1]];
 return part(name,vertices,faces,material,skin);
}
export function ellipsoid(name,center,radii,material,skin,sides=24,stacks=12){const rings=[];for(let i=0;i<=stacks;i++){const a=-Math.PI/2+i/stacks*Math.PI;const radius=Math.max(.0001,Math.cos(a));rings.push({center:[center[0],center[1],center[2]+radii[2]*Math.sin(a)],radii:[radii[0]*radius,radii[1]*radius]});}return loft(name,rings,material,skin,'z',sides);}
export function tube(name,start,end,radius,material,skin,sides=12){const axis=unit(sub(end,start)),u=unit(cross(axis,Math.abs(axis[2])>.9?[1,0,0]:[0,0,1])),v=cross(axis,u),vertices=[],faces=[];for(const p of[start,end])for(let j=0;j<sides;j++){const a=j/sides*Math.PI*2;vertices.push(p.map((x,k)=>x+radius*(u[k]*Math.cos(a)+v[k]*Math.sin(a))));}vertices.push(start,end);for(let j=0;j<sides;j++){const k=(j+1)%sides;faces.push([j,k,sides+k],[j,sides+k,sides+j],[sides*2,k,j],[sides*2+1,sides+j,sides+k]);}return part(name,vertices,faces,material,skin);}
export function box(name,center,size,material,skin){const v=Array.from({length:8},(_,i)=>center.map((x,k)=>x+((i&(1<<k))?1:-1)*size[k]/2)),faces=[];for(const[a,b,c,d]of[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])faces.push([a,c,b],[a,d,c]);return part(name,v,faces,material,skin);}
export function transformPart(mesh,transform){mesh.vertices=mesh.vertices.map(transform);return mesh;}
export function normals(mesh){const out=mesh.vertices.map(()=>[0,0,0]);for(const[a,b,c]of mesh.faces){const n=cross(sub(mesh.vertices[b],mesh.vertices[a]),sub(mesh.vertices[c],mesh.vertices[a]));for(const i of[a,b,c])for(let k=0;k<3;k++)out[i][k]+=n[k];}return out.map(unit);}
export function ribbon(name,start,end,width,depth,normal,material,skin){const along=unit(sub(end,start));let across=unit(cross(along,normal));if(!Math.hypot(...across))across=unit(cross(along,[0,0,1]));const n=unit(cross(across,along)),vertices=[];for(let i=0;i<8;i++){const base=i&1?end:start;vertices.push(base.map((v,k)=>v+((i&2)?1:-1)*across[k]*width/2+((i&4)?1:-1)*n[k]*depth/2));}const faces=[];for(const[a,b,c,d]of[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])faces.push([a,c,b],[a,d,c]);return part(name,vertices,faces,material,skin);}
