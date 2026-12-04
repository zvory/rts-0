import assert from "node:assert/strict";
import {buildDirectionalHorizonMask,supportsUnifiedGpuShadowPass} from "../../client/src/renderer/unified_gpu_shadows.js";
import {createCliffTopMaterial} from "../../client/src/renderer/cliff_rock_material.js";
import {CLIFF_VARIANTS} from "../../client/src/renderer/cliff_variant.js";
import {rebuildCliffContourCandidate} from "../../client/src/renderer/cliff_contour.js";

const field={width:129,height:129,step:2,data:new Float32Array(129*129)};
for(let y=48;y<80;y++)for(let x=48;x<80;x++)field.data[y*129+x]=48;
const map={width:8,height:8,tileSize:32,elevation:Array(64).fill(0),sun:{azimuthDegrees:90,elevationDegrees:45,warmth:8},visualCliffHeight:field};
const maskFor=(azimuth,elevation=45)=>buildDirectionalHorizonMask({...map,sun:{...map.sun,azimuthDegrees:azimuth,elevationDegrees:elevation}});
const centroid=mask=>{let sum=0,xSum=0;for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){const value=mask.data[y*mask.width+x];sum+=value;xSum+=(x+.5)*8*value;}return{sum,x:xSum/sum};};
const east=centroid(maskFor(90)),west=centroid(maskFor(270));
assert(east.x<96&&west.x>160,"sun reversal must move cast coverage to opposite sides");
assert.equal(east.sum,west.sum,"symmetric sun reversal preserves coverage");
assert(centroid(maskFor(90,20)).sum>centroid(maskFor(90,65)).sum,"lower sun makes a larger cast shadow");
const baseline=buildDirectionalHorizonMask({...map,visualCliffHeight:null});
const zero=buildDirectionalHorizonMask({...map,visualCliffHeight:{...field,data:new Float32Array(field.data.length)}});
assert.deepEqual(zero.data,baseline.data,"zero-height cliffs exactly match existing ground pass");
assert(zero.data.every(value=>value===0));
assert.equal(supportsUnifiedGpuShadowPass({...map,sun:null}),false);

const signatures=CLIFF_VARIANTS.map(preset=>{
  const top=createCliffTopMaterial(preset),values=[];
  for(let y=0;y<40;y+=3)for(let x=0;x<40;x+=3){const rgb=top(x,y,.7);assert(rgb.every(v=>Number.isFinite(v)&&v>=8&&v<150),"arid cap is dark textured material, not black placeholder");values.push(...rgb);}
  assert(values.reduce((a,b)=>a+b,0)/values.length<85,"top remains predominantly dark arid rock");
  assert(Math.max(...values)-Math.min(...values)>8,"top contains procedural variation");
  return values.map(v=>v.toFixed(3)).join(",");
});
assert.equal(new Set(signatures).size,3,"three candidate treatments must differ");

const images=[],gridPoints=[];
const savedPixi=globalThis.PIXI,savedCanvas=globalThis.OffscreenCanvas;
globalThis.OffscreenCanvas=class{constructor(w,h){this.width=w;this.height=h;}getContext(){return{createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:image=>images.push({image,w:this.width,h:this.height})}}};
class Display{constructor(texture){this.texture=texture;this.position={set:(x,y)=>{this.x=x;this.y=y;}};this.scale={set:v=>this.zoom=v};this.children=[];}addChild(v){this.children.push(v);return v;}destroy(){}}
class Graphics extends Display{moveTo(x,y){gridPoints.push([x,y]);return this;}lineTo(x,y){gridPoints.push([x,y]);return this;}stroke(){return this;}}
globalThis.PIXI={Container:Display,Graphics,Sprite:Display,Texture:{from:canvas=>({source:{},canvas})}};
const rasterMap={width:24,height:16,tileSize:32,terrain:Array(24*16).fill(0),sun:map.sun};
for(let y=4;y<8;y++){for(let x=4;x<8;x++)rasterMap.terrain[y*24+x]=1;rasterMap.terrain[y*24+13]=1;}
for(let y=11;y<14;y++)for(let x=2;x<22;x++)rasterMap.terrain[y*24+x]=1;
const renderer={layers:{terrain:new Display()}};rebuildCliffContourCandidate(renderer,rasterMap);
assert(rasterMap.visualCliffHeight?.data?.some(v=>v>0));
assert(gridPoints.every(([x,y])=>x%32===0&&y%32===0),"grid must use actual 32-world-pixel tile boundaries");
let painted=0,darkColored=0;
for(const sprite of renderer._cliffContourCandidate.children){const{image,w,h}=images.shift();assert(w<=2048&&h<=2048,"large connected ridges must fit bounded GPU textures");for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(!image.data[i+3])continue;const wx=sprite.x+(x+.5)/4,wy=sprite.y+(y+.5)/4;assert.equal(rasterMap.terrain[Math.floor(wy/32)*24+Math.floor(wx/32)],1,"vertical art or foot blend may not cover walkable ground");painted++;if(image.data[i]>0&&image.data[i]<90&&image.data[i+1]>0&&image.data[i+2]>0)darkColored++;}}
assert(darkColored>1000);assert(painted>10000);
rebuildCliffContourCandidate(renderer,{...rasterMap,terrain:Array(24*16).fill(0)});
assert.equal(renderer._cliffContourCandidate,null,"zero-rock map clears old cliff art");
console.log(JSON.stringify({shadowEast:east,shadowWest:west,zeroHeightParity:true,variants:3,paintedTexels:painted,footprintClipped:true,gridTileSize:32}));

if(savedPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=savedPixi;
if(savedCanvas===undefined)delete globalThis.OffscreenCanvas;else globalThis.OffscreenCanvas=savedCanvas;
