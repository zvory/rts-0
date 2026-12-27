import assert from "node:assert/strict";
import { Renderer } from "../../client/src/renderer/index.js";
import { KIND } from "../../client/src/protocol.js";
import { createMasterFrameStrips, liveFrameStripKeyForEntity } from "../../client/src/renderer/rigs/frame_strip_routing.js";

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
 const masters = createMasterFrameStrips();
 assert.deepEqual([...masters.keys()].sort(), [KIND.WAR_ADEPT, KIND.MAGIC_ADEPT, KIND.WIND_ADEPT]
   .map(kind => liveFrameStripKeyForEntity({kind,daoMaster:true})).sort());
 const renderer=Object.assign(Object.create(Renderer.prototype), {
  _assetReadiness:new Map(), _missingTextureEntityIds:new Set(), _renderFrameCount:1,
  _liveFrameStripTextures:new Map(),
  _liveFrameStripsByKind:new Map([...masters.keys()].map(key => [key,
   {image:key,bakedColorAdjustment:{brightness:170,saturation:118,hue:100}}])),
  _buildingPngRigAtlasTextures:new Map(),
  _buildingPngRigAtlasesByKind:new Map([[KIND.OBSERVATION_POST,{image:"post",grid:{width:1,height:1}}]]),
 });
 const approved=deferred();
 renderer._trackVisualAsset("required",approved.promise);
 let ready=false;
 const preparation=renderer.ensureGraphicsAssets().then(()=>{ready=true;});
 await Promise.resolve();
 assert.equal(ready,false,"readiness waits for required textures");
 approved.resolve({source:{}});await preparation;
 assert.deepEqual(requests.sort(),[...masters.keys(),"post"].sort(),"only Masters and sprite buildings request textures");
 await renderer.ensureGraphicsAssets();
 assert.equal(requests.length,4,"repeated preparation reuses decoded textures");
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
 renderer._trackVisualAsset("stalled-optional",new Promise(()=>{}),{required:false});
 const originalSetTimeout=globalThis.setTimeout,originalClearTimeout=globalThis.clearTimeout;
 let timeoutCleared=false;
 try {
  globalThis.setTimeout=(callback,ms)=>{
   assert.equal(ms,15000);queueMicrotask(callback);return "asset-timeout";
  };
  globalThis.clearTimeout=id=>{assert.equal(id,"asset-timeout");timeoutCleared=true;};
  await renderer.ensureGraphicsAssets();
  assert.equal(renderer.captureReadiness().launchReady,true);
  assert.equal(renderer.captureReadiness().ready,false,"timeouts stay visible to capture diagnostics");
  renderer._trackVisualAsset("stalled-required",new Promise(()=>{}));
  timeoutCleared=false;
  await assert.rejects(renderer.ensureGraphicsAssets(),/within 15 seconds/,
   "a stalled decode rejects the readiness barrier rather than blocking all later worker frames forever");
  assert.equal(timeoutCleared,true,"readiness barriers release their timeout after settlement");
 } finally {globalThis.setTimeout=originalSetTimeout;globalThis.clearTimeout=originalClearTimeout;}
} finally {
 for(const [key,value]of globals){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
}
console.log("graphics asset readiness contracts passed");
