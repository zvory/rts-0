import {materialMask}from './kriegsia-angle-candidate-pixels.mjs';

// Broad magenta-material envelope across the painted vehicle, including qualifying hubs.
// This is not semantic body-part segmentation, and equal area does not imply equal extents.
// Fixed steel rails/tyres/glass and separately layered rockets cannot influence this fit.
// The convex envelope bridges panel seams and shading gaps; a hub/boot-sized detail never
// sets scale. This is deliberately not the whole sprite silhouette or its longest axis.
export function bodyShellEnvelope(image,{alphaThreshold=128,purityThreshold=.8}={}){
 const points=[];
 for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
  const i=(y*image.width+x)*4;
  if(image.data[i+3]>alphaThreshold&&materialMask(image.data[i],image.data[i+1],image.data[i+2])>purityThreshold)points.push([x+.5,y+.5]);
 }
 if(points.length<100)throw Error('Insufficient painted body-shell coverage');
 points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),lower=[],upper=[];
 for(const p of points){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p);}
 for(let i=points.length-1;i>=0;i--){const p=points[i];while(upper.length>1&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p);}
 const polygon=[...lower.slice(0,-1),...upper.slice(0,-1)];let twiceArea=0,cx=0,cy=0;
 for(let i=0;i<polygon.length;i++){const p=polygon[i],q=polygon[(i+1)%polygon.length],c=p[0]*q[1]-q[0]*p[1];twiceArea+=c;cx+=(p[0]+q[0])*c;cy+=(p[1]+q[1])*c;}
 if(Math.abs(twiceArea)<100)throw Error('Degenerate body-shell envelope');
 return{polygon,area:Math.abs(twiceArea)/2,centroid:[cx/(3*twiceArea),cy/(3*twiceArea)],bounds:{left:Math.min(...polygon.map(p=>p[0])),right:Math.max(...polygon.map(p=>p[0])),top:Math.min(...polygon.map(p=>p[1])),bottom:Math.max(...polygon.map(p=>p[1]))},paintPixels:points.length};
}
export function registerBodyShell(source,model,{modelPixelsPerMetre,targetPixelsPerMetre,modelOrigin=[512,470]}={}){
 const from=bodyShellEnvelope(source),to=bodyShellEnvelope(model),conversion=targetPixelsPerMetre/modelPixelsPerMetre;
 const targetArea=to.area*conversion**2,scale=Math.sqrt(targetArea/from.area);
 const sourcePivot=from.centroid.map((n,i)=>n-(to.centroid[i]-modelOrigin[i])*conversion/scale);
 return{feature:'projected painted hood/cabin/fender/rear-deck body-shell envelope',source:from,model:to,modelPixelsPerMetre,targetPixelsPerMetre,targetArea,scale,sourcePivot,areaRelativeError:from.area*scale**2/targetArea-1};
}
