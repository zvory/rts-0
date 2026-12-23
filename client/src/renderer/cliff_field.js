import { hash2 } from "./shared.js";

// Eight-world-pixel geometry shared by the cliff model and static shadow cache.
export const CLIFF_FIELD_STEP = 8;
const FIELD_STEP = CLIFF_FIELD_STEP;
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const smooth = t => t*t*(3-2*t);
function noise(x,y) {
  const ix=Math.floor(x),iy=Math.floor(y),u=smooth(x-ix),v=smooth(y-iy);
  return (hash2(ix,iy)*(1-u)+hash2(ix+1,iy)*u)*(1-v)
    +(hash2(ix,iy+1)*(1-u)+hash2(ix+1,iy+1)*u)*v;
}
function blur(input,w,h,radius,horizontal) {
  const out=new Float32Array(input.length);
  const lines=horizontal?h:w,length=horizontal?w:h;
  for(let line=0;line<lines;line++) {
    const at=p=>horizontal?line*w+p:p*w+line;
    let sum=0;
    for(let j=-radius;j<=radius;j++) sum+=input[at(clamp(j,0,length-1))];
    for(let p=0;p<length;p++) {
      out[at(p)]=sum/(2*radius+1);
      sum+=input[at(clamp(p+radius+1,0,length-1))]-input[at(clamp(p-radius,0,length-1))];
    }
  }
  return out;
}
export function buildCliffLandform(map) {
  const ts=map.tileSize,w=Math.ceil(map.width*ts/FIELD_STEP),h=Math.ceil(map.height*ts/FIELD_STEP);
  let mask=new Float32Array(w*h);
  const rock=(x,y)=>x>=0&&y>=0&&x<map.width&&y<map.height&&map.terrain[y*map.width+x]===1;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) mask[y*w+x]=rock(Math.floor(x*FIELD_STEP/ts),Math.floor(y*FIELD_STEP/ts))?1:0;
  // Repeated box convolution approximates a Gaussian: rounds corners before contour warping.
  for(let pass=0;pass<2;pass++) {mask=blur(mask,w,h,1,true);mask=blur(mask,w,h,1,false);}
  const sample=(data,x,y)=>{
    x=clamp(x/FIELD_STEP,0,w-1);y=clamp(y/FIELD_STEP,0,h-1);
    const ix=Math.floor(x),iy=Math.floor(y),u=x-ix,v=y-iy;
    const a=data[iy*w+ix]||0,b=data[iy*w+Math.min(w-1,ix+1)]||0;
    const c=data[Math.min(h-1,iy+1)*w+ix]||0,d=data[Math.min(h-1,iy+1)*w+Math.min(w-1,ix+1)]||0;
    return (a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v;
  };
  const heights=new Float32Array(w*h),depths=new Float32Array(w*h),plateaus=new Float32Array(w*h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const wx=x*FIELD_STEP,wy=y*FIELD_STEP;
    const tx=Math.floor(wx/ts),ty=Math.floor(wy/ts);
    if(!rock(tx,ty)) continue;
    // Multiple scales move the geometry itself: broad coves and fine chipped projections.
    const warpX=(noise(wx/53,wy/53)-.5 )*25+(noise(wx/13+17,wy/13)-.5)*4;
    const warpY=(noise(wx/47+81,wy/47)-.5 )*25+(noise(wx/17,wy/17+23)-.5)*4;
    const erosion=.68+(noise(wx/37+7,wy/37+11)-.5 )*.16;
    let d=sample(mask,wx+warpX,wy+warpY)-erosion;
    // Erosion can leave an isolated blocker with no samples under a column.
    // Keep a small central outcrop in both the model and its shadow field.
    if(!rock(tx-1,ty)&&!rock(tx+1,ty)&&!rock(tx,ty-1)&&!rock(tx,ty+1)) {
      const radius=Math.hypot(wx%ts-ts/2,wy%ts-ts/2);
      d=Math.max(d,.10-.01*radius);
    }
    const peak=37+noise(wx/93+73,wy/93)*24+noise(wx/29,wy/29+39)*9;
    const rise=clamp(d/.10);
    const index=y*w+x;
    depths[index]=d;
    plateaus[index]=peak;
    const talus=Math.pow(noise(wx/5,wy/5+91),4)*10*clamp(1-Math.abs(d+.035)/.13);
    heights[index]=Math.max(peak*Math.pow(rise,.24),talus);
  }
  return {w,h,rock,depthData:depths,peakData:plateaus,heightData:heights,heightAt:(x,y)=>sample(heights,x,y),depthAt:(x,y)=>sample(depths,x,y),peakAt:(x,y)=>sample(plateaus,x,y)};
}
