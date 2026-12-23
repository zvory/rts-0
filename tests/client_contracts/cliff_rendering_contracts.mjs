import assert from "node:assert/strict";
import {buildDirectionalHorizonMask,supportsUnifiedGpuShadowPass} from "../../client/src/renderer/unified_gpu_shadows.js";
import {rebuildCliffs} from "../../client/src/renderer/cliff_contour.js";
import {addCliffLoam,destroyCliffLoam} from "../../client/src/renderer/cliff_loam.js";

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

import { buildCliffLandform, CLIFF_FIELD_STEP } from "../../client/src/renderer/cliff_field.js";

import { bakeCliffModel } from "../../client/src/renderer/cliff_model.js";

// The far edge of a wide, level cliff should expose brighter stone before
// the shaded top. Splitting the bake must not add another rim.
{
 const shelf = {
  rock: (_x,y)=>y>=1, depthAt: ()=>.3, peakAt: ()=>52, heightAt: ()=>52,
 };
 const bake = (top,height)=>bakeCliffModel(shelf,{directionX:-.7,directionY:-.7,slope:.7},0,top,128,height,2,32);
 const full=bake(32,96);
 assert.deepEqual(full,new Uint8Array([...bake(32,48),...bake(80,48)]));
 let rim=0,cap=0;
 for(let x=0;x<64;x++){
  let y=0;
  while(y<12 && !full[(y*64+x)*4+3])y++;
  assert(y<12,"back edge stays visible");
  rim+=full[(y*64+x)*4];
  cap+=full[(24*64+x)*4];
 }
 assert(rim>cap*1.25,"far rim reads against the shaded plateau");
}

// At this world position erosion used to erase every visible texel of a
// single passability blocker. Bake the surrounding grass as well.
{
 const width=112,height=85,x=109,y=82;
 const terrain=Array(width*height).fill(0);
 terrain[y*width+x]=1;
 const isolated=buildCliffLandform({width,height,tileSize:32,terrain});
 const pixels=bakeCliffModel(isolated,{directionX:1,directionY:0,slope:1},
   (x-1)*32,(y-1)*32,96,96,2,32);
 let visible=0;
 for(let i=0;i<48*48;i++){
  if(!pixels[i*4+3])continue;
  assert(i%48>=16 && i%48<32 && i>=16*48 && i<32*48,"grass stays clear");
  visible++;
 }
 assert(visible>=64,"an isolated blocker covers at least a quarter of its tile");
 assert(isolated.heightAt(x*32+16,y*32+16)>0,"the outcrop also casts a shadow");
}

const savedPixi=globalThis.PIXI;
const sources=new Set();
const live={texture:0,geometry:0,shader:0};
class Display {
 constructor(){this.children=[];this.parent=null;this.position={set:(x,y)=>{this.x=x;this.y=y;}};}
 addChild(child){child.parent=this;this.children.push(child);return child;}
 removeChild(child){this.children=this.children.filter(v=>v!==child);child.parent=null;}
 destroy(options={}){this.parent?.removeChild(this);if(options.children)for(const child of [...this.children])child.destroy(options);}
}
class Texture {
 constructor({source}){this.source=source;this.destroyed=false;live.texture++;}
 destroy(destroySource){
  assert(!this.destroyed,"texture released exactly once");
  this.destroyed=true;
  if(destroySource)this.source.destroy?.();
  live.texture--;
 }
}
class Sprite extends Display {
 constructor(texture){super();this.texture=texture;}
 destroy(options){super.destroy(options);if(options.texture)this.texture.destroy(options.textureSource);}
}
class Geometry {
 constructor(options){this.options=options;live.geometry++;}
 destroy(){live.geometry--;}
}
globalThis.PIXI={
 Container:Display,Sprite,Texture,
 BufferImageSource:class{
  constructor(options){Object.assign(this,options);sources.add(this);}
  destroy(){assert(sources.delete(this),"buffer released exactly once");}
 },
};
const terrain=Array(24*16).fill(0);
for(let y=4;y<8;y++){for(let x=4;x<8;x++)terrain[y*24+x]=1;terrain[y*24+13]=1;}
for(let y=11;y<14;y++)for(let x=2;x<22;x++)terrain[y*24+x]=1;
const scene={width:24,height:16,tileSize:32,terrain,sun:map.sun};
const originalTerrain=[...terrain];
const renderer={layers:{terrain:new Display()}};
const sprites=()=>renderer.layers.terrain.children[0].children;
function inspectPixels(){
 const bytes=[];
 for(const sprite of sprites()){
  const {resource,width,height,scaleMode}=sprite.texture.source;
  assert.equal(scaleMode,"nearest");
  assert.equal(sprite.width,width*2);
  assert.equal(sprite.height,height*2);
  assert(sprite.width<=512 && sprite.height<=512);
  assert.equal(resource.length,width*height*4);
  for(let i=0;i<width*height;i++){
   if(!resource[i*4+3])continue;
   const x=Math.floor((sprite.x+i%width*2)/32);
   const y=Math.floor((sprite.y+Math.floor(i/width)*2)/32);
   assert.equal(scene.terrain[y*24+x],1,"projected rocks stay inside collision tiles");
   bytes.push(resource[i*4]);
  }
 }
 assert(bytes.length>0);
 return bytes;
}
try {
 rebuildCliffs(renderer,scene);
 assert(scene.visualCliffHeight.data.some(v=>v>0));
 assert.equal(renderer.layers.terrain.children.length,1,"cliff generation adds only its volume container, without a review grid or boundary strokes");
 assert.equal(scene.visualCliffHeight.step,CLIFF_FIELD_STEP);
 assert.deepEqual(scene.terrain,originalTerrain,"visual geometry never changes collision terrain");
 assert.equal(sources.size,sprites().length,"one pixel buffer per sprite");
 const firstHeight=scene.visualCliffHeight.data.slice(),firstLight=inspectPixels();
 const count=sprites().length;
 rebuildCliffs(renderer,{...scene,sun:{...scene.sun,azimuthDegrees:270}});
 assert.equal(sprites().length,count,"sun changes rebake all cliff chunks");
 assert.notDeepEqual(inspectPixels(),firstLight);
 assert.equal(live.texture,count,"replacement releases old targets and retains only the new targets");
 const generated=buildCliffLandform(scene);
 assert.deepEqual(generated.heightData,firstHeight,"same terrain produces deterministic shadow heights");
 for(let y=0;y<generated.h;y++)for(let x=0;x<generated.w;x++){
  const index=y*generated.w+x,height=generated.heightData[index];
  assert(Number.isFinite(height)&&height>=0&&height<=80);
  if(!generated.rock(Math.floor(x*CLIFF_FIELD_STEP/32),Math.floor(y*CLIFF_FIELD_STEP/32)))assert.equal(height,0);
 }
 rebuildCliffs(renderer,null);
 assert.equal(sources.size,0,"disabling cliffs releases all pixel buffers");
 assert.deepEqual(live,{texture:0,geometry:0,shader:0},"graphics disable releases all GPU allocations");
 rebuildCliffs(renderer,{...scene,terrain:Array(24*16).fill(0)});
 assert.equal(renderer._cliffs,null,"no-rock map clears old cliff art");
 assert.equal(renderer.layers.terrain.children.length,0,"no-rock maps must not acquire a terrain-wide review grid");
 for(const failAt of [1,2]){
  let allocations=0;
  PIXI.Texture=class extends Texture {
   constructor(options){
    if(++allocations===failAt)throw new Error("injected allocation failure");
    super(options);
   }
  };
  assert.throws(()=>rebuildCliffs(renderer,scene),/injected allocation failure/);
  assert.equal(renderer._cliffs,null);
  assert.equal(scene.visualCliffHeight,null);
  assert.equal(live.texture,0,"failed generation releases completed chunks");
  assert.equal(sources.size,0,"failed generation releases attached and unattached buffers");
  PIXI.Texture=Texture;
 }
} finally {if(savedPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=savedPixi;}
console.log("Cliff model contracts: footprint, bounds, deterministic heights, light invalidation, and GPU cleanup passed");

{
  const savedFetch = globalThis.fetch;
  const savedDecode = globalThis.createImageBitmap;
  const display = new Display();
  const assets = new Map();
  const loamRenderer = {
    layers: { terrain: display }, world: { tint: 0xffffff }, _assetReadiness: assets,
    _trackVisualAsset(id, promise) { assets.set(id, promise); },
  };
  let finishFetch;
  let closed = 0;
  const field = { left: 0, top: 0, cols: 1, rows: 1, pixels: new Uint8Array(4) };
  try {
    globalThis.PIXI = {
      Container: Display, Geometry, UniformGroup: class {},
      BufferImageSource: class {
        constructor() { live.texture++; }
        destroy() { live.texture--; }
      },
      Texture: { from: () => new Texture({ source: { style: {} } }) },
      Shader: { from() { throw new Error("injected loam shader failure"); } },
    };
    globalThis.fetch = () => new Promise(resolve => { finishFetch = resolve; });
    globalThis.createImageBitmap = async () => ({ close() { closed++; } });
    addCliffLoam(loamRenderer, scene, field);
    const abandoned = assets.get("cliff-loam");
    destroyCliffLoam(loamRenderer);
    assert.equal(display.children.length, 0, "replacing a map removes the loading loam slot");
    assert.equal(assets.size, 0, "the removed map no longer gates visual readiness");
    addCliffLoam(loamRenderer, scene, field);
    const active = assert.rejects(assets.get("cliff-loam"), /injected loam shader failure/);
    finishFetch({ ok: true, blob: async () => ({}) });
    await abandoned;
    await active;
    assert.deepEqual(live, { texture: 1, geometry: 0, shader: 0 },
      "only the reusable source survives a late load and failed mesh allocation");
    destroyCliffLoam(loamRenderer, { releaseTexture: true });
    await Promise.resolve();
    assert.deepEqual(live, { texture: 0, geometry: 0, shader: 0 });
    assert.equal(closed, 1, "renderer teardown also releases the decoded bitmap");
  } finally {
    globalThis.fetch = savedFetch;
    if (savedDecode === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = savedDecode;
    if (savedPixi === undefined) delete globalThis.PIXI;
    else globalThis.PIXI = savedPixi;
  }
}
