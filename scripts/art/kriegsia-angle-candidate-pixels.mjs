// Source alpha/material measurements for static review; never visual acceptance.
const smooth=(lo,hi,v)=>{const t=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));return t*t*(3-2*t);};
export const materialMask=(r,g,b)=>smooth(.008,.04,(b-g)/255)*smooth(.03,.10,(r-g)/255);
export function extractCell(png,{column=0,row=0,columns=1,rows=1,rejectRed=true}={}){
 const left=Math.round(column*png.width/columns),top=Math.round(row*png.height/rows),w=Math.round((column+1)*png.width/columns)-left,h=Math.round((row+1)*png.height/rows)-top,rgba=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)rgba.set(png.data.subarray(((top+y)*png.width+left)*4,((top+y)*png.width+left+w)*4),y*w*4);
 const neighbours=p=>{const x=p%w,y=Math.floor(p/w);return [x?p-1:-1,x+1<w?p+1:-1,y?p-w:-1,y+1<h?p+w:-1].filter(n=>n>=0);};
 const valid=(p,a)=>{const i=p*4;return rgba[i+3]>=a&&(!rejectRed||!(rgba[i]>180&&rgba[i+1]<100&&rgba[i+2]<110));};
 const seen=new Uint8Array(w*h),components=[];
 for(let p=0;p<seen.length;p++){
  if(seen[p]||!valid(p,64))continue;const points=[p];seen[p]=1;
  for(let i=0;i<points.length;i++)for(const n of neighbours(points[i]))if(!seen[n]&&valid(n,64)){seen[n]=1;points.push(n);}
  components.push(points);
 }
 components.sort((a,b)=>b.length-a.length);if(!components.length||components[0].length<100)throw Error('Empty source cell');
 const core=components.filter(c=>c.length>=Math.max(12,components[0].length*.001)).flat(),body=[...core],mask=new Uint8Array(w*h);for(const p of core)mask[p]=1;
 for(let i=0;i<body.length;i++)for(const n of neighbours(body[i]))if(!mask[n]&&valid(n,8)){mask[n]=1;body.push(n);}
 const stats=pointStats(core,w),paint=core.filter(p=>materialMask(...rgba.subarray(p*4,p*4+3))*rgba[p*4+3]>=64);
 let border=0;for(const p of core){const x=p%w,y=Math.floor(p/w);if(!x||!y||x===w-1||y===h-1)border++;}
 return {w,h,rgba,core,body,paint,stats,border,sourceCell:{left,top,w,h},componentCount:components.length};
}
export function pointStats(points,w){
 if(!points.length)throw Error('Missing measurement points');let cx=0,cy=0,left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const p of points){const x=p%w,y=Math.floor(p/w);cx+=x;cy+=y;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 cx/=points.length;cy/=points.length;let xx=0,xy=0,yy=0;
 for(const p of points){const x=p%w-cx,y=Math.floor(p/w)-cy;xx+=x*x;xy+=x*y;yy+=y*y;}
 const angle=.5*Math.atan2(2*xy,xx-yy),ux=Math.cos(angle),uy=Math.sin(angle);let low=Infinity,high=-Infinity;
 for(const p of points){const v=p%w*ux+Math.floor(p/w)*uy;low=Math.min(low,v);high=Math.max(high,v);}
 return {cx,cy,left,top,right,bottom,width:right-left+1,height:bottom-top+1,principalExtent:high-low+1,principalAngleDegrees:angle*180/Math.PI,count:points.length};
}
export function standingLandmarks(cell,unit){
 const {rgba,w,h,core,stats}=cell,eligible=new Set(core.filter(p=>{const i=p*4,[r,g,b]=rgba.subarray(i,i+3);return Math.floor(p/w)>stats.top+stats.height*.52&&r>g*1.10&&g>b*1.10&&r<190;}));
 const seen=new Set(),parts=[];
 for(const p of eligible){
  if(seen.has(p))continue;const points=[p];seen.add(p);
  for(let i=0;i<points.length;i++){const q=points[i],x=q%w,y=Math.floor(q/w);for(const n of [x?q-1:-1,x+1<w?q+1:-1,y?q-w:-1,y+1<h?q+w:-1])if(eligible.has(n)&&!seen.has(n)){seen.add(n);points.push(n);}}
  const s=pointStats(points,w);if(points.length>=8)parts.push({points,stats:s,score:points.length*Math.min(1,s.width/s.height)});
 }
 parts.sort((a,b)=>b.score-a.score);
 if(!parts.length)throw Error("Missing foot registration");
 const feet=parts.slice(0,2).filter(p=>p.score>=parts[0].score*.15).map(part=>{
  const sole=part.points.filter(p=>Math.floor(p/w)>=part.stats.bottom-Math.max(1,stats.height*.008));
  return {x:sole.reduce((s,p)=>s+p%w,0)/sole.length,y:part.stats.bottom};
 });
 if(!feet.length)throw Error('Missing foot registration');
 const pivot={x:feet.reduce((s,f)=>s+f.x,0)/feet.length,y:feet.reduce((s,f)=>s+f.y,0)/feet.length};
 const head=unit==='machine_gunner'?core.filter(p=>{const i=p*4,[r,g,b]=rgba.subarray(i,i+3);return r>90&&r>g*1.05&&g>b*1.25;}):cell.paint;
 if(!head.length)throw Error('Missing head material landmark');
 const headTop=head.reduce((min,p)=>Math.min(min,Math.floor(p/w)),Infinity),span=pivot.y-headTop;
 if(span<20)throw Error('Invalid body-height registration');
 return {pivot,headTop,span,feet};
}
