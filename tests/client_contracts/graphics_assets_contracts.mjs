import assert from "node:assert/strict";
import { Renderer } from "../../client/src/renderer/index.js";
import { KIND } from "../../client/src/protocol.js";
import { liveFrameStripKeyForEntity } from "../../client/src/renderer/rigs/frame_strip_routing.js";

const globals = new Map(["PIXI", "fetch", "createImageBitmap"].map(key => [key,globalThis[key]]));
const requests = [];
globalThis.PIXI = {Texture:{from:bitmap => ({source:{resource:bitmap}})}};
globalThis.fetch = async url => {
 requests.push(url);
 return {ok:true,blob:async () => ({url})};
};
globalThis.createImageBitmap = async blob => ({...blob,width:1,height:1});
const deferred = () => {let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
try {
 // Only the three Master strips survive a fully model-backed unit roster.
 const loadedKey = liveFrameStripKeyForEntity({kind:KIND.PANZERFAUST,panzerfaustLoaded:true});
 const masterKey = liveFrameStripKeyForEntity({kind:KIND.WAR_ADEPT,daoMaster:true});
 const strip = image => ({image,bakedColorAdjustment:{brightness:170,saturation:118,hue:100}});
 const models = Object.assign(Object.create(Renderer.prototype), {
  _assetReadiness:new Map(),
  _kjExperiment:{supports:key=>[KIND.WAR_ADEPT,KIND.TANK,KIND.SCOUT_CAR].includes(key)},
  _rifleman3dExperiment:{}, _panzerfaust3dExperiment:{},
  _livePngRigAtlasTextures:new Map(), _liveFrameStripTextures:new Map(),
  _livePngRigAtlasesByKind:new Map([[KIND.SCOUT_CAR,{image:"scout",grid:{width:1,height:1}}]]),
  _liveFrameStripsByKind:new Map([
   [KIND.WAR_ADEPT,{directionalStrips:[strip("idle"),strip("run")]}],
   [masterKey,strip("master")], [KIND.RIFLEMAN,strip("rifle")],
   [loadedKey,strip("launcher")], [KIND.MACHINE_GUNNER,strip("mg")],
  ]),
  _visualFrameStripTextureFor(){assert.fail("model pose metadata must not request textures");},
 });
 await models.ensureGraphicsAssets();
 assert.deepEqual(requests,["master"]);
 for (const kind of [KIND.RIFLEMAN,KIND.MACHINE_GUNNER,KIND.PANZERFAUST]) {
  assert(models._infantryFrameStrip({kind}).strip);
 }
 assert(models._vehicleFrameStrip({kind:KIND.SCOUT_CAR}).strip);
 models._panzerfaust3dExperiment=null;
 await models.ensureGraphicsAssets();
 assert.deepEqual(requests.sort(),["launcher","master","rifle"],"both launcher states have a fallback");
 requests.length=0;

 const renderer=Object.create(Renderer.prototype);
 Object.assign(renderer,{
  _assetReadiness:new Map(),
  _livePngRigAtlasesByKind:new Map([
   [KIND.TANK,{image:"fallback-tank",grid:{width:1,height:1}}],
   [KIND.SCOUT_CAR,{image:"fallback-scout",grid:{width:1,height:1}}],
  ]),_livePngRigAtlasTextures:new Map(),
  _liveFrameStripsByKind:new Map([
   [KIND.RIFLEMAN,{image:"fallback-rifleman",bakedColorAdjustment:{brightness:170,saturation:118,hue:100}}],
   [KIND.MACHINE_GUNNER,{image:"fallback-mg",bakedColorAdjustment:{brightness:170,saturation:118,hue:100}}],
  ]),_liveFrameStripTextures:new Map(),
 });
 renderer._loadLivePngRigAtlases();renderer._loadLiveFrameStrips();
 await Promise.all([...renderer._assetReadiness.values()].map(asset=>asset.promise));
 assert.deepEqual(requests.sort(),["fallback-mg","fallback-rifleman","fallback-scout"],
  "startup skips the replaced tank while keeping Rifleman fallback for unloaded Panzerfaust");
 const unloadedPanzerfaustKey=liveFrameStripKeyForEntity({kind:KIND.PANZERFAUST,panzerfaustLoaded:false});
 assert.equal(unloadedPanzerfaustKey,KIND.RIFLEMAN);
 assert(renderer._liveFrameStripTextures.get(unloadedPanzerfaustKey),
  "unloaded Panzerfaust can render its Rifleman fallback while directional pages are still pending");
 const approved=deferred();
 for (const [method,id] of [["_infantryFrameStrip","approved-rifleman"],["_vehicleFrameStrip","approved-tank"]]) {
  renderer[method]=()=>{
   if(!renderer._assetReadiness.has(id))renderer._trackVisualAsset(id,approved.promise);
  };
 }
 let ready=false;
 const preparation=renderer.ensureGraphicsAssets().then(()=>{ready=true;});
 await Promise.resolve();
 assert.equal(ready,false,"readiness waits for both approved replacements");
 approved.resolve({source:{}});await preparation;
 assert(renderer._assetReadiness.has("approved-rifleman")&&renderer._assetReadiness.has("approved-tank"));
 await renderer.ensureGraphicsAssets();
 assert.equal(requests.length,3,"repeated preparation reuses decoded textures");
 const optional = deferred();
 renderer._trackVisualAsset("optional",optional.promise,{required:false});
 const settled = renderer.ensureGraphicsAssets();
 optional.resolve(null);
 await settled;
 assert.equal(renderer.startupAssetReadiness().fallbackAssets[0].id,"optional");
 renderer._trackVisualAsset("failed-required",Promise.reject(new Error("decode failed")));
 await assert.rejects(renderer.ensureGraphicsAssets(),/failed-required.*decode failed/,
  "asset failure rejects preparation rather than releasing missing-texture frames");
 renderer._assetReadiness.delete("failed-required");
 renderer._trackVisualAsset("stalled-required",new Promise(()=>{}));
 const originalSetTimeout=globalThis.setTimeout,originalClearTimeout=globalThis.clearTimeout;
 let timeoutCleared=false;
 try {
  globalThis.setTimeout=(callback,ms)=>{
   assert.equal(ms,15000);queueMicrotask(callback);return "asset-timeout";
  };
  globalThis.clearTimeout=id=>{assert.equal(id,"asset-timeout");timeoutCleared=true;};
  await assert.rejects(renderer.ensureGraphicsAssets(),/within 15 seconds/,
   "a stalled decode rejects the readiness barrier rather than blocking all later worker frames forever");
  assert.equal(timeoutCleared,true,"readiness barriers release their timeout after settlement");
 } finally {globalThis.setTimeout=originalSetTimeout;globalThis.clearTimeout=originalClearTimeout;}
} finally {
 for(const [key,value]of globals){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
}
console.log("graphics asset readiness contracts passed");
