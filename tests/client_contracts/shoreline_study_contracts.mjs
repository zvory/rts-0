import assert from "node:assert/strict";
import { TERRAIN } from "../../client/src/protocol.js";
import { shorelineField, reconcileShorelineLayer, destroyShorelineLayer } from "../../client/src/renderer/shoreline.js";
import { getVisualProfile, resolveVisualProfileLaunch } from "../../client/src/visual_profiles.js";
import { installFakePixi } from "./pixi_fakes.mjs";

const SAMPLES = 8;
const RANGE = 128;

assert.equal(resolveVisualProfileLaunch(null).profile,null);
for(let i=1;i<=3;i++) assert.equal(getVisualProfile(`shoreline-study-${i}`).shorelineTechnique,i);
const map={width:3,height:1,tileSize:32,terrain:[0,2,0]};
const field=shorelineField(map);
const value=(x,channel=0)=>field.pixels[(4*field.width+x)*4+channel];
assert(value(7)<128 && value(8)>128,"distance changes sign at the bank");
assert(value(8)<value(11),"water gets deeper toward the center");
assert.equal(value(4,1),0);
assert.equal(value(12,1),255);
for(const code of [0,2]) {
 const uniform=shorelineField({...map,terrain:[code,code,code]});
 assert.equal(uniform.pixels[0],code===2?255:0,"uniform maps saturate without artificial banks");
}
// Rounded artwork changes corner silhouettes while preserving authoritative water bits.
for (const terrain of [[2, 0, 0, 0], [0, 2, 2, 2]]) {
 const corner = shorelineField({width:2,height:2,tileSize:32,terrain});
 const sample = (x,y,c=0)=>corner.pixels[(y*corner.width+x)*4+c];
 const waterCorner = terrain[0]===2;
 assert.equal(sample(7,7)>128,!waterCorner,"convex and concave corners curve away from the square vertex");
 assert.equal(sample(7,4)>128,waterCorner,"straight banks retain their position");
 for(let y=0;y<corner.height;y++)for(let x=0;x<corner.width;x++)
  assert.equal(sample(x,y,1),terrain[Math.floor(y/8)*2+Math.floor(x/8)]===2?255:0,"visual rounding preserves water classification");
}
const restore=installFakePixi();
try {
 const layer=new PIXI.Container();
 const renderer={_map:map,layers:{terrain:layer},world:{tint:0xfff3e2}};
 reconcileShorelineLayer(renderer);
 assert.equal(renderer._shorelineTechnique,3,"ordinary matches use animated swash");
 assert.equal(layer.children.length,1);
 reconcileShorelineLayer(renderer,1);
 const first=renderer._shorelineLayer;
 reconcileShorelineLayer(renderer,1);
 assert.equal(renderer._shorelineLayer,first,"frames reuse the cached field and geometry");
 first.update(2500);
 assert.equal(first.uniforms.uniforms.uTime,2.5,"animation follows the presentation clock");
 reconcileShorelineLayer(renderer,2);
 assert(first.mesh.destroyed,"switching profiles releases the previous mesh");
 assert.equal(layer.children.length,1);
 const second=renderer._shorelineLayer;
 renderer._map={...map};
 reconcileShorelineLayer(renderer,2);
 assert(second.mesh.destroyed,"map replacement invalidates the cached distance field");
 reconcileShorelineLayer(renderer,0);
 assert.equal(renderer._shorelineTechnique,3,"removing the profile restores swash");
 renderer._map={...map,terrain:[0,0,0]};
 reconcileShorelineLayer(renderer);
 assert.equal(layer.children.length,0,"uniform maps allocate no GPU shoreline resources");
 renderer._map=null;
 reconcileShorelineLayer(renderer);
 destroyShorelineLayer(renderer);
} finally { restore(); }
// Exhaust all grass/rock/water 2x2 maps, including all-water, all-cliff, no-water,
// no-walkable-land and equal-distance banks, with experimental cliffs both on and off.
for (let encoded = 0; encoded < 3 ** 4; encoded++) {
 const terrain = Array.from({length:4}, (_, index) => Math.floor(encoded / 3 ** index) % 3);
 for (const experimental of [false,true]) {
  const candidate = {width:2,height:2,tileSize:32,terrain,
   ...(experimental ? {cliffGroundMap:{}} : {})};
  assert.deepEqual(shorelineField(candidate),originalShorelineField(candidate),
   `shoreline RGBA parity for terrain ${terrain}, experimental=${experimental}`);
 }
}
// Larger deterministic fields exercise longer diagonals and clamped distance channels.
let seed = 192837;
for (let sample = 0; sample < 12; sample++) {
 const width = 5 + sample, height = 4 + sample % 5;
 const terrain = Array.from({length:width*height}, () => {
  seed = (Math.imul(seed,1664525)+1013904223)>>>0;
  return sample % 2 ? (seed % 2 ? TERRAIN.GRASS : TERRAIN.WATER) : seed % 3;
 });
 for (const experimental of [false,true]) {
  const candidate = {width,height,tileSize:32,terrain,
   ...(experimental ? {cliffGroundMap:{}} : {})};
  assert.deepEqual(shorelineField(candidate),originalShorelineField(candidate),
   `shoreline RGBA parity for deterministic field ${sample}, experimental=${experimental}`);
 }
}
console.log("shoreline study contracts passed (186 exact RGBA parity comparisons)");

// Frozen f9ec43f76 field builder: preserve rounded banks and every cliff/water tie byte.
function distanceTo(mask, width, height, target) {
 const d=Float32Array.from(mask, value => value===target ? 0 : 1e6);
 for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
  const i=y*width+x;
  if(x) d[i]=Math.min(d[i],d[i-1]+1);
  if(y) d[i]=Math.min(d[i],d[i-width]+1);
  if(x&&y) d[i]=Math.min(d[i],d[i-width-1]+Math.SQRT2);
  if(x+1<width&&y) d[i]=Math.min(d[i],d[i-width+1]+Math.SQRT2);
 }
 for(let y=height-1;y>=0;y--) for(let x=width-1;x>=0;x--) {
  const i=y*width+x;
  if(x+1<width) d[i]=Math.min(d[i],d[i+1]+1);
  if(y+1<height) d[i]=Math.min(d[i],d[i+width]+1);
  if(x&&y+1<height) d[i]=Math.min(d[i],d[i+width-1]+Math.SQRT2);
  if(x+1<width&&y+1<height) d[i]=Math.min(d[i],d[i+width+1]+Math.SQRT2);
 }
 return d;
}

// A conventional 16-case dual grid, rasterized only on map rebuild.
// Quarter circles join straight edges tangentially; diagonal contacts stay separate.
function roundedWater(bits,u,v) {
 const tl=u*u+v*v,tr=(u-1)**2+v*v,br=(u-1)**2+(v-1)**2,bl=u*u+(v-1)**2;
 switch(bits) {
  case 0:return 0;case 15:return 1;
  case 1:return Number(tl<.25);case 2:return Number(tr<.25);
  case 4:return Number(br<.25);case 8:return Number(bl<.25);
  case 3:return Number(v<.5);case 6:return Number(u>.5);
  case 12:return Number(v>.5);case 9:return Number(u<.5);
  case 14:return Number(tl>.25);case 13:return Number(tr>.25);
  case 11:return Number(br>.25);case 7:return Number(bl>.25);
  case 5:return Number(Math.min(tl,br)<.25);
  default:return Number(Math.min(tr,bl)<.25);
 }
}

function originalShorelineField(map) {
 const width=map.width*SAMPLES, height=map.height*SAMPLES;
 const mask=new Uint8Array(width*height);
 for(let y=0;y<height;y++) for(let x=0;x<width;x++)
  mask[y*width+x]=Number(map.terrain[Math.floor(y/SAMPLES)*map.width+Math.floor(x/SAMPLES)]===TERRAIN.WATER);
 const rounded=new Uint8Array(mask.length);
 const water=(tx,ty)=>Number(map.terrain[Math.max(0,Math.min(map.height-1,ty))*map.width+Math.max(0,Math.min(map.width-1,tx))]===TERRAIN.WATER);
 for(let cy=-1;cy<map.height;cy++)for(let cx=-1;cx<map.width;cx++) {
  const bits=water(cx,cy)+2*water(cx+1,cy)+4*water(cx+1,cy+1)+8*water(cx,cy+1);
  for(let sy=0;sy<SAMPLES;sy++)for(let sx=0;sx<SAMPLES;sx++) {
   const x=cx*SAMPLES+SAMPLES/2+sx,y=cy*SAMPLES+SAMPLES/2+sy;
   if(x>=0&&y>=0&&x<width&&y<height) rounded[y*width+x]=roundedWater(bits,(sx+.5)/SAMPLES,(sy+.5)/SAMPLES);
  }
 }
 const toLand=distanceTo(rounded,width,height,0), toWater=distanceTo(rounded,width,height,1);
 const cliff=new Uint8Array(mask.length),walkLand=new Uint8Array(mask.length);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
  const i=y*width+x,code=map.terrain[Math.floor(y/SAMPLES)*map.width+Math.floor(x/SAMPLES)];
  cliff[i]=Number(!!map.cliffGroundMap&&code===TERRAIN.ROCK);walkLand[i]=Number(code!==TERRAIN.WATER&&(!map.cliffGroundMap||code!==TERRAIN.ROCK));
 }
 const toCliff=distanceTo(cliff,width,height,1),toWalkLand=distanceTo(walkLand,width,height,1);
 const pixels=new Uint8ClampedArray(width*height*4);
 for(let i=0;i<mask.length;i++) {
  const signed=(rounded[i] ? toLand[i]-.5 : .5-toWater[i])*map.tileSize/SAMPLES;
  pixels[i*4]=Math.round((Math.max(-RANGE,Math.min(RANGE,signed))+RANGE)/256*255);
  pixels[i*4+1]=mask[i]*255;
  pixels[i*4+2]=(cliff[i] || (mask[i] && toCliff[i]<toWalkLand[i]))?255:0;
  pixels[i*4+3]=255;
 }
 return {width,height,pixels};
}
