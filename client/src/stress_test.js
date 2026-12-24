import { startHellholeCamera } from "./stress_test_camera.js";
import {
  analyzeSelfProfile,
  renderSelfProfileFlamegraph,
  selfProfileSummary,
} from "./stress_test_profile.js";

const DEVICE_ID_KEY = "rts.stressTest.deviceId";
const PROFILE_INTERVAL_MS = 10;
const PROFILE_BUFFER_SAMPLES = 4_000;
const MIN_MEASURED_FRAMES = 1;

export function stressTestForegroundReady(documentLike = document) {
  return documentLike.hidden !== true && documentLike.hasFocus() === true;
}

export function stressTestHasEnoughFrames(frameCount) {
  return Number(frameCount) >= MIN_MEASURED_FRAMES;
}

export function stressTestPresentationSummary(renderWorker, hostFrameCount, measuredDurationMs) {
  const seconds = Math.max(0.001, Number(measuredDurationMs || 0) / 1000);
  const hostFrames = nonNegativeNumber(hostFrameCount);
  const workerActive = renderWorker?.mode === "pixi-webgl-module-worker";
  const completed = workerActive ? nonNegativeNumber(renderWorker.completed) : hostFrames;
  return {
    source: workerActive ? "renderWorker.completed" : "hostRaf",
    completed,
    completedPerSecond: round2(completed / seconds),
    hostRafFrames: hostFrames,
    hostRafPerSecond: round2(hostFrames / seconds),
    submitted: workerActive ? nonNegativeNumber(renderWorker.submitted) : hostFrames,
    superseded: workerActive ? nonNegativeNumber(renderWorker.superseded) : 0,
    failed: workerActive ? nonNegativeNumber(renderWorker.failed) : 0,
    carriedInFlight: workerActive ? nonNegativeNumber(renderWorker.carriedInFlight) : 0,
    carriedCompleted: workerActive ? nonNegativeNumber(renderWorker.carriedCompleted) : 0,
  };
}

export function stressTestHeadroom(frameWorkP95Ms) {
  const p95 = Number(frameWorkP95Ms);
  if (!(p95 > 0)) return { sustainableFps: 0, text: "No frame samples were recorded." };
  const sustainableFps = p95 <= 4.17 ? 240
    : p95 <= 8.34 ? 120
      : p95 <= 16.67 ? 60
        : p95 <= 33.34 ? 30
          : Math.max(1, Math.floor(1000 / p95));
  const ratio = p95 / (1000 / 60);
  const text = ratio <= 1
    ? `${(1 / ratio).toFixed(1)}× headroom against a 60 FPS frame-work budget.`
    : `Needs about ${ratio.toFixed(1)}× less frame work to hold 60 FPS.`;
  return { sustainableFps, text };
}

export class StressTestRunner {
  constructor({ launch, fetchFn = (...args) => fetch(...args) }) {
    this.launch = launch;
    this.fetchFn = fetchFn;
    this.started = false;
    this.match = null;
    this.net = null;
    this.matchGeneration = 0;
    this.root = null;
    this.publicState = { state: "loading", result: null, error: "" };
  }

  mount() {
    if (this.root || typeof document === "undefined") return;
    this.root = document.createElement("aside");
    this.root.id = "stress-test-status";
    this.root.setAttribute("aria-live", "polite");
    document.getElementById("app")?.appendChild(this.root);
    this.renderStatus("Loading the Hellhole workload…");
    globalThis.__rtsStressTest = this.publicState;
  }

  async run({ match, net }) {
    // Offline tests own the whole profiler window. Live reports reset it every 10 seconds.
    match.stopNetReports();
    this.match = match;
    this.net = net;
    this.matchGeneration += 1;
    if (this.started) return;
    this.started = true;

    try {
      const environment = await collectEnvironment(match);
      let firstAttempt = true;
      let completedAttempt = null;
      while (!completedAttempt) {
        if (!stressTestForegroundReady()) {
          this.setState("waiting");
          this.renderStatus("Paused. Return to this tab to start a fresh run.");
          await waitForForeground();
        }

        this.setState("loading");
        this.renderStatus("Preparing the battlefield and loading graphics…");
        const attempt = firstAttempt
          ? { match: this.match, generation: this.matchGeneration }
          : await this.restartWorkloadAttempt();
        firstAttempt = false;
        if (!await this.waitForBattlefield(attempt)) continue;
        this.net.startPrimedPlayback();
        this.setState("warmup");
        this.renderStatus(`Warming up for ${this.launch.warmupSeconds} seconds…`);
        const refreshPromise = estimateRefreshRate();
        const warmupComplete = await uninterruptedForegroundDelay(this.launch.warmupSeconds * 1000);
        const refreshRateHz = await refreshPromise;
        if (!warmupComplete || !this.isCurrentAttempt(attempt)) {
          this.setState("waiting");
          this.renderStatus("The workload was interrupted. Return here and the test will restart.");
          continue;
        }

        checkedBattlefieldReadiness(attempt.match);
        attempt.match.frameProfiler?.reset();
        resetRenderWorkerDiagnostics(attempt.match);
        this.setState("measuring");
        this.renderStatus(`Measuring ${this.launch.durationSeconds} seconds… Keep this tab visible.`);
        const observer = new BrowserTimingObserver();
        observer.start();
        const profilerState = startBrowserProfiler();
        const measuredAt = new Date().toISOString();
        const measuredStarted = performance.now();
        const camera = startHellholeCamera(attempt.match, measuredStarted, this.launch.durationSeconds * 1000);
        const measurementComplete = await uninterruptedForegroundDelay(
          this.launch.durationSeconds * 1000,
        );
        const measuredDurationMs = Math.round(performance.now() - measuredStarted);
        const renderWorker = snapshotRenderWorkerDiagnostics(attempt.match);
        const frameSummary = { ...attempt.match.frameProfiler?.reportSummary?.(), camera: camera.finish() };
        const browserTiming = observer.stop();

        if (!measurementComplete || !this.isCurrentAttempt(attempt)) {
          await discardBrowserProfiler(profilerState.profiler);
          this.setState("waiting");
          this.renderStatus("This attempt was interrupted and discarded; return to restart.");
          continue;
        }

        // Stop sampling and check the last measured presentation before profile
        // processing yields to later playback frames.
        const profilePromise = finishBrowserProfiler(profilerState, this.launch.label);
        checkedBattlefieldReadiness(attempt.match);
        const profile = await profilePromise;
        if (!this.isCurrentAttempt(attempt)) continue;
        const presentationSummary = stressTestPresentationSummary(
          renderWorker,
          frameSummary.frameCount,
          measuredDurationMs,
        );
        if (!stressTestHasEnoughFrames(presentationSummary.completed)) {
          this.setState("warmup");
          this.renderStatus("Too few rendered frames. Restarting with a fresh warmup…");
          await delay(250);
          continue;
        }
        completedAttempt = {
          browserTiming,
          frameSummary,
          measuredAt,
          measuredDurationMs,
          presentationSummary,
          profile,
          refreshRateHz,
          renderWorker,
        };
      }

      const {
        browserTiming,
        frameSummary,
        measuredAt,
        measuredDurationMs,
        presentationSummary,
        profile,
        refreshRateHz,
        renderWorker,
      } = completedAttempt;
      const payload = {
        schemaVersion: 1,
        workloadId: this.launch.id,
        userLabel: this.launch.label,
        deviceId: stableDeviceId(),
        fingerprint: await environmentFingerprint(environment),
        measuredAt,
        measuredDurationMs,
        status: "completed",
        invalidReasons: [],
        environment: { ...environment, refreshRateHz },
        stream: sanitizeStreamState(this.net?.publicState),
        frameSummary,
        renderWorker,
        presentationSummary,
        browserTiming,
        profile,
      };
      // Preserve frame timings when a longer run produces a profile above the API limits.
      if (profile.supported && !profileFitsReport(payload)) {
        payload.profile = phaseTimingsProfile("The JS profile exceeded the upload limit.");
      }

      this.setState("uploading");
      this.renderStatus("Saving labeled diagnostics…");
      const saved = await this.save(payload);
      const result = { ...payload, server: saved };
      this.publicState.result = result;
      this.setState("complete");
      this.renderResult(result);
      console.info("[stress-test] complete", {
        runId: saved.runId,
        artifactLabel: saved.artifactLabel,
        frameWorkP95Ms: frameSummary.frameWorkP95Ms,
        workerCompletedPerSecond: presentationSummary.completedPerSecond,
        hostRafPerSecond: presentationSummary.hostRafPerSecond,
        profileKind: payload.profile.kind,
        profileSamples: payload.profile.summary?.sampleCount || 0,
        persisted: saved.persisted,
      });
    } catch (error) {
      this.publicState.error = String(error?.message || error);
      this.setState("failed");
      this.renderFailure(this.publicState.error);
      console.error("[stress-test] failed", error);
    }
  }

  async restartWorkloadAttempt() {
    if (typeof this.net?.restartFromBeginning !== "function") {
      throw new Error("The stress-test workload cannot be restarted.");
    }
    const previousGeneration = this.matchGeneration;
    this.net.restartFromBeginning({ paused: true });
    const restartDeadline = Date.now() + 20_000;
    while (this.matchGeneration === previousGeneration && Date.now() < restartDeadline) {
      if (this.publicState.state === "failed") throw new Error(this.publicState.error);
      await delay(16);
    }
    if (this.matchGeneration === previousGeneration) {
      throw new Error("The stress-test match did not restart in time.");
    }
    if (!this.match) throw new Error("The stress-test match could not be initialized.");
    return { match: this.match, generation: this.matchGeneration };
  }

  async waitForBattlefield(attempt, documentLike = document) {
    const { match } = attempt;
    if (!(match.lastSnapshotTick > 0)) throw new Error("The opening snapshot could not be loaded.");
    const deadline = Date.now() + 30_000;
    let firstReadyFrame = 0;
    while (this.isCurrentAttempt(attempt) && stressTestForegroundReady(documentLike)) {
      const displayed = match.presentationCoordinator?.displayedFrameCount || 0;
      const ready = checkedBattlefieldReadiness(match, { loading: true }) &&
        displayed > 0 && documentLike.fonts?.status !== "loading";
      if (!ready) firstReadyFrame = 0;
      else if (!firstReadyFrame) firstReadyFrame = displayed;
      else if (displayed > firstReadyFrame) return true;
      if (Date.now() >= deadline) throw new Error("The battlefield did not finish loading in time.");
      await delay(16);
    }
    return false;
  }

  isCurrentAttempt(attempt) {
    return attempt.match === this.match && attempt.generation === this.matchGeneration;
  }

  async save(payload) {
    const response = await this.fetchFn("/api/stress-tests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`Saving diagnostics failed (${response.status})`);
    return response.json();
  }

  setState(state) {
    this.publicState.state = state;
    if (this.root) this.root.dataset.state = state;
  }

  fail(message) {
    if (this.publicState.state === "complete") return;
    this.publicState.error = String(message || "The stress test failed.");
    this.setState("failed");
    this.renderFailure(this.publicState.error);
  }

  renderStatus(text) {
    if (!this.root) return;
    this.root.replaceChildren();
    const strong = document.createElement("strong");
    strong.textContent = "Stress Test";
    const status = document.createElement("span");
    status.textContent = text;
    this.root.append(strong, status);
  }

  renderResult(result) {
    if (!this.root) return;
    this.root.replaceChildren();
    const frame = result.frameSummary || {};
    const profile = result.profile || {};
    const saved = result.server || {};
    const headroom = stressTestHeadroom(frame.frameWorkP95Ms);
    const presentations = result.presentationSummary
      || stressTestPresentationSummary(result.renderWorker, frame.frameCount, result.measuredDurationMs);
    const worker = result.renderWorker || {};
    const title = document.createElement("strong");
    title.textContent = result.status === "completed" ? "Stress Test Complete" : "Stress Test Invalid";
    const label = document.createElement("code");
    label.textContent = saved.artifactLabel || "unsaved-result";
    const metrics = document.createElement("dl");
    addMetric(metrics, "Worker completed average", `${presentations.completedPerSecond.toFixed(1)} /s`);
    addMetric(metrics, "Host rAF average", `${presentations.hostRafPerSecond.toFixed(1)} /s`);
    addMetric(metrics, "Worker frames", `${presentations.submitted} submitted · ${presentations.completed} completed · ${presentations.superseded} superseded · ${presentations.failed} failed · ${presentations.carriedCompleted || 0} prior-window carried`);
    if (worker.mode === "pixi-webgl-module-worker") {
      addMetric(metrics, "Worker timing p95", `queue ${timingP95(worker.queueAgeMs)} · display ${timingP95(worker.displayAgeMs)} · update ${timingP95(worker.workerUpdateMs)} · present ${timingP95(worker.workerPresentMs)}`);
    }
    const views = { fight: "Battle", pan: "Panning", depot: "Depots", westDepot: "west depot", northDepot: "north depot" };
    for (const phase of frame.camera?.phases || []) {
      addMetric(metrics, views[phase.mode],
        `${phase.fps} FPS · gap p95 ${phase.intervalMs.p95 ?? "—"} ms · max ${phase.intervalMs.max ?? "—"} ms`);
    }
    for (const jump of frame.camera?.jumps || []) {
      addMetric(metrics, `Jump to ${views[jump.destination].toLowerCase()}`, jump.acknowledgmentMs === null
        ? "No completed view" : `${jump.acknowledgmentMs} ms to ack · gap ${jump.intervalMs ?? "—"} ms`);
    }
    addMetric(metrics, "Frame work p95", `${frame.frameWorkP95Ms || 0} ms`);
    addMetric(metrics, "Renderer p95", `${frame.rendererP95Ms || 0} ms`);
    addMetric(metrics, "Frame-work tier", `${headroom.sustainableFps || "<1"} FPS`);
    addMetric(metrics, "JS profile", profile.supported
      ? `${profile.summary?.sampleCount || 0} samples`
      : "unavailable; phase timings saved");
    const verdict = document.createElement("p");
    verdict.textContent = headroom.text;
    if (result.invalidReasons?.length) verdict.textContent += ` Invalid: ${result.invalidReasons.join(", ")}.`;
    const storage = document.createElement("p");
    storage.className = "stress-test-storage";
    storage.textContent = saved.persisted
      ? "Saved durably to Postgres and server logs."
      : "Saved in this server process and server logs; Postgres persistence is off.";
    const links = document.createElement("div");
    links.className = "stress-test-links";
    if (saved.resultUrl) links.append(downloadLink(saved.resultUrl, "Result JSON"));
    if (saved.flamegraphUrl && profile.supported) {
      links.append(downloadLink(saved.flamegraphUrl, "Flame graph SVG"));
    }
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Run again";
    retry.addEventListener("click", () => location.reload());
    links.append(retry);
    this.root.append(title, label, metrics, verdict, storage, links);
  }

  renderFailure(message) {
    if (!this.root) return;
    this.root.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = "Stress Test Failed";
    const detail = document.createElement("span");
    detail.textContent = message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => location.reload());
    this.root.append(title, detail, retry);
  }
}

// Assets can load on demand as combat starts. A failed worker can also leave
// completed frames in its counters, so check again before accepting the sample.
function checkedBattlefieldReadiness(match, { loading = false } = {}) {
  const failure = match.renderer.terminalFailure?.();
  if (failure) throw new Error(failure.message || "The renderer failed during the stress test.");
  if (match.frameErrors?.count > 0) throw new Error("A battlefield frame failed during the stress test.");
  const graphics = match.renderer.captureReadiness();
  const icons = match.minimap.unitIconReadiness();
  const failed = graphics.failedAssets?.[0] || icons.failedAssets?.[0];
  if (failed) throw new Error(`The battlefield asset ${failed.id} could not be loaded.`);
  if (graphics.renderErrors?.length) {
    if (loading) return false;
    throw new Error("The renderer reported an incomplete battlefield frame.");
  }
  return graphics.ready && icons.ready;
}

class BrowserTimingObserver {
  constructor() {
    this.observers = [];
    this.longTasks = [];
    this.animationFrames = [];
  }

  start() {
    if (typeof PerformanceObserver !== "function") return;
    if (PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
      this.observe("longtask", (entry) => this.longTasks.push({ durationMs: round1(entry.duration) }));
    }
    if (PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
      this.observe("long-animation-frame", (entry) => {
        const scripts = Array.from(entry.scripts || [])
          .map((script) => ({
            durationMs: round1(script.duration),
            function: String(script.sourceFunctionName || script.invoker || "").slice(0, 120),
            url: shortUrl(script.sourceURL),
          }))
          .sort((a, b) => b.durationMs - a.durationMs)
          .slice(0, 8);
        this.animationFrames.push({
          durationMs: round1(entry.duration),
          blockingDurationMs: round1(entry.blockingDuration),
          scripts,
        });
      });
    }
  }

  observe(type, collect) {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) collect(entry);
      });
      observer.observe({ type, buffered: false });
      this.observers.push({ observer, collect });
    } catch {
      // Browser advertised an entry type it would not observe; omit it from the report.
    }
  }

  stop() {
    for (const { observer, collect } of this.observers) {
      for (const entry of observer.takeRecords()) collect(entry);
      observer.disconnect();
    }
    const longTasks = this.longTasks.sort((a, b) => b.durationMs - a.durationMs);
    const animationFrames = this.animationFrames.sort((a, b) => b.durationMs - a.durationMs);
    return {
      longTaskCount: longTasks.length,
      longTaskTotalMs: round1(longTasks.reduce((sum, entry) => sum + entry.durationMs, 0)),
      longestTasks: longTasks.slice(0, 20),
      longAnimationFrameCount: animationFrames.length,
      longestAnimationFrames: animationFrames.slice(0, 20),
    };
  }
}

function startBrowserProfiler() {
  const state = {
    profiler: null,
    error: typeof globalThis.Profiler === "function"
      ? "The JS profiler could not start."
      : "The JS Self-Profiling API is unavailable in this browser.",
  };
  if (typeof globalThis.Profiler !== "function") return state;
  try {
    state.profiler = new globalThis.Profiler({
      sampleInterval: PROFILE_INTERVAL_MS,
      maxBufferSize: PROFILE_BUFFER_SAMPLES,
    });
    state.error = "";
  } catch (error) {
    state.error = String(error?.message || error).slice(0, 240);
  }
  return state;
}

export function profileFitsReport(payload) {
  const { trace, flamegraphSvg } = payload.profile;
  const encoder = new TextEncoder();
  return trace.samples.length <= PROFILE_BUFFER_SAMPLES && trace.stacks.length <= 12_000 &&
    trace.frames.length <= 12_000 && trace.resources.length <= 1_000 &&
    encoder.encode(flamegraphSvg).length <= 750 * 1024 &&
    encoder.encode(JSON.stringify(payload)).length <= 2 * 1024 * 1024;
}

function phaseTimingsProfile(error) {
  return {
    kind: "phase-timings",
    supported: false,
    // The server bounds this field in UTF-8 bytes, including localized browser errors.
    error: new TextEncoder().encode(error).length <= 240 ? error : "The JS profile was unavailable.",
    trace: null,
    summary: null,
    flamegraphSvg: "",
  };
}

async function finishBrowserProfiler(state, label) {
  if (!state.profiler) return phaseTimingsProfile(state.error);
  try {
    const rawTrace = await state.profiler.stop();
    const trace = JSON.parse(JSON.stringify(rawTrace));
    const analysis = analyzeSelfProfile(trace);
    return {
      kind: "js-self-profile",
      supported: true,
      error: "",
      trace,
      summary: selfProfileSummary(analysis),
      flamegraphSvg: renderSelfProfileFlamegraph(analysis, {
        title: `Hellhole stress test${label ? ` — ${label}` : ""}`,
      }),
    };
  } catch (error) {
    return phaseTimingsProfile(String(error?.message || error).slice(0, 240));
  }
}

async function discardBrowserProfiler(profiler) {
  if (!profiler) return;
  try {
    await profiler.stop();
  } catch {
    // This attempt is intentionally discarded; a new profiler starts after foreground warmup.
  }
}

function waitForForeground(documentLike = document, windowLike = window) {
  if (stressTestForegroundReady(documentLike)) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (!stressTestForegroundReady(documentLike)) return;
      documentLike.removeEventListener("visibilitychange", check);
      windowLike.removeEventListener("focus", check);
      resolve();
    };
    documentLike.addEventListener("visibilitychange", check);
    windowLike.addEventListener("focus", check);
  });
}

function uninterruptedForegroundDelay(ms, documentLike = document, windowLike = window) {
  if (!stressTestForegroundReady(documentLike)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let timer = null;
    const finish = (completed) => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      documentLike.removeEventListener("visibilitychange", onStateChange);
      windowLike.removeEventListener("blur", onStateChange);
      resolve(completed);
    };
    const onStateChange = () => {
      if (!stressTestForegroundReady(documentLike)) finish(false);
    };
    documentLike.addEventListener("visibilitychange", onStateChange);
    windowLike.addEventListener("blur", onStateChange);
    timer = setTimeout(() => finish(true), ms);
  });
}

async function collectEnvironment(match) {
  const uaData = navigator.userAgentData;
  let highEntropy = {};
  if (uaData?.getHighEntropyValues) {
    try {
      highEntropy = await uaData.getHighEntropyValues([
        "architecture", "bitness", "fullVersionList", "model", "platformVersion", "wow64",
      ]);
    } catch {
      // Low-entropy fields and the legacy UA are still useful.
    }
  }
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return {
    userAgent: String(navigator.userAgent || "").slice(0, 500),
    browserBrands: Array.from(uaData?.brands || []).slice(0, 8),
    platform: String(uaData?.platform || navigator.platform || "").slice(0, 120),
    architecture: String(highEntropy.architecture || "").slice(0, 60),
    bitness: String(highEntropy.bitness || "").slice(0, 20),
    platformVersion: String(highEntropy.platformVersion || "").slice(0, 80),
    fullVersionList: Array.from(highEntropy.fullVersionList || []).slice(0, 8),
    model: String(highEntropy.model || "").slice(0, 120),
    hardwareConcurrency: finite(navigator.hardwareConcurrency),
    deviceMemoryGiB: finite(navigator.deviceMemory),
    maxTouchPoints: finite(navigator.maxTouchPoints),
    language: String(navigator.language || "").slice(0, 40),
    timezone: String(Intl.DateTimeFormat().resolvedOptions().timeZone || "").slice(0, 80),
    screen: {
      width: finite(screen.width), height: finite(screen.height),
      availWidth: finite(screen.availWidth), availHeight: finite(screen.availHeight),
      colorDepth: finite(screen.colorDepth),
    },
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio: finite(devicePixelRatio) },
    network: connection ? {
      effectiveType: String(connection.effectiveType || "").slice(0, 20),
      downlinkMbps: finite(connection.downlink), rttMs: finite(connection.rtt),
      saveData: !!connection.saveData,
    } : null,
    gpu: collectGpuInfo(match),
    performanceEntryTypes: Array.from(globalThis.PerformanceObserver?.supportedEntryTypes || []).slice(0, 40),
  };
}

function collectGpuInfo(match) {
  const gl = match?.renderer?.app?.renderer?.gl;
  if (!gl?.getParameter) return null;
  try {
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      vendor: String(gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL || gl.VENDOR) || "").slice(0, 200),
      renderer: String(gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL || gl.RENDERER) || "").slice(0, 240),
      version: String(gl.getParameter(gl.VERSION) || "").slice(0, 160),
    };
  } catch {
    return null;
  }
}

function resetRenderWorkerDiagnostics(match) {
  const control = globalThis.__rtsRenderWorkerControl;
  if (typeof control?.reset === "function") {
    control.reset();
    return;
  }
  match?.renderer?.resetDiagnostics?.();
}

function snapshotRenderWorkerDiagnostics(match) {
  const control = globalThis.__rtsRenderWorkerControl;
  const snapshot = typeof control?.snapshot === "function"
    ? control.snapshot()
    : match?.renderer?.diagnostics?.();
  if (!snapshot || typeof snapshot !== "object") return null;
  try {
    return JSON.parse(JSON.stringify(snapshot));
  } catch {
    return null;
  }
}

async function estimateRefreshRate() {
  if (typeof requestAnimationFrame !== "function") return 0;
  const timestamps = [];
  await new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    setTimeout(finish, 1500);
    const step = (at) => {
      if (finished) return;
      timestamps.push(at);
      if (timestamps.length >= 46) finish();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const deltas = timestamps.slice(1).map((at, index) => at - timestamps[index])
    .filter((delta) => delta > 0 && delta < 100);
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return median ? Math.round(1000 / median) : 0;
}

function stableDeviceId() {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (/^[a-f0-9-]{16,64}$/i.test(existing || "")) return existing;
    const created = crypto.randomUUID?.() || randomHex(16);
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return randomHex(16);
  }
}

async function environmentFingerprint(environment) {
  const stable = {
    userAgent: environment.userAgent,
    platform: environment.platform,
    architecture: environment.architecture,
    bitness: environment.bitness,
    hardwareConcurrency: environment.hardwareConcurrency,
    deviceMemoryGiB: environment.deviceMemoryGiB,
    screen: environment.screen,
    gpu: environment.gpu,
    timezone: environment.timezone,
  };
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(stable));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).slice(0, 12)
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return "unavailable";
  }
}

function sanitizeStreamState(state) {
  return {
    id: String(state?.id || "").slice(0, 64),
    source: String(state?.source || "").slice(0, 80),
    offline: state?.offline === true,
    websocket: state?.websocket === true,
    serverSimulation: state?.serverSimulation === true,
    frameCount: finite(state?.frameCount),
    tickRateHz: finite(state?.tickRateHz),
    loopCount: finite(state?.loopCount),
  };
}

function addMetric(dl, term, value) {
  const dt = document.createElement("dt");
  dt.textContent = term;
  const dd = document.createElement("dd");
  dd.textContent = value;
  dl.append(dt, dd);
}

function downloadLink(href, text) {
  const link = document.createElement("a");
  link.href = href;
  link.textContent = text;
  link.download = "";
  return link;
}

function shortUrl(value) {
  const raw = String(value || "");
  try {
    const url = new URL(raw, location.href);
    return `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    return raw.slice(0, 300);
  }
}

function randomHex(bytes) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return Array.from(values).map((value) => value.toString(16).padStart(2, "0")).join("");
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round1(value) {
  return Math.round(Number(value || 0) * 10) / 10;
}

function round2(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function nonNegativeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function timingP95(summary) {
  const value = Number(summary?.p95);
  return `${Number.isFinite(value) && value >= 0 ? round2(value) : 0} ms`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
