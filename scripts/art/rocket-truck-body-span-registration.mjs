import {bodyShellEnvelope} from './rocket-truck-body-registration.mjs';
// Strongly saturated paint rejects grey-purple steel. Quantile support rejects isolated
// outliers; the measured feature spans the whole painted vehicle along its chassis axis.
export function paintedBodySpan(image,axis){
 const values=[],points=[];
 for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
  const i=(y*image.width+x)*4,[r,g,b,a]=image.data.subarray(i,i+4);
  if(a<192||r-g<45||b-g<30||(Math.max(r,g,b)-Math.min(r,g,b))/Math.max(1,r,g,b)<.35)continue;
  points.push([x+.5,y+.5]);values.push((x+.5)*axis[0]+(y+.5)*axis[1]);
 }
 if(values.length<100)throw Error('Insufficient saturated body paint');
 values.sort((a,b)=>a-b);const low=values[Math.floor((values.length-1)*.01)],high=values[Math.ceil((values.length-1)*.99)];
 const clean={...image,data:Buffer.from(image.data)};
 for(let i=0;i<clean.data.length;i+=4){const[r,g,b,a]=clean.data.subarray(i,i+4);if(a<192||r-g<45||b-g<30||(Math.max(r,g,b)-Math.min(r,g,b))/Math.max(1,r,g,b)<.35)clean.data[i+3]=0;}
 return{...bodyShellEnvelope(clean),axis,low,high,span:high-low,selectedPixels:points.length};
}
export function registerBodySpan(source,model,{axis,modelPixelsPerMetre,targetPixelsPerMetre,modelOrigin=[512,470]}){
 const from=paintedBodySpan(source,axis),to=paintedBodySpan(model,axis),conversion=targetPixelsPerMetre/modelPixelsPerMetre,scale=to.span*conversion/from.span;
 const sourcePivot=from.centroid.map((n,i)=>n-(to.centroid[i]-modelOrigin[i])*conversion/scale);
 return{feature:'1st–99th percentile saturated painted vehicle span along projected chassis axis',source:from,model:to,modelPixelsPerMetre,targetPixelsPerMetre,scale,sourcePivot,spanRelativeError:from.span*scale/(to.span*conversion)-1,areaRelativeError:from.area*scale**2/(to.area*conversion**2)-1};
}
