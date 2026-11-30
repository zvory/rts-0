import fs from 'node:fs';
import {PNG} from 'pngjs';
const width=1024,height=1024,png=new PNG({width,height}),depth=new Float64Array(width*height).fill(-Infinity);
const rad=Math.PI/180,elev=55*rad,s=Math.sin(elev),c=Math.cos(elev),unit=Math.SQRT1_2;
const world=(f,r,z)=>[unit*(f+r),unit*(-f+r),z];
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const l=Math.hypot(...a);return a.map(x=>x/l);};
const project=p=>[512+p[0]*260,470+(p[1]*s-p[2]*c)*260,p[1]*c+p[2]*s];
const light=norm([-.45,-.3,1]);
function tri(a,b,c0,color){
 const pa=project(a),pb=project(b),pc=project(c0),n=norm(cross(sub(b,a),sub(c0,a)));
 const lighting=.48+.52*Math.abs(dot(n,light));
 const area=(pb[1]-pc[1])*(pa[0]-pc[0])+(pc[0]-pb[0])*(pa[1]-pc[1]);if(Math.abs(area)<1e-8)return;
 for(let y=Math.max(0,Math.floor(Math.min(pa[1],pb[1],pc[1])));y<=Math.min(height-1,Math.ceil(Math.max(pa[1],pb[1],pc[1])));y++)for(let x=Math.max(0,Math.floor(Math.min(pa[0],pb[0],pc[0])));x<=Math.min(width-1,Math.ceil(Math.max(pa[0],pb[0],pc[0])));x++){
  const u=((pb[1]-pc[1])*(x+.5-pc[0])+(pc[0]-pb[0])*(y+.5-pc[1]))/area;
  const v=((pc[1]-pa[1])*(x+.5-pc[0])+(pa[0]-pc[0])*(y+.5-pc[1]))/area,w=1-u-v;if(u<0||v<0||w<0)continue;
  const z=u*pa[2]+v*pb[2]+w*pc[2],i=y*width+x;if(z<=depth[i])continue;depth[i]=z;png.data.set([...color.map(v=>Math.round(v*lighting)),255],i*4);
 }
}
function ellipsoid(center,radii,color){
 const p=(u,v)=>world(center[0]+radii[0]*Math.sin(v)*Math.cos(u),center[1]+radii[1]*Math.sin(v)*Math.sin(u),center[2]+radii[2]*Math.cos(v));
 for(let i=0;i<24;i++)for(let j=0;j<12;j++){
  const a=p(i*Math.PI/12,j*Math.PI/12),b=p((i+1)*Math.PI/12,j*Math.PI/12),c0=p((i+1)*Math.PI/12,(j+1)*Math.PI/12),d=p(i*Math.PI/12,(j+1)*Math.PI/12);
  tri(a,b,c0,color);tri(a,c0,d,color);
 }
}
function tube(start,end,radius,color){
 const a=world(...start),b=world(...end),axis=norm(sub(b,a)),u=norm(cross(axis,Math.abs(axis[2])>.9?[1,0,0]:[0,0,1])),v=cross(axis,u);
 const p=(base,i)=>base.map((x,k)=>x+radius*(u[k]*Math.cos(i*Math.PI/8)+v[k]*Math.sin(i*Math.PI/8)));
 for(let i=0;i<16;i++){const x=p(a,i),y=p(a,i+1),z=p(b,i+1),w=p(b,i);tri(x,y,z,color);tri(x,z,w,color);tri(a,y,x,color);tri(b,w,z,color);}
}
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
const dir='client/assets/rigs/mg-prone-55-candidate-v2/references/';
const outputs=new Map([[dir+'ne-prone-55-geometry.png',PNG.sync.write(png)]]);
outputs.set(dir+'ne-prone-55-geometry.json',Buffer.from(JSON.stringify({purpose:'Unapproved geometric pose/camera guide, not final sprite art',projection:'orthographic',elevationAboveHorizontalGroundDegrees:55,tiltFromVerticalDegrees:35,groundHeading:'NE',facingWorldRadians:-Math.PI/4,projectedForwardSlope:-Math.sin(elev),projectedForwardAngleDegrees:-Math.atan(Math.sin(elev))/rad,pixelsPerMetre:260,screenProject:'x=512+260*worldX; y=470+260*(worldY*sin(55)-worldZ*cos(55))',groundZ:0,bodyPivot:'abdomen at world origin',model:'repository-owned boxes/ellipsoids and tubes, exact construction retained in generator'},null,2)));
for(const [file,bytes]of outputs){if(process.argv.includes('--check')){if(!fs.readFileSync(file).equals(bytes))throw Error('Stale guide: '+file);}else fs.writeFileSync(file,bytes);}
console.log(JSON.stringify({cameraElevationAboveGround:55,tiltFromVertical:35,heading:'NE',deterministic:process.argv.includes('--check')}));
