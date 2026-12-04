// Pixel-preserving resampling shared by gameplay rack-state packing.
import fs from 'node:fs';import crypto from 'node:crypto';import {PNG}from 'pngjs';
import {materialMask}from './kriegsia-angle-candidate-pixels.mjs';
const sourceRoot='client/assets/rigs/rocket-truck-raised-eight-candidate-v1',intermediate='client/assets/rigs/rocket-truck-intermediate-eight-candidate-v1',headings=['north','nne','ne','ene','east','ese','se','sse','south','ssw','sw','wsw','west','wnw','nw','nnw'],rocketHeadings=['north','ne','east','se','south','sw','west','nw'],size=320;
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,s)=>a.map(x=>x*s),lerp=(a,b,t)=>add(mul(a,1-t),mul(b,t));
function load(family,h){const b=fs.readFileSync(family==='truck'?(headings.indexOf(h)%2?`${intermediate}/sprites/${h}.png`:`${sourceRoot}/sprites/truck/${h}.png`):`${sourceRoot}/sprites/rocket/${rocketHeadings[Math.floor(headings.indexOf(h)/2)]}.png`),p=PNG.sync.read(b),data=new Float64Array(p.width*p.height*6),points=[];for(let n=0;n<p.width*p.height;n++){const i=n*4,j=n*6,r=p.data[i]/255,g=p.data[i+1]/255,b=p.data[i+2]/255,a=p.data[i+3]/255,m=materialMask(r*255,g*255,b*255),pa=a*m,fa=a-pa;data.set([(r-(r-g)*m)*fa,g*fa,(b-(b-g)*m)*fa,fa,Math.max(r,g,b)*pa,pa],j);if(p.data[i+3]>=64)points.push([n%p.width,Math.floor(n/p.width)]);}return{image:p,w:p.width,h:p.height,data,points,sha:crypto.createHash('sha256').update(b).digest('hex')};}
function axisEnds(src,expected){let cx=0,cy=0;for(const p of src.points){cx+=p[0];cy+=p[1];}cx/=src.points.length;cy/=src.points.length;let xx=0,xy=0,yy=0;for(const p of src.points){const x=p[0]-cx,y=p[1]-cy;xx+=x*x;xy+=x*y;yy+=y*y;}let a=.5*Math.atan2(2*xy,xx-yy),axis=[Math.cos(a),Math.sin(a)];if(axis[0]*expected[0]+axis[1]*expected[1]<0)axis=mul(axis,-1);const vals=src.points.map(p=>(p[0]-cx)*axis[0]+(p[1]-cy)*axis[1]);return{tail:add([cx,cy],mul(axis,Math.min(...vals))),tip:add([cx,cy],mul(axis,Math.max(...vals)))};}
function draw(sums,src,scale,angle,pivot,target,shape=null){
 const sourceAxis=shape?.axis??[1,0],lengthFactor=shape?.lengthFactor??1,widthFactor=shape?.widthFactor??1;
 const deform=v=>{const a=v[0]*sourceAxis[0]+v[1]*sourceAxis[1],b=-v[0]*sourceAxis[1]+v[1]*sourceAxis[0];return[a*lengthFactor*sourceAxis[0]-b*widthFactor*sourceAxis[1],a*lengthFactor*sourceAxis[1]+b*widthFactor*sourceAxis[0]];};
 const undeform=v=>{const a=(v[0]*sourceAxis[0]+v[1]*sourceAxis[1])/lengthFactor,b=(-v[0]*sourceAxis[1]+v[1]*sourceAxis[0])/widthFactor;return[a*sourceAxis[0]-b*sourceAxis[1],a*sourceAxis[1]+b*sourceAxis[0]];};const c=Math.cos(angle),s=Math.sin(angle),point=p=>{const q=deform(sub(p,pivot));return[target[0]+scale*(q[0]*c-q[1]*s),target[1]+scale*(q[0]*s+q[1]*c)];},corners=[[0,0],[src.w,0],[0,src.h],[src.w,src.h]].map(point);let clipped=0;
 for(let y=Math.max(0,Math.floor(Math.min(...corners.map(p=>p[1]))));y<Math.min(size,Math.ceil(Math.max(...corners.map(p=>p[1]))));y++)for(let x=Math.max(0,Math.floor(Math.min(...corners.map(p=>p[0]))));x<Math.min(size,Math.ceil(Math.max(...corners.map(p=>p[0]))));x++){
  const v=new Float64Array(6);for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){
   const dx=(x+(sx+.5)/4-target[0])/scale,dy=(y+(sy+.5)/4-target[1])/scale,uv=undeform([c*dx+s*dy,-s*dx+c*dy]),px=pivot[0]+uv[0]-.5,py=pivot[1]+uv[1]-.5,ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
   for(let oy=0;oy<2;oy++)for(let ox=0;ox<2;ox++){const xx=ix+ox,yy=iy+oy;if(xx<0||yy<0||xx>=src.w||yy>=src.h)continue;const w=(ox?fx:1-fx)*(oy?fy:1-fy)/16,j=(yy*src.w+xx)*6;for(let k=0;k<6;k++)v[k]+=src.data[j+k]*w;}
  }
  const j=(y*size+x)*6,a=Math.min(1,v[3]+v[5]);for(let k=0;k<6;k++)sums[j+k]=v[k]+sums[j+k]*(1-a);
 }
 // Only covered source geometry, not transparent padding, must stay inside the target frame.
 for(const p of src.points){const q=point(p);if(q[0]<1||q[1]<1||q[0]>=size-1||q[1]>=size-1)clipped++;}if(clipped)throw Error('Clipped source coverage');
}

export {load,draw,axisEnds,add,sub,mul,lerp};
