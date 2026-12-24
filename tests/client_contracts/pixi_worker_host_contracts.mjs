import { compatibilityState } from "../../client/src/renderer/worker_rehydration.js";
import { assert } from "./assertions.mjs";
import { Camera } from "../../client/src/camera.js";
import { PresentationFrameAssembler } from "../../client/src/presentation/frame.js";
import { PRESENTATION_OUTCOME } from "../../client/src/presentation/submission.js";
import { PixiWorkerPresentationAdapter } from "../../client/src/renderer/pixi_worker_host.js";
import { RENDER_WORKER_RESPONSE } from "../../client/src/renderer/worker_messages.js";

const priorDocument = globalThis.document;
const priorRaf = globalThis.requestAnimationFrame;
const priorStatsDescriptor = Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats");
const priorControl = globalThis.__rtsRenderWorkerControl;
globalThis.requestAnimationFrame = (callback) => { callback(10); return 1; };

async function requiredModelFailureContract() {
  const { adapter, worker, canvas } = createFixture();
  try {
    const ready = adapter._initialize(canvas, { widthCssPx: 640, heightCssPx: 480, dpr: 1 });
    worker.emit(response(RENDER_WORKER_RESPONSE.FAILED, 1, {
      frameId: 0, code: "modelLoadFailed", message: "Required 3D infantry models failed to load.",
    }));
    const failure = await ready.catch(error => error);
    assert(failure?.code === "modelLoadFailed" && failure.message.includes("infantry"),
      "model failures reject startup and preserve the reason for the app");
  } finally {
    adapter.destroy();
  }
}

async function queueAndLifecycleContracts() {
  let lowGraphics = false;
  const fixture = createFixture({ gpuShadowTiming: true, lowGraphics: () => lowGraphics });
  const { adapter, worker, canvas, root, assembler } = fixture;
  const frame1 = assemble(assembler, 1);
  const frame2 = assemble(assembler, 2);
  const frame3 = assemble(assembler, 3);
  const first = adapter.render(frame1);
  lowGraphics = true;
  const second = adapter.render(frame2);
  const third = adapter.render(frame3);
  assert(worker.frameMessages()[0].payload.lowGraphics === false &&
    worker.frameMessages()[1].payload.lowGraphics === true,
    "graphics changes follow the next dispatched frame without mutating an in-flight frame");

  const fourth = adapter.render(assemble(assembler, 4));
  assert((await third.settled).status === PRESENTATION_OUTCOME.SUPERSEDED,
    "a newer frame replaces only the unsent frame");
  assert(worker.frameMessages().map((message) => message.payload.frame.frameId).join(",") === "1,2",
    "the worker receives two frames with one latest frame waiting on main");
  adapter.resize(800, 600);
  assert((await fourth.settled).status === PRESENTATION_OUTCOME.SUPERSEDED,
    "resize discards an ordinary pre-resize pending frame and its selection metadata");
  assert(!worker.messages.some((message) => message.type === "resize"),
    "resize waits behind the in-flight frame so it cannot clear a frame before its acknowledgment commits");

  worker.present(frame1, { gpuShadowTiming: {
    supported: true, pending: 1, dropped: 0, disjoint: 0,
    groups: [{ label: "renderer.unitShadows.mask", samples: 2, avgMs: 0.2, p50Ms: 0.2, p95Ms: 0.3, maxMs: 0.3 }],
    staticTerrain: { buildCount: 1, lifetimeBuildCount: 1, buildMs: 3.5, width: 504, height: 504, samplesPerTile: 4 },
  } });
  assert((await first.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "the exact in-flight frame id settles as presented");
  assert(!worker.messages.some((message) => message.type === "resize")
      && adapter.diagnostics().inFlightFrameId === frame2.frameId,
    "the next posted frame remains ahead of the resize barrier");
  worker.present(frame2);
  assert((await second.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "resize drains both posted frames");
  assert(worker.messages.at(-1).type === "resize", "deferred resize follows the in-flight acknowledgment");
  const resize = worker.messages.at(-1).payload;
  assert(resize.widthCssPx === 800 && resize.heightCssPx === 600 && resize.dpr === 1,
    "resize carries CSS dimensions, DPR, generation, and the last committed frame id");

  const frame5 = assemble(assembler, 5);
  const afterResize = adapter.render(frame5);
  assert(worker.messages.findLastIndex((message) => message.type === "resize")
      < worker.messages.findLastIndex((message) => message.type === "frame"),
    "the first post-resize frame is ordered after the resize barrier");
  await assertRejects(
    adapter.readPresentedPixels(frame1.frameId),
    "a framebuffer read is rejected while a newer frame is rendering",
  );
  worker.present(frame5);
  assert((await afterResize.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "the first post-resize frame presents against the resized canvas");
  assert(adapter.diagnostics().completed === 3 && adapter.diagnostics().superseded === 2,
    "worker diagnostics distinguish completed presentations from superseded submissions");
  assert(adapter.diagnostics().clonedBytes > 0,
    "worker diagnostics count transferable bytes before postMessage detaches their buffers");
  assert(adapter.diagnostics().displayAgeMs.samples === 3 && adapter.diagnostics().queueAgeMs.samples === 3,
    "worker diagnostics retain queue and compositor-observed display ages");
  assert(adapter.diagnostics().gpuShadowTiming?.groups?.[0]?.label === "renderer.unitShadows.mask",
    "opt-in worker GPU timing reaches the public diagnostic snapshot");
  assert(adapter.diagnostics().gpuShadowTiming?.staticTerrain?.buildCount === 1,
    "worker diagnostics prove static terrain visibility built once for the current map");
  const statsEpoch = adapter.diagnostics().statsEpoch;
  adapter._control.reset();
  assert(adapter.diagnostics().statsEpoch === statsEpoch + 1 && adapter.diagnostics().presented === 0,
    "diagnostic epoch identifies resets independently of presentation counter values");
  assert(worker.messages.at(-1).type === "resetDiagnostics",
    "host diagnostic reset also resets bounded worker GPU queries");

  adapter.enterFixedCapture();
  const frame6 = assemble(assembler, 6);
  const captureSubmission = adapter.render(frame6);
  assert(worker.frameMessages().at(-1).payload.capturePixels === true,
    "fixed capture marks the exact submitted frame for same-task framebuffer readback");
  worker.present(frame6, { rgba: new Uint8Array([1, 2, 3, 255]).buffer, width: 1, height: 1 });
  assert((await captureSubmission.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "fixed capture waits for its exact presented acknowledgment");
  const pixels = await adapter.readPresentedPixels(frame6.frameId);
  assert(pixels.width === 1 && pixels.height === 1 && pixels.rgba.join(",") === "1,2,3,255",
    "fixed capture returns pixels read in the worker presentation task for the matching frame");
  adapter.exitFixedCapture();

  const frame7 = assemble(assembler, 7);
  const nextCapture = adapter.render(frame7);
  worker.present(frame7);
  assert((await nextCapture.settled).status === PRESENTATION_OUTCOME.PRESENTED);
  adapter.enterFixedCapture();
  await assertRejects(adapter.readPresentedPixels(frame7.frameId),
    "fixed capture cannot substitute a later WebGL read when the exact frame is missing");
  adapter.exitFixedCapture();
  const controller = new AbortController();
  const abandonedPixels = adapter.readPresentedPixels(frame7.frameId, { signal: controller.signal });
  const captureRequest = worker.messages.at(-1).payload;
  controller.abort(new Error("planned framebuffer deadline"));
  await assertRejects(abandonedPixels, "an aborted framebuffer read rejects instead of retaining an unbounded worker deferred");
  worker.emit(response(RENDER_WORKER_RESPONSE.PRESENTED, frame7.generation, {
    frameId: frame7.frameId,
    captureId: captureRequest.captureId,
    rgba: new Uint8Array([1, 2, 3, 255]).buffer,
    width: 1,
    height: 1,
    workerUpdateMs: 1,
    workerPresentMs: 1,
    queueAgeMs: 1,
    displayAgeMs: 1,
  }));
  assert(adapter.terminalFailure() == null, "a late response to an aborted framebuffer read is ignored");

  adapter.destroy();
  adapter.destroy();
  assert(worker.terminated === 1 && canvas.removed === 1 && root.children.length === 0,
    "worker teardown is idempotent and removes listeners, worker, and transferred canvas once");
}

async function independentTankRecoilContracts() {
  const { adapter, worker, assembler } = createFixture();
  const frame = assemble(assembler, 1);
  const tankFrame = { ...frame, layers: { ...frame.layers,
    groundUnit: [{ type: "entity", id: 5, kind: "tank" }] } };
  const submission = adapter.render(tankFrame);
  const pose = compatibilityState(worker.frameMessages()[0].payload.frame.pixiCompatibility);
  assert(pose.weaponRecoil(5) === 0.7 && pose.weaponRecoil(5, "tank", 0, "tank_coax") === 0.4
    && pose.weaponRecoilPhase(5) === 0.2 && pose.weaponRecoilPhase(5, "tank", 0, "tank_coax") === 0.6,
    "worker transfer snapshots independent cannon and machine gun recoil in the same frame");
  worker.present(tankFrame);
  await submission.settled;
  adapter.destroy();
}

async function largeSurfaceContracts() {
  const { adapter, worker, assembler } = createFixture();
  adapter.resize(1921, 1080, 2);
  const first = assemble(assembler, 1);
  const a = adapter.render(first);
  const b = adapter.render(assemble(assembler, 2));
  assert(worker.frameMessages().length === 1, "large framebuffers keep the successor on the host");
  adapter.resize(1920, 1080, 2);
  assert((await b.settled).status === PRESENTATION_OUTCOME.SUPERSEDED, "resize drops only unsent work");
  worker.present(first);
  await a.settled;
  adapter.render(assemble(assembler, 3));
  adapter.render(assemble(assembler, 4));
  assert(worker.frameMessages().length === 3, "resize restores early dispatch at exactly 4K");
  adapter.destroy();
}

async function captureBarrierContracts() {
  const { adapter, worker, assembler } = createFixture();
  const [a, b, c] = [1, 2, 3].map(i => assemble(assembler, i));
  const first = adapter.render(a);
  const second = adapter.render(b);
  adapter.enterFixedCapture();
  const capture = adapter.render(c);
  worker.present(a);
  await first.settled;
  assert(worker.frameMessages().length === 2, "capture waits for both posted frames");
  worker.present(b);
  await second.settled;
  assert(worker.frameMessages().at(-1).payload.capturePixels, "capture survives the two-frame barrier");
  worker.present(c);
  await capture.settled;
  adapter.destroy();
}

async function pipelineContracts() {
  const { adapter, worker, assembler } = createFixture();
  const frames = Array.from({ length: 9 }, (_, i) => assemble(assembler, i + 1));
  const submit = i => adapter.render(frames[i]).settled;
  const sent = () => worker.frameMessages().map(m => m.payload.frame.frameId).join(",");
  const a = submit(0), b = submit(1), c = submit(2);
  adapter._control.reset();
  assert(adapter.diagnostics().carriedInFlight === 3, "reset counts posted and unsent jobs");
  worker.present(frames[0]);
  await a;
  assert(sent() === "1,2", "a burst drains posted work before dispatching the latest input");
  const d = submit(3);
  assert((await c).status === PRESENTATION_OUTCOME.SUPERSEDED, "stale queued input can still be replaced");
  worker.present(frames[1]);
  await b;
  assert(sent() === "1,2,4", "the freshest job is posted once both predecessors drain");
  const discarded = submit(4);
  assert(sent() === "1,2,4", "without completion timestamps a burst still drains serially");
  adapter.enterFixedCapture();
  assert((await discarded).status === PRESENTATION_OUTCOME.SUPERSEDED, "capture discards unsent live work");
  const capture = submit(5);
  worker.present(frames[3]);
  await d;
  assert(sent() === "1,2,4,6" && worker.frameMessages().at(-1).payload.capturePixels
      && adapter.diagnostics().carriedInFlight === 0, "capture starts after live work drains");
  worker.present(frames[5]);
  await capture;
  adapter.exitFixedCapture();
  const last = [submit(6), submit(7), submit(8)];
  assert(sent() === "1,2,4,6,7,8", "live pipelining resumes after capture");
  adapter.destroy();
  assert((await Promise.all(last)).every(x => x.status === PRESENTATION_OUTCOME.DESTROYED),
    "teardown settles both posted jobs and the unsent job");
}

async function sustainedPipelineContracts() {
  const savedPerformance = globalThis.performance;
  let now = 0;
  globalThis.performance = { timeOrigin: 1000, now: () => now };
  try {
    for (const cost of [4, 10]) {
      const { adapter, worker, assembler } = createFixture();
      const frames = Array.from({ length: 7 }, (_, i) => assemble(assembler, i + 1));
      const submit = i => adapter.render(frames[i]).settled;
      const sent = () => worker.frameMessages().map(m => m.payload.frame.frameId).join(",");
      const first = submit(0), second = submit(1), waiting = submit(2);
      now += cost;
      const completed = now;
      now += 1; // Acknowledgement arrives after the worker started the second frame.
      worker.present(frames[0], { presentedAtMs: 1000 + completed, workerUpdateMs: cost - 1 });
      await first;
      now = completed + cost - Math.min(3, cost / 2) - 0.1;
      const newer = submit(3);
      assert((await waiting).status === PRESENTATION_OUTCOME.SUPERSEDED && sent() === "1,2",
        "input remains replaceable early in the next worker frame");
      now += 0.2;
      const latest = submit(4);
      assert((await newer).status === PRESENTATION_OUTCOME.SUPERSEDED && sent() === "1,2,5",
        "a fresh submission reaches the worker shortly before expected completion");
      const queued = submit(5);
      now = completed + cost;
      worker.present(frames[1], { presentedAtMs: 1000 + now, workerUpdateMs: cost - 1 });
      await second;
      assert(sent() === "1,2,5", "an acknowledgement never posts the waiting job as a second frame");
      now += cost;
      worker.present(frames[4], { presentedAtMs: 1000 + now, workerUpdateMs: cost - 1 });
      await latest;
      assert(sent() === "1,2,5,6", "the latest pending job still proceeds without new input");
      const early = submit(6);
      assert(sent() === "1,2,5,6", "the new estimate also guards a just-dispatched pending job");
      adapter.destroy();
      await Promise.all([queued, early]);
    }
  } finally {
    restoreGlobal("performance", savedPerformance);
  }
}

async function generationAndFatalContracts() {
  const fixture = createFixture();
  const { adapter, worker, root, assembler } = fixture;
  const oldFrame = assemble(assembler, 1);
  const old = adapter.render(oldFrame);
  const oldNext = adapter.render(assemble(assembler, 2));
  assembler.reset({ map: fixture.map, generation: 2 });
  const freshFrame = assemble(assembler, 2);
  const fresh = adapter.render(freshFrame);
  assert((await old.settled).status === PRESENTATION_OUTCOME.SUPERSEDED
      && (await oldNext.settled).status === PRESENTATION_OUTCOME.SUPERSEDED,
    "generation reset discards all old in-flight presentation metadata");
  worker.present(oldFrame);
  assert(adapter.diagnostics().staleResponses === 1 && adapter.diagnostics().failed === 0,
    "a late acknowledgment from an old generation is ignored without poisoning the new match");
  worker.present(freshFrame);
  assert((await fresh.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "the monotonically current generation still presents after a stale acknowledgment");

  const fatalFrame = assemble(assembler, 3);
  const fatal = adapter.render(fatalFrame);
  const outOfOrder = assemble(assembler, 4);
  const next = adapter.render(outOfOrder);
  const priorConsoleError = console.error;
  try {
    console.error = () => {};
    worker.emit(response(RENDER_WORKER_RESPONSE.PRESENTED, 2, {
      frameId: outOfOrder.frameId,
      workerUpdateMs: 1,
      workerPresentMs: 1,
      queueAgeMs: 1,
      displayAgeMs: 2,
    }));
  } finally {
    console.error = priorConsoleError;
  }
  assert((await fatal.settled).status === PRESENTATION_OUTCOME.FAILED
      && (await next.settled).status === PRESENTATION_OUTCOME.FAILED,
    "an out-of-order current-generation acknowledgment fails the renderer boundedly");
  assert(adapter.diagnostics().failed === 1 && worker.terminated === 1,
    "fatal protocol failure tears down the worker and records one failed renderer lifecycle");
  assert(globalThis.__rtsRenderWorkerStats.failed === 1
    && globalThis.__rtsRenderWorkerStats.lastError === adapter.diagnostics().lastError,
  "lazy global reads expose the fatal incident immediately");
  assert(root.children[0]?.className === "renderer-fatal-error" && root.children[0]?.role === "alert",
    "fatal worker failure leaves a visible bounded match error and does not construct a fallback");
  adapter.destroy();
  adapter.destroy();
  assert(worker.terminated === 1, "destroy after fatal remains idempotent");
  assert(root.children.length === 0, "destroy removes the failed worker's alert");

  const staleFailureFixture = createFixture();
  const staleFailureOldFrame = assemble(staleFailureFixture.assembler, 1);
  const staleFailureOld = staleFailureFixture.adapter.render(staleFailureOldFrame);
  staleFailureFixture.assembler.reset({ map: staleFailureFixture.map, generation: 2 });
  const staleFailureFreshFrame = assemble(staleFailureFixture.assembler, 2);
  const staleFailureFresh = staleFailureFixture.adapter.render(staleFailureFreshFrame);
  assert((await staleFailureOld.settled).status === PRESENTATION_OUTCOME.SUPERSEDED,
    "generation reset supersedes the old job before its worker result arrives");
  const savedConsoleError = console.error;
  try {
    console.error = () => {};
    staleFailureFixture.worker.emit(response(RENDER_WORKER_RESPONSE.FAILED, 1, {
      frameId: staleFailureOldFrame.frameId,
      code: "webglContextLost",
      message: "old generation render failed",
      stack: "Error: old generation render failed\n    at pixi_render_worker.js:42:7",
      source: "pixi_render_worker.js",
      line: 42,
      column: 7,
    }));
  } finally {
    console.error = savedConsoleError;
  }
  assert((await staleFailureFresh.settled).status === PRESENTATION_OUTCOME.FAILED,
    "a worker-closing failure from an old generation settles current-generation work");
  assert(staleFailureFixture.adapter.terminalFailure()?.stack.includes("pixi_render_worker.js:42:7"),
    "the original render-worker stack is available from the host error");
  assert(staleFailureFixture.adapter.terminalFailure()?.message === "old generation render failed"
      && staleFailureFixture.worker.terminated === 1,
    "stale-generation worker failure remains lifecycle-fatal instead of leaving a dead worker active");
  await Promise.resolve();
  assert(
    staleFailureFixture.adapter.diagnostics().lastErrorCode === "webglContextLost" &&
      staleFailureFixture.adapter.diagnostics().contextLost === 1 &&
      staleFailureFixture.adapter.diagnostics().lastErrorStack.includes("pixi_render_worker.js:42:7") &&
      staleFailureFixture.adapter.diagnostics().lastErrorSource === "pixi_render_worker.js" &&
      staleFailureFixture.incidents.length === 1,
    "worker failures preserve bounded cause/source diagnostics and immediately notify the match reporter",
  );
  staleFailureFixture.adapter.destroy();

  const postFailureFixture = createFixture();
  postFailureFixture.assembler.reset({ map: postFailureFixture.map, generation: 2 });
  const postFailureFrame = assemble(postFailureFixture.assembler, 2);
  postFailureFixture.worker.postMessage = () => { throw new Error("worker post failed"); };
  const priorPostFailureConsoleError = console.error;
  let postFailure;
  try {
    console.error = () => {};
    postFailure = postFailureFixture.adapter.render(postFailureFrame);
  } finally {
    console.error = priorPostFailureConsoleError;
  }
  assert((await postFailure.settled).status === PRESENTATION_OUTCOME.FAILED,
    "a synchronous worker command failure returns a settled presentation instead of escaping render");
  assert(postFailureFixture.adapter.terminalFailure()?.message === "worker post failed"
      && postFailureFixture.worker.terminated === 1,
    "synchronous worker command failure tears down the unusable renderer lifecycle");
  postFailureFixture.adapter.destroy();
}

async function decalResetContracts() {
  const fixture = createFixture();
  const { adapter, worker, assembler } = fixture;
  const oldFrame = assemble(assembler, 1, {
    groundDecalRevision: 5,
    groundDecals: [{ id: 5, kind: "rifleman", x: 16, y: 16, seed: 5 }],
  });
  const oldSubmission = adapter.render(oldFrame);
  const oldDurable = worker.messages.find((message) => message.type === "durableDecals");
  assert(oldDurable?.payload.decalEpoch === 0 && oldDurable.payload.revision === 5,
    "the initial durable update belongs to the initial decal epoch");

  adapter.resetGroundDecals();
  const reset = worker.messages.find((message) => message.type === "resetGroundDecals");
  assert(reset?.payload.decalEpoch === 1
      && !worker.messages.some((message) => message.type === "resetGeneration"),
    "a viewpoint change resets only the decal layer without changing presentation generations");
  adapter.completeGroundDecalTransition();
  const complete = worker.messages.find((message) => message.type === "completeGroundDecalTransition");
  assert(complete?.payload.decalEpoch === 1,
    "an empty viewpoint repair completes only the current hidden decal replacement");
  worker.emit(response(RENDER_WORKER_RESPONSE.RETAINED, 1, { revision: 5, decalEpoch: 0 }));
  assert(adapter._retainedDecalRevision === 0,
    "a late durable acknowledgment from the old decal epoch cannot revive its retention watermark");
  worker.present(oldFrame);
  await oldSubmission.settled;

  const replacement = assemble(assembler, 2, {
    groundDecalRevision: 1,
    groundDecals: [{ id: 9, kind: "rifleman", x: 48, y: 48, seed: 9 }],
  });
  const replacementSubmission = adapter.render(replacement);
  const replacementDurable = worker.messages.filter((message) => message.type === "durableDecals").at(-1);
  assert(replacementDurable?.payload.decalEpoch === 1 && replacementDurable.payload.revision === 1,
    "the replacement viewpoint can retain a lower authoritative decal revision in its new epoch");
  worker.emit(response(RENDER_WORKER_RESPONSE.RETAINED, 1, { revision: 1, decalEpoch: 1 }));
  worker.present(replacement);
  assert((await replacementSubmission.settled).status === PRESENTATION_OUTCOME.PRESENTED,
    "decal-only repair leaves the ordinary frame lifecycle intact");
  adapter.destroy();
}

async function editorFatalContracts() {
  const fixture = createFixture({ surface: "mapEditor" });
  const { adapter } = fixture;
  const record = (frameId) => ({
    version: 3,
    generation: 1,
    frameId,
    camera: { x: 0, y: 0, zoom: 1 },
    terrainUpdate: null,
    overlay: null,
  });
  const pending = adapter.presentEditor(record(1));
  const priorConsoleError = console.error;
  try {
    console.error = () => {};
    adapter._failFatal(new Error("planned editor worker failure"));
  } finally {
    console.error = priorConsoleError;
  }
  assert((await pending).status === PRESENTATION_OUTCOME.FAILED,
    "an in-flight editor frame reports fatal worker failure instead of teardown");
  const afterFatal = await adapter.presentEditor(record(2));
  assert(afterFatal.status === PRESENTATION_OUTCOME.FAILED
      && afterFatal.error?.message === "planned editor worker failure",
    "later editor submissions preserve the fatal error and do not masquerade as destroyed");
  assert(adapter.terminalFailure()?.message === "planned editor worker failure",
    "the match owner can distinguish a terminal renderer failure from a bounded frame failure");
  adapter.destroy();
}

async function measurementBoundaryContracts() {
  const savedPerformance = globalThis.performance;
  let now = 5;
  globalThis.performance = { timeOrigin: 1000, now: () => now };
  try {
    const fixture = createFixture();
    const { adapter, worker, assembler } = fixture;
    const frame1 = assemble(assembler, 1);
    const frame2 = assemble(assembler, 2);
    const first = adapter.render(frame1);
    now = 15;
    const second = adapter.render(frame2);
    now = 65;
    worker.present(frame1);
    await first.settled;
    const dispatchedSecond = worker.frameMessages().at(-1);
    assert(dispatchedSecond.payload.submittedAtMs === 1015,
      "a second posted frame keeps its host-acceptance timestamp");
    now = 75;
    worker.present(frame2);
    await second.settled;
    assert(adapter.diagnostics().displayAgeMs.p95 >= 60,
      "display age includes host-pending and main-thread packet work instead of starting after cloning");
    adapter.destroy();

    const boundaryFixture = createFixture({ gpuShadowTiming: true });
    const boundaryFrame = assemble(boundaryFixture.assembler, 1);
    const pendingBoundaryFrame = assemble(boundaryFixture.assembler, 2);
    const carried = boundaryFixture.adapter.render(boundaryFrame);
    const pendingCarried = boundaryFixture.adapter.render(pendingBoundaryFrame);
    boundaryFixture.adapter._control.reset();
    let boundaryStats = boundaryFixture.adapter.diagnostics();
    assert(boundaryStats.submitted === 0 && boundaryStats.completed === 0
      && boundaryStats.dispatched === 0 && boundaryStats.carriedInFlight === 2
      && boundaryStats.clonedBytes === 0 && boundaryStats.mainSubmitMs.samples === 0,
    "reset exposes in-flight and pending frames without charging their diagnostics to the new window");
    boundaryFixture.worker.present(boundaryFrame);
    await carried.settled;
    boundaryStats = boundaryFixture.adapter.diagnostics();
    assert(boundaryStats.completed === 0 && boundaryStats.submitted === 0
      && boundaryStats.dispatched === 0 && boundaryStats.carriedCompleted === 1
      && boundaryStats.carriedInFlight === 1 && boundaryStats.clonedBytes === 0
      && boundaryStats.mainSubmitMs.samples === 0
      && boundaryFixture.worker.frameMessages().at(-1).payload.frame.frameId === pendingBoundaryFrame.frameId,
    "a pre-reset second frame advances normally but remains outside new-window diagnostics");
    boundaryFixture.worker.present(pendingBoundaryFrame);
    await pendingCarried.settled;
    boundaryStats = boundaryFixture.adapter.diagnostics();
    assert(boundaryStats.completed === 0 && boundaryStats.submitted === 0
      && boundaryStats.dispatched === 0 && boundaryStats.carriedCompleted === 2
      && boundaryStats.carriedInFlight === 0 && boundaryStats.clonedBytes === 0
      && boundaryStats.mainSubmitMs.samples === 0,
    "both carried presentations settle without leaking throughput, cloning, or timing samples across reset");
    const freshFrame = assemble(boundaryFixture.assembler, 3);
    const messageCountBeforeFreshFrame = boundaryFixture.worker.messages.length;
    const fresh = boundaryFixture.adapter.render(freshFrame);
    const freshFrameMessages = boundaryFixture.worker.messages.slice(messageCountBeforeFreshFrame);
    assert(freshFrameMessages[0]?.type === "resetDiagnostics"
      && freshFrameMessages.at(-1)?.type === "frame",
    "the first current-window frame resets GPU timing after every prior-window carried frame has settled");
    boundaryFixture.worker.present(freshFrame);
    await fresh.settled;
    boundaryStats = boundaryFixture.adapter.diagnostics();
    assert(boundaryStats.completed === 1 && boundaryStats.submitted === 1
      && boundaryStats.dispatched === 1 && boundaryStats.clonedBytes > 0
      && boundaryStats.mainSubmitMs.samples === 1,
    "a new-window presentation contributes matching submission, dispatch, cloning, timing, and completion diagnostics");
    boundaryFixture.adapter.destroy();
  } finally {
    globalThis.performance = savedPerformance;
  }
}

async function lazyDiagnosticsContracts() {
  const savedPerformance = globalThis.performance;
  let now = 10;
  globalThis.performance = { timeOrigin: 1000, now: () => now };
  const { adapter, worker, assembler } = createFixture();
  const control = globalThis.__rtsRenderWorkerControl;
  const getter = Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats").get;
  let snapshots = 0;
  const original = adapter._publicStats;
  adapter._publicStats = function () { snapshots += 1; return original.call(this); };
  try {
    const firstFrame = assemble(assembler, 1);
    const first = adapter.render(firstFrame);
    const secondFrame = assemble(assembler, 2);
    const second = adapter.render(secondFrame);
    now = 25;
    worker.present(firstFrame);
    await first.settled;
    now = 40;
    worker.present(secondFrame);
    await second.settled;
    assert(snapshots === 0, "submission, pending dispatch and completion never summarize unread diagnostics");
    assert(Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats").get === getter,
      "frame lifecycle keeps one installed diagnostics getter");
    const stats = globalThis.__rtsRenderWorkerStats;
    assert(stats.submitted === 2 && stats.completed === 2 && stats.mainSubmitMs.samples === 2,
      "a lazy global read includes every frame counter and timing sample");
    assert(control.snapshot().completed === stats.completed && adapter.diagnostics().completed === stats.completed,
      "global, control and adapter diagnostics expose the same current counters");
    now = 90;
    assert(globalThis.__rtsRenderWorkerStats.lastPresentedAgeMs === 50,
      "lazy global reads refresh ages even when no frame has been submitted");
    control.reset();
    assert(globalThis.__rtsRenderWorkerStats.completed === 0
      && globalThis.__rtsRenderWorkerStats.mainSubmitMs.samples === 0,
    "diagnostic reset is visible immediately through the installed getter");

    const replacement = createFixture();
    const replacementControl = globalThis.__rtsRenderWorkerControl;
    const replacementGetter = Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats").get;
    adapter.destroy();
    assert(globalThis.__rtsRenderWorkerControl === replacementControl
      && Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats").get === replacementGetter
      && !globalThis.__rtsRenderWorkerStats.destroyed,
    "destroying an old match cannot overwrite the replacement match's diagnostics or control");
    replacement.adapter.destroy();
    const finalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "__rtsRenderWorkerStats");
    assert(!finalDescriptor.get && finalDescriptor.value.destroyed
      && globalThis.__rtsRenderWorkerControl === undefined,
    "teardown preserves a final detached record and removes global references to the host");
  } finally {
    adapter.destroy();
    globalThis.performance = savedPerformance;
  }
}

function createFixture({ surface = "match", gpuShadowTiming = false, lowGraphics } = {}) {
  const map = { width: 2, height: 2, tileSize: 32, terrain: [0, 1, 2, 3], resources: [] };
  const assembler = new PresentationFrameAssembler({ map });
  const worker = new FakeWorker();
  const canvas = {
    style: {},
    width: 640,
    height: 480,
    removed: 0,
    remove() { this.removed += 1; root.children = root.children.filter((child) => child !== this); },
  };
  const root = {
    children: [canvas],
    appendChild(child) { this.children.push(child); },
    querySelector(selector) { return this.children.find((child) => selector === ".renderer-fatal-error" && child.className === "renderer-fatal-error") || null; },
  };
  globalThis.document = {
    createElement() {
      return {
        className: "",
        role: "",
        textContent: "",
        setAttribute(name, value) { this[name] = value; },
        remove() { root.children = root.children.filter((child) => child !== this); },
      };
    },
  };
  const incidents = [];
  const adapter = new PixiWorkerPresentationAdapter(root, canvas, worker, {
    state: () => ({ resources: {}, _curById: new Map(), _prevById: new Map(),
      weaponRecoil: (id, kind, now, weaponKind) => weaponKind === "tank_coax" ? 0.4 : 0.7,
      weaponRecoilPhase: (id, kind, now, weaponKind) => weaponKind === "tank_coax" ? 0.6 : 0.2 }),
    staticMap: () => assembler.staticMap,
    lowGraphics,
    renderIncident: (incident) => incidents.push(incident),
  }, { surface, gpuShadowTiming });
  return { adapter, worker, canvas, root, assembler, map, incidents };
}

function assemble(assembler, tick, { groundDecalRevision = 0, groundDecals = [] } = {}) {
  const camera = new Camera(640, 480);
  camera.setBounds(64, 64, 640, 480);
  return assembler.assemble({
    frameContext: { alpha: 1, interpolatedEntities: [] },
    projection: camera.projectionSnapshot(),
    fog: {
      visibleGrid: new Uint8Array([1, 1, 1, 1]),
      exploredGrid: new Uint8Array([1, 1, 1, 1]),
      visibleRevision: tick,
      exploredRevision: tick,
    },
    groundDecalRevision,
    groundDecals,
    sourceTick: tick,
    visualTimeMs: tick * 16,
  });
}

class FakeWorker {
  constructor() {
    this.listeners = new Map();
    this.messages = [];
    this.terminated = 0;
  }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  removeEventListener(type, listener) { if (this.listeners.get(type) === listener) this.listeners.delete(type); }
  postMessage(message, transfer) {
    const samples = message.payload.frame?.pixiCompatibility?.samples;
    if (samples?.length) {
      assert(transfer.includes(samples.buffer), "worker host transfers its own pose buffer");
      this.messages.push(structuredClone(message, { transfer }));
      assert(samples.buffer.byteLength === 0, "pose transfer relinquishes the host buffer");
    } else this.messages.push(message);
  }
  terminate() { this.terminated += 1; }
  emit(message) { this.listeners.get("message")?.({ data: message }); }
  frameMessages() { return this.messages.filter((message) => message.type === "frame"); }
  present(frame, extra = {}) {
    this.emit(response(RENDER_WORKER_RESPONSE.PRESENTED, frame.generation, {
      frameId: frame.frameId,
      workerUpdateMs: 2,
      workerPresentMs: 1,
      queueAgeMs: 1,
      displayAgeMs: 3,
      ...extra,
    }));
  }
}

function response(type, generation, payload) {
  return { version: 1, type, generation, payload };
}

function restoreGlobal(name, value) {
  if (value === undefined) delete globalThis[name];
  else globalThis[name] = value;
}

async function assertRejects(promise, message) {
  try {
    await promise;
  } catch {
    return;
  }
  throw new Error(message);
}

try {
  await requiredModelFailureContract();
  await queueAndLifecycleContracts();
  await pipelineContracts();
  await sustainedPipelineContracts();
  await captureBarrierContracts();
  await largeSurfaceContracts();
  await independentTankRecoilContracts();
  await generationAndFatalContracts();
  await decalResetContracts();
  await editorFatalContracts();
  await measurementBoundaryContracts();
  await lazyDiagnosticsContracts();
} finally {
  restoreGlobal("document", priorDocument);
  restoreGlobal("requestAnimationFrame", priorRaf);
  if (priorStatsDescriptor) Object.defineProperty(globalThis, "__rtsRenderWorkerStats", priorStatsDescriptor);
  else delete globalThis.__rtsRenderWorkerStats;
  restoreGlobal("__rtsRenderWorkerControl", priorControl);
}
