import fs from "node:fs";

import { assert, assertThrows } from "./assertions.mjs";
import { messagePackSnapshotFrame } from "./snapshot_frame_helpers.mjs";
import {
  initializeWorkloadSetup,
  validateSnapshotStreamSample,
} from "../../scripts/client-perf/workload_setup.mjs";
import { MORTAR_OUTER_RADIUS_TILES, ROCKET_BARRAGE_ROCKETS } from "../../client/src/config.js";
import { ABILITY, COMPACT_SNAPSHOT_VERSION, EVENT, KIND, S, STATE, isUnit } from "../../client/src/protocol.js";
import { stressTestLaunchConfig } from "../../client/src/stress_test_launch.js";
import { GameState } from "../../client/src/state.js";
import {
  SnapshotStreamNet,
  parseSnapshotStream,
  snapshotStreamAssetUrl,
} from "../../client/src/snapshot_stream_net.js";

function streamBytes({ id = "fixture", frames, loop = true }) {
  const header = new TextEncoder().encode(JSON.stringify({
    schemaVersion: 1,
    id,
    tickRateHz: 30,
    loop,
    loopGapMs: 0,
    frameCount: frames.length,
    start: {
      playerId: 1,
      spectator: true,
      tick: 0,
      map: { width: 4, height: 4, tileSize: 32, terrain: [], resources: [] },
      players: [],
      snapshotStream: { id, serverSimulation: false },
    },
  }));
  const total = 8 + 4 + header.length + frames.reduce((sum, frame) => sum + 4 + frame.byteLength, 0);
  const out = new Uint8Array(total);
  out.set(new TextEncoder().encode("RTSSTRM1"));
  const view = new DataView(out.buffer);
  view.setUint32(8, header.length, true);
  out.set(header, 12);
  let offset = 12 + header.length;
  for (const frame of frames) {
    view.setUint32(offset, frame.byteLength, true);
    offset += 4;
    out.set(frame, offset);
    offset += frame.byteLength;
  }
  return out;
}

function snapshotFrame(tick) {
  return messagePackSnapshotFrame({
    t: "snapshot",
    v: COMPACT_SNAPSHOT_VERSION,
    s: [tick, 0, 0, 0, 0],
    e: [],
    n: [0, 0, 0, 0, 0, 0, 0, null],
  });
}

// Keep only coverage flags while the normal transport decodes all 900 frames.
function hellholeCoverage({ entities, events, smokes, groundDecalDelta }, tileSize, mortarCharges) {
  // A spent charge persists after warmup. Require a new use by a launching mortar.
  let mortarSmoke = false;
  for (const unit of entities) {
    if (unit.kind !== KIND.MORTAR_TEAM) continue;
    const uses = unit.abilities?.find((a) => a.ability === ABILITY.SMOKE)?.remainingUses;
    if (uses == null) continue;
    if (uses < mortarCharges.get(unit.id)) {
      mortarSmoke ||= events.some((event) => event.e === EVENT.MORTAR_LAUNCH && event.from === unit.id);
    }
    mortarCharges.set(unit.id, uses);
  }
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return {
    attacks: events.some(({ e }) => e === EVENT.ATTACK),
    deaths: events.some(({ e }) => e === EVENT.DEATH),
    panzerfausts: events.some(({ e }) => e === EVENT.PANZERFAUST_LAUNCH),
    tankTrails: groundDecalDelta?.tankTrails?.length > 0,
    commanderFacing: entities.some((unit) => unit.kind === KIND.TANK && Number.isFinite(unit.commanderFacing)),
    wire: entities.some(({ kind }) => kind === KIND.BARBED_WIRE),
    trainingCentre: entities.some(({ kind }) => kind === KIND.TRAINING_CENTRE),
    planes: entities.filter(({ kind }) => kind === KIND.SCOUT_PLANE).length >= 2,
    rockets: events.filter(({ e, rocket }) => e === EVENT.MORTAR_LAUNCH && rocket).length,
    rocketImpact: events.some(({ e, rocket }) => e === EVENT.MORTAR_IMPACT && rocket),
    mortarAim: events.some(({ e, tentative }) => e === EVENT.MORTAR_WARNING && tentative),
    mortarWarning: events.some(({ e, tentative }) => e === EVENT.MORTAR_WARNING && !tentative),
    mortarLaunch: events.some(({ e, rocket }) => e === EVENT.MORTAR_LAUNCH && !rocket),
    // Tank HE reuses mortarImpact, and mortar smoke reuses mortarLaunch.
    mortarImpact: events.some(({ e, rocket, radiusTiles }) =>
      e === EVENT.MORTAR_IMPACT && !rocket && radiusTiles === MORTAR_OUTER_RADIUS_TILES),
    mortarSmoke,
    scoutSmoke: events.some(({ e }) => e === EVENT.SMOKE_LAUNCH),
    overlappingSmoke: smokes.some((a, i) => smokes.some((b, j) =>
      j < i && distance(a, b) < (a.radiusTiles + b.radiusTiles) * tileSize)),
    breakthroughInSmoke: entities.some((unit) => unit.breakthroughTicks > 0 && unit.state === STATE.MOVE &&
      smokes.some((cloud) => distance(unit, cloud) < cloud.radiusTiles * tileSize)),
  };
}

function assertHellholeCoverage(frames, tickRateHz) {
  const { warmupSeconds, durationSeconds } = stressTestLaunchConfig({ pathname: "/stress-test" });
  const start = warmupSeconds * tickRateHz;
  const end = start + durationSeconds * tickRateHz;
  const measured = frames.slice(start, end);
  assert(measured.length === end - start, "Hellhole covers the default stress test window");
  for (const key of Object.keys(frames[0])) {
    assert(measured.some((frame) => frame[key]), `Hellhole missing ${key} during ticks ${start + 1}–${end}`);
  }
  assert(measured.reduce((total, frame) => total + frame.rockets, 0) >= ROCKET_BARRAGE_ROCKETS,
    "Hellhole shows at least one barrage worth of rocket launches during measurement");
  const lastFiveSeconds = frames.slice(-5 * tickRateHz);
  for (const key of ["overlappingSmoke", "mortarImpact", "rocketImpact", "deaths"]) {
    assert(lastFiveSeconds.some((frame) => frame[key]), `Hellhole missing ${key} in the last five seconds`);
  }
}

const EXPECTED_PLAYER_STREAM = Object.freeze({
  id: "fixture",
  frameCount: 2,
  playerId: 1,
  spectator: false,
  teamIds: Object.freeze([1, 2, 1, 2]),
  visibilityTileCount: 16,
});

const PLAYER_STREAM_SAMPLE = Object.freeze({
  id: "fixture",
  frameCount: 2,
  offline: true,
  netOffline: true,
  serverSimulation: false,
  websocket: false,
  websocketAttached: false,
  playerId: 1,
  spectator: false,
  teamIds: Object.freeze([1, 2, 1, 2]),
  visibilityTileCount: 16,
});

{
  assert(
    snapshotStreamAssetUrl("fixed-roster-hellhole") ===
      "/assets/snapshot-streams/fixed-roster-hellhole.rtsstream",
    "snapshot stream ids map to static same-origin artifacts",
  );
  assertThrows(() => snapshotStreamAssetUrl("../secret"), "snapshot stream asset ids reject paths");

  const fixture = streamBytes({ frames: [snapshotFrame(1), snapshotFrame(2)] });
  const parsed = parseSnapshotStream(fixture);
  assert(parsed.header.frameCount === 2, "snapshot stream parser reads its bounded header");
  assert(parsed.frames.length === 2, "snapshot stream parser reads each framed payload");
  assertThrows(
    () => parseSnapshotStream(fixture.subarray(0, fixture.length - 1)),
    "snapshot stream parser rejects truncated frames",
  );

  const checkedArtifactBytes = new Uint8Array(fs.readFileSync(new URL(
    "../../client/assets/snapshot-streams/fixed-roster-hellhole.rtsstream",
    import.meta.url,
  )));
  const checkedArtifact = parseSnapshotStream(checkedArtifactBytes);
  assert(
    checkedArtifact.header.tickRateHz === 30 && checkedArtifact.header.frameCount === 900 &&
      checkedArtifact.frames.length === 900,
    "checked-in Hellhole snapshot stream contains the expected 30 seconds at 30 Hz",
  );
  assert(
    checkedArtifact.header.initialEntityCount === 589 &&
      checkedArtifact.header.start?.playerId === 1 &&
      checkedArtifact.header.start?.spectator === false &&
      checkedArtifact.header.start?.players?.length === 4 &&
      checkedArtifact.header.start.players.every(
        (player, index) => player.teamId === [1, 2, 1, 2][index],
      ) &&
      checkedArtifact.header.start?.map?.width === 126 &&
      checkedArtifact.header.start?.map?.height === 126 &&
      checkedArtifact.header.start?.map?.sun?.azimuthDegrees === 330 &&
      checkedArtifact.header.start?.map?.sun?.elevationDegrees === 12 &&
      checkedArtifact.header.start?.map?.sun?.warmth === 78 &&
      checkedArtifact.header.start?.map?.elevation?.length === 126 * 126 &&
      Math.max(...checkedArtifact.header.start.map.elevation) === 5 &&
      checkedArtifact.header.start.map.elevation.filter((level) => level > 0).length === 3_740 &&
      checkedArtifact.header.start.map.terrain.filter((tile) => tile === 1).length === 470 &&
      checkedArtifact.header.start?.snapshotStream?.sourceScenario === "fixed-roster-hellhole",
    "checked-in Hellhole snapshot stream matches the canonical sunset Player 1 2v2 projection",
  );

  const diagnostics = [];
  const checkedNet = new SnapshotStreamNet({
    id: "fixed-roster-hellhole",
    autoStart: false,
    diagnostics: {
      mark: (label) => diagnostics.push(label),
      count: () => {},
    },
  });
  const checkedState = new GameState(checkedArtifact.header.start);
  const coverage = [];
  const mortarCharges = new Map();
  const patches = new Map();
  let observationPost = false;
  let initialSnapshot;
  checkedNet.on(S.SNAPSHOT, (snapshot) => {
    initialSnapshot ??= snapshot;
    const active = snapshot.entities.filter((entity) => entity.extractorActive && entity.owner === 3);
    assert(active.filter((e) => e.kind === KIND.STEEL_MINE).length === 72 &&
      active.filter((e) => e.kind === KIND.PUMP_JACK).length === 18,
      `Hellhole's six allied mining bases stay saturated at tick ${snapshot.tick}`);
    if (snapshot.tick === 1 || snapshot.tick === checkedArtifact.header.lastTick) {
      for (const { kind, id, remaining } of snapshot.entities) {
        if (kind !== KIND.STEEL && kind !== KIND.OIL) continue;
        if (snapshot.tick === 1) patches.set(id, remaining);
        else if (remaining < patches.get(id)) patches.delete(id);
      }
      if (snapshot.tick === 1) assert(patches.size === 90, "Hellhole exposes all six fields of 15 deposits");
    }
    observationPost ||= snapshot.entities.some((entity) => entity.observationPost);
    checkedState.applySnapshot(snapshot);
    coverage.push({ tick: snapshot.tick, features: hellholeCoverage(snapshot, checkedState.tileSize, mortarCharges) });
  });
  for (const frame of checkedArtifact.frames) checkedNet._onMessage({ data: frame });
  assert(
    diagnostics.every((label) => label !== "server.recv.malformed") &&
      coverage.length === checkedArtifact.frames.length,
    "current client decodes and applies every checked-in Hellhole snapshot frame",
  );
  assert(patches.size === 0, "Every mining patch paid out during the recording");
  // The allied shuttle army is visible and invulnerable. The two central armies can lose
  // units on the very first tick and enemy projections are filtered through fog.
  for (const [x, y] of [[6, 56], [56, 6]]) {
    assert(initialSnapshot.entities.some((e) => e.kind === KIND.RESOURCE_DEPOT && [1, 3].includes(e.owner)
      && e.x === x * checkedState.tileSize && e.y === y * checkedState.tileSize),
      "the camera jump targets are visible allied edge depots");
  }
  const ally = initialSnapshot.entities.filter((entity) => entity.owner === 3 && isUnit(entity.kind));
  assert(ally.length === 77, "Hellhole retains the 77-unit allied army");
  for (const [kind, count] of [
    [KIND.WORKER, 2], [KIND.RIFLEMAN, 13], [KIND.MACHINE_GUNNER, 8], [KIND.PANZERFAUST, 8],
    [KIND.MORTAR_TEAM, 8], [KIND.ROCKET_LAUNCHER, 4], [KIND.SCOUT_CAR, 9],
    [KIND.TANK, 16], [KIND.COMMAND_CAR, 9],
  ]) {
    assert(ally.filter((unit) => unit.kind === kind).length === count,
      `Hellhole allied roster includes ${count} ${kind} units`);
  }
  assert(observationPost, "Hellhole includes a completed Observation Post upgrade");
  assert(coverage.every(({ tick }, index) => tick === index + 1), "Hellhole stream ticks are consecutive");
  assertHellholeCoverage(coverage.map((frame) => frame.features), checkedArtifact.header.tickRateHz);
  assert(
    checkedState.tick > 0 && checkedState.entitiesInterpolated(1).length > 0,
    "checked-in Hellhole snapshots produce a non-empty current game state",
  );
}

{
  assert(
    validateSnapshotStreamSample(PLAYER_STREAM_SAMPLE, EXPECTED_PLAYER_STREAM).length === 0,
    "performance setup accepts the expected isolated active-player stream",
  );
  assert(
    validateSnapshotStreamSample(
      { ...PLAYER_STREAM_SAMPLE, spectator: true, visibilityTileCount: 0 },
      EXPECTED_PLAYER_STREAM,
    ).length === 2,
    "performance setup rejects the wrong recipient mode and a missing visibility grid",
  );
  assert(
    validateSnapshotStreamSample(
      { ...PLAYER_STREAM_SAMPLE, offline: false, frameCount: 1 },
      EXPECTED_PLAYER_STREAM,
    ).length === 2,
    "performance setup rejects live transport and a stale frame table",
  );
}

{
  const fixture = streamBytes({ id: "fixture", frames: [snapshotFrame(11), snapshotFrame(12)] });
  const scheduled = [];
  let fetchOptions = null;
  let now = 100;
  const net = new SnapshotStreamNet({
    id: "fixture",
    fetchFn: async (_url, options) => {
      fetchOptions = options;
      return { ok: true, arrayBuffer: async () => fixture.buffer };
    },
    now: () => now,
    setTimeoutFn: (callback, delay) => {
      scheduled.push({ callback, delay });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });
  const events = [];
  net.on("open", () => events.push("open"));
  net.on(S.START, () => events.push("start"));
  net.on(S.SNAPSHOT, (snapshot) => events.push(`snapshot:${snapshot.tick}`));

  await net.connect();
  assert(fetchOptions?.cache === "no-cache", "snapshot stream fetch revalidates stable artifact URLs");
  assert(net.offline && net.ws === null, "snapshot stream transport never creates a WebSocket");
  assert(events.join(",") === "open,start", "offline transport starts the normal match shell");
  assert(scheduled.length === 1 && scheduled[0].delay === 0, "first snapshot is scheduled after start");

  scheduled.shift().callback();
  now += 34;
  scheduled.shift().callback();
  scheduled.shift().callback();
  assert(
    events.join(",") === "open,start,snapshot:11,snapshot:12,start",
    "offline transport decodes normal snapshot frames and restarts cleanly when looping",
  );
  assert(net.publicState.serverSimulation === false && net.publicState.websocket === false,
    "offline transport exposes its isolation state for benchmark verification");
  net.close();
}

{
  const fixture = streamBytes({
    id: "restartable",
    frames: [snapshotFrame(21), snapshotFrame(22)],
    loop: false,
  });
  const scheduled = [];
  const events = [];
  const net = new SnapshotStreamNet({
    id: "restartable",
    autoStart: false,
    fetchFn: async () => ({ ok: true, arrayBuffer: async () => fixture.buffer }),
    setTimeoutFn: (callback, delay) => {
      scheduled.push({ callback, delay });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });
  net.on(S.START, () => events.push("start"));
  net.on(S.SNAPSHOT, (snapshot) => events.push(`snapshot:${snapshot.tick}`));

  await net.connect();
  assert(scheduled.length === 0, "manual snapshot streams wait for the benchmark to start them");
  net.restartFromBeginning();
  assert(events.join(",") === "start,start" && scheduled.length === 1,
    "restarting a manual stream rebuilds the match before scheduling its first frame");
  scheduled.shift().callback();
  assert(events.at(-1) === "snapshot:21",
    "a restarted stream begins from the canonical first snapshot");
  scheduled.length = 0;
  net.restartFromBeginning({ paused: true });
  net.primeOpeningFrame();
  assert(events.slice(-2).join(",") === "start,snapshot:21" && scheduled.length === 0,
    "a stress retry holds the recording on its first snapshot throughout renderer loading");
  assertThrows(() => net.primeOpeningFrame(), "the opening frame cannot be applied twice");
  net.startPrimedPlayback();
  assert(scheduled.length === 1 && scheduled[0].delay === 1000 / net.header.tickRateHz,
    "playback starts a new clock with one tick before the second frame");
  scheduled.shift().callback();
  assert(events.at(-1) === "snapshot:22", "resume neither repeats nor skips a snapshot");
  net.close();
}

{
  const priorWindow = globalThis.window;
  const priorWebSocket = globalThis.WebSocket;
  const expected = {
    scenarioId: "fixed-roster-hellhole",
    mapWidth: 126,
    mapHeight: 126,
    projectedEntityCount: 670,
    minimumProjectedEntityCount: 657,
  };
  globalThis.WebSocket = { OPEN: 1 };
  globalThis.window = {
    __rts: {
      labLaunch: { scenario: expected.scenarioId },
      match: {
        state: { _curById: { size: expected.minimumProjectedEntityCount } },
        predictionStartInfo: { map: { width: expected.mapWidth, height: expected.mapHeight } },
        labMetadata: {},
      },
      net: { offline: false, ws: { readyState: 1 } },
    },
  };
  try {
    let readinessPredicate = null;
    const page = {
      waitForFunction: async (predicate, _options, argument) => {
        readinessPredicate = predicate;
        assert(predicate(argument), "live Lab readiness accepts the measured entity floor");
      },
      evaluate: async (callback, argument) => callback(argument),
    };
    const result = await initializeWorkloadSetup(page, { liveLabScenario: expected });
    assert(!result.error, "live Lab setup succeeds at the measured entity floor");

    window.__rts.match.state._curById.size = expected.minimumProjectedEntityCount - 1;
    assert(!readinessPredicate(expected), "live Lab readiness rejects a projection below the floor");
    window.__rts.match.state._curById.size = expected.projectedEntityCount + 1;
    assert(!readinessPredicate(expected), "live Lab readiness rejects unexpected extra entities");
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    if (priorWebSocket === undefined) delete globalThis.WebSocket;
    else globalThis.WebSocket = priorWebSocket;
  }
}

{
  const priorWindow = globalThis.window;
  globalThis.window = {
    __rtsSnapshotStream: {
      id: "fixture",
      frameCount: 2,
      tickRateHz: 30,
      offline: true,
      serverSimulation: false,
      websocket: false,
    },
    __rts: { net: { offline: true, ws: null } },
  };
  try {
    const page = {
      waitForFunction: async () => {},
      evaluate: async (callback, argument) => callback(argument),
    };
    const result = await initializeWorkloadSetup(page, {
      snapshotStreamId: "fixture",
      snapshotStreamFrameCount: 900,
    });
    assert(
      result.error === "snapshot stream has 2 frames; expected 900",
      "performance setup rejects a stale snapshot artifact",
    );
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
  }
}
