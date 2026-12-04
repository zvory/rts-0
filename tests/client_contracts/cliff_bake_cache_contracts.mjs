import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { bakeCliffContour } from '../../client/src/renderer/cliff_contour.js';
import { CLIFF_BAKE_VERSION, cliffBakeSignature, prepareCliffBake, preparedCliffBake } from '../../client/src/renderer/cliff_bake_cache.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
// Guards all shipped maps, including missing generated files and stale generator/material changes.
execFileSync(process.execPath,['scripts/art/bake-cliffs.mjs','--check'],{cwd:root,stdio:'pipe'});
const map={width:3,height:3,tileSize:32,terrain:[0,0,0,0,1,0,0,0,0],sun:{azimuthDegrees:333,elevationDegrees:10,warmth:71}};
const original=bakeCliffContour(map),signature=cliffBakeSignature(map),key=createHash("sha256").update(signature).digest("hex");
const files=new Map(),chunks=original.chunks.map(({rgba,...record},i)=>{
  const file=`chunk-${i}.deflate`;files.set(file,deflateSync(rgba));return {...record,file};
});
const {data,...field}=original.field;files.set('height.deflate',deflateSync(new Uint8Array(data.buffer)));
const manifest={signature,field,chunks,scale:original.scale,evidence:original.evidence};
let requests=0;
const fetchFn=async url=>{
  requests++;
  if(url.endsWith('index.json'))return Response.json({version:CLIFF_BAKE_VERSION,maps:{[key]:{file:'fixture',signature}}});
  if(url.endsWith('manifest.json'))return Response.json(manifest);
  return new Response(files.get(url.split('/').at(-1)));
};
const savedCanvas=globalThis.OffscreenCanvas;
globalThis.OffscreenCanvas=class{
  constructor(width,height){this.width=width;this.height=height;}
  getContext(){return {createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:image=>{this.rgba=image.data;}};}
};
try {
  await prepareCliffBake(map,{fetchFn});
  const cached=preparedCliffBake(map);
  assert(cached,'prepared bake must be available synchronously to render()');
  assert.deepEqual(cached.field,original.field,'shadow heights must be bit-identical');
  assert.equal(cached.chunks.length,original.chunks.length);
  for(let i=0;i<cached.chunks.length;i++)assert.deepEqual(cached.chunks[i].canvas.rgba,original.chunks[i].rgba,'all RGBA channels, including hidden RGB, must round trip exactly');
  const count=requests;await prepareCliffBake(map,{fetchFn});assert.equal(requests,count,'graphics toggles reuse decoded canvases');
  const nonRock={...map,terrain:[...map.terrain]};nonRock.terrain[0]=2;
  assert.equal(preparedCliffBake(nonRock),cached,'underlying non-rock material does not affect cliff art');
  assert.equal(preparedCliffBake({...map,sun:{...map.sun,warmth:9}}),cached,'warmth is applied by the world tint');
  for(const changed of [{...map,sun:{...map.sun,azimuthDegrees:90}},{...map,tileSize:16},{...map,terrain:Array(9).fill(1)}])assert.equal(preparedCliffBake(changed),null,'terrain/geometry/light edits must never reuse stale art');
  const unknown={...map,sun:{...map.sun,elevationDegrees:45}};
  await prepareCliffBake(unknown,{fetchFn});assert.equal(preparedCliffBake(unknown),null,'custom maps use the procedural fallback');
  await assert.rejects(prepareCliffBake(map,{fetchFn:async()=>new Response('',{status:404})}),/index could not load/,'missing shipped cache is an error, not silent synchronous generation');
  await assert.rejects(prepareCliffBake(map,{fetchFn:async url=>url.endsWith('manifest.json')?Response.json({...manifest,signature:'stale'}):fetchFn(url)}),/signature mismatch/);
  files.set('height.deflate',deflateSync(new Uint8Array(4)));
  await assert.rejects(prepareCliffBake(map,{fetchFn}),/Invalid cliff height/);
} finally {
  if(savedCanvas===undefined)delete globalThis.OffscreenCanvas;else globalThis.OffscreenCanvas=savedCanvas;
}
console.log('cliff_bake_cache_contracts: shipped coverage, invalidation, failures, and exact RGBA/height parity passed');
