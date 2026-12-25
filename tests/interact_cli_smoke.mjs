// Live CLI canary. Standalone runs own a private Rust server; browser CI reuses its loopback server.
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import { PNG } from "pngjs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { processAlive, runtimePaths, sleep } from "../scripts/interact/runtime.ts";
import { InteractTestArtifacts } from "./fixtures/interact_test_artifacts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "scripts/interact/cli.mjs");
const tailnetPreviewCli = path.join(root, "scripts/tailnet-preview.mjs");
const isolatedTmp = fs.mkdtempSync(path.join("/tmp", "rts-li-smoke-"));
const previewRoot = path.join(isolatedTmp, "durable-previews");
const previewPort = await reserveLoopbackPort();
const env = {
  ...process.env,
  TMPDIR: isolatedTmp,
  RTS_INTERACT_TEST_TAILNET_PREVIEW_HOST: "127.0.0.1",
  RTS_INTERACT_TEST_TAILNET_PREVIEW_ROOT: previewRoot,
  RTS_INTERACT_TEST_TAILNET_PREVIEW_PORT: String(previewPort),
};
const recordingDurationMs = Number(env.RTS_INTERACT_LAB_RECORDING_CANARY_MS || 5_000);
assert.ok(
  Number.isInteger(recordingDurationMs) && recordingDurationMs >= 2_000 && recordingDurationMs <= 60_000,
  "recording canary duration must stay between 2 and 60 seconds",
);

const paths = runtimePaths(root, { tmpDir: isolatedTmp });
const testArtifacts = new InteractTestArtifacts(root);
let sessionId = null;
let daemonPid = null;

try {
  assert.equal(call("shutdown").alreadyStopped, true, "isolated smoke starts from a stopped daemon");
  const opened = call("open", {
    map: "1v1-no-terrain", seed: 1234,
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
  });
  sessionId = testArtifacts.ownSession(opened.sessionId);
  daemonPid = JSON.parse(fs.readFileSync(paths.state, "utf8")).pid;
  assert.equal(opened.workspace.root, fs.realpathSync(root), "CLI daemon serves the selected worktree");

  const status = call("status", { sessionId });
  assert.equal(status.status.ready, true, `authoritative Lab is ready: ${status.status.reason}`);
  const catalog = call("catalog", { sessionId, categories: ["units", "players", "commands"] });
  assert.ok(catalog.categories.units.includes("rifleman"), "catalog exposes the normal Lab unit catalog");
  assert.ok(catalog.categories.players.length >= 2, "catalog exposes two authoritative players");
  assert.ok(catalog.categories.commands.includes("move"), "catalog exposes the normal move command");
  const paused = call("time", { sessionId, control: { action: "pause" } });
  assert.equal(paused.result.roomTime.paused, true, "time pauses authoritative simulation");

  call("spawn", { sessionId, spawns: [
    { owner: 1, kind: "rifleman", x: 960, y: 960, alias: "shooter" },
    { owner: 2, kind: "rifleman", x: 1248, y: 960, alias: "target" },
  ] });
  const beforeUpdate = entity("shooter");
  call("update", {
    sessionId,
    updates: [{ operation: "move", entity: "shooter", x: 1024, y: 960 }],
  });
  const afterUpdate = entity("shooter");
  assert.notDeepEqual(
    { x: afterUpdate.x, y: afterUpdate.y },
    { x: beforeUpdate.x, y: beforeUpdate.y },
    "update changes the authoritative shooter position",
  );
  assert.deepEqual({ x: afterUpdate.x, y: afterUpdate.y }, { x: 1024, y: 960 }, "inspect observes the requested update");

  const ordered = call("order", {
    sessionId,
    playerId: 1,
    command: { c: "move", units: ["shooter"], x: 1024, y: 1152 },
  });
  const orderOutcome = ordered.result?.result?.outcome;
  assert.equal(orderOutcome?.accepted, true, "authoritative server accepts the move order");
  const stepped = call("time", { sessionId, control: { action: "step", ticks: 2 } });
  assert.ok(stepped.result.snapshotTick > orderOutcome.queuedAtTick, "time steps beyond command admission");
  const afterOrder = entity("shooter");
  assert.ok(afterOrder.y > afterUpdate.y, "authoritative ticks make observable progress on the move order");

  const focused = call("camera", {
    sessionId,
    camera: { action: "focus", refs: ["shooter", "target"], padding: 64 },
  });
  assert.ok(Number.isFinite(focused.camera.focus?.x), "camera focus returns a bounded semantic camera");
  const screenshot = call("screenshot", {
    sessionId,
    name: "cli-smoke",
    presentation: "clean",
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
    subjects: ["shooter", "target"],
  });
  assert.deepEqual(
    { mimeType: screenshot.image.mimeType, width: screenshot.image.width, height: screenshot.image.height },
    { mimeType: "image/png", width: 1000, height: 700 },
    "screenshot reports the requested PNG dimensions",
  );
  assert.deepEqual(screenshot.readiness.missingTextureSubjectIds, [], "selected subjects use real textures");
  assert.equal(screenshot.readiness.subjects.count, 2, "readiness covers both authored subjects");
  const captureManifestPath = labArtifactPath(sessionId, "captures", ".json");
  const manifest = JSON.parse(fs.readFileSync(captureManifestPath, "utf8"));
  assert.deepEqual(manifest.errors.page, [], "capture manifest reports no page errors");
  assert.deepEqual(manifest.errors.frame, [], "capture manifest reports no frame errors");
  assert.deepEqual(manifest.errors.render, [], "capture manifest reports no render errors");

  assert.equal(screenshot.preview.available, true, "CLI returns a Tailnet screenshot preview");
  const screenshotPreview = await fetch(screenshot.preview.url);
  assert.equal(screenshotPreview.status, 200, "Tailnet screenshot preview is fetchable");
  assert.equal(screenshotPreview.headers.get("content-type"), "image/png", "preview preserves PNG media type");
  const screenshotBytes = Buffer.from(await screenshotPreview.arrayBuffer());
  assert.ok(screenshotBytes.length > 4096, "preview serves a nontrivial PNG artifact");
  assert.deepEqual(screenshotBytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), "preview has a PNG signature");
  assert.deepEqual(
    { width: screenshotBytes.readUInt32BE(16), height: screenshotBytes.readUInt32BE(20) },
    { width: 1000, height: 700 },
    "preview PNG bytes retain the requested dimensions",
  );

  const setupExport = testArtifacts.ownPortableArtifact(call("export", {
    sessionId,
    kind: "setup",
    name: "Two entity canary",
    reproduction: true,
  }));
  assert.equal(setupExport.aliasCount, 2, "setup export includes both aliases");
  call("remove", { sessionId, refs: ["target"] });
  assert.equal(call("inspect", { sessionId, refs: ["shooter"], limit: 1 }).entities.length, 1, "remove keeps the shooter observable");
  assert.equal(callFailure("inspect", { sessionId, refs: ["target"] }).code, "unknownAlias", "removed aliases are rejected");
  const setupImport = call("import", { sessionId, kind: "setup", artifactId: setupExport.artifactId });
  assert.equal(setupImport.validation.ok, true, "setup import performs authoritative validation");
  assert.equal(setupImport.aliases.restored.count, 2, "setup import restores both aliases");
  const restored = call("inspect", { sessionId, refs: ["shooter", "target"], limit: 2 }).entities;
  assert.deepEqual(restored.map((entry) => entry.alias).sort(), ["shooter", "target"], "setup import restores the scene aliases");

  const recordingStarted = call("record-start", {
    sessionId,
    name: "cli-smoke-motion",
    maxDurationMs: recordingDurationMs,
    viewport: { width: 640, height: 480 },
  });
  assert.equal(recordingStarted.recorder.active, true, "live CLI starts one persistent-page recorder");
  call("order", { sessionId, playerId: 1, command: { c: "move", units: ["shooter"], x: 1152, y: 1152 } });
  const recordingWait = invokeAsync("record-wait", { sessionId });
  await sleep(250);
  call("camera", { sessionId, camera: { action: "focus", refs: ["shooter", "target"], padding: 48 } });
  const recordingWaitResult = await recordingWait;
  assert.equal(recordingWaitResult.status, 0, `record-wait succeeds while camera remains interactive: ${recordingWaitResult.stderr}`);
  const recording = JSON.parse(recordingWaitResult.stdout).result;
  assert.equal(recording.probe.codec, "h264", "live recording probes as H.264");
  assert.deepEqual({ width: recording.probe.width, height: recording.probe.height }, { width: 1440, height: 1080 }, "recording renders its small viewport at the higher default pixel density");
  assert.equal(recording.preview.available, true, "live recording returns a Tailnet MP4 preview");
  assert.equal(recording.preview.poster.available, true, "live recording returns a contact-sheet preview");
  const recordingPreview = await fetch(recording.preview.url, { headers: { Range: "bytes=0-1023" } });
  assert.equal(recordingPreview.status, 206, "Tailnet MP4 preview supports byte ranges");
  assert.equal(recordingPreview.headers.get("content-type"), "video/mp4", "recording preview preserves MP4 media type");
  const recordingDirectory = labArtifactPath(sessionId, "recordings", "", "cli-smoke-motion-");
  const videoPath = path.join(recordingDirectory, "cli-smoke-motion.mp4");
  assert.ok(fs.statSync(videoPath).size > 0, "live recording retains nonempty H.264 media internally");
  const recordingManifest = JSON.parse(fs.readFileSync(path.join(recordingDirectory, "cli-smoke-motion.json"), "utf8"));
  assert.ok(recordingManifest.operations.some((entry) => entry.command === "order"), "recording manifest includes the accepted order");
  assert.ok(recordingManifest.operations.some((entry) => entry.command === "camera"), "recording wait leaves camera interaction available");
  assert.deepEqual(recordingManifest.errors.page, [], "recording manifest reports no page errors");

  call("time", { sessionId, control: { action: "pause" } });
  const fixed = call("capture-fixed", { sessionId, name: "cli-media-source", frameCount: 8,
    visualStartMs: 1_000_000, viewport: {width:640,height:480,deviceScaleFactor:1} });
  const fixedDir = labArtifactPath(sessionId, "fixed", "", "cli-media-source-");
  const frames = path.join(fixedDir, "frames");
  const samples = fs.readdirSync(frames).filter(name => name.endsWith(".png"));
  assert.ok(samples.length > 1);
  for (const name of samples) {
    const { width, height, data } = PNG.sync.read(fs.readFileSync(path.join(frames, name)));
    assert.deepEqual([width, height], [640, 480]);
    assert.ok(data.some((value, i) => i % 4 !== 3 && value > 10), `${name} contains visible battlefield pixels`);
  }
  assert.match(fixed.artifactId, /^media_[a-f0-9]{32}$/);
  assert.equal(fixed.losslessSource, true, "real fixed captures retain original lossless source frames");
  assert.equal(fixed.losslessPath, undefined, "capture responses do not leak internal lossless paths");

  const closedSessionId = sessionId;
  call("close", { sessionId });
  sessionId = null;
  assert.equal(callFailure("inspect", { sessionId: closedSessionId }).code, "unknownSession", "closed session ids are rejected as stale");
  const finished = callMedia("export", {artifactId:fixed.artifactId,format:"webm"});
  assert.equal(finished.probe.codec,"vp9", "closed-session fixed capture exports through the real media CLI");
  assert.equal(finished.probe.frames,8);
  assert.equal(callMedia("inspect",{artifactId:finished.artifactId}).format,"webm");
  const reopened = call("open", {
    map: "1v1-no-terrain", seed: 1234,
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
  });
  sessionId = testArtifacts.ownSession(reopened.sessionId);
  assert.notEqual(sessionId, closedSessionId, "reopening after close creates a fresh session");
  call("time", { sessionId, control: { action: "pause" } });
  call("spawn", {
    sessionId,
    spawns: [{ owner: 1, kind: "rifleman", x: 960, y: 960, alias: "resetSubject" }],
  });
  const reset = call("reset", { sessionId });
  assert.deepEqual(reset.clearedAliases, ["resetSubject"], "reset invalidates the authored alias after rewinding the scene");
  assert.equal(
    callFailure("inspect", { sessionId, refs: ["resetSubject"] }).code,
    "unknownAlias",
    "reset removes the rewound entity from authoritative inspection",
  );
  call("close", { sessionId });
  sessionId = null;

  const gameOpened = callGame("open", {
    opponent: "ai_2_3",
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
  });
  sessionId = testArtifacts.ownGameSession(gameOpened.sessionId);
  assert.equal(gameOpened.status.mode, "game", "game namespace opens a normal isolated match");
  const gameInspection = callGame("inspect", { sessionId, ownership: "owned", limit: 100 });
  assert.equal(gameInspection.ui.hudVisible, true, "game inspection sees the normal HUD");
  const movable = gameInspection.entities.find((entity) => entity.controllable);
  assert.ok(movable, "game inspection exposes at least one locally controllable starting unit");
  const map = gameInspection.room.map;
  const maxX = Number(map.width) * Number(map.tileSize) - 1;
  const maxY = Number(map.height) * Number(map.tileSize) - 1;
  const destination = {
    x: Math.max(0, Math.min(maxX, Number(movable.x) + 96)),
    y: Math.max(0, Math.min(maxY, Number(movable.y) + 96)),
  };
  callGame("camera", { sessionId, camera: { action: "focus", entities: [movable.id] } });
  const gameScreenshot = callGame("screenshot", {
    sessionId,
    name: "game-ui",
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
    subjects: [movable.id],
  });
  assert.equal(gameScreenshot.presentation, "normal", "game screenshots retain HUD chrome by default");
  assert.equal(gameScreenshot.preview.available, true, "game screenshot returns a Tailnet preview");
  const gameRecordingStarted = callGame("record-start", {
    sessionId,
    name: "game-move",
    maxDurationMs: recordingDurationMs,
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
  });
  assert.equal(gameRecordingStarted.recorder.presentation, "normal", "game recording retains the HUD by default");
  const gameMove = callGame("move", { sessionId, units: [movable.id], ...destination });
  assert.equal(gameMove.result.accepted, true, "game move goes through the normal player command surface");
  const gameRecording = callGame("record-wait", { sessionId });
  assert.equal(gameRecording.probe.codec, "h264", "game recording probes as H.264");
  assert.equal(gameRecording.preview.available, true, "game recording returns a Tailnet MP4 preview");
  const gaveUp = callGame("give-up", { sessionId });
  assert.equal(gaveUp.result.phase, "concluded", "game give-up reaches the authoritative score screen");
  const concluded = callGame("inspect", { sessionId, ownership: "owned", limit: 1 });
  assert.equal(concluded.ui.scoreScreenVisible, true, "game inspection observes the concluded score UI");
  callGame("close", { sessionId });
  sessionId = null;
  assert.equal(call("shutdown").shuttingDown, true, "live smoke explicitly requests daemon teardown");
  await waitFor(() => !fs.existsSync(paths.directory), 5_000, "explicit shutdown removes the isolated runtime");
  await waitFor(() => !processAlive(daemonPid), 5_000, "explicit shutdown exits the child daemon");
} finally {
  if (sessionId) invoke("close", { sessionId });
  invoke("shutdown");
  if (daemonPid) await waitFor(() => !processAlive(daemonPid), 5_000, "smoke cleanup exits the daemon");
  stopPreviewService();
  testArtifacts.cleanup();
  testArtifacts.assertClean();
  fs.rmSync(isolatedTmp, { recursive: true, force: true });
}

function reserveLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

function stopPreviewService() {
  const result = spawnSync(process.execPath, [tailnetPreviewCli, "--stop", "--root", previewRoot, "--port", String(previewPort)], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `preview service stops cleanly: ${result.stderr}`);
}

console.log("✅ interact_cli_smoke.mjs: semantic scene, setup round trip, PNG preview, H.264 recording, and teardown passed");

function invoke(command, input = {}) {
  return spawnSync(process.execPath, [cli, "lab", command, JSON.stringify(input)], {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
}

function call(command, input = {}) {
  const result = invoke(command, input);
  assert.equal(result.status, 0, `${command} succeeds: ${result.stderr}`);
  const response = JSON.parse(result.stdout);
  assert.equal(response.ok, true, `${command} returns success`);
  return response.result;
}

function callFailure(command, input = {}) {
  const result = invoke(command, input);
  assert.notEqual(result.status, 0, `${command} rejects stale or invalid input`);
  assert.equal(result.stdout, "", `${command} failure keeps stdout empty`);
  return JSON.parse(result.stderr).error;
}

function callMedia(command, input = {}) {
  const result = spawnSync(process.execPath, [cli, "media", command, JSON.stringify(input)], {
    cwd: root, env, encoding: "utf8", maxBuffer: 2 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `media ${command} succeeds: ${result.stderr}`);
  return JSON.parse(result.stdout).result;
}

function callGame(command, input = {}) {
  const result = spawnSync(process.execPath, [cli, "game", command, JSON.stringify(input)], {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `game ${command} succeeds: ${result.stderr}`);
  const response = JSON.parse(result.stdout);
  assert.equal(response.ok, true, `game ${command} returns success`);
  return response.result;
}

function invokeAsync(command, input = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "lab", command, JSON.stringify(input)], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
}

function entity(ref) {
  const inspected = call("inspect", { sessionId, refs: [ref], limit: 1 });
  assert.equal(inspected.entities.length, 1, `${ref} remains observable`);
  return inspected.entities[0];
}

function labArtifactPath(activeSessionId, category, suffix, directoryPrefix = "") {
  const directory = path.join(root, "target", "interact", "lab", activeSessionId, category);
  const names = fs.readdirSync(directory).filter((name) => name.startsWith(directoryPrefix) && name.endsWith(suffix));
  assert.equal(names.length, 1, `one internal Lab ${category} artifact matches ${directoryPrefix || suffix}`);
  return path.join(directory, names[0]);
}

async function waitFor(predicate, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(25);
  }
  assert.fail(message);
}
