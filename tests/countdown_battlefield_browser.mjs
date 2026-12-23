// Focused real-browser coverage of the ordinary lobby's frozen battlefield handoff.
// Requires a running server: RTS_URL=http://127.0.0.1:<port>/ node tests/countdown_battlefield_browser.mjs
// Uses a real renderer asset gate, never a fabricated snapshot or a simulation fixture.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { createMasterFrameStrips } from "../client/src/renderer/rigs/frame_strip_routing.js";

const baseUrl = process.env.RTS_URL || "http://127.0.0.1:8081/";
// Delay a required Master strip that participates in the match readiness barrier.
const delayedAssetPath = createMasterFrameStrips().get("wind_adept:master").image.split("?")[0];
const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const output = process.env.RTS_COUNTDOWN_ARTIFACTS || fs.mkdtempSync(path.join(os.tmpdir(), "rts-countdown-battlefield-"));
const timeout = Number(process.env.RTS_COUNTDOWN_TIMEOUT_MS) || 30_000;
// Exercise fractional scaling in solo coverage without increasing the GPU load
// of the deliberately delayed two-client asset deadline scenario.
const fractionalDpr = Number(process.env.RTS_COUNTDOWN_DPR) || 1.1;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const evidence = [];
fs.mkdirSync(output, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: "new", timeout: 60_000,
  args: ["--no-sandbox", "--window-size=1440,900"], defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 } });
const sessions = [];

async function openClient(name, { holdAsset = false, deviceScaleFactor = 1, viewport } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  if (viewport || deviceScaleFactor !== 1) {
    await page.setViewport({ width: 1300, height: 900, ...viewport, deviceScaleFactor });
  }
  const hostThrottle = Number(process.env.RTS_COUNTDOWN_HOST_CPU_THROTTLE) || 1;
  if (name === "countdown-host" && hostThrottle > 1) {
    const cdp = await page.createCDPSession();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: hostThrottle });
  }
  const errors = [], requests = [], held = [];
  let hold = holdAsset;
  const assetGate = { heldAt: null, releasedAt: null, timer: null };
  let resolveReleased, releaseTask;
  const released = new Promise(resolve => { resolveReleased = resolve; });
  function releaseAssets() {
    hold = false;
    clearTimeout(assetGate.timer);
    assetGate.timer = null;
    assetGate.releasedAt ??= Date.now();
    releaseTask ??= Promise.all(held.splice(0).map(request => request.continue().catch(() => {})))
      .then(() => resolveReleased());
    return releaseTask;
  }
  function holdRequest(request) {
    held.push(request);
    if (assetGate.heldAt !== null) return;
    assetGate.heldAt = Date.now();
    // This timer must not wait for another browser's preparation, resize or screenshot.
    assetGate.timer = setTimeout(() => { void releaseAssets(); }, 8500);
  }
  await page.evaluateOnNewDocument(() => {
    const records = globalThis.__countdownWorkers = [];
    const OriginalWorker = globalThis.Worker;
    globalThis.Worker = class extends OriginalWorker {
      constructor(...args) {
        super(...args);
        this.record = { url: String(args[0]), createdAt: performance.now(), terminated: false,
          messages: [], presentations: [] };
        records.push(this.record);
        this.addEventListener("message", event => {
          if (event.data?.type !== "presented") return;
          const { frameId, readiness, workerUpdateMs, workerPresentMs } = event.data.payload || {};
          this.record.presentations.push({ at: performance.now(), frameId, readiness, workerUpdateMs, workerPresentMs });
        });
      }
      postMessage(message, ...args) {
        this.record.messages.push({ at: performance.now(), type: message?.type, generation: message?.generation,
          frameId: message?.payload?.frame?.frameId, mapRevision: message?.payload?.map?.revision });
        return super.postMessage(message, ...args);
      }
      terminate() { this.record.terminated = true; return super.terminate(); }
    };
  });
  page.on("console", message => {
    if (message.type() !== "error") return;
    const index = errors.push(message.text()) - 1;
    void Promise.all(message.args().map(argument => argument.evaluate(value => {
      if (value && typeof value === "object" && (value.message || value.stack)) {
        return { name: value.name, message: value.message, stack: value.stack };
      }
      return String(value);
    }).catch(() => message.text()))).then(details => {
      errors[index] = details.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" ");
      console.error(`[${name}] ${errors[index]}`);
    });
  });
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (request.url().includes("/assets/")) requests.push({ at: Date.now(), url: request.url() }); });
  // Worker fetches have their own CDP network session; page interception alone misses them.
  if (holdAsset) page.on("workercreated", worker => {
    const client = worker.client;
    client.on("Fetch.requestPaused", event => {
      const request = { continue: () => client.send("Fetch.continueRequest", { requestId: event.requestId }) };
      if (hold) holdRequest(request);
      else void request.continue().catch(() => {});
    });
    void client.send("Fetch.enable", { patterns: [{
      urlPattern: `*${delayedAssetPath}*`, requestStage: "Request",
    }] }).catch(() => {});
  });
  await page.setRequestInterception(true);
  page.on("request", request => {
    if (hold && request.url().includes(delayedAssetPath)) holdRequest(request);
    else void request.continue().catch(() => {});
  });
  const url = new URL(baseUrl);
  url.searchParams.set("rtsNoAutoPointerLock", "1");
  url.searchParams.set("rtsDebug", "1");
  await page.goto(url.href, { waitUntil: "domcontentloaded", timeout });
  await page.waitForFunction(() => !!globalThis.__rts?.lobby, { timeout });
  await page.evaluate(() => {
    const app = globalThis.__rts, net = app.net;
    const log = globalThis.__countdownLog = { countdowns: [], starts: [], snapshots: [], ready: [], loadReadiness: [], transmittedReadiness: [], lobbies: [], errors: [] };
    net.on("matchCountdown", message => log.countdowns.push({ at: performance.now(), epoch: Date.now(), message }));
    net.on("start", message => log.starts.push({ at: performance.now(), epoch: Date.now(), message }));
    net.on("snapshot", message => {
      log.snapshots.push({ at: performance.now(), tick: message.tick, entities: message.entities });
      if (log.snapshots.length > 100) log.snapshots.shift();
    });
    net.on("lobby", message => log.lobbies.push(message));
    net.on("error", message => log.errors.push(message));
    const sendReady = net.matchLoadReady.bind(net);
    const transmitReady = (countdownId, ready) => {
      log.transmittedReadiness.push({ countdownId, ready, at: performance.now() });
      return sendReady(countdownId, ready);
    };
    net.matchLoadReady = (countdownId, ready = true) => {
      log.loadReadiness.push({ countdownId, ready, at: performance.now() });
      if (!ready) return transmitReady(countdownId, false);
      const preparation = app.rendererPreparationSlot.current?.preparation;
      const battlefield = preparation?.battlefield;
      const activeWorker = __countdownWorkers.findLast(record => !record.terminated);
      globalThis.__countdownReadyRefs = { preparation, battlefield, renderer: preparation?.renderer,
        state: battlefield?.state, assembler: battlefield?.presentationAssembler,
        camera: battlefield?.camera, minimapUnitIcons: battlefield?.minimapUnitIcons };
      const countdown = log.countdowns.findLast(entry => entry.message.countdownId === countdownId);
      const entities = countdown?.message.preparation?.snapshot?.entities || [];
      log.ready.push({ countdownId, at: performance.now(), epoch: Date.now(),
        stateTick: battlefield?.state?.tick, visualTime: battlefield?.renderClock?.now?.(), clockRate: battlefield?.renderClock?.rate, battlefieldReady: battlefield?.ready,
        workerCount: __countdownWorkers.length,
        mapGenerations: activeWorker?.messages.filter(message => message.type === "mapGeneration").length,
        rendererReadiness: preparation?.renderer?.captureReadiness?.({ subjectIds: entities.map(entity => entity.id) }),
        minimapReadiness: battlefield?.minimapUnitIcons?.readiness?.(),
        gameHidden: document.getElementById("game-screen")?.hidden,
        matchExists: !!app.match });
      if (globalThis.__countdownHoldReady) {
        globalThis.__releaseCountdownReady = () => {
          globalThis.__countdownHoldReady = false;
          delete globalThis.__releaseCountdownReady;
          return transmitReady(countdownId, true);
        };
        return true;
      }
      return transmitReady(countdownId, true);
    };
  });
  const session = { name, page, context, errors, requests, held, assetGate, released,
    release: releaseAssets,
    close: async () => { await session.release(); await context.close(); } };
  sessions.push(session);
  return session;
}

async function join(client, room) {
  await client.page.evaluate(({ name, room }) => {
    const lobby = __rts.lobby;
    lobby.elName.value = name;
    lobby.elRoom.value = room;
    lobby._join();
  }, { name: client.name, room });
  await client.page.waitForFunction(room => __countdownLog.lobbies.some(message => message.room === room), { timeout }, room);
}

async function chooseMap(host) {
  await host.page.evaluate(() => __rts.net.selectMap("The River"));
  await host.page.waitForFunction(() => __countdownLog.lobbies.at(-1)?.map === "The River", { timeout });
}

async function readyAndStart(host, clients) {
  for (const client of clients) await client.page.evaluate(() => __rts.net.ready(true));
  await host.page.waitForFunction(() => {
    const players = __countdownLog.lobbies.at(-1)?.players || [];
    return players.length > 0 && players.filter(player => !player.isSpectator && !player.isAi).every(player => player.ready);
  }, { timeout });
  await host.page.evaluate(() => __rts.net.start());
  await Promise.all(clients.map(client => client.page.waitForFunction(() => __countdownLog.countdowns.length > 0, { timeout })));
}

async function waitForPreparation(client, count = 1) {
  await client.page.waitForFunction(count => __countdownLog.ready.length >= count
    || __rtsDebug.events("warmupFailed").length > 0 || !!globalThis.__rtsRenderWorkerStats?.lastError,
  { timeout }, count);
  const failures = await client.page.evaluate(() => ({
    warmup: __rtsDebug.events("warmupFailed"), renderer: globalThis.__rtsRenderWorkerStats?.lastError || "",
  }));
  assert.deepEqual(failures, { warmup: [], renderer: "" }, `${client.name} preparation succeeds`);
}

async function assertCountdownProjection(client) {
  const result = await client.page.evaluate(() => {
    const message = __countdownLog.countdowns.at(-1).message;
    return { message, playerId: __rts.net.playerId };
  });
  const { preparation, durationMs } = result.message;
  assert.equal(durationMs, 3000, "ordinary match has the real three-second countdown");
  assert.ok(preparation?.start && preparation?.snapshot, "countdown supplies actual start and initial snapshot");
  assert.equal(preparation.start.playerId, result.playerId, "preparation is addressed to this player");
  assert.equal(preparation.snapshot.tick, 0, "prepared simulation is frozen at tick zero");
  assert.equal(preparation.start.tick, 0, "prepared start reports the frozen authoritative tick");
  assert.ok(preparation.start.matchRunId, "prepared match has its final run identity");
  assert.ok(preparation.snapshot.entities.some(entity => entity.owner === result.playerId), "starting army is already projected");
  const enemyIds = new Set(preparation.start.players.filter(player => player.id !== result.playerId).map(player => player.id));
  assert.ok(!preparation.snapshot.entities.some(entity => enemyIds.has(entity.owner)), "distant enemy starting armies stay fog filtered");
  return result.message;
}

async function inspectStarted(client, { screenshot = false } = {}) {
  await client.page.waitForFunction(() => !!__rts.match && __countdownLog.starts.length > 0, { timeout });
  await client.page.waitForFunction(() => {
    const start = __countdownLog.starts.at(-1);
    const worker = __countdownWorkers.findLast(record => !record.terminated);
    // Presentation can run two frames before the server sends its first live snapshot.
    return __countdownLog.snapshots.length > 0
      && __rts.match.renderer.captureReadiness().ready
      && worker.presentations.filter(frame => frame.at >= start.at).length >= 2;
  }, { timeout });
  const result = await client.page.evaluate(() => {
    const app = __rts, match = app.match, refs = __countdownReadyRefs;
    const countdown = __countdownLog.countdowns.at(-1), start = __countdownLog.starts.at(-1);
    const ready = __countdownLog.ready.findLast(entry => entry.countdownId === countdown.message.countdownId);
    const activeWorker = __countdownWorkers.findLast(record => !record.terminated);
    const postGoPresentations = activeWorker.presentations.filter(entry => entry.at >= start.at).slice(0, 3);
    return { countdown, start, ready, firstSnapshot: __countdownLog.snapshots[0],
      adoption: { renderer: refs.renderer === match.renderer, state: refs.state === match.state,
        assembler: refs.assembler === match.presentationAssembler, camera: refs.camera === match.camera,
        minimapIcons: refs.minimapUnitIcons === match.minimap?._unitIcons },
      workerCount: __countdownWorkers.length,
      mapGenerations: activeWorker.messages.filter(message => message.type === "mapGeneration").length,
      postGoPresentations,
      minimapReadiness: match.minimap.unitIconReadiness(),
      rendererReadiness: match.renderer.captureReadiness(),
      liveTick: match.state.tick,
      gameVisible: !document.getElementById("game-screen").hidden
        && getComputedStyle(document.getElementById("game-screen")).visibility !== "hidden",
      viewportCanvases: document.querySelectorAll("#viewport canvas").length };
  });
  assert.ok(result.ready, "client acknowledged this prepared countdown");
  assert.equal(result.ready.stateTick, 0, "prepared world remained frozen until its ready acknowledgment");
  assert.equal(result.ready.clockRate, 0, "prepared animation clock is frozen");
  assert.equal(result.ready.visualTime, 0, "preparation does not advance animation time");
  assert.equal(result.ready.gameHidden, true, "prepared map and armies remained hidden");
  assert.equal(result.ready.matchExists, false, "preparation did not start a live Match");
  assert.equal(result.ready.rendererReadiness.ready, true, "actual starting scene textures are ready before acknowledgment");
  assert.equal(result.ready.minimapReadiness.ready, true, "starting army minimap portraits are ready before acknowledgment");
  assert.ok(Object.values(result.adoption).every(Boolean), `GO adopts existing battlefield objects: ${JSON.stringify(result.adoption)}`);
  assert.equal(result.workerCount, result.ready.workerCount, "GO does not create another render worker");
  assert.equal(result.mapGenerations, result.ready.mapGenerations, "GO does not send or rebuild the static map again");
  assert.equal(result.ready.mapGenerations, 1, "exactly one static map was prepared");
  assert.equal(result.viewportCanvases, 1, "GO mounts exactly one canvas");
  assert.equal(result.start.message.matchRunId, result.countdown.message.preparation.start.matchRunId, "GO consumes the same frozen game identity");
  assert.deepEqual(result.start.message.map, result.countdown.message.preparation.start.map, "GO uses the prepared map");
  assert.deepEqual(result.start.message.players, result.countdown.message.preparation.start.players, "GO uses the prepared starting roster and team colors");
  assert.ok(result.start.at - result.countdown.at >= 2900, "GO waits for the full three-second countdown");
  assert.ok(result.start.at >= result.ready.at, "GO waits for this client's completed preparation");
  assert.equal(result.start.message.tick, 0, "authoritative GO start proves countdown time was not simulated");
  // The connection writer may coalesce early snapshots while the start payload is sent.
  assert.ok(result.firstSnapshot && result.firstSnapshot.tick > 0, "simulation advances only after GO");
  assert.ok(result.postGoPresentations.length >= 2, "actual live frames were presented after GO");
  assert.ok(result.postGoPresentations.every(frame => frame.readiness?.ready), "first live presentations have no pending initial textures");
  assert.equal(result.minimapReadiness.ready, true);
  assert.equal(result.gameVisible, true);
  assert.deepEqual(client.errors, [], "browser reports no JavaScript or console errors");
  if (screenshot) {
    const file = path.join(output, `${client.name}-go.png`);
    await client.page.screenshot({ path: file });
    result.screenshot = file;
  }
  evidence.push({ scenario: client.name, result });
  return result;
}

try {
  // Two ordinary humans; one asset stays unavailable beyond the three-second deadline.
  const room = `client-smoke-countdown-${Date.now()}`;
  // Two software WebGL contexts share CI GPU time, including during readback and resize.
  // Keep both concurrent surfaces in the compact desktop layout. Solo coverage below
  // still exercises the larger fractional-DPR surface.
  const viewport = { width: 1024, height: 576 };
  const resizedViewport = { width: 1000, height: 552 };
  const host = await openClient("countdown-host", { viewport });
  const guest = await openClient("countdown-guest", { holdAsset: true, viewport });
  // Keep the server gate independent from the bounded real-asset delay.
  await guest.page.evaluate(() => { globalThis.__countdownHoldReady = true; });
  await join(host, room);
  await chooseMap(host);
  await join(guest, room);
  await readyAndStart(host, [host, guest]);
  await Promise.all([assertCountdownProjection(host), assertCountdownProjection(guest)]);
  const deadline = Date.now() + timeout;
  while (guest.held.length === 0 && Date.now() < deadline) await sleep(25);
  assert.ok(guest.held.length > 0, "real renderer asset request is held");
  const checkAt = await guest.page.evaluate(() => __countdownLog.countdowns.at(-1).epoch + 3500);
  await sleep(Math.max(0, checkAt - Date.now()));
  assert.equal(guest.assetGate.releasedAt, null, "real asset is still held beyond the countdown");
  // Check the blocked guest first; another renderer may be busy with expensive preparation.
  for (const client of [guest, host]) {
    const blocked = await client.page.evaluate(() => ({ starts: __countdownLog.starts.length,
      snapshots: __countdownLog.snapshots.length, gameHidden: document.getElementById("game-screen").hidden,
      ready: __countdownLog.ready.length,
      preparedTick: __rts.rendererPreparationSlot.current?.preparation?.battlefield?.state?.tick,
      visualTime: __rts.rendererPreparationSlot.current?.preparation?.battlefield?.renderClock?.now?.() }));
    assert.equal(blocked.starts, 0, "slow client blocks GO after three seconds");
    assert.equal(blocked.snapshots, 0, "simulation emits no live snapshots while loading");
    assert.equal(blocked.gameHidden, true, "world remains hidden while another human loads");
    if (blocked.preparedTick !== undefined) assert.equal(blocked.preparedTick, 0);
    if (blocked.visualTime !== undefined) assert.equal(blocked.visualTime, 0);
    if (client === guest) assert.equal(blocked.ready, 0, "incomplete starting assets cannot acknowledge readiness");
  }
  // The asset gate has proven it blocks GO beyond the countdown. Release it
  // before waiting on another renderer so software WebGL has preparation budget.
  await guest.release();
  await waitForPreparation(host);
  await host.page.evaluate(() => { globalThis.__countdownHoldReady = true; });
  await host.page.evaluate(() => {
    const owner = __rts.rendererPreparationSlot.current.preparation;
    globalThis.__beforeCountdownResize = { owner, world: owner.battlefield,
      renderer: owner.renderer, surface: owner.countdownSurface, workerCount: __countdownWorkers.length };
  });
  await host.page.setViewport({ ...resizedViewport, deviceScaleFactor: 1 });
  await host.page.waitForFunction(() => __countdownLog.loadReadiness.some(entry => entry.ready === false), { timeout });
  await waitForPreparation(host, 2);
  const resized = await host.page.evaluate(() => {
    const before = __beforeCountdownResize, owner = __rts.rendererPreparationSlot.current.preparation;
    return { sameOwner: before.owner === owner, sameWorld: before.world === owner.battlefield,
      sameRenderer: before.renderer === owner.renderer, sameSurface: before.surface === owner.countdownSurface,
      workerCount: __countdownWorkers.length, previousWorkers: before.workerCount,
      dimensions: owner.battlefield.viewportSize };
  });
  assert.ok(resized.sameOwner && resized.sameWorld && resized.sameRenderer && resized.sameSurface,
    'viewport-only preparation retains the frozen world, renderer and surface');
  assert.equal(resized.workerCount, resized.previousWorkers, 'viewport resize creates no replacement WebGL context');
  assert.deepEqual(resized.dimensions, resizedViewport);
  await guest.released;
  await waitForPreparation(guest);
  assert.ok(guest.assetGate.releasedAt >= checkAt, "real asset stayed delayed beyond the three-second countdown");
  assert.equal(await guest.page.evaluate(() => __countdownLog.transmittedReadiness.filter(entry => entry.ready).length), 0,
    "guest readiness stays withheld after assets finish loading");
  const waitingScreenshot = path.join(output, "countdown-waiting-for-assets.png");
  await host.page.screenshot({ path: waitingScreenshot });
  evidence.push({ scenario: "slow-asset-countdown", screenshot: waitingScreenshot, assetGate: guest.assetGate });
  await guest.page.evaluate(() => globalThis.__releaseCountdownReady());
  await sleep(250);
  assert.equal(await host.page.evaluate(() => __countdownLog.starts.length), 0,
    "revoked host readiness cannot start the game while the replacement acknowledgment is withheld");
  await host.page.evaluate(() => globalThis.__releaseCountdownReady());
  await Promise.all([inspectStarted(host, { screenshot: true }), inspectStarted(guest)]);
  await host.close(); await guest.close();

  // Solo + AI follows the same preparation and countdown contract.
  const solo = await openClient("countdown-solo-ai", { deviceScaleFactor: fractionalDpr });
  await join(solo, `${room}-ai`);
  await chooseMap(solo);
  await solo.page.evaluate(() => __rts.net.addAi());
  await solo.page.waitForFunction(() => __countdownLog.lobbies.at(-1)?.players.some(player => player.isAi), { timeout });
  await readyAndStart(solo, [solo]);
  await assertCountdownProjection(solo);
  await inspectStarted(solo, { screenshot: true });
  await solo.close();

  // Disconnecting an active human cancels an outstanding frozen preparation.
  const retryHost = await openClient("countdown-retry-host");
  const departing = await openClient("countdown-departing", { holdAsset: true });
  await join(retryHost, `${room}-retry`);
  await chooseMap(retryHost);
  await join(departing, `${room}-retry`);
  await readyAndStart(retryHost, [retryHost, departing]);
  const oldId = await retryHost.page.evaluate(() => __countdownLog.countdowns.at(-1).message.countdownId);
  await departing.close();
  await retryHost.page.waitForFunction(() => __countdownLog.lobbies.at(-1)?.countdownActive === false, { timeout });
  await retryHost.page.waitForFunction(() => !__rts.rendererPreparationSlot.current, { timeout });
  assert.equal(await retryHost.page.evaluate(() => __countdownLog.starts.length), 0, "canceled preparation never starts");
  await retryHost.page.evaluate(oldId => {
    __rts.net.matchLoadReady(oldId);
    __rts.net.addAi();
  }, oldId);
  await retryHost.page.waitForFunction(() => __countdownLog.lobbies.at(-1)?.players.some(player => player.isAi), { timeout });
  await retryHost.page.evaluate(() => { __countdownLog.countdowns = []; __countdownLog.ready = []; });
  await readyAndStart(retryHost, [retryHost]);
  const retry = await inspectStarted(retryHost);
  assert.notEqual(retry.countdown.message.countdownId, oldId, "retry uses a fresh preparation generation");
  const oldWorkers = await retryHost.page.evaluate(() => __countdownWorkers.slice(0, -1).every(record => record.terminated));
  assert.equal(oldWorkers, true, "canceled preparation leaves no old render worker");
  await retryHost.close();
  fs.writeFileSync(path.join(output, "summary.json"), JSON.stringify({ status: "passed", evidence }, null, 2));
  console.log(`PASS countdown battlefield browser: two humans, slow assets, solo AI, cancellation/retry\n${output}`);
} catch (error) {
  const clients = await Promise.all(sessions.map(async session => ({ name: session.name, errors: session.errors,
    assetGate: { heldAt: session.assetGate.heldAt, releasedAt: session.assetGate.releasedAt },
    browser: await session.page.evaluate(() => ({ log: __countdownLog,
      warmupFailures: __rtsDebug.events("warmupFailed"),
      renderWorker: globalThis.__rtsRenderWorkerStats,
      slot: __rts.rendererPreparationSlot.current ? { acknowledged: __rts.rendererPreparationSlot.current.acknowledged,
        battlefield: __rts.rendererPreparationSlot.current.battlefield,
        ready: __rts.rendererPreparationSlot.current.preparation?.battlefield?.ready } : null,
      workers: __countdownWorkers.map(worker => ({ ...worker, presentations: worker.presentations.slice(-3) })),
      toast: document.getElementById("toast")?.textContent })).catch(() => null) })));
  fs.writeFileSync(path.join(output, "summary.json"), JSON.stringify({ status: "failed", error: error.stack, evidence, clients }, null, 2));
  console.error("Countdown failure diagnostics:", JSON.stringify(clients.map(client => ({
    name: client.name, errors: client.errors, assetGate: client.assetGate,
    warmupFailures: client.browser?.warmupFailures,
    rendererError: client.browser?.renderWorker?.lastError,
    rendererErrorCode: client.browser?.renderWorker?.lastErrorCode,
    rendererErrorStack: client.browser?.renderWorker?.lastErrorStack,
    workerTiming: { update: client.browser?.renderWorker?.workerUpdateMs,
      present: client.browser?.renderWorker?.workerPresentMs,
      inFlightAgeMs: client.browser?.renderWorker?.inFlightAgeMs },
    workers: client.browser?.workers.map(worker => ({ terminated: worker.terminated,
      messages: worker.messages.slice(-3), presentations: worker.presentations.map(frame => ({
        frameId: frame.frameId, ready: frame.readiness?.ready,
        workerUpdateMs: frame.workerUpdateMs, workerPresentMs: frame.workerPresentMs,
      })) })),
  })), null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await Promise.allSettled(sessions.map(session => session.close()));
  await browser.close();
}
