import assert from 'node:assert/strict';
import {Renderer} from '../../client/src/renderer/index.js';
import {stageWorkerAssets} from '../../client/src/renderer/worker_asset_startup.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
for(const early of[false,true]){
 const gate=deferred(),ready=deferred(),events=[];
 let loaded=false,returned=false;
 const renderer={ensureGraphicsModeAssets:(_enabled,options)=>options?.allowPendingGrounding?Promise.resolve():gate.promise,startupAssetReadiness:()=>({ready:loaded,failedAssets:[],pendingAssets:[{id:'held'}]})};
 const task=stageWorkerAssets(renderer,{allowFrozenPreparation:early,experimentalGraphicsEnabled:true,
  coreReady:()=>events.push('core'),ready:()=>{events.push('ready');ready.resolve();},failed:ready.reject}).then(()=>{returned=true;});
 if(early) await task; else {await Promise.resolve();await Promise.resolve();}
 assert.deepEqual(events,early?['core']:[]);
 assert.equal(returned,early,'only frozen hidden preparations release the message queue before assets finish');
 assert.equal(loaded,false);
 loaded=true;gate.resolve();await ready.promise;await task;
 assert.deepEqual(events,early?['core','ready']:['ready'],'READY always follows the full asset barrier');
}
{
 const gate=deferred(),failure=deferred();let acknowledged=false;
 await stageWorkerAssets({ensureGraphicsModeAssets:(_enabled,options)=>options?.allowPendingGrounding?Promise.resolve():gate.promise},{allowFrozenPreparation:true,
  coreReady(){},ready(){acknowledged=true;},failed:failure.resolve});
 gate.reject(new Error('planned image failure'));assert.equal((await failure.promise).message,'planned image failure');assert.equal(acknowledged,false);
}
console.log('Worker core/asset readiness staging preserves the full READY barrier');

{
 let drawn=0,errors=0;const asset={kind:'resource_depot',source:'grounding',status:'pending'};
 const renderer=Object.assign(Object.create(Renderer.prototype),{_preparingFrozenAssets:true,
  _assetReadiness:new Map([['rifle',asset]]),_missingTextureEntityIds:new Set(),_renderErrors:new Map(),
  _lastRenderErrorFrame:-1,_renderFrameCount:0,_recordRenderDiagnostic(){},
  _recordRenderError(){errors++;},_drawMissingTexture(){},groundDecalDiagnostics:()=>({assetStatus:'idle'})});
 renderer._beginRenderFrame();renderer._drawEntitySafely('unit',{id:1,kind:'resource_depot'},'units',()=>{drawn++;});
 assert.equal(drawn,0);assert.equal(errors,0);asset.status='ready';
 assert.equal(renderer.captureReadiness().ready,false,'a skipped scene cannot become ready just because its asset resolves after drawing');
 renderer._beginRenderFrame();renderer._drawEntitySafely('unit',{id:1,kind:'resource_depot'},'units',()=>{drawn++;});
 assert.equal(drawn,1);assert.equal(renderer.captureReadiness().ready,true,'the next complete scene restores ordinary drawing and readiness');
 asset.status='pending';renderer._preparingFrozenAssets=false;renderer._beginRenderFrame();
 renderer._drawEntitySafely('unit',{id:1,kind:'resource_depot'},'units',()=>{throw new Error('planned missing texture');});
 assert.equal(errors,1,'normal visible rendering still reports missing textures');
 renderer._preparingFrozenAssets=true;renderer._beginRenderFrame();
 renderer._drawEntitySafely('unit',{id:2,kind:'unknown'},'units',()=>{throw new Error('untracked missing texture');});
 assert.equal(errors,2,'untracked errors are never suppressed in hidden preparation');
}

{
 const body=deferred(),ground=deferred(),ready=deferred(),events=[];
 const renderer={_assetReadiness:new Map([
  ['tank',{kind:'tank-eight',source:'visualFrameStrip',promise:body.promise}],
  ['yard',{kind:'resource_depot',source:'grounding',promise:ground.promise}],
 ]),ensureGraphicsModeAssets:(_enabled,options)=>options?.allowPendingGrounding?body.promise:Promise.all([body.promise,ground.promise]),
 startupAssetReadiness:()=>({ready:true,failedAssets:[],pendingAssets:[]})};
 const core=stageWorkerAssets(renderer,{allowFrozenPreparation:true,coreReady:()=>events.push('core'),
  ready:()=>{events.push('ready');ready.resolve();},failed:ready.reject});
 await Promise.resolve();assert.deepEqual(events,[],'body atlas aliases remain a core prerequisite');
 body.resolve();await core;assert.deepEqual(events,['core'],'grounding alone does not block real scene priming');
 ground.resolve();await ready.promise;assert.deepEqual(events,['core','ready']);
}
