#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { launchIsolatedChrome } from "../../scripts/isolated-chrome.mjs";
import { ArtifactWriter } from "./artifacts.mjs";
import { forceFailure, scenario, selectOwn } from "./dsl.mjs";
import { executeStep } from "./run.mjs";
import { ClientLane } from "./lanes/client_lane.mjs";
import { RemoteLane } from "./lanes/remote_lane.mjs";
import { snapshotTimeoutMs } from "./snapshot_wait.mjs";
import { WasmLocalLane } from "./lanes/local_lane.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "rts-tri-state-test-"));

// Launch rejection has no browser handle. A failed close may still have a live
// process. In both cases cleanup must be local to the individual profile.
{
  let profile;
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  const session = await launchIsolatedChrome({
    async launch({ userDataDir }) {
      profile = userDataDir;
      return {
        process: () => child,
        async close() { throw new Error("close failed"); },
      };
    },
  }, {});
  let completedProfile;
  const completed = await launchIsolatedChrome({
    async launch({ userDataDir }) {
      completedProfile = userDataDir;
      return {
        process: () => ({ exitCode: 0 }),
        async close() { assert.ok(fs.existsSync(userDataDir)); },
      };
    },
  }, {});
  await completed.close();
  assert.ok(!fs.existsSync(completedProfile));
  let rejectedProfile;
  await assert.rejects(launchIsolatedChrome({
    async launch({ userDataDir }) {
      rejectedProfile = userDataDir;
      fs.writeFileSync(path.join(userDataDir, "Preferences"), "{}");
      throw new Error("launch failed");
    },
  }, {}), /launch failed/);
  assert.ok(rejectedProfile && !fs.existsSync(rejectedProfile));
  await assert.rejects(session.close(), /close failed/);
  assert.ok(fs.existsSync(profile));
  child.emit("exit");
  assert.ok(!fs.existsSync(profile));
}

// Check the actual deadlines each lane forwards without sleeping or opening a browser.
// Long waits must cover normal 30 Hz simulation time; explicit deadlines stay exact.
for (const { minTickDelta, timeoutMs, expected } of [
  { minTickDelta: 0, expected: 10000 },
  { minTickDelta: 1, expected: 10000 },
  { minTickDelta: 360, expected: 25000 },
  { minTickDelta: 720, expected: 49000 },
  { minTickDelta: 360, timeoutMs: 1500, expected: 1500 },
]) {
  const options = { minTickDelta, ...(timeoutMs == null ? {} : { timeoutMs }) };
  const remote = new RemoteLane({ scenario: {}, room: "wait-budget", artifacts: {} });
  remote.lastSnapshot = { tick: 100 };
  remote.waitFor = async (test, budget) => {
    assert.equal(budget, expected);
    assert.equal(test({ t: "snapshot", tick: 100 + minTickDelta - 1 }), false);
    assert.equal(test({ t: "snapshot", tick: 100 + minTickDelta }), true);
  };
  await remote.waitForSnapshot(options);

  const client = new ClientLane({ scenario: { network: {} }, room: "wait-budget", artifacts: {} });
  client.page = {
    evaluate: async () => 100,
    waitForFunction: async (_test, { timeout }) => assert.equal(timeout, expected),
  };
  client.summary = async () => ({});
  await client.waitForSnapshot(options);
}
assert.equal(snapshotTimeoutMs(), 10000);

{
  const s = scenario("unit_contract", {
    setup: { kind: "liveRoom", prediction: "disabled" },
    steps: [selectOwn("worker", 0)],
  });
  assert.equal(s.name, "unit_contract");
  assert.equal(s.setup.kind, "liveRoom");
  assert.equal("quickstart" in s.setup, false);
  assert.throws(() => scenario("Bad Name", { steps: [selectOwn("worker")] }), /invalid scenario name/);
}

{
  const writer = new ArtifactWriter("artifact_contract", { root, runId: "run" });
  writer.writeScenario({ name: "artifact_contract", setup: {}, network: {}, steps: [] });
  writer.timeline({ event: "begin", index: 0 });
  writer.remote({ event: "snapshot", summary: { tick: 1 } });
  writer.client({ event: "capture", summary: { tick: 1 } });
  writer.local({ localLane: "unavailable" });
  writer.diff({ ok: true });
  writer.writeSummary({ status: "passed", command: "node tests/tri_state/run.mjs --scenario artifact_contract" });
  for (const name of ["scenario.json", "timeline.jsonl", "remote.jsonl", "client.jsonl", "local.jsonl", "diffs.jsonl", "summary.md"]) {
    assert.equal(fs.existsSync(path.join(writer.dir, name)), true, `${name} exists`);
  }
  assert.match(fs.readFileSync(path.join(writer.dir, "summary.md"), "utf8"), /Status: passed/);
}

{
  const writer = new ArtifactWriter("local_lane_contract", { root, runId: "run" });
  const lane = new WasmLocalLane({
    artifacts: writer,
    gluePath: path.join(root, "missing-glue.js"),
    wasmPath: path.join(root, "missing.wasm"),
  });
  const frame = await lane.start({
    startInfo: {
      playerId: 1,
      spectator: false,
      tick: 0,
      map: { width: 1, height: 1, tileSize: 32, terrain: [0], resources: [] },
      players: [{ id: 1, name: "A", color: "#f00", startTileX: 0, startTileY: 0 }],
    },
  });
  assert.equal(frame.localLane, "wasm");
  assert.equal(frame.disabledReason, "wasmAssetsMissing");
  await lane.capture("sample");
  assert.match(fs.readFileSync(path.join(writer.dir, "local.jsonl"), "utf8"), /"localLane":"wasm"/);
  assert.match(fs.readFileSync(path.join(writer.dir, "local.jsonl"), "utf8"), /"disabledReason":"wasmAssetsMissing"/);
}

{
  const writer = new ArtifactWriter("forced_failure_contract", { root, runId: "run" });
  const step = forceFailure("intentional test failure");
  writer.timeline({ event: "step.begin", step });
  writer.writeSummary({
    status: "failed",
    failure: { message: step.message, step: step.op },
    command: "node tests/tri_state/run.mjs --scenario forced_failure_artifact --allow-failure",
  });
  const summary = fs.readFileSync(path.join(writer.dir, "summary.md"), "utf8");
  assert.match(summary, /Status: failed/);
  assert.match(summary, /intentional test failure/);
}

// Pause metadata and the final running snapshot travel through separate server slots.
// Neither delivery order may expose a stale snapshot as the next step's baseline.
for (const snapshotFirst of [true, false]) {
  const originalWindow = globalThis.window;
  const state = { _cur: { tick: 40 } };
  let time = { speed: 1, paused: false, currentTick: 40 };
  const controls = { get roomTimeState() { return time; } };
  const lane = new ClientLane({
    scenario: { network: {} }, room: "pause-barrier", artifacts: { client() {} },
  });
  globalThis.window = { __rts: { match: {
    state, roomTimeControls: controls,
    net: { setRoomTimeSpeed(speed) { assert.equal(speed, 0); } },
  } } };
  lane.page = {
    evaluate: async (fn, arg) => fn(arg),
    waitForFunction: async (fn, options, arg) => {
      if (arg && typeof arg === "object") {
        assert.equal(fn(arg), true, "step snapshot satisfies the settled baseline");
        return;
      }
      assert.equal(fn(arg), false, "wait for the requested speed acknowledgement");
      if (snapshotFirst) state._cur.tick = 41;
      time = { speed: 0, paused: true, currentTick: 41 };
      assert.equal(fn(arg), snapshotFirst,
        "pause acknowledgement alone cannot settle a stale snapshot");
      state._cur.tick = 41;
      assert.equal(fn(arg), true, "both clocks must reach the acknowledged pause tick");
    },
  };
  lane.summary = async () => ({ tick: state._cur.tick });
  lane.stepRoomTime = async () => { state._cur.tick++; };
  const context = { lanes: { client: lane }, tickMarks: [], artifacts: { diff() {} } };
  try {
    await lane.setRoomTimeSpeed(0);
    await executeStep(context, { op: "stepRoomTime" });
    await executeStep(context, { op: "assertTickAdvanced", delta: 1 });
    assert.deepEqual(context.tickMarks, [{ before: 41, after: 42 }]);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

// Starting a dev scenario must acknowledge resume before a subsequent pause can
// accidentally observe the initial paused state.
{
  const originalWindow = globalThis.window;
  let time = { speed: 0, paused: true, currentTick: 40 };
  const lane = new ClientLane({
    scenario: { network: {} }, room: "resume-barrier", artifacts: { client() {} },
  });
  globalThis.window = { __rts: { match: {
    roomTimeControls: { get roomTimeState() { return time; } },
    net: { setRoomTimeSpeed(speed) { assert.equal(speed, 1); } },
  } } };
  lane.page = {
    evaluate: async (fn, arg) => fn(arg),
    waitForFunction: async (fn, options, arg) => {
      assert.equal(fn(arg), false, "old paused state does not acknowledge resume");
      time = { speed: 1, paused: false, currentTick: 40 };
      assert.equal(fn(arg), true);
    },
  };
  try { await lane.setRoomTimeSpeed(1); }
  finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

// A paused room emits exactly one new snapshot for a step. Exercise both sides
// of the browser/CDP scheduling race without allowing a second snapshot.
for (const { arrivedBeforeWait, roomTimeTick } of [true, false].flatMap((arrivedBeforeWait) =>
  [39, 40, 41].map((roomTimeTick) => ({ arrivedBeforeWait, roomTimeTick })))) {
  const lane = new ClientLane({ scenario: { network: {} }, room: "step-race", artifacts: {} });
  const originalWindow = globalThis.window;
  const state = { _cur: { tick: 40 } };
  globalThis.window = { __rts: { match: { state, roomTimeControls: { roomTimeState: { currentTick: roomTimeTick } } } } };
  let baselineReads = 0;
  lane.page = {
    evaluate: async (fn) => { baselineReads++; return fn(); },
    waitForFunction: async (fn, options, args) => {
      if (!arrivedBeforeWait) {
        assert.equal(fn(args), false, "wait must not resolve before the step snapshot");
        state._cur.tick += 1;
      }
      assert.equal(fn(args), true, "the single step snapshot must satisfy the original baseline");
    },
  };
  // Keep room-time metadata fixed, including across consecutive steps.
  lane.stepRoomTime = async () => { if (arrivedBeforeWait) state._cur.tick += 1; };
  lane.summary = async () => ({ tick: state._cur.tick });
  const context = { lanes: { client: lane }, tickMarks: [], artifacts: { diff() {} } };
  try {
    await executeStep(context, { op: "stepRoomTime" });
    await executeStep(context, { op: "assertTickAdvanced", delta: 1 });
    await executeStep(context, { op: "stepRoomTime" });
    await executeStep(context, { op: "assertTickAdvanced", delta: 1 });
    assert.deepEqual(context.tickMarks, [{ before: 40, after: 41 }, { before: 41, after: 42 }]);
    assert.equal(baselineReads, 2, "read each baseline once, before sending its step");
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

console.log("tri-state harness self-test passed");
