import fs from 'node:fs';
import {PNG} from 'pngjs';
import {modelTriangles,renderGuide,headingRadians,projectPoint} from './unit-pose-guide/geometry.mjs';
const dir='client/assets/rigs/tank-trap-grounded-v2';fs.mkdirSync(dir,{recursive:true});
const add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=2.25,halfDepth=.116,uz=1/Math.sqrt(3),horizontal=Math.sqrt(2/3),height=length/2*uz+halfDepth*horizontal;
const parts=[],contacts=[];
for(let i=0;i<3;i++){
 const phi=i*2*Math.PI/3,u=[horizontal*Math.cos(phi),horizontal*Math.sin(phi),uz],v=[-Math.sin(phi),Math.cos(phi),0],w=cross(u,v),center=[0,0,height];
 function localBox(id,offset,size,color){const tris=modelTriangles({schemaVersion:1,primitives:[{shape:'box',center:offset,size,color}]});const vertices=[],faces=[];
 for(const t of tris){const n=vertices.length;for(const q of t.points)vertices.push(add(center,add(mul(u,q[0]),add(mul(v,q[1]),mul(w,q[2])))));faces.push([n,n+1,n+2]);}
 parts.push({id:`beam-${i}-${id}`,shape:'mesh',vertices,faces,color});}
 localBox('web',[0,0,0],[length,.018,.19],[83,91,94]);
 for(const side of [-1,1])localBox('flange-'+side,[0,0,side*.105],[length,.19,.022],side===1?[114,120,120]:[91,98,100]);
 // Small steel splice pads at the common crossing, retained within the main silhouette.
 for(const side of [-1,1])localBox('splice-'+side,[0,0,side*.122],[.32,.25,.018],[105,108,105]);
 const contact=add(center,add(mul(u,-length/2),mul(w,-halfDepth)));contacts.push({beam:i,center:contact,edge:[add(contact,mul(v,-.095)),add(contact,mul(v,.095))],axis:u});
}
const model={schemaVersion:1,name:'Grounded Czech hedgehog candidate v2',units:'metres',anchor:[0,0,0],pixelsPerUnit:160,primitives:parts};
const points=modelTriangles(model).flatMap(t=>t.points);const zMin=Math.min(...points.map(p=>p[2]));if(Math.abs(zMin)>1e-9)throw Error('Model is not grounded');
for(const c of contacts){if(Math.abs(c.center[2])>1e-9)throw Error('Unsupported end');}
for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)if(Math.abs(contacts[i].axis.reduce((n,v,k)=>n+v*contacts[j].axis[k],0))>1e-9)throw Error('Beams are not perpendicular');
fs.writeFileSync(dir+'/model.json',JSON.stringify(model,null,2));fs.writeFileSync(dir+'/contacts.json',JSON.stringify({supportCount:3,minimumZ:zMin,centerHeight:height,contacts,rotationPolicy:'Only yaw about ground normal +Z; support pose fixed'},null,2));
const shadow={shape:'mesh',id:'model-projected-shadow',color:[127,130,120],vertices:points.map(([x,y,z])=>[x+z*.48,y+z*.36,.001]),faces:Array.from({length:points.length/3},(_,i)=>[i*3,i*3+1,i*3+2])};
const plane={shape:'box',id:'ground',center:[0,0,-.025],size:[3.1,3.1,.04],color:[221,223,210]};
for(const mode of ['clean','contact']){const board=new PNG({width:1536,height:1536});for(const [i,heading]of ['north','ne','east','se'].entries()){
 const angle=headingRadians(heading),c=Math.cos(angle),s=Math.sin(angle);
 const rotate=([x,y,z])=>[x*c-y*s,x*s+y*c,z];
 const rotated=parts.map(p=>({...p,vertices:p.vertices.map(rotate)}));
 const rotatedPoints=rotated.flatMap(p=>p.faces.flatMap(f=>f.map(i=>p.vertices[i])));
 const cast={...shadow,vertices:rotatedPoints.map(([x,y,z])=>[x+z*.48,y+z*.36,.001])};
 const scene=mode==='clean'?model:{...model,primitives:[plane,cast,...rotated]};
 const p=renderGuide(scene,{heading:mode==='clean'?heading:'east',size:768,pixelsPerUnit:160,elevationAboveGround:55}).png;
 if(mode==='contact'){
  for(let n=0;n<p.data.length;n+=4)if(!p.data[n+3]){p.data[n]=241;p.data[n+1]=240;p.data[n+2]=233;p.data[n+3]=255;}
  // X-ray annotation rings remain visible even when a rear contact is occluded.
  const digits=['010111010010111','110001010100111','110001010001110'];
  for(const [index,contact]of contacts.entries()){
   const [px,py]=projectPoint(rotate(contact.center),{heading:'east',elevationAboveGround:55,pixelsPerUnit:160,size:768,anchor:[0,0,0]});
   for(let y=-12;y<=12;y++)for(let x=-12;x<=12;x++){const d=Math.hypot(x,y);if(d<9||d>12)continue;const xx=Math.round(px+x),yy=Math.round(py+y),n=(yy*768+xx)*4;p.data.set([18,167,76,255],n);}
   const pattern=digits[index];for(let y=0;y<5;y++)for(let x=0;x<3;x++)if(pattern[y*3+x]==='1')for(let dy=0;dy<3;dy++)for(let dx=0;dx<3;dx++){const n=((Math.round(py)-7+y*3+dy)*768+Math.round(px)+16+x*3+dx)*4;p.data.set([8,120,50,255],n);}
  }
 }

 PNG.bitblt(p,board,0,0,768,768,i%2*768,Math.floor(i/2)*768);
 }fs.writeFileSync(dir+'/'+mode+'-four-views.png',PNG.sync.write(board));}
fs.writeFileSync(dir+'/README.txt','Geometry candidate only. Three equal orthogonal I-beams form a rigid assembly resting on three lower end edges. All support-edge vertices have z=0. Four views differ only in yaw about the ground normal; camera stays at elevation 55 degrees. Clean sheet supplies shape/camera; contact sheet supplies ground and support interpretation. Green circles mark contact locations only and must not appear in final sprites. Model-derived directional shadow on contact sheet is reference only. No sprite generation or game integration performed for this revision.\n');
console.log(JSON.stringify({supportCount:contacts.length,minimumHeight:zMin,centerHeight:height,contactCenters:contacts.map(c=>c.center),output:dir}));
