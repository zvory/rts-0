import { rejects } from "node:assert/strict";
import { assert } from "./assertions.mjs";
import {
  StressTestRunner,
  profileFitsReport,
  stressTestForegroundReady,
  stressTestHasEnoughFrames,
  stressTestHeadroom,
  stressTestPresentationSummary,
} from "../../client/src/stress_test.js";
import {
  analyzeSelfProfile,
  renderSelfProfileFlamegraph,
  selfProfileSummary,
} from "../../client/src/stress_test_profile.js";

{
  const trace = {
    resources: [{ url: "https://example.test/src/match.js" }],
    frames: [
      { name: "frame", resourceId: 0, line: 10, column: 1 },
      { name: "render", resourceId: 0, line: 20, column: 1 },
    ],
    stacks: [
      { frameId: 0 },
      { frameId: 1, parentId: 0 },
    ],
    samples: [
      { timestamp: 0, stackId: 1 },
      { timestamp: 10, stackId: 1 },
      { timestamp: 20, stackId: 1 },
    ],
  };
  const analysis = analyzeSelfProfile(trace);
  const summary = selfProfileSummary(analysis);
  const svg = renderSelfProfileFlamegraph(analysis, { title: "Fixture profile" });
  assert(summary.sampleCount === 3, "self-profile analysis retains the browser sample count");
  assert(summary.topSelf[0]?.name === "render", "self-profile analysis attributes leaf self time");
  assert(summary.topInclusive.some((row) => row.name === "frame"),
    "self-profile analysis retains inclusive parent time");
  assert(svg.includes("Fixture profile") && svg.includes("render"),
    "self-profile analysis renders a labeled SVG flame graph");
}

{
  const summary = stressTestPresentationSummary({
    mode: "pixi-webgl-module-worker",
    submitted: 610,
    completed: 487,
    superseded: 122,
    failed: 1,
    carriedInFlight: 0,
    carriedCompleted: 2,
  }, 602, 5_000);
  assert(summary.source === "renderWorker.completed" && summary.completedPerSecond === 97.4,
    "stress-test throughput counts worker-completed presentations, not host rAF callbacks");
  assert(summary.hostRafPerSecond === 120.4,
    "stress-test reporting labels host rAF throughput separately");
  assert(summary.submitted === 610 && summary.superseded === 122 && summary.failed === 1,
    "stress-test reporting retains the render-worker lifecycle counts");
  assert(summary.carriedCompleted === 2 && summary.completed <= summary.submitted,
    "stress-test reporting exposes prior-window completions without inflating new-window throughput");
}

{
  const oldMatch = { frameProfiler: {} };
  let reportsStopped = false;
  const freshMatch = { frameProfiler: {}, stopNetReports() { reportsStopped = true; } };
  const runner = new StressTestRunner({ launch: {} });
  runner.started = true;
  runner.match = oldMatch;
  runner.matchGeneration = 1;
  const net = {
    restartFromBeginning: ({ paused }) => {
      assert(paused, "retries hold the stream until the new match has loaded");
      void runner.run({ match: freshMatch, net });
    },
  };
  runner.net = net;
  const attempt = await runner.restartWorkloadAttempt();
  assert(attempt.match === freshMatch && runner.isCurrentAttempt(attempt),
    "each stress attempt rewinds the stream and follows the rebuilt match shell");
  assert(reportsStopped, "even a rebuilt test disables the live ten-second profiler reset");
  void runner.run({ match: { frameProfiler: {}, stopNetReports() {} }, net });
  assert(!runner.isCurrentAttempt(attempt),
    "a later match generation invalidates in-flight stress measurements");
}

{
  assert(stressTestHeadroom(8).sustainableFps === 120,
    "8ms p95 reports the 120 FPS frame-work tier");
  assert(stressTestHeadroom(34).text.includes("less frame work"),
    "slow results explain the approximate speedup required for 60 FPS");
  assert(stressTestForegroundReady({ hidden: false, hasFocus: () => true }),
    "foreground readiness requires a visible focused document");
  assert(!stressTestForegroundReady({ hidden: true, hasFocus: () => true }) &&
    !stressTestForegroundReady({ hidden: false, hasFocus: () => false }),
  "foreground readiness rejects hidden and unfocused attempts");
  assert(stressTestHasEnoughFrames(1) && !stressTestHasEnoughFrames(0),
    "one frame keeps sub-1 FPS hardware reportable without accepting a stalled renderer");
}

{
  const { stressTestLaunchConfig } = await import("../../client/src/stress_test_launch.js");
  const config = stressTestLaunchConfig({
    pathname: "/stress-test",
    search: "?label=Matt%20%3Cbad%3E%20laptop&seconds=99",
  });
  assert(config?.id === "fixed-roster-hellhole", "stress route selects the canonical snapshot stream");
  assert(config?.label === "Matt _bad_ laptop", "stress route bounds and sanitizes artifact labels");
  assert(config?.durationSeconds === 25, "stress route bounds the measurement window below stream rollover");
  const defaults = stressTestLaunchConfig({ pathname: "/stress-test", search: "" });
  assert(defaults.durationSeconds === 15 && defaults.warmupSeconds === 3,
    "stress route measures fifteen seconds after three seconds of warmup");
}

{
  const runner = new StressTestRunner({ launch: {} });
  const doc = { hidden: false, hasFocus: () => true };
  let polls = 0;
  const match = runner.match = {
    lastSnapshotTick: 1,
    presentationCoordinator: {
      get displayedFrameCount() { return [0, 1, 2, 3, 4, 5, 5, 6][polls]; },
    },
    renderer: {
      captureReadiness() {
        const frame = polls++;
        return { ready: frame !== 1, renderErrors: frame === 4 ? [{ label: "terrain" }] : [] };
      },
    },
    minimap: { unitIconReadiness() { return { ready: polls !== 3 }; } },
  };
  const attempt = { match, generation: runner.matchGeneration };
  assert(await runner.waitForBattlefield(attempt, doc) && polls === 8,
    "wait for two distinct ready presentations after loading and a transient render error");
  match.frameErrors = { count: 1 };
  await rejects(runner.waitForBattlefield(attempt, doc), /battlefield frame failed/);
  match.frameErrors.count = 0;
  match.renderer.captureReadiness = () => ({ failedAssets: [{ id: "terrain" }] });
  await rejects(runner.waitForBattlefield(attempt, doc), /terrain could not be loaded/);
  match.renderer.terminalFailure = () => new Error("Worker stopped");
  await rejects(runner.waitForBattlefield(attempt, doc), /Worker stopped/);
  doc.hidden = true;
  assert(!await runner.waitForBattlefield(attempt, doc), "background loading cannot start warmup");
}

{
  const trace = { samples: [], stacks: [], frames: [], resources: [] };
  const payload = { profile: { trace, flamegraphSvg: "<svg/>" } };
  assert(profileFitsReport(payload), "a small JS profile fits the upload budget");
  trace.samples = Array(4001).fill({});
  assert(!profileFitsReport(payload), "sample table limit applies even below the body cap");
  trace.samples = [];
  payload.profile.flamegraphSvg = "é".repeat(385_000);
  assert(!profileFitsReport(payload), "SVG cap counts encoded bytes");
  payload.profile.flamegraphSvg = "<svg/>";
  trace.resources.push("a".repeat(2 * 1024 * 1024));
  assert(!profileFitsReport(payload), "oversized profiles cannot prevent frame timing uploads");
}
