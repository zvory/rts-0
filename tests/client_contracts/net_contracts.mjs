// tests/client_contracts/net_contracts.mjs
// Domain contract assertions imported by ../client_contracts.mjs.

import { CLIENT_NET_REPORT_FIELDS } from "../client_net_report_fields.mjs";
import {
  assert,
  assertHasGetter,
  assertHasMethod,
  assertThrows,
} from "./assertions.mjs";
import {
  INITIAL_CONNECT_ATTEMPTS,
  INITIAL_CONNECT_RETRY_MS,
  INITIAL_CONNECT_TIMEOUT_MS,
  Net,
  SNAPSHOT_SINGLE_SEGMENT_BUDGET_BYTES,
} from "../../client/src/net.js";
import { DEFAULT_AI_PROFILE_ID } from "../../client/src/lobby.js";
import { AI_PROFILES } from "../../client/src/lobby_view.js";
import {
  COMPACT_SNAPSHOT_VERSION,
  SNAPSHOT_CODEC,
  SNAPSHOT_CODEC_VERSION,
  SNAPSHOT_FRAME_KIND,
  SnapshotDelivery,
  PREDICTION_PROTOCOL_VERSION,
  cmd,
  msg,
} from "../../client/src/protocol.js";

import { messagePackSnapshotFrame } from "./snapshot_frame_helpers.mjs";

// Net
// ---------------------------------------------------------------------------
{
  assert(INITIAL_CONNECT_ATTEMPTS > 1, "initial Net connection retries are bounded and enabled");
  assert(INITIAL_CONNECT_RETRY_MS > 0, "initial Net retry delay is nonzero");
  assert(INITIAL_CONNECT_TIMEOUT_MS > 0, "each initial Net attempt has a finite timeout");
  const NativeWebSocket = globalThis.WebSocket;
  const sockets = [];
  class StartupWebSocket {
    static OPEN = 1;
    static CLOSED = 3;

    constructor() {
      this.listeners = new Map();
      this.readyState = 0;
      sockets.push(this);
      queueMicrotask(() => {
        if (sockets.length === 1) this.emit("error", {});
        else {
          this.readyState = StartupWebSocket.OPEN;
          this.emit("open", {});
        }
      });
    }

    addEventListener(type, handler) {
      this.listeners.set(type, handler);
    }

    emit(type, event) {
      this.listeners.get(type)?.(event);
    }

    close() {
      this.readyState = StartupWebSocket.CLOSED;
      queueMicrotask(() => this.emit("close", {}));
    }
  }

  globalThis.WebSocket = StartupWebSocket;
  try {
    const retryNet = new Net("ws://example.test/ws");
    let waits = 0;
    await retryNet.connect({ attempts: 2, retryMs: 1, wait: async () => { waits += 1; } });
    assert(sockets.length === 2, "Net retries one failed initial WebSocket connection");
    assert(waits === 1, "Net waits once between sequential connection attempts");
    assert(sockets[0].readyState === StartupWebSocket.CLOSED, "failed socket closes before retry starts");
    assert(retryNet.ws === sockets[1], "Net retains only the successful retry socket");
  } finally {
    globalThis.WebSocket = NativeWebSocket;
  }
}

{
  const nativeConsoleError = console.error;
  const consoleReports = [];
  const diagnosticReports = [];
  console.error = (...args) => { consoleReports.push(args); };
  try {
    const diagnostics = {
      mark(label, detail) {
        diagnosticReports.push([label, detail]);
      },
    };
    const net = new Net("ws://example.test/ws", diagnostics);
    const payloadSentinel = "SECRET_NET_PAYLOAD_SENTINEL";
    const payloadError = new Error(payloadSentinel);
    payloadError.name = payloadSentinel;
    payloadError.stack = payloadSentinel;
    let healthyDeliveries = 0;
    const broken = () => { throw payloadError; };
    net.on("snapshot", broken);
    net.on("snapshot", () => { healthyDeliveries += 1; });
    net._emit("snapshot", { secret: payloadSentinel });
    net._emit("snapshot", { secret: payloadSentinel });

    assert(consoleReports.length === 1, "identical Net subscriber failures log once");
    assert(diagnosticReports.length === 1, "identical Net subscriber failures mark diagnostics once");
    assert(healthyDeliveries === 2, "later Net subscribers run after repeated handler failures");
    assert(
      JSON.stringify([consoleReports, diagnosticReports]).includes(payloadSentinel) === false,
      "Net subscriber reports exclude thrown error and payload details",
    );
    assert(consoleReports[0][0] === "[rts-net] subscriber failure", "Net uses the fixed console failure prefix");
    assert(consoleReports[0][1].eventType === "snapshot", "Net reports normalized event type");
    assert(consoleReports[0][1].thrownValueClass === "Error", "Net reports the fixed Error class");
    assert(Number.isInteger(consoleReports[0][1].handlerId), "Net reports a local numeric handler id");
    assert(diagnosticReports[0][0] === "net.subscriberFailure", "Net mirrors failures through diagnostics mark");

    const throwingGetter = new Error(payloadSentinel);
    Object.defineProperty(throwingGetter, "name", {
      get() { throw new Error("caught value name was inspected"); },
    });
    const longEventType = "event-name-that-is-deliberately-longer-than-sixty-four-characters-to-normalize-safely";
    net.on(longEventType, () => { throw throwingGetter; });
    net._emit(longEventType);
    assert(consoleReports[1][1].eventType.length === 64, "Net caps reported event types at 64 characters");
    assert(consoleReports[1][1].thrownValueClass === "Error", "Net classifies Error without reading its name");

    net.on(7, () => { throw null; });
    net._emit(7);
    assert(consoleReports[2][1].eventType === "unknown", "Net normalizes non-string event types");

    const reportsBeforeDisconnect = consoleReports.length;
    net._connected = true;
    net.ws = { close() {} };
    net.disconnect();
    net._connected = true;
    net.ws = {};
    net._emit("snapshot", { secret: payloadSentinel });
    assert(
      consoleReports.length === reportsBeforeDisconnect,
      "Net disconnect and reconnect lifecycle does not reset subscriber failure deduplication",
    );

    const secondNet = new Net("ws://example.test/ws");
    secondNet.on("snapshot", broken);
    secondNet._emit("snapshot");
    assert(consoleReports.length === reportsBeforeDisconnect + 1, "a second Net has a fresh failure registry");
  } finally {
    console.error = nativeConsoleError;
  }
}

{
  const nativeConsoleError = console.error;
  const consoleReports = [];
  const diagnosticReports = [];
  console.error = (...args) => { consoleReports.push(args); };
  try {
    const net = new Net("ws://example.test/ws", {
      mark(...args) { diagnosticReports.push(args); },
    });
    for (let i = 0; i < 33; i += 1) {
      const handler = () => { throw new Error("ignored"); };
      net.on(`event-${i}`, handler);
      net._emit(`event-${i}`);
      net.off(`event-${i}`, handler);
    }
    assert(net._reportedSubscriberFailureSignatures.size === 32, "Net caps recorded failure signatures at 32");
    assert(consoleReports.length === 33, "the 33rd distinct Net failure emits one saturation report");
    assert(
      consoleReports.slice(0, 32).every((report) => report[0] === "[rts-net] subscriber failure"),
      "Net reports each of the first 32 distinct signatures independently",
    );
    assert(
      consoleReports[32].length === 1 &&
        consoleReports[32][0] === "[rts-net] subscriber failure reporting saturated",
      "Net saturation reporting contains no failure metadata",
    );
    assert(
      diagnosticReports.length === 33 &&
        diagnosticReports[32].length === 1 &&
        diagnosticReports[32][0] === "net.subscriberFailure.reportingSaturated",
      "Net diagnostics mirror uses one fixed saturation marker",
    );
    for (let i = 33; i < 1000; i += 1) {
      const handler = () => { throw new Error("ignored"); };
      net.on(`event-${i}`, handler);
      net._emit(`event-${i}`);
      net.off(`event-${i}`, handler);
    }
    assert(consoleReports.length === 33, "Net suppresses new signatures after saturation");
    assert(net._subscriberHandlerIds instanceof WeakMap, "Net keeps handler diagnostic identity only in a WeakMap");
    assert(
      [...net._handlers.values()].every((handlers) => handlers.size === 0),
      "Net subscribe/off churn introduces no strong handler identity registry",
    );
    const enumerableDiagnosticCollections = Object.entries(net).filter(([key, value]) =>
      key.includes("SubscriberFailure") && (value instanceof Map || value instanceof Set));
    assert(
      enumerableDiagnosticCollections.length === 1 &&
        enumerableDiagnosticCollections[0][1].size === 32,
      "Net exposes only the capped signature Set as an enumerable diagnostic registry",
    );
  } finally {
    console.error = nativeConsoleError;
  }
}

{
  const nativeConsoleError = console.error;
  let laterDeliveries = 0;
  let diagnosticAttempts = 0;
  console.error = () => { throw new Error("console reporter failed"); };
  try {
    const net = new Net("ws://example.test/ws", {
      mark() {
        diagnosticAttempts += 1;
        throw new Error("diagnostics reporter failed");
      },
    });
    net.on("snapshot", () => { throw new Error("subscriber failed"); });
    net.on("snapshot", () => { laterDeliveries += 1; });
    net._emit("snapshot");
    assert(laterDeliveries === 1, "Net continues delivery when handler and both reporters throw");
    assert(diagnosticAttempts === 1, "Net diagnostics reporting remains independent when console throws");
    assert(net._reportedSubscriberFailureSignatures.size === 1, "failed reporters still record the signature once");
  } finally {
    console.error = nativeConsoleError;
  }
}

{
  const net = new Net("ws://example.test/ws");
  assert(net instanceof Net, "Net constructor should return an instance");
  assertHasMethod(net, "connect", "Net");
  assertHasMethod(net, "disconnect", "Net");
  assertHasMethod(net, "on", "Net");
  assertHasMethod(net, "off", "Net");
  assertHasMethod(net, "join", "Net");
  assertHasMethod(net, "setName", "Net");
  assertHasMethod(net, "ready", "Net");
  assertHasMethod(net, "start", "Net");
  assertHasMethod(net, "giveUp", "Net");
  assertHasMethod(net, "pauseGame", "Net");
  assertHasMethod(net, "unpauseGame", "Net");
  assertHasMethod(net, "returnToLobby", "Net");
  assertHasMethod(net, "command", "Net");
  assertHasMethod(net, "ping", "Net");
  assertHasMethod(net, "netReport", "Net");
  assertHasMethod(net, "activity", "Net");
  assertHasGetter(net, "playerId", "Net");
  assert(net.playerId === null, "Net.playerId should be null before welcome");
  assertHasMethod(net, "addAi", "Net");
  assertHasMethod(net, "removeAi", "Net");
  assertHasMethod(net, "setTeamPreset", "Net");
  assertHasMethod(net, "setTeam", "Net");
  assertHasMethod(net, "setFaction", "Net");
  assertHasMethod(net, "setRoomTimeSpeed", "Net");
  assertHasMethod(net, "stepRoomTime", "Net");
  assertHasMethod(net, "seekRoomTime", "Net");
  assertHasMethod(net, "seekRoomTimeTo", "Net");
  assertHasMethod(net, "setVisionSelection", "Net");
  assertHasMethod(net, "lab", "Net");
  assertHasMethod(net, "requestBranchFromTick", "Net");
  assertHasMethod(net, "claimBranchSeat", "Net");
  assertHasMethod(net, "releaseBranchSeat", "Net");
  assertHasMethod(net, "startBranch", "Net");
  const sent = [];
  net.ws = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send(json) {
      sent.push(JSON.parse(json));
    },
  };
  assertThrows(() => net.command(cmd.stop([1])), "Net.command requires controller-provided clientSeq");
  net.command(cmd.stop([1]), 7);
  assert(sent[0].clientSeq === 7, "Net.command sends the provided clientSeq");
  net.pauseGame();
  net.unpauseGame();
  assert(sent[1].t === "pauseGame" && sent[2].t === "unpauseGame", "Net live pause helpers send exact tags");
  net.lab(12, { op: "setVision", vision: msg.labVisionAll() });
  assert(sent[3].t === "lab" && sent[3].requestId === 12, "Net.lab sends lab request envelopes");
  assert(net.setRoomTimeSpeed(2) === true, "Net reports a successful room-time speed send");
  assert(net.stepRoomTime() === true, "Net reports a successful room-time step send");
  net.ws.readyState = WebSocket.CLOSED;
  assert(net.setRoomTimeSpeed(2) === false, "Net reports a blocked room-time speed send");
  assert(net.stepRoomTime() === false, "Net reports a blocked room-time step send");
  net.ws.readyState = WebSocket.OPEN;
  const workingSend = net.ws.send;
  net.ws.send = () => { throw new Error("socket closed during send"); };
  assert(net.setRoomTimeSpeed(2) === false, "Net reports a synchronous WebSocket send failure");
  net.ws.send = workingSend;
  assert(
    msg.labExportScenario(13, "saved").op.name === "saved",
    "lab setup export builder includes a name",
  );
  assert(
    msg.labImportScenario(14, { schemaVersion: 1 }).op.scenario.schemaVersion === 1,
    "lab setup import builder includes a compatibility payload",
  );
  assert(!("replayOk" in msg.join("A", "main")), "join builder omits replayOk by default");
  assert(
    msg.join("A", "main", false, true).replayOk === true,
    "join builder can confirm replay joins",
  );
  const priorPerformance = globalThis.performance;
  let nowSamples = [0, 2, 2, 5, 110, 113, 113, 117];
  globalThis.performance = { now: () => nowSamples.shift() ?? 17 };
  try {
    const reportNet = new Net("ws://example.invalid");
    reportNet.ws = { extensions: "permessage-deflate; client_max_window_bits" };
    reportNet._onMessage({
      data: messagePackSnapshotFrame({
        t: "snapshot",
        v: COMPACT_SNAPSHOT_VERSION,
        s: [1, 0, 0, 0, 0],
        sd: [1, 33, 0, 0, 0],
        e: [],
        n: [0, 0, 0, 0, 0, PREDICTION_PROTOCOL_VERSION, 0, null],
      }),
    });
    reportNet._onMessage({
      data: messagePackSnapshotFrame({
        t: "snapshot",
        v: COMPACT_SNAPSHOT_VERSION,
        s: [2, 0, 0, 0, 0],
        sd: [2, 66, 0, 0, 0],
        e: [],
        n: [0, 0, 0, 0, 0, PREDICTION_PROTOCOL_VERSION, 0, null],
      }),
    });
    const stats = reportNet.consumeSnapshotReportStats();
    assert(stats.deliverySamples === 1 && stats.deliveryExcessMaxMs === 77 &&
      stats.deliveryWriterGapMs === 33 && stats.deliveryArrivalGapMs === 110 &&
      stats.deliveryTick === 2 && stats.deliverySequence === 2 && stats.deliveryBytes > 0,
      "delivery report pairs browser and server intervals on the same frame");
    assert(stats.snapshotMessageCount === 2, "Net reports snapshot message count");
    assert(stats.snapshotBytesTotal > stats.snapshotBytesMax, "Net reports bounded snapshot byte totals");
    assert(
      stats.snapshotByteSource === "messagepack-application-payload",
      "Net labels MessagePack payload byte measurement source",
    );
    assert(stats.snapshotCodec === SNAPSHOT_CODEC.MESSAGEPACK_COMPACT, "Net reports snapshot codec");
    assert(stats.snapshotCodecVersion === SNAPSHOT_CODEC_VERSION, "Net reports snapshot codec version");
    assert(stats.snapshotFrameKind === SNAPSHOT_FRAME_KIND.BINARY, "Net reports binary snapshot frame kind");
    assert(
      stats.websocketExtensions.includes("permessage-deflate"),
      "Net reports browser WebSocket extension string",
    );
    assert(
      stats.websocketCompression === "permessage-deflate",
      "Net reports negotiated permessage-deflate state",
    );
    assert(stats.snapshotSegmentBudgetBytes === SNAPSHOT_SINGLE_SEGMENT_BUDGET_BYTES, "Net reports snapshot packet budget");
    assert(stats.snapshotBytesP95 >= stats.snapshotBytesAvg, "Net reports snapshot byte p95");
    assert(stats.snapshotOverSegmentBudgetCount === 0, "small snapshots stay within packet budget");
    assert(stats.snapshotParseMaxMs === 3, "Net reports snapshot frame parse max");
    assert(stats.snapshotDecodeMaxMs === 4, "Net reports compact decode max");
    const resetStats = reportNet.consumeSnapshotReportStats();
    assert(resetStats.snapshotMessageCount === 0, "Net snapshot report stats reset");
    assert(resetStats.websocketCompression === "permessage-deflate", "Net keeps compression state after stats reset");
    assert(resetStats.snapshotOverSegmentBudgetCount === 0, "Net snapshot packet-budget stats reset");
    assert(resetStats.snapshotCodec === SNAPSHOT_CODEC.MESSAGEPACK_COMPACT, "Net snapshot codec default resets");
    assert(resetStats.snapshotFrameKind === SNAPSHOT_FRAME_KIND.BINARY, "Net snapshot frame kind default resets");

    reportNet.noteSnapshotFrame({
      bytes: SNAPSHOT_SINGLE_SEGMENT_BUDGET_BYTES + 1,
      parseMs: 0,
      decodeMs: 0,
      snapshotCodec: SNAPSHOT_CODEC.MESSAGEPACK_COMPACT,
      snapshotCodecVersion: SNAPSHOT_CODEC_VERSION,
      frameKind: SNAPSHOT_FRAME_KIND.BINARY,
    });
    const overBudget = reportNet.consumeSnapshotReportStats();
    assert(overBudget.snapshotBytesP95 > SNAPSHOT_SINGLE_SEGMENT_BUDGET_BYTES, "Net reports over-budget byte p95");
    assert(overBudget.snapshotOverSegmentBudgetCount === 1, "Net counts over-budget snapshot frames");
    assert(overBudget.snapshotOverSegmentBudgetPctX100 === 10000, "Net reports over-budget snapshot percentage");
  } finally {
    globalThis.performance = priorPerformance;
  }
  for (const field of [
    "snapshotBytesTotal",
    "snapshotByteSource",
    "snapshotCodec",
    "snapshotCodecVersion",
    "snapshotFrameKind",
    "snapshotBytesP95",
    "snapshotSegmentBudgetBytes",
    "snapshotOverSegmentBudgetCount",
    "snapshotOverSegmentBudgetPctX100",
    "snapshotParseMaxMs",
    "snapshotDecodeP95Ms",
    "websocketExtensions",
    "websocketCompression",
    "snapshotApplyMaxMs",
    "predictionApplyP95Ms",
    "snapshotTickGapMax",
    "snapshotLateFrameCount",
    "predictedSnapshotLateFrameCount",
    "predictedSnapshotLateFramePctX100",
    "snapshotBurstMax",
    "frameWorkMaxMs",
    "frameWorkP95Ms",
    "frameRafDispatchMaxMs",
    "frameUnattributedP95Ms",
    "slowFrameCount",
    "worstFramePhase",
    "rendererMaxMs",
    "topRendererPhase",
    "clientFramePhases",
    "rendererFramePhases",
    "renderDiagnosticCounters",
    "entityCount",
    "devicePixelRatioX100",
    "commandBurstMax",
    "predictionDisableWasmCount",
    "predictionReplayMaxMs",
    "predictionReplayBudgetExceededCount",
  ]) {
    assert(CLIENT_NET_REPORT_FIELDS.includes(field), `client net-report field list includes ${field}`);
  }
  assert(msg.netReport({ schemaVersion: 1 }).t === "netReport", "net-report builder tag");
  assert(msg.netReport({ schemaVersion: 1 }).report.schemaVersion === 1, "net-report builder payload");
  assert(msg.activity().t === "activity", "human-activity builder tag");
  assert(msg.returnToLobby().t === "returnToLobby", "return-to-lobby builder tag");
  assert(msg.setRoomTimeSpeed(2).t === "setRoomTimeSpeed", "room-time speed builder tag");
  assert(msg.stepRoomTime().t === "stepRoomTime", "room-time step builder tag");
  assert(msg.seekRoomTime(90).ticksBack === 90, "room-time relative seek builder payload");
  assert(msg.seekRoomTimeTo(450).tick === 450, "room-time absolute seek builder payload");
  assert(msg.setTeamPreset("1v2").preset === "1v2", "team preset builder payload");
  assert(msg.setName("Renamed").name === "Renamed", "lobby name builder payload");
  assert(msg.setTeam(7, 2).teamId === 2, "team assignment builder payload");
  assert(msg.setFaction("ekat").factionId === "ekat", "faction selection builder payload");
  assert(DEFAULT_AI_PROFILE_ID === "jeffs_ai_v1_1", "lobby defaults to Jeff's AI");
  assert(
    AI_PROFILES.length === 6 &&
      AI_PROFILES[0].id === "ai_2_3" &&
      AI_PROFILES[0].label === "AI 2.3" &&
      AI_PROFILES[1].id === "jeffs_ai_v1_1" &&
      AI_PROFILES[1].label === "Jeff's AI" &&
      AI_PROFILES[2].id === "rush_ai" &&
      AI_PROFILES[2].label === "Rush AI" &&
      AI_PROFILES[3].id === "pressure_ai" &&
      AI_PROFILES[3].label === "Pressure AI" &&
      AI_PROFILES[4].id === "eco_ai" &&
      AI_PROFILES[4].label === "Eco AI" &&
      AI_PROFILES[5].id === "jeffs_cult" &&
      AI_PROFILES[5].label === "Jeffs Cult",
    "lobby exposes all six supported player-facing AI profiles",
  );
  assert(msg.addAi(2).teamId === 2, "addAi builder can include teamId");
  assert(
    msg.addAi(2, DEFAULT_AI_PROFILE_ID).aiProfileId === DEFAULT_AI_PROFILE_ID,
    "addAi builder can include default aiProfileId",
  );
  assert(
    msg.addAi(2, "ai_2_3").aiProfileId === "ai_2_3",
    "addAi builder can request AI 2.3 explicitly",
  );
  assert(msg.requestBranchFromTick().t === "requestBranchFromTick", "replay branch builder tag");
  assert(msg.claimBranchSeat(7).t === "claimBranchSeat", "branch seat claim builder tag");
  assert(msg.releaseBranchSeat(7).t === "releaseBranchSeat", "branch seat release builder tag");
  assert(msg.startBranch().t === "startBranch", "branch start builder tag");
  assert(msg.visionSelectionAll().t === "setVisionSelection", "replay all-vision builder tag");
  assert(msg.visionSelectionAll().selection.mode === "all", "replay all-vision builder payload");
  assert(
    msg.visionSelectionOmniscient().selection.mode === "omniscient",
    "replay omniscient-vision builder payload",
  );
  assert(
    msg.visionSelectionPlayer(7).selection.playerId === 7,
    "replay single-player vision builder payload",
  );
  assert(
    msg.visionSelectionPlayers([1, 2]).selection.playerIds.join(",") === "1,2",
    "replay subset vision builder payload",
  );
}

{
  const net = new Net("ws://example.test/ws");
  let closes = 0;
  net._connected = true;
  net.on("close", () => { closes += 1; });
  net._playerId = 7;
  let socketCloses = 0;
  net.ws = { close() { socketCloses += 1; } };
  net.disconnect();
  assert(socketCloses === 1, "Net.disconnect closes the current socket");
  assert(closes === 1, "Net.disconnect emits one immediate close lifecycle event");
  assert(net.ws === null && net.playerId === null, "Net.disconnect clears pre-join connection state");
}

{
  const NativeWebSocket = globalThis.WebSocket;
  const sockets = [];
  class LifecycleWebSocket {
    static OPEN = 1;

    constructor() {
      this.listeners = new Map();
      this.readyState = 0;
      sockets.push(this);
    }

    addEventListener(type, handler) {
      this.listeners.set(type, handler);
    }

    emit(type, event = {}) {
      this.listeners.get(type)?.(event);
    }

    close() {
      this.readyState = 3;
    }
  }

  globalThis.WebSocket = LifecycleWebSocket;
  try {
    const net = new Net("ws://example.test/ws");
    let closes = 0;
    let messages = 0;
    net.on("close", () => { closes += 1; });
    net._onMessage = () => { messages += 1; };

    const firstConnect = net.connect({ attempts: 1 });
    sockets[0].readyState = LifecycleWebSocket.OPEN;
    sockets[0].emit("open");
    await firstConnect;
    const staleSocket = sockets[0];

    net.disconnect();
    assert(closes === 1, "intentional disconnect transitions listeners immediately");

    const secondConnect = net.connect({ attempts: 1 });
    sockets[1].readyState = LifecycleWebSocket.OPEN;
    sockets[1].emit("open");
    await secondConnect;
    staleSocket.emit("close");
    staleSocket.emit("message", { data: "stale" });
    sockets[1].emit("message", { data: "current" });

    assert(closes === 1, "a stale socket close does not close the replacement lifecycle");
    assert(net.ws === sockets[1], "a stale socket close preserves the replacement socket");
    assert(messages === 1, "messages from a stale socket are ignored after reconnect");
  } finally {
    globalThis.WebSocket = NativeWebSocket;
  }
}

// ---------------------------------------------------------------------------

// All patches refer to a full socket baseline, even when an intermediate message
// is missing, the room coalesces ticks or a subscriber ignores a frame.
{
  const net = new Net("ws://example.invalid");
  const seen = [];
  net.on("snapshot", (m) => seen.push(m.trenches.map((row) => row.id).join(",")));
  const send = (s, sd, ids) => net._onMessage({ data: messagePackSnapshotFrame({
    t: "snapshot", v: COMPACT_SNAPSHOT_VERSION, s: [s, 0, 0, 0, 0],
    e: [], n: [0, 0, 0, 0, 0], sd, tr: ids.map((id) => [id, 100, 200, 1]),
  }) });
  send(1, [1, 0, 0, 0, 0], [1, 3, 5]);
  send(3, [3, 66, 1, 1, 2], [2]);
  send(7, [4, 99, 1, 1, 1], []);
  assert(seen.join("|") === "1,3,5|1,2,3,5|1,5", "skipped patch and middle deletion reconstruct exactly");
  send(8, [5, 132, 1, 3, 1], []);
  send(9, [6, 165, 5, 1, 0], []);
  assert(seen.length === 3, "overlapping ends and unknown baselines never reach subscribers");
  send(10, [7, 198, 0, 0, 0], [9]);
  net._onMessage({ data: JSON.stringify({ t: "roomTimeSeekStarted" }) });
  send(11, [8, 231, 7, 1, 0], []);
  send(2, [9, 264, 0, 0, 0], []);
  assert(seen.join("|") === "1,3,5|1,2,3,5|1,5|9|", "seek clears the baseline and empty full rows recover");
  const stats = net.consumeSnapshotReportStats();
  assert(stats.trenchBaselineMisses === 2 && stats.deliverySequenceGaps === 2, "gaps and missing bases counted");
  assert(net.consumeSnapshotReportStats().trenchBaselineMisses === 0, "baseline counters drain");
}

{
  const socket = new SnapshotDelivery();
  const frame = { tick: 1, trenches: [{ id: 4 }] };
  socket.apply(frame, [1, 0xfffffff0, 0, 0, 0], 100, 500);
  socket.consume();
  const next = { tick: 10, trenches: [] };
  socket.apply(next, [2, 17, 1, 1, 0], 150, 70);
  const report = socket.consume();
  assert(next.trenches[0].id === 4 && report.deliveryExcessMaxMs === 17,
    "baseline and paired timing survive a report boundary and writer clock wrap");
  assertThrows(() => new SnapshotDelivery().apply({ trenches: [] }, [2, 17, 1, 1, 0], 150, 70),
    "a new socket cannot reuse a previous connection's baseline");
}
