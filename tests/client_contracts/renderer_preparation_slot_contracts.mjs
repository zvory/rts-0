import {
  assert,
  assertDeepEqual,
} from "./assertions.mjs";
import {
  RendererPreparationSlot,
  settleRendererPreparationForStart,
} from "../../client/src/renderer/preparation_slot.js";

{
  const readyIds = [];
  const timers = [];
  let createCount = 0;
  let destroyed = 0;
  const preparation = { destroy() { destroyed += 1; } };
  const slot = new RendererPreparationSlot({
    onCountdownReady: (id) => readyIds.push(id),
    setTimer: (callback, delay) => {
      timers.push({ callback, delay });
      return timers.length;
    },
    clearTimer() {},
  });
  const first = slot.warm(async () => {
    createCount += 1;
    return preparation;
  }, { compatibilityKey: "pixi" });
  const second = slot.warm(() => {
    createCount += 1;
    return preparation;
  }, { compatibilityKey: "pixi" });
  assert(first === second, "renderer preparation slot admits only one warm owner");
  slot.armCountdown(23, 3000);
  await first.promise;
  assertDeepEqual(readyIds, [23], "prepared renderer acknowledges its countdown once");
  assert(createCount === 1, "duplicate warm requests reuse the exclusive preparation");
  assert(timers[0]?.delay === 8000, "preparation cleanup remains bounded beyond countdown");
  const transferred = await slot.settleForStart({
    reuse: true,
    compatibilityKey: "pixi",
  });
  assert(transferred === preparation && destroyed === 0,
    "compatible match start atomically takes renderer preparation ownership");
  assert(slot.current === null, "transferred preparation leaves the pre-match slot empty");
}

{
  let finishFirstPreparation;
  let secondCreateCount = 0;
  let firstDestroyed = 0;
  const slot = new RendererPreparationSlot();
  slot.warm(() => new Promise((resolve) => {
    finishFirstPreparation = resolve;
  }));
  await Promise.resolve();
  slot.discard();
  const second = slot.warm(async () => {
    secondCreateCount += 1;
    return { destroy() {} };
  });
  await Promise.resolve();
  assert(secondCreateCount === 0,
    "replacement warmup waits for the discarded preparation to finish teardown");
  finishFirstPreparation({ destroy() { firstDestroyed += 1; } });
  await second.promise;
  assert(firstDestroyed === 1 && secondCreateCount === 1,
    "replacement warmup starts only after its predecessor is destroyed");
  slot.discard();
}

{
  let destroyed = 0;
  const failures = [];
  const slot = new RendererPreparationSlot({
    onCountdownReady() {
      throw new Error("planned readiness failure");
    },
    onFailure: (error) => failures.push(error.message),
  });
  const state = slot.warm(async () => ({
    destroy() { destroyed += 1; },
  }));
  slot.armCountdown(24, 3000);
  await state.promise;
  assert(destroyed === 1 && slot.current === null,
    "readiness callback failure cannot orphan the prepared renderer");
  assertDeepEqual(failures, ["planned readiness failure"],
    "readiness callback failure is reported after renderer teardown");
}

{
  let destroyed = 0;
  const slot = new RendererPreparationSlot();
  const state = slot.warm(async () => ({
    destroy() { destroyed += 1; },
  }), { compatibilityKey: "alternate" });
  await state.promise;
  const transferred = await slot.settleForStart({
    reuse: true,
    compatibilityKey: "pixi",
  });
  assert(transferred === null && destroyed === 1,
    "a match start destroys a prepared renderer from an incompatible backend");
}

{
  let finishPreparation;
  let destroyed = 0;
  let settled = false;
  const slot = new RendererPreparationSlot();
  slot.warm(() => new Promise((resolve) => {
    finishPreparation = resolve;
  }));
  await Promise.resolve();
  const settling = slot.settleForStart({ reuse: false }).then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert(!settled, "incompatible start waits for in-flight preparation teardown");
  finishPreparation({ destroy() { destroyed += 1; } });
  await settling;
  assert(destroyed === 1 && slot.current === null,
    "incompatible start destroys preparation before another renderer may be created");
}

{
  let destroyed = 0;
  const slot = new RendererPreparationSlot();
  const state = slot.warm(async () => ({ destroy() { destroyed += 1; } }));
  await state.promise;
  slot.discard();
  slot.discard();
  assert(destroyed === 1, "renderer preparation discard is idempotent");
}

{
  const reuseDecisions = [];
  const slot = {
    settleForStart({ reuse, compatibilityKey }) {
      reuseDecisions.push({ reuse, compatibilityKey });
      return Promise.resolve(null);
    },
  };
  await settleRendererPreparationForStart(slot, { compatibilityKey: "pixi" });
  await settleRendererPreparationForStart(slot, {
    replay: true,
    compatibilityKey: "pixi",
  });
  await settleRendererPreparationForStart(slot, {
    lab: true,
    compatibilityKey: "alternate",
  });
  assertDeepEqual(
    reuseDecisions,
    [
      { reuse: true, compatibilityKey: "pixi" },
      { reuse: true, compatibilityKey: "pixi" },
      { reuse: false, compatibilityKey: "alternate" },
    ],
    "every start settles the slot; compatible live and replay matches may adopt its renderer",
  );
}

// Core readiness permits hidden preparation, never legacy acknowledgment or visible adoption.
{
 let finishAssets;const assetsReady=new Promise(resolve=>{finishAssets=resolve;});
 let destroyed=0;const acknowledgements=[];
 const owner={assetsReady,destroy(){destroyed++;}};
 const slot=new RendererPreparationSlot({onCountdownReady:id=>acknowledgements.push(id)});
 const state=slot.warm(async()=>owner);await state.corePromise;slot.armCountdown(30,3000);
 assertDeepEqual(acknowledgements,[],'legacy countdown cannot acknowledge a core-only owner');
 let transferred=false;const transfer=slot.settleForStart({reuse:true}).then(value=>{transferred=true;return value;});
 await Promise.resolve();assert(!transferred,'non-countdown adoption waits for all assets');
 finishAssets();assert((await transfer)===owner);assert(destroyed===0);owner.destroy();
}
{
 let finishAssets;const assetsReady=new Promise(resolve=>{finishAssets=resolve;});
 let entered=false,destroyed=0;const acknowledgements=[];
 const slot=new RendererPreparationSlot({onCountdownReady:id=>acknowledgements.push(id)});
 const state=slot.warm(async()=>({assetsReady,destroy(){destroyed++;}}));
 slot.prepareCountdown(async()=>{entered=true;},31,3000);
 await state.corePromise;await Promise.resolve();assert(entered,'hidden preparation runs while images remain held');
 assertDeepEqual(acknowledgements,[],'even a finished hidden upgrade waits for full asset readiness');
 finishAssets();await state.promise;assertDeepEqual(acknowledgements,[31]);slot.discard();assert(destroyed===1);
}
{
 let destroyed=0,failures=0;
 const slot=new RendererPreparationSlot({onFailure(){failures++;}});
 const state=slot.warm(async()=>({assetsReady:new Promise(()=>{}),destroy(){destroyed++;}}));
 await state.corePromise;await slot.settleForStart({reuse:false});
 assert(destroyed===1,'discard owns and destroys the core owner exactly once');
 assert((await state.promise)===null,'discard does not wait forever on an abandoned asset fetch');
 assert(failures===0);
}

{
 let rejectAssets,entered;const begun=new Promise(resolve=>{entered=resolve;});
 const assetsReady=new Promise((_,reject)=>{rejectAssets=reject;});
 let destroyed=0;const failures=[];
 const slot=new RendererPreparationSlot({onFailure:error=>failures.push(error.message)});
 const state=slot.warm(async()=>({assetsReady,destroy(){destroyed++;}}));
 slot.prepareCountdown(async(_owner,signal)=>{
  entered();await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 },32,3000);
 await begun;rejectAssets(new Error('planned initial image failure'));await state.promise;
 assert(destroyed===1,'asset failure and upgrade cancellation share one destruction owner');
 assertDeepEqual(failures,['planned initial image failure'],'asset failure is reported once across both readiness stages');
 assert(slot.current===null);
}
