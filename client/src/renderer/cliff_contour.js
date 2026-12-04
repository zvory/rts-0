import { CLIFF_VARIANT_INDEX, CLIFF_VARIANTS } from "./cliff_variant.js";
import { rebuildCliffReviewGrid } from "./cliff_review_grid.js";
import { shadowSunModel } from "./unified_gpu_shadows.js";
import { createCliffTopMaterial, createCliffRockMaterial } from "./cliff_rock_material.js";
import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { preparedCliffBake } from "./cliff_bake_cache.js";
import { hash2 } from "./shared.js";

// Continuous cliff volume, clipped inside the authoritative blocking footprint.
const FIELD_STEP = 2;
const VIEW_SLOPE = 1 / Math.cos(35 * Math.PI / 180);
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
  for(let pass=0;pass<3;pass++) {mask=blur(mask,w,h,4,true);mask=blur(mask,w,h,4,false);}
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
    if(!rock(Math.floor(wx/ts),Math.floor(wy/ts))) continue;
    // Multiple scales move the geometry itself: broad coves and fine chipped projections.
    const warpX=(noise(wx/53,wy/53)-.5 )*25+(noise(wx/13+17,wy/13)-.5)*4;
    const warpY=(noise(wx/47+81,wy/47)-.5 )*25+(noise(wx/17,wy/17+23)-.5)*4;
    const erosion=.68+(noise(wx/37+7,wy/37+11)-.5 )*.16;
    const d=sample(mask,wx+warpX,wy+warpY)-erosion;
    const peak=37+noise(wx/93+73,wy/93)*24+noise(wx/29,wy/29+39)*9;
    const rise=clamp(d/.10);
    const index=y*w+x;
    depths[index]=d;
    plateaus[index]=peak;
    const talus=Math.pow(noise(wx/5,wy/5+91),4)*10*clamp(1-Math.abs(d+.035)/.13);
    heights[index]=Math.max(peak*Math.pow(rise,.24),talus);
  }
  return {w,h,rock,heightData:heights,heightAt:(x,y)=>sample(heights,x,y),depthAt:(x,y)=>sample(depths,x,y),peakAt:(x,y)=>sample(plateaus,x,y)};
}

// Standard grayscale morphological opening (erosion then dilation) removes
// sub-world-pixel contour splinters without changing the broad landform.
function removeContourSplinters(rgba,width,height,radius=4) {
  let source=new Uint8Array(width*height);
  for(let i=0;i<source.length;i++) source[i]=rgba[i*4+3];
  const filter=(input,horizontal,maximum)=>{
    const output=new Uint8Array(input.length),lines=horizontal?height:width,length=horizontal?width:height;
    for(let line=0;line<lines;line++) for(let at=0;at<length;at++) {
      let value=maximum?0:255;
      for(let d=-radius;d<=radius;d++) {
        const p=at+d,sample=input[horizontal?line*width+clamp(p,0,length-1):clamp(p,0,length-1)*width+line];
        value=maximum?Math.max(value,sample):Math.min(value,sample);
      }
      output[horizontal?line*width+at:at*width+line]=value;
    }
    return output;
  };
  source=filter(filter(source,true,false),false,false);
  source=filter(filter(source,true,true),false,true);
  for(let i=0;i<source.length;i++) rgba[i*4+3]=Math.min(rgba[i*4+3],source[i]);
}

export function rebuildCliffContourCandidate(renderer,map) {
  renderer._cliffContourCandidate?.destroy({children:true,texture:true,textureSource:true});
  renderer._cliffContourCandidate=null;
  renderer._cliffReviewGrid?.destroy();renderer._cliffReviewGrid=null;
  if(!map) return;
  map.visualCliffHeight=null;
  if(!map.terrain.some(code=>code===1)) {rebuildCliffReviewGrid(renderer,map);return;}
  const prepared=preparedCliffBake(map);
  const container=new PIXI.Container();renderer.layers.terrain.addChild(container);
  renderer._cliffContourCandidate=container;
  const addChunk=(chunk,scale)=>{
    const canvas=chunk.canvas || createWorkerSafeCanvas(chunk.width,chunk.height);
    if(!chunk.canvas) {
      const ctx=canvas.getContext("2d"),pixels=ctx.createImageData(chunk.width,chunk.height);
      pixels.data.set(chunk.rgba);ctx.putImageData(pixels,0,0);
    }
    const texture=PIXI.Texture.from(canvas);texture.source.scaleMode="linear";
    const sprite=new PIXI.Sprite(texture);sprite.position.set(chunk.x,chunk.y);sprite.scale.set(1/scale);container.addChild(sprite);
  }
  const bake=prepared || bakeCliffContour(map,chunk=>addChunk(chunk,4));
  if(prepared) for(const chunk of prepared.chunks) addChunk(chunk,prepared.scale);
  map.visualCliffHeight=bake.field;
  rebuildCliffReviewGrid(renderer,map);
  renderer._cliffContourEvidence=bake.evidence;
}

// The offline baker and uncached authored maps use the exact same rasterizer.
export function bakeCliffContour(map, emitChunk = null) {
  const field=buildCliffLandform(map),ts=map.tileSize,scale=4;
  const sun=shadowSunModel(map.sun),sunNorm=1/Math.hypot(1,sun.slope);
  const rockMaterial=createCliffRockMaterial(map.width*ts);
  const preset=CLIFF_VARIANTS[CLIFF_VARIANT_INDEX]||CLIFF_VARIANTS[0],topMaterial=createCliffTopMaterial(preset);
  const chunks=[];
  const visited=new Set(),components=[];
  for(let y=0;y<map.height;y++) for(let x=0;x<map.width;x++) {
    const id=y*map.width+x;if(visited.has(id)||!field.rock(x,y)) continue;
    const queue=[[x,y]],tiles=[];visited.add(id);
    for(let i=0;i<queue.length;i++) {
      const [cx,cy]=queue[i];tiles.push([cx,cy]);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx=cx+dx,ny=cy+dy,key=ny*map.width+nx;
        if(!visited.has(key)&&field.rock(nx,ny)){visited.add(key);queue.push([nx,ny]);}
      }
    }
    // Bound textures for real maps with a connected perimeter ridge. All chunks
    // sample the same field; chunk bounds never change geometry or materials.
    const chunks=new Map();
    for(const tile of tiles) {
      const key=`${Math.floor(tile[0]/16)},${Math.floor(tile[1]/16)}`;
      if(!chunks.has(key)) chunks.set(key,[]);
      chunks.get(key).push(tile);
    }
    components.push(...chunks.values());
  }
  // A second volume warp changes each height slice independently: buttresses at one
  // height can protrude while the band above recedes. These are geometry shifts.
  const warpWidth=Math.ceil(map.width*ts/2),warpLayers=103;
  const warpX=new Float32Array(warpWidth*warpLayers),warpY=new Float32Array(warpWidth*warpLayers);
  for(let zi=0;zi<warpLayers;zi++) for(let xi=0;xi<warpWidth;xi++) {
    const z=zi*.75,x=xi*2,envelope=Math.sin(Math.PI*clamp(z/77));
    const idx=zi*warpWidth+xi;
    warpX[idx]=(noise(x/47+31,z/19)-.5)*11*envelope;
    warpY[idx]=((noise(x/31,z/15+9)-.5)*25+(noise(x/11,z/6)-.5)*4)*envelope;
  }
  const warpAt=(data,x,z)=>{
    const xx=clamp(x/2,0,warpWidth-1),zz=clamp(z/.75,0,warpLayers-1);
    const ix=Math.floor(xx),iz=Math.floor(zz),u=xx-ix,v=zz-iz;
    const jx=Math.min(warpWidth-1,ix+1),jz=Math.min(warpLayers-1,iz+1);
    return ((data[iz*warpWidth+ix]||0)*(1-u)+(data[iz*warpWidth+jx]||0)*u)*(1-v)
      +((data[jz*warpWidth+ix]||0)*(1-u)+(data[jz*warpWidth+jx]||0)*u)*v;
  };
  const detailRelief=(x,z)=>rockMaterial.reliefAt(x,z)*Math.sin(Math.PI*clamp(z/77));
  const density=(x,y,z)=>field.heightAt(x+warpAt(warpX,x,z),y+warpAt(warpY,x,z)+detailRelief(x,z))-z;
  let opaquePixels=0;
  for(const tiles of components) {
    const minX=Math.min(...tiles.map(t=>t[0]))*ts,minY=Math.min(...tiles.map(t=>t[1]))*ts;
    const maxX=(Math.max(...tiles.map(t=>t[0]))+1)*ts,maxY=(Math.max(...tiles.map(t=>t[1]))+1)*ts;
    const width=(maxX-minX)*scale,height=(maxY-minY)*scale;
    const rgba=new Uint8ClampedArray(width*height*4);
    for(const [tx,ty] of tiles) {
    for(let by=0;by<ts*scale;by++) for(let bx=0;bx<ts*scale;bx++) {
      const x=tx*ts+(bx+.5)/scale,y=ty*ts+(by+.5)/scale;
      const outputDepth=field.depthAt(x,y);
      if(outputDepth<-.10) continue;
      let z=76,sy=0,hit=false;
      for(;z>=0;z-=.4) {sy=y+z*VIEW_SLOPE;if(density(x,sy,z)>=0&&z>0){hit=true;break;}}
      if(hit) {
        // Refine the first solid crossing, removing visible fixed-step contour bands.
        let lo=z,hi=z+.4;
        for(let refine=0;refine<5;refine++){const mid=(lo+hi)/2;if(density(x,y+mid*VIEW_SLOPE,mid)>=0)lo=mid;else hi=mid;}
        z=(lo+hi)/2;sy=y+z*VIEW_SLOPE;
      }
      const qx=x+warpAt(warpX,x,z),qy=sy+warpAt(warpY,x,z)+detailRelief(x,z);
      const index=(((ty*ts-minY)*scale+by)*width+(tx*ts-minX)*scale+bx)*4;
      if(!hit) {
        // Ground-colored scree restricted to the blocked footprint; no spill onto infantry.
        const loose=field.depthAt(x,y);
        if(loose<-.15) continue;
        const n=noise(x*.23,y*.23),alpha=clamp((loose+.15)*3)*preset.dustAlpha;
        for(let channel=0;channel<3;channel++)rgba[index+channel]=preset.dust[channel]+n*15;
        rgba[index+3]=alpha*255;
        continue;
      }
      const peak=field.peakAt(qx,qy),depth=field.depthAt(qx,qy);
      // Carry cap soil over the rounded lip rather than switching materials at
      // a hard height/depth threshold. Coherent breakup avoids a uniform stripe.
      const lipNoise=(noise(qx/9+51,qy/9)-.5)*2;
      const topWeight=smooth(clamp((z-peak+8+lipNoise)/7))
        *smooth(clamp((depth-.08)/.10))*smooth(clamp((outputDepth-.04)/.10));
      let topRgb=null;
      if(topWeight>0) {
        const hx=(field.heightAt(qx+2,qy)-field.heightAt(qx-2,qy))/4;
        const hy=(field.heightAt(qx,qy+2)-field.heightAt(qx,qy-2))/4;
        const topLight=clamp((-hx*sun.directionX-hy*sun.directionY+sun.slope)*sunNorm/Math.hypot(hx,hy,1));
        topRgb=topMaterial(qx,qy,topLight);
        if(topWeight>=.999) {
          rgba[index]=topRgb[0];rgba[index+1]=topRgb[1];rgba[index+2]=topRgb[2];
          rgba[index+3]=255;opaquePixels++;continue;
        }
      }
      const dx=(density(x+1.8,sy,z)-density(x-1.8,sy,z))/3.6;
      const dy=(density(x,sy+1.8,z)-density(x,sy-1.8,z))/3.6;
      const dz=(density(x,sy,z+1.5)-density(x,sy,z-1.5))/3;
      const inv=1/Math.hypot(dx,dy,dz);
      const light=clamp((-dx*sun.directionX-dy*sun.directionY-dz*sun.slope)*sunNorm*inv,.0,1);
      // Normal-direction ambient occlusion on the same displaced solid field.
      // This is a field-space sampling adaptation, not an SSAO screen filter.
      const nx=-dx*inv,ny=-dy*inv,nz=-dz*inv;
      let occlusion=0;
      for(const [distance,weight] of [[1.8,.45],[4.5,.35],[10,.20]]) {
        const approximateDistance=-density(x+nx*distance,sy+ny*distance,z+nz*distance)*inv;
        occlusion+=clamp((distance-approximateDistance)/distance)*weight;
      }
      const ao=1-occlusion*.44;
      const joint=rockMaterial.jointAt(x,z),bed=rockMaterial.bedAt(x,z),tone=rockMaterial.toneAt(x,z);
      const grain=rockMaterial.grainAt(x+sy*.13,z+sy*.19);
      const value=(.61+light*.69)*ao*(1+tone*.17+grain*.11-joint*.29-bed*.13);
      const toe=clamp(z/8);
      const moss=noise(x/8,sy/9+28)>.53?(1-toe)*.45:0;
      rgba[index]=((137+tone*8)*value)*(1-moss)+72*moss;
      rgba[index+1]=((129+tone*4)*value)*(1-moss)+82*moss;
      rgba[index+2]=((111-tone*3)*value)*(1-moss)+45*moss;
      if(topRgb) for(let c=0;c<3;c++) rgba[index+c]=rgba[index+c]*(1-topWeight)+topRgb[c]*topWeight;
      const footT=clamp(z/preset.fadeHeight),footBlend=footT*footT*(3-2*footT);
      rgba[index+3]=footBlend*255;opaquePixels++;
    }
  }
  removeContourSplinters(rgba,width,height);
  const chunk={x:minX,y:minY,width,height,rgba};
  if(emitChunk) emitChunk(chunk);else chunks.push(chunk);
  }
  return {
    field:{width:field.w,height:field.h,step:FIELD_STEP,data:field.heightData},
    chunks,scale,
    evidence:{variant:preset.id,opaquePixels,footprintClipped:true,fieldStep:FIELD_STEP,texturePixelsPerWorldPixel:scale,projectionTilt:35},
  };
}
