import {PNG} from 'pngjs';
import {CAMERA} from '../../../client/src/config.js';
export const DEFAULT_ELEVATION_ABOVE_GROUND=90-CAMERA.experimentalMapTilt;
export const HEADINGS=Object.freeze(['south','ssw','sw','wsw','west','wnw','nw','nnw','north','nne','ne','ene','east','ese','se','sse']);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const length=Math.hypot(...a);return length?a.map(v=>v/length):[0,0,0];};
function vector(value,label,positive=false){
 if(!Array.isArray(value)||value.length!==3||!value.every(v=>Number.isFinite(v)&&(!positive||v>0)))throw Error('Invalid '+label);
}
export function validateModel(model){
 if(model?.schemaVersion!==1||!Array.isArray(model.primitives)||!model.primitives.length||model.primitives.length>4096)throw Error('Model requires schemaVersion 1 and 1–4096 primitives');
 vector(model.anchor??[0,0,0],'model anchor');
 if(model.pixelsPerUnit!=null&&(!Number.isFinite(model.pixelsPerUnit)||model.pixelsPerUnit<=0))throw Error('Invalid model pixelsPerUnit');
 for(const [i,p]of model.primitives.entries()){
  const label='primitive '+i;
  if(!p||typeof p!=='object')throw Error('Invalid '+label);
  if(!Array.isArray(p.color)||p.color.length!==3||!p.color.every(v=>Number.isInteger(v)&&v>=0&&v<=255))throw Error('Invalid '+label+' RGB color');
  for(const key of ['yaw','pitch'])if(p[key]!=null&&!Number.isFinite(p[key]))throw Error('Invalid '+label+' '+key);
  if(p.shape==='ellipsoid'){vector(p.center,label+' center');vector(p.radii,label+' radii',true);}
  else if(p.shape==='box'){vector(p.center,label+' center');vector(p.size,label+' size',true);}
  else if(p.shape==='tube'){
   vector(p.start,label+' start');vector(p.end,label+' end');
   if(p.yaw||p.pitch)throw Error('Pose tube '+i+' by editing its endpoints, not yaw/pitch');
   if(!Number.isFinite(p.radius)||p.radius<=0||Math.hypot(...sub(p.end,p.start))<1e-9)throw Error('Invalid '+label+' tube');
  }else if(p.shape==='mesh'){
   if(p.center!=null)vector(p.center,label+' center');
   if(!Array.isArray(p.vertices)||p.vertices.length<3||p.vertices.length>100000||!Array.isArray(p.faces)||!p.faces.length||p.faces.length>100000)throw Error('Invalid '+label+' mesh');
   p.vertices.forEach(v=>vector(v,label+' vertex'));
   for(const face of p.faces)if(!Array.isArray(face)||face.length!==3||!face.every(n=>Number.isInteger(n)&&n>=0&&n<p.vertices.length))throw Error('Invalid '+label+' triangle');
  }else throw Error('Unknown '+label+' shape: '+p.shape);
 }
 return model;
}
export function headingRadians(heading){
 const index=HEADINGS.indexOf(heading);if(index<0)throw Error('Unknown heading: '+heading);
 return Math.PI/2+index*Math.PI/8;
}
export function projectPoint(point,{heading='ne',elevationAboveGround=DEFAULT_ELEVATION_ABOVE_GROUND,pixelsPerUnit=260,size=1024,anchor=[0,0,0]}={}){
 if(!Number.isFinite(elevationAboveGround)||elevationAboveGround<0||elevationAboveGround>90)throw Error('Elevation above ground must be 0..90');
 const a=headingRadians(heading),e=elevationAboveGround*Math.PI/180;
 const [forward,right,z]=sub(point,anchor),x=forward*Math.cos(a)-right*Math.sin(a),y=forward*Math.sin(a)+right*Math.cos(a);
 return [size/2+x*pixelsPerUnit,size*470/1024+(y*Math.sin(e)-z*Math.cos(e))*pixelsPerUnit,y*Math.cos(e)+z*Math.sin(e)];
}
function orient(point,part){
 const pitch=part.pitch||0,yaw=part.yaw||0,[x,y,z]=point;
 const px=x*Math.cos(pitch)-z*Math.sin(pitch),pz=x*Math.sin(pitch)+z*Math.cos(pitch);
 return [px*Math.cos(yaw)-y*Math.sin(yaw),px*Math.sin(yaw)+y*Math.cos(yaw),pz];
}
export function modelTriangles(model){
 validateModel(model);const triangles=[];
 for(const p of model.primitives){
  const add=(a,b,c)=>triangles.push({points:[a,b,c],color:p.color});
  const at=point=>orient(point,p).map((v,i)=>v+(p.center?.[i]||0));
  if(p.shape==='box'){
   const v=Array.from({length:8},(_,i)=>at(p.size.map((s,k)=>(i&(1<<k)?1:-1)*s/2)));
   for(const [a,b,c,d]of [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]]){add(v[a],v[b],v[c]);add(v[a],v[c],v[d]);}
  }else if(p.shape==='ellipsoid'){
   const point=(u,v)=>at([p.radii[0]*Math.sin(v)*Math.cos(u),p.radii[1]*Math.sin(v)*Math.sin(u),p.radii[2]*Math.cos(v)]);
   for(let i=0;i<24;i++)for(let j=0;j<12;j++){
    const a=point(i*Math.PI/12,j*Math.PI/12),b=point((i+1)*Math.PI/12,j*Math.PI/12),c=point((i+1)*Math.PI/12,(j+1)*Math.PI/12),d=point(i*Math.PI/12,(j+1)*Math.PI/12);
    add(a,b,c);add(a,c,d);
   }
  }else if(p.shape==='tube'){
   const axis=norm(sub(p.end,p.start)),u=norm(cross(axis,Math.abs(axis[2])>.9?[1,0,0]:[0,0,1])),v=cross(axis,u);
   const point=(base,i)=>base.map((x,k)=>x+p.radius*(u[k]*Math.cos(i*Math.PI/8)+v[k]*Math.sin(i*Math.PI/8)));
   for(let i=0;i<16;i++){
    const a=point(p.start,i),b=point(p.start,i+1),c=point(p.end,i+1),d=point(p.end,i);
    add(a,b,c);add(a,c,d);add(p.start,b,a);add(p.end,d,c);
   }
  }else for(const [a,b,c]of p.faces)add(at(p.vertices[a]),at(p.vertices[b]),at(p.vertices[c]));
 }
 return triangles;
}
export function renderGuide(model,settings={}){
 const options={heading:'ne',elevationAboveGround:DEFAULT_ELEVATION_ABOVE_GROUND,pixelsPerUnit:model.pixelsPerUnit??260,size:1024,padding:16,...settings,anchor:model.anchor??[0,0,0]};
 const {size,padding,pixelsPerUnit}=options;
 if(!Number.isInteger(size)||size<64||size>2048||!Number.isFinite(pixelsPerUnit)||pixelsPerUnit<=0||!Number.isFinite(padding)||padding<0||padding>=size/2)throw Error('Invalid canvas, padding or pixels-per-unit');
 const triangles=modelTriangles(model),project=p=>projectPoint(p,options),bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
 for(const tri of triangles)for(const point of tri.points){const [x,y]=project(point);bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);bounds.top=Math.min(bounds.top,y);bounds.bottom=Math.max(bounds.bottom,y);}
 if(bounds.left<padding||bounds.top<padding||bounds.right>size-padding||bounds.bottom>size-padding)throw Error('Guide geometry would clip; lower --pixels-per-unit or enlarge --size: '+JSON.stringify(bounds));
 const png=new PNG({width:size,height:size}),depth=new Float64Array(size*size).fill(-Infinity),light=norm([-.45,-.3,1]),heading=headingRadians(options.heading);
 const world=p=>{const [f,r,z]=p;return [f*Math.cos(heading)-r*Math.sin(heading),f*Math.sin(heading)+r*Math.cos(heading),z];};
 for(const tri of triangles){
  const [a,b,c]=tri.points.map(project),[wa,wb,wc]=tri.points.map(world),normal=norm(cross(sub(wb,wa),sub(wc,wa)));
  const lighting=.48+.52*Math.abs(dot(normal,light));
  const area=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(area)<1e-8)continue;
  for(let y=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));y<=Math.min(size-1,Math.ceil(Math.max(a[1],b[1],c[1])));y++)for(let x=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));x<=Math.min(size-1,Math.ceil(Math.max(a[0],b[0],c[0])));x++){
   const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/area,v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/area,w=1-u-v;if(u<0||v<0||w<0)continue;
   const z=u*a[2]+v*b[2]+w*c[2],i=y*size+x;if(z<=depth[i])continue;depth[i]=z;png.data.set([...tri.color.map(v=>Math.round(v*lighting)),255],i*4);
  }
 }
 let pixels=0;for(let i=3;i<png.data.length;i+=4)if(png.data[i])pixels++;
 if(!pixels)throw Error('Empty rendered guide');
 const origin=project(model.anchor??[0,0,0]),forward=project((model.anchor??[0,0,0]).map((v,i)=>v+(i===0?1:0)));
 const projectedForward=[forward[0]-origin[0],forward[1]-origin[1]];
 return {png,bounds,pixels,triangleCount:triangles.length,projectedForward,projectedForwardAngleDegrees:Math.atan2(projectedForward[1],projectedForward[0])*180/Math.PI};
}
