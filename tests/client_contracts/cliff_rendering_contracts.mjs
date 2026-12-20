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

const savedPixi=globalThis.PIXI;
const live={texture:0,geometry:0,shader:0},renders=[];
class Display {
 constructor(){this.children=[];this.parent=null;this.position={set:(x,y)=>{this.x=x;this.y=y;}};}
 addChild(child){child.parent=this;this.children.push(child);return child;}
 removeChild(child){this.children=this.children.filter(v=>v!==child);child.parent=null;}
 destroy(options={}){this.parent?.removeChild(this);if(options.children)for(const child of [...this.children])child.destroy(options);}
}
class Texture {
 constructor({source}){this.source=source;this.destroyed=false;live.texture++;}
 destroy(){assert(!this.destroyed,"texture released exactly once");this.destroyed=true;live.texture--;}
}
class Sprite extends Display {
 constructor(texture){super();this.texture=texture;}
 destroy(options){super.destroy(options);if(options.texture)this.texture.destroy();}
}
class Geometry {
 constructor(options){this.options=options;live.geometry++;}
 destroy(){live.geometry--;}
}
class Matrix {translate(x,y){this.x=x;this.y=y;return this;}}
globalThis.PIXI={
 Container:Display,Sprite,Geometry,Matrix,Texture,
 BufferImageSource:class{constructor(options){Object.assign(this,options);}},
 UniformGroup:class{constructor(options){this.uniforms=Object.fromEntries(Object.entries(options).map(([k,v])=>[k,v.value]));}},
 Mesh:class extends Display{constructor(options){super();Object.assign(this,options);}},
 RenderTexture:{create:options=>new Texture({source:{...options}})},
 Shader:{from:options=>{live.shader++;return {...options,destroy(){live.shader--;}};}},
};
const terrain=Array(24*16).fill(0);
for(let y=4;y<8;y++){for(let x=4;x<8;x++)terrain[y*24+x]=1;terrain[y*24+13]=1;}
for(let y=11;y<14;y++)for(let x=2;x<22;x++)terrain[y*24+x]=1;
const scene={width:24,height:16,tileSize:32,terrain,sun:map.sun};
const originalTerrain=[...terrain];
const renderer={layers:{terrain:new Display()},app:{renderer:{render:record=>{
 const positions=record.container.geometry.options.attributes.aPosition.buffer;
 const target=record.target.source;
 assert(target.width<=512&&target.height<=512,"bounded render targets for large connected formations");
 assert.equal(target.resolution,1,"one texel per world pixel, independent of viewport/DPR");
 for(let i=0;i<positions.length;i+=6){
  const x=(positions[i]+positions[i+2]+positions[i+4])/3;
  const y=(positions[i+1]+positions[i+3]+positions[i+5])/3;
  assert.equal(scene.terrain[Math.floor(y/32)*24+Math.floor(x/32)],1,"only authoritative ROCK quads are ray marched");
 }
 const source=record.container.shader.resources.uHeightField;
 assert.equal(source.alphaMode,"no-premultiply-alpha","packed height/depth bytes may not be premultiplied");
 assert.equal(source.resource.length,source.width*source.height*4);
 renders.push({light:[...record.container.shader.resources.cliffUniforms.uniforms.uSun],positions});
}}}};
try {
 rebuildCliffs(renderer,scene);
 assert(scene.visualCliffHeight.data.some(v=>v>0));
 assert.equal(renderer.layers.terrain.children.length,1,"cliff generation adds only its volume container, without a review grid or boundary strokes");
 assert.equal(scene.visualCliffHeight.step,CLIFF_FIELD_STEP);
 assert.deepEqual(scene.terrain,originalTerrain,"visual geometry never changes collision terrain");
 assert.deepEqual({geometry:live.geometry,shader:live.shader},{geometry:0,shader:0},"temporary GPU resources released after bake");
 const firstHeight=scene.visualCliffHeight.data.slice(),firstLight=renders[0].light;
 const count=renders.length;
 rebuildCliffs(renderer,{...scene,sun:{...scene.sun,azimuthDegrees:270}});
 assert.equal(renders.length,count*2,"sun changes rebake all cliff chunks");
 assert.notDeepEqual(renders.at(-1).light,firstLight);
 assert.equal(live.texture,count,"replacement releases old targets and retains only the new targets");
 const generated=buildCliffLandform(scene);
 assert.deepEqual(generated.heightData,firstHeight,"same terrain produces deterministic shadow heights");
 for(let y=0;y<generated.h;y++)for(let x=0;x<generated.w;x++){
  const index=y*generated.w+x,height=generated.heightData[index];
  assert(Number.isFinite(height)&&height>=0&&height<=80);
  if(!generated.rock(Math.floor(x*CLIFF_FIELD_STEP/32),Math.floor(y*CLIFF_FIELD_STEP/32)))assert.equal(height,0);
 }
 rebuildCliffs(renderer,null);
 assert.deepEqual(live,{texture:0,geometry:0,shader:0},"graphics disable releases all GPU allocations");
 rebuildCliffs(renderer,{...scene,terrain:Array(24*16).fill(0)});
 assert.equal(renderer._cliffs,null,"no-rock map clears old cliff art");
 assert.equal(renderer.layers.terrain.children.length,0,"no-rock maps must not acquire a terrain-wide review grid");
 for(const [owner,key] of [[PIXI.Shader,'from'],[PIXI.RenderTexture,'create']]){
  const original=owner[key];
  owner[key]=()=>{throw new Error('injected allocation failure');};
  try {
   assert.throws(()=>rebuildCliffs(renderer,scene),/injected allocation failure/);
   assert.equal(renderer._cliffs,null);
   assert.equal(scene.visualCliffHeight,null);
   assert.deepEqual(live,{texture:0,geometry:0,shader:0},'allocation failure releases previously allocated resources');
  } finally {owner[key]=original;}
 }
 const createTarget=PIXI.RenderTexture.create;
 let allocations=0;
 PIXI.RenderTexture.create=options=>{
  if(++allocations===2)throw new Error('injected later chunk failure');
  return createTarget(options);
 };
 try {
  assert.throws(()=>rebuildCliffs(renderer,scene),/injected later chunk failure/);
  assert.deepEqual(live,{texture:0,geometry:0,shader:0},'later chunk failure also releases completed chunks');
 } finally {PIXI.RenderTexture.create=createTarget;}
 renderer.app.renderer.render=()=>{throw new Error("injected GPU failure");};
 assert.throws(()=>rebuildCliffs(renderer,scene),/injected GPU failure/);
 assert.equal(renderer._cliffs,null);
 assert.equal(scene.visualCliffHeight,null);
 assert.deepEqual(live,{texture:0,geometry:0,shader:0},"failed generation releases targets and temporary resources");
} finally {if(savedPixi===undefined)delete globalThis.PIXI;else globalThis.PIXI=savedPixi;}
console.log("Procedural cliff contracts: footprint, bounds, deterministic heights, light invalidation, and GPU cleanup passed");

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
