// Headless client smoke test. Drives the real client in headless Chrome and asserts it
// loads, renders the PixiJS scene, and that the full UI command loop works end-to-end:
// lobby -> ready -> start -> render -> box-select -> worker build card (with Pump Jack in the
// former Depot slot) -> train-card rendering.
// Fails on ANY console/page error.
//
// Requires a local Chrome. `tests/run-all.sh` installs the repository-owned puppeteer-core
// dependency through the shared lockfile-keyed cache before running this script:
//   tests/run-all.sh --no-rust
//   node tests/client_smoke.mjs        (server must be running on :8081)
// Env: RTS_URL (default http://127.0.0.1:8081/), CHROME (path to a Chrome/Chromium binary).
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE_URL = process.env.RTS_URL || "http://127.0.0.1:8081/";
const TEST_URL = (() => {
  const url = new URL(BASE_URL);
  url.searchParams.set("rtsNoAutoPointerLock", "1");
  return url.href;
})();
const CHROME = process.env.CHROME ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const consoleErrors = [];
const responseErrors = [];
const pageErrors = [];
let failures = 0;
const VERBOSE = !!process.env.RTS_VERBOSE;
const ok = (c, m) => { if (!c) { console.log("  FAIL " + m); failures++; } else if (VERBOSE) { console.log("  PASS " + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "rts-chrome-"));

function recordRequestFailure(request) {
  const url = request.url();
  const reason = request.failure()?.errorText || "unknown reason";
  if (url.includes("favicon")) return;
  // Lobby teardown and forced refresh deliberately cancel the previous list fetch.
  if (request.method() === "GET" && new URL(url).pathname === "/api/lobbies"
      && reason === "net::ERR_ABORTED") return;
  consoleErrors.push(`requestfailed: ${url} (${reason})`);
}

function lobbyMapConfirmed(mapName) {
  return window.__rts.lobby._selectedMap === mapName &&
    document.querySelector("#lobby-map-trigger")?.textContent?.includes(mapName);
}

// Hold actual server replies until we have checked the optimistic label. This
// deterministically covers the late previous-map reply that used to cancel Chokes.
async function selectConfirmedLobbyMap(page, mapName) {
  await page.evaluate(() => {
    const lobby = window.__rts.lobby;
    const original = lobby._renderLobby;
    const queued = [];
    lobby._renderLobby = (message) => queued.push(message);
    window.__smokeMapConfirmation = {
      queued,
      release() {
        lobby._renderLobby = original;
        for (const message of queued) original.call(lobby, message);
        delete window.__smokeMapConfirmation;
      },
    };
  });
  try {
    await page.click(`.lobby-map-option[data-map-name="${mapName}"]`);
    await page.waitForFunction((name) =>
      window.__smokeMapConfirmation.queued.some((message) => message.map === name),
    { timeout: 5000 }, mapName);
    ok(await page.evaluate((name) =>
      document.querySelector("#lobby-map-trigger")?.textContent?.includes(name), mapName),
    `MAP: ${mapName} label updates before server confirmation`);
    ok(!await page.evaluate(lobbyMapConfirmed, mapName),
      `MAP: ${mapName} optimistic label cannot satisfy the confirmation wait`);
  } finally {
    await page.evaluate(() => window.__smokeMapConfirmation?.release());
  }
  await page.waitForFunction(lobbyMapConfirmed, { timeout: 5000 }, mapName);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  // Allow shared-runner startup contention without relaxing gameplay assertions.
  timeout: 60000,
  args: ["--no-sandbox", "--window-size=1440,900", `--user-data-dir=${chromeProfileDir}`],
  defaultViewport: { width: 1440, height: 900 },
});

try {
  const page = await browser.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("requestfailed", recordRequestFailure);
  page.on("response", (response) => {
    const status = response.status();
    if (status < 400 || response.url().includes("favicon")) return;
    responseErrors.push(`${status}: ${response.url()}`);
  });

  await page.goto(TEST_URL, { waitUntil: "networkidle2", timeout: 15000 });
  await page.waitForSelector("#lobby-screen", { visible: true, timeout: 5000 });
  ok(true, "lobby screen visible on load");
  const discordBadge = await page.evaluate(() => {
    const badge = document.getElementById("discord-invite-badge");
    return {
      visible: !!badge && getComputedStyle(badge).display !== "none",
      href: badge?.href || "",
      target: badge?.target || "",
      label: badge?.getAttribute("aria-label") || "",
    };
  });
  ok(
    discordBadge.visible &&
      discordBadge.href === "https://discord.gg/v4jR3JbH" &&
      discordBadge.target === "_blank" &&
      /Join the Bewegungskrieg Discord server/.test(discordBadge.label),
    "pre-game shell exposes the Discord invite badge",
  );
  ok(await page.evaluate(() => !window.PIXI), "main thread does not load the Pixi runtime");
  ok(await page.evaluate(() => !!document.querySelector("#lobby-browser")),
    "pre-join lobby browser is visible on first paint");

  await page.click("#lobby-name", { clickCount: 3 });
  await page.type("#lobby-name", "Solo");
  await page.evaluate(() => {
    const room = "client-smoke-" + Date.now();
    window.__rts.lobby.elRoom.value = room;
    window.__rts.lobby._join();
  });
  await page.waitForFunction(() => document.querySelector("#lobby-players")?.children.length >= 1, { timeout: 5000 });
  ok(true, "joined room; lobby player list populated");
  await page.click("#lobby-name", { clickCount: 3 });
  await page.type("#lobby-name", "Renamed Solo");
  await page.waitForFunction(
    () => Array.from(document.querySelectorAll("#lobby-players .player-name"))
      .some((el) => el.textContent === "Renamed Solo"),
    { timeout: 5000 },
  );
  ok(true, "editing the joined lobby name updates the authoritative roster");
  await page.evaluate(() => document.fonts.ready);
  const teamUi = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll("#lobby-players .team-row"));
    const seat = document.querySelector("#lobby-players .lobby-seat");
    return {
      teamRows: rows.map((row) => row.textContent || ""),
      newTeamRows: rows.filter((row) => row.classList.contains("is-new-team")).length,
      draggableSeats: Array.from(document.querySelectorAll("#lobby-players .lobby-seat[draggable='true']")).length,
      hasModeSummary: !!document.querySelector("#lobby-mode-summary"),
      hasTeamMarks: !!document.querySelector("#lobby-players .lobby-team-mark"),
      hasLaunchCopy: /Launch|Ready check/.test(document.querySelector(".lobby-launch-panel")?.textContent || ""),
      mapSelectorInSummary: !!document.querySelector(".lobby-room #lobby-map-selector:not([hidden])"),
      hasNativeMapSelect: !!document.querySelector("select#lobby-map"),
      mapSelectorInSidePanel: !!document.querySelector(".lobby-form #lobby-map-selector"),
      hasSidebarAddAi: !!document.querySelector("#lobby-add-ai"),
      statusText: document.querySelector("#lobby-status")?.textContent || "",
      seatDisplay: seat ? getComputedStyle(seat).display : "",
      hasFactionControl: !!document.querySelector("#lobby-players .player-faction-select, #lobby-players .player-faction-label"),
      hasSeatMeta: !!document.querySelector("#lobby-players .lobby-seat-meta"),
      hasTeamCount: !!document.querySelector("#lobby-players .lobby-team-count"),
      shellColumns: getComputedStyle(document.querySelector(".lobby-shell")).gridTemplateColumns,
      lobbyChatVisible: getComputedStyle(document.querySelector("#lobby-chat-panel")).display === "grid",
      chatDocked: document.querySelector("#lobby-chat-dock > #chat-overlay") != null,
      mapPreviewBeforeDropdown:
        document.querySelector("#lobby-map-selector")?.children[0]?.classList.contains("lobby-map-preview") &&
        document.querySelector("#lobby-map-selector")?.children[1]?.classList.contains("lobby-map-control"),
    };
  });
  ok(teamUi.teamRows.some((text) => /Team/.test(text)) && teamUi.newTeamRows === 1,
    `lobby renders occupied teams plus one new-team row (${teamUi.teamRows.join(" | ")})`);
  ok(!teamUi.teamRows.some((text) => /Command group/.test(text)),
    "lobby team headers omit redundant command group copy");
  ok(!teamUi.teamRows.some((text) => /Allied command|Opposing command/.test(text)),
    "lobby team headers omit old Allied/Opposing command copy");
  ok(teamUi.draggableSeats >= 1, `host lobby seats are draggable (${teamUi.draggableSeats})`);
  ok(!teamUi.hasModeSummary && !teamUi.hasLaunchCopy && !teamUi.statusText,
    "lobby omits mode summary, launch header copy, and room/player status text");
  ok(!teamUi.mapSelectorInSummary && teamUi.mapSelectorInSidePanel && !teamUi.hasNativeMapSelect,
    "host custom map selector lives in the right-side match setup controls");
  ok(!teamUi.hasSidebarAddAi, "lobby keeps Add AI contextual to the team roster");
  ok(!teamUi.hasTeamMarks && teamUi.seatDisplay === "grid",
    `lobby teams have no color marks and player rows align with grid (${teamUi.seatDisplay})`);
  ok(teamUi.hasFactionControl && !teamUi.hasSeatMeta && !teamUi.hasTeamCount,
    "dense local roster includes the faction control while omitting seat metadata and team count badges");
  ok(teamUi.lobbyChatVisible && teamUi.chatDocked && teamUi.shellColumns.split(" ").length === 3,
    `joined desktop lobby uses roster, setup, and chat columns (${teamUi.shellColumns})`);
  ok(teamUi.mapPreviewBeforeDropdown,
    "map preview and creator credit render above the dropdown");

  const replayMasthead = await page.evaluate(() => {
    const room = document.querySelector("#lobby-room-display");
    const logo = document.querySelector(".logo");
    room.textContent = `__match_replay__:${"1acd263ae26c24bf65410ebdf01ae1bf".repeat(3)}`;
    const logoStyle = getComputedStyle(logo);
    return {
      logoHeight: logo.getBoundingClientRect().height,
      logoLineHeight: parseFloat(logoStyle.lineHeight),
      roomClientWidth: room.clientWidth,
      roomScrollWidth: room.scrollWidth,
      roomHeight: room.getBoundingClientRect().height,
    };
  });
  ok(replayMasthead.logoHeight <= replayMasthead.logoLineHeight * 1.5,
    "joined lobby keeps the Bewegungskrieg logo on one line");
  ok(replayMasthead.roomScrollWidth > replayMasthead.roomClientWidth
    && replayMasthead.roomHeight < 40,
  "long replay room IDs truncate to one masthead line");

  await page.type("#chat-input", "Lobby ready");
  await page.click("#chat-send");
  await page.waitForFunction(
    () => Array.from(document.querySelectorAll("#chat-messages .chat-message"))
      .some((line) => line.textContent?.includes("Lobby ready")),
    { timeout: 5000 },
  );
  ok(true, "lobby chat sends through the room and renders in the docked panel");

  await page.click("#lobby-map-trigger");
  await page.hover('.lobby-map-option[data-map-name="Schone Tage"]');
  await page.waitForFunction(() => {
    const image = document.querySelector(".lobby-map-preview img");
    return image?.getAttribute("src")?.endsWith("/assets/map-previews/schone-tage.jpg")
      && image.complete && image.naturalWidth === 512 && image.naturalHeight === 512;
  }, { timeout: 5000 });
  const mapPreview = await page.evaluate(() => ({
    name: document.querySelector(".lobby-map-preview figcaption strong")?.textContent || "",
    author: document.querySelector(".lobby-map-preview figcaption span")?.textContent || "",
    src: document.querySelector(".lobby-map-preview img")?.getAttribute("src") || "",
  }));
  ok(mapPreview.name === "Schone Tage" && mapPreview.author === "Created by oti"
    && mapPreview.src.endsWith("/assets/map-previews/schone-tage.jpg"),
  `map hover shows the authoritative preview and creator (${JSON.stringify(mapPreview)})`);
  await selectConfirmedLobbyMap(page, "Schone Tage");
  ok(true, "custom map option updates through the authoritative lobby selection");
  await page.click("#lobby-map-trigger");
  await selectConfirmedLobbyMap(page, "Chokes");
  await page.waitForFunction(() => {
    const image = document.querySelector(".lobby-map-preview img");
    return image?.getAttribute("src")?.endsWith("/assets/map-previews/chokes.jpg")
      && image.complete
      && image.naturalWidth === 512
      && image.naturalHeight === 512;
  }, { timeout: 5000 });
  ok(true, "selected archived map preview finishes loading before the lobby transition");

  await page.click("#lobby-ready");
  await page.waitForFunction(() => { const b = document.querySelector("#lobby-start"); return b && !b.disabled; }, { timeout: 5000 });
  ok(true, "Start enabled after readying up");
  await page.click("#lobby-start");
  await page.waitForFunction(() => { const g = document.getElementById("game-screen"); return g && !g.hidden; }, { timeout: 30000 });
  ok(true, "game screen shown after start");
  ok(
    await page.evaluate(() => getComputedStyle(document.getElementById("discord-invite-badge")).display === "none"),
    "Discord invite badge stays out of the game screen",
  );

  await page.waitForSelector("#viewport canvas", { timeout: 5000 });
  await page.waitForFunction(() => window.__rtsRenderWorkerStats?.backendInfo?.backend === "webgl", { timeout: 5000 });
  const workerBackend = await page.evaluate(() => window.__rtsRenderWorkerStats);
  ok(workerBackend.mode === "pixi-webgl-module-worker" && workerBackend.backendInfo.pixiVersion === "8.19.0",
    `sole Pixi module worker owns WebGL (v${workerBackend.backendInfo.pixiVersion})`);
  const pixiAnnulus = await page.evaluate(async () => {
    const [{ PIXI_WORKER_URL }, { drawFacingWedge }] = await Promise.all([
      import("/src/renderer/worker_environment.js"),
      import("/src/renderer/shared.js"),
    ]);
    const pixi = await import(PIXI_WORKER_URL);
    const canvas = document.createElement("canvas");
    const app = new pixi.Application();
    try {
      await app.init({
        canvas,
        width: 256,
        height: 256,
        preference: "webgl",
        autoStart: false,
        antialias: false,
        backgroundAlpha: 0,
      });
      const graphics = new pixi.Graphics();
      app.stage.addChild(graphics);
      drawFacingWedge(graphics, 128, 128, 90, 0, Math.PI * 2, 0x8eb7ff, 0.35, 0.7, 40);
      app.render();
      const gl = app.renderer.gl;
      const center = new Uint8Array(4);
      const band = new Uint8Array(4);
      gl.readPixels(128, 128, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, center);
      gl.readPixels(188, 128, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, band);
      return { rendered: true, centerAlpha: center[3], bandAlpha: band[3] };
    } catch (error) {
      return { rendered: false, error: error?.stack || error?.message || String(error) };
    } finally {
      app.destroy();
    }
  });
  ok(
    pixiAnnulus.rendered && pixiAnnulus.centerAlpha === 0 && pixiAnnulus.bandAlpha > 0,
    pixiAnnulus.rendered
      ? `Pixi full-circle mortar range preserves a transparent dead zone (center=${pixiAnnulus.centerAlpha}, band=${pixiAnnulus.bandAlpha})`
      : `Pixi full-circle mortar range renders without a worker-stopping geometry error (${pixiAnnulus.error})`,
  );
  const canvas = await page.evaluate(() => { const c = document.querySelector("#viewport canvas"); return c ? { w: c.width, h: c.height } : null; });
  ok(canvas && canvas.w > 0 && canvas.h > 0, `canvas mounted and sized (${canvas?.w}x${canvas?.h})`);

  await page.waitForFunction(() =>
    parseInt(document.getElementById("res-steel")?.textContent, 10) >= 50,
  { timeout: 5000 });
  const hud = await page.evaluate(() => ({
    m: document.getElementById("res-steel")?.textContent,
    s: document.getElementById("res-supply")?.textContent,
    gameTime: document.getElementById("game-timer")?.textContent,
    apm: document.getElementById("apm-counter")?.textContent,
  }));
  ok(parseInt(hud.m, 10) >= 50, `HUD shows steel (${hud.m})`);
  ok(/\d+\s*\/\s*\d+/.test(hud.s || ""), `HUD shows supply (${hud.s})`);
  ok(/^\d{2}:\d{2}$/.test(hud.gameTime || "") && hud.gameTime !== "00:00",
    `HUD game timer is visible and advancing (${hud.gameTime})`);
  ok(/^\d+$/.test(hud.apm || ""), `HUD APM counter is visible as a raw number (${hud.apm})`);

  const own = await page.evaluate(() => {
    const s = window.__rts.match.state, es = s.entitiesInterpolated(1).filter((e) => e.owner === s.playerId);
    return {
      resourceDepot: es.filter((e) => e.kind === "resource_depot").length,
      workers: es.filter((e) => e.kind === "worker").length,
      steelMines: es.filter((e) => e.kind === "steel_mine").length,
      completedSteelMines: es.filter((e) => e.kind === "steel_mine" && e.buildProgress == null).length,
    };
  });
  ok(
    own.resourceDepot === 1 && own.workers === 1 && own.completedSteelMines >= 6 && own.steelMines >= 6,
    `client sees own Resource Depot + Engineer + at least 6 completed Steel Mines as automatic production advances (${JSON.stringify(own)})`,
  );

  // Assert the initial economy above before the accelerated server can deplete
  // its starting mines during the experimental renderer's first-scene bake.
  // A mounted canvas/backend is not a presented scene. The experimental cliff
  // bake is a known load-time cost; isolate that bounded startup wait from the
  // unchanged 10s camera-response assertion below.
  const firstSceneStartedAt = Date.now();
  await page.waitForFunction(() => window.__rts.match.input.selectionScene?.frameId > 0,
    { timeout: 300000 }).catch(async error => {
    const startup = await page.evaluate(() => ({
      worker: window.__rtsRenderWorkerStats,
      frameId: window.__rts.match.input.selectionScene?.frameId ?? 0,
    }));
    throw new Error(`First rendered scene did not become ready: ${JSON.stringify({
      startup, consoleErrors, pageErrors, responseErrors,
    })}`, { cause: error });
  });
  console.log(`Client first-scene startup: ${Date.now() - firstSceneStartedAt}ms`);

  await page.waitForFunction(() => {
    const wasm = window.__rtsPredictionDebug?.wasm;
    return wasm?.ready || wasm?.disabledReason;
  }, { timeout: 5000 }).catch(() => {});
  const predictionSmoke = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const wasm = window.__rtsPredictionDebug?.wasm || null;
    if (!wasm?.ready) return { ready: false, reason: wasm?.disabledReason || "not-ready" };
    const worker = s.entitiesInterpolated(1, { includePrediction: false })
      .find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!worker) return { ready: true, worker: false };
    m.clientIntent.closeCommandCardMenu();
    s.setSelection([worker.id]);
    const before = { x: worker.x, y: worker.y };
    const issued = m.commandIssuer.issueCommand({
      c: "move",
      units: [worker.id],
      x: worker.x + 180,
      y: worker.y,
    });
    // Emulate three visual ticks without waiting long enough for the server echo.
    m.predictionAdapter.lastAdvanceAt -= 100;
    m.advancePredictionVisual();
    const predicted = s.entitiesInterpolated(1).find((e) => e.id === worker.id);
    const authoritative = s.entitiesInterpolated(1, { includePrediction: false }).find((e) => e.id === worker.id);
    return {
      ready: true,
      worker: true,
      issued,
      before,
      predicted: predicted ? { x: predicted.x, y: predicted.y } : null,
      authoritative: authoritative ? { x: authoritative.x, y: authoritative.y } : null,
      debug: window.__rtsPredictionDebug,
    };
  });
  ok(
    !predictionSmoke.ready || (
      predictionSmoke.worker &&
      predictionSmoke.issued?.predicted &&
      predictionSmoke.predicted?.x > predictionSmoke.before.x &&
      predictionSmoke.authoritative?.x === predictionSmoke.before.x
    ),
    predictionSmoke.ready
      ? `PREDICTION: owned move advances before authoritative echo (before=${predictionSmoke.before?.x}, predicted=${predictionSmoke.predicted?.x}, authoritative=${predictionSmoke.authoritative?.x}, issued=${JSON.stringify(predictionSmoke.issued)}, wasm=${JSON.stringify(predictionSmoke.debug?.wasm)})`
      : `PREDICTION: WASM adapter unavailable for smoke (${predictionSmoke.reason})`,
  );

  const predictionOffSmoke = await page.evaluate(() => {
    const app = window.__rts, m = app.match, s = m.state;
    app.setPredictionEnabled(false);
    const worker = s.entitiesInterpolated(1, { includePrediction: false })
      .find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!worker) return { worker: false };
    const issued = m.commandIssuer.issueCommand({
      c: "move",
      units: [worker.id],
      x: worker.x,
      y: worker.y + 96,
    });
    return {
      worker: true,
      issued,
      enabled: m.prediction.enabled,
      pending: m.prediction.pendingCommandCount,
    };
  });
  ok(
    predictionOffSmoke.worker &&
      predictionOffSmoke.enabled === false &&
      predictionOffSmoke.issued?.sent &&
      Number.isInteger(predictionOffSmoke.issued?.clientSeq) &&
      predictionOffSmoke.issued.clientSeq > 0 &&
      predictionOffSmoke.issued?.predicted === false &&
      predictionOffSmoke.pending === 0,
    `PREDICTION OFF: command sends sequenced authoritative order (seq=${predictionOffSmoke.issued?.clientSeq}, pending=${predictionOffSmoke.pending})`,
  );

  // Interpolation must be live: GameState exposes recv timestamps so alpha isn't pinned to 1.
  const interp = await page.evaluate(() => {
    const s = window.__rts.match.state;
    return { prev: typeof s.prevRecvTime, curr: typeof s.currRecvTime,
             distinct: s.prevRecvTime != null && s.currRecvTime != null && s.prevRecvTime !== s.currRecvTime };
  });
  ok(interp.curr === "number" && interp.prev === "number" && interp.distinct,
     `INTERP: GameState exposes two distinct recv timestamps (prev=${interp.prev}, curr=${interp.curr})`);

  const vp = await page.$("#viewport");
  const box = await vp.boundingBox();
  // Finish the movement setup before testing selection against a stable target.
  const stopWorkerSeq = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const worker = s.entitiesInterpolated(1).find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!worker) throw new Error("box-select requires the starting worker");
    const issued = m.commandIssuer.issueCommand({ c: "stop", units: [worker.id] });
    if (!issued.sent) throw new Error("box-select worker stop must reach the server");
    return issued.clientSeq;
  });
  await page.waitForFunction((seq) => window.__rts.match.prediction.latestAckSeq >= seq,
    { timeout: 3000 }, stopWorkerSeq);
  // Use the live worker position: earlier prediction checks move it, and the
  // bottom HUD overlays the viewport. A fixed viewport-wide drag can hit that
  // HUD or miss every unit depending on server/browser timing.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const boxSelectWorker = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const worker = s.entitiesInterpolated(1).find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!worker) throw new Error("box-select requires the starting worker");
    m.camera.centerOn(worker.x, worker.y);
    m.clientIntent.closeCommandCardMenu();
    s.setSelection([]);
    const frameId = m.input.selectionScene?.frameId ?? 0;
    return { id: worker.id, frameId, camera: m.camera.projectionSnapshot().camera };
  });
  // Default-on experimental art may not have presented a scene yet on CI.
  // The captured frame ID uses zero until that first scene exists.
  // Still require a newer frame at the exact requested camera before interacting.
  await page.waitForFunction(({ frameId, camera }) => {
    const scene = window.__rts.match.input.selectionScene;
    return scene?.frameId > frameId && JSON.stringify(scene.projection.camera) === JSON.stringify(camera);
  }, { timeout: 10000 }, boxSelectWorker).catch(async error => {
    const presented = await page.evaluate(() => ({
      currentCamera: window.__rts.match.camera.projectionSnapshot().camera,
      presentedCamera: window.__rts.match.input.selectionScene?.projection.camera,
      presentedFrameId: window.__rts.match.input.selectionScene?.frameId,
    }));
    throw new Error(`Box-select camera presentation did not settle: ${JSON.stringify({
      requested: boxSelectWorker, presented, consoleErrors, pageErrors, responseErrors,
    })}`, { cause: error });
  });
  const drag = await page.evaluate((id) => {
    const scene = window.__rts.match.input.selectionScene;
    const proxy = scene.proxies.find((entity) => entity.id === id);
    if (!proxy) throw new Error("box-select worker must be in the presented scene");
    const point = scene.projection.project(proxy.anchor);
    const rect = document.getElementById("viewport").getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, boxSelectWorker.id);
  for (const offset of [-60, 60]) {
    const hitsViewport = await page.evaluate(({ x, y }) =>
      !!document.elementFromPoint(x, y)?.closest("#viewport"),
    { x: drag.x + offset, y: drag.y + offset });
    if (!hitsViewport) throw new Error("box-select drag must stay clear of HUD overlays");
  }
  await page.mouse.move(drag.x - 60, drag.y - 60);
  await page.mouse.down();
  await page.mouse.move(drag.x + 60, drag.y + 60, { steps: 10 });
  await page.mouse.up();
  await page.waitForFunction((id) => window.__rts.match.state.selection.has(id),
    { timeout: 3000 }, boxSelectWorker.id);
  ok(true, "box-select selected the own worker through real pointer input");

  const engineerSelected = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const engineer = s.entitiesInterpolated(1)
      .find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!engineer) return false;
    s.setSelection([engineer.id]);
    m.hud.update();
    return true;
  });
  ok(engineerSelected, "selected the starting Engineer");
  // Exercise native capture and the live frame loop without moving the build-test unit.
  const minimapBox = await (await page.$("#minimap")).boundingBox();
  await page.evaluate(() => {
    const interaction = window.__rts.match.commandInteraction;
    window.__minimapCommands = [];
    window.__minimapIssue = interaction.issueCommand;
    interaction.issueCommand = (command) => window.__minimapCommands.push(command);
  });
  for (const attack of [false, true]) {
    await page.evaluate((armed) => {
      const intent = window.__rts.match.clientIntent;
      if (armed) intent.beginCommandTarget("attack");
      else intent.endCommandTarget();
    }, attack);
    const button = attack ? "left" : "right";
    const x = minimapBox.x + minimapBox.width * 0.25;
    const y = minimapBox.y + minimapBox.height * 0.25;
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + minimapBox.width * 0.4, y, { steps: 5 });
    await page.mouse.move(x + minimapBox.width * 0.4, y + minimapBox.height * 0.3, { steps: 5 });
    await sleep(100);
    ok(await page.evaluate(() => window.__rts.match.clientIntent.formationMovePreview?.points.length >= 3),
      `MINIMAP: ${attack ? "attack" : "move"} polyline preview survives live frames`);
    await page.mouse.up({ button });
    ok(await page.evaluate((expectedAttack) => {
      const command = window.__minimapCommands.at(-1);
      return command?.c === "formationMove" && !!command.attackMove === expectedAttack && command.points.length >= 3;
    }, attack), `MINIMAP: native ${button} drag issues its formation command`);
  }
  await page.evaluate(() => {
    window.__rts.match.commandInteraction.issueCommand = window.__minimapIssue;
    window.__rts.match.clientIntent.endCommandTarget();
    delete window.__minimapIssue;
    delete window.__minimapCommands;
  });

  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("z");
  ok(
    await page.evaluate(() => window.__rts.match.clientIntent.commandCardMode === "workerBuild"),
    "worker build hotkey opened the build submenu",
  );
  await page.waitForSelector('#command-card button[data-command-id="kriegsia.build.resource_depot"]');
  const engineerBuildCard = await page.evaluate(() => ({
    hasDepotButton: !!document.querySelector('#command-card button[data-command-id="kriegsia.build.resource_depot"]'),
    hasPumpJackButton: !!document.querySelector('#command-card button[data-command-id="kriegsia.build.pump_jack"]'),
    commandIds: [...document.querySelectorAll('#command-card button[data-command-id]')]
      .map((button) => button.dataset.commandId),
  }));
  ok(
    engineerBuildCard.hasDepotButton && engineerBuildCard.hasPumpJackButton,
    `BUILD: Engineer constructs bases and manual Pump Jacks (${JSON.stringify(engineerBuildCard)})`,
  );

  ok(!engineerBuildCard.commandIds.some((id) =>
    ["kriegsia.build.engineering_complex", "kriegsia.build.steelworks", "kriegsia.build.factory"].includes(id)),
    "BUILD: advanced structures are absent from the basic menu");
  await page.keyboard.press("Escape");
  await page.waitForSelector('#command-card button[data-command-id="worker.advancedBuildMenu"]');
  await page.keyboard.press("x");
  await page.waitForSelector('#command-card button[data-command-id="kriegsia.build.engineering_complex"]');
  ok(await page.evaluate(() => window.__rts.match.clientIntent.commandCardMode === "workerAdvancedBuild"),
    "BUILD: X opens the advanced submenu");
  ok(await page.evaluate(() =>
    ["engineering_complex", "steelworks", "factory"].every((kind) =>
      document.querySelector(`#command-card button[data-command-id="kriegsia.build.${kind}"]`))),
    "BUILD: advanced submenu contains Engineering Complex, Gun Works, and Vehicle Works");
  await page.keyboard.press("c");
  await page.waitForSelector('#command-card button[data-command-id="worker.advancedBuildMenu"]');
  await page.click('#command-card button[data-command-id="worker.advancedBuildMenu"]');
  await page.waitForSelector('#command-card button[data-command-id="kriegsia.build.factory"]');
  await page.keyboard.press("Escape");
  await page.waitForSelector('#command-card button[data-command-id="worker.buildMenu"]');

  const extractorSlots = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const resourceDepot = s.entitiesInterpolated(1)
      .find((e) => e.owner === s.playerId && e.kind === "resource_depot");
    if (!resourceDepot) return null;
    m.clientIntent.closeCommandCardMenu();
    s.setSelection([resourceDepot.id]);
    m.hud.update();
    const steelMine = document.querySelector('#command-card button[data-command-id="kriegsia.train.steel_mine"]');
    const pumpJack = document.querySelector('#command-card button[data-command-id="kriegsia.train.pump_jack"]');
    return {
      steelMineHotkey: steelMine?.dataset.hotkey || null,
      steelMineCost: steelMine?.querySelector(".cmd-cost .c-steel")?.textContent || "",
      steelMineTooltip: steelMine?.querySelector('.cmd-tooltip')?.textContent || "",
      pumpJackHotkey: pumpJack?.dataset.hotkey || null,
      pumpJackCost: pumpJack?.querySelector(".cmd-cost .c-steel")?.textContent || "",
      pumpJackTooltip: pumpJack?.querySelector('.cmd-tooltip')?.textContent || "",
    };
  });
  ok(
    extractorSlots?.steelMineHotkey === "W" &&
      extractorSlots.steelMineCost === "" &&
      extractorSlots.steelMineTooltip.includes("24s") &&
      extractorSlots.pumpJackHotkey === "E" &&
      extractorSlots.pumpJackCost === "" &&
      extractorSlots.pumpJackTooltip.includes("Extracts two oil every 1.3 seconds."),
    `PRODUCTION: Depot shows automatic free W Steel Mine and E Pump Jack jobs with concise descriptions (${JSON.stringify(extractorSlots)})`,
  );

  const trainBtn = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const resourceDepot = s.entitiesInterpolated(1).find((e) => e.owner === s.playerId && e.kind === "resource_depot");
    if (!resourceDepot) return false;
    m.clientIntent.closeCommandCardMenu();
    s.setSelection([resourceDepot.id]);
    m.hud.update();
    return !!document.querySelector('#command-card [data-hotkey="Q"]');
  });
  ok(trainBtn, "TRAIN CARD: selecting the Resource Depot shows a Worker train button");
  await page.waitForFunction(() => {
    const match = window.__rts?.match;
    return !match?.progressPredictionEligible || match.predictionAdapter.ready;
  }, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => {
    const state = window.__rts?.match?.state;
    const button = document.querySelector('#command-card button[data-hotkey="Q"]');
    return state?.resources?.steel >= 50 &&
      button &&
      !button.disabled &&
      !button.classList.contains("unaffordable");
  }, { timeout: 10000 });
  await page.click('#command-card button[data-hotkey="Q"]');
  await page.waitForFunction(() => {
    const s = window.__rts.match.state;
    const resourceDepot = s.entityById([...s.selection][0]);
    return resourceDepot?.prodQueue > 0 && resourceDepot.prodProgress >= 0;
  }, { timeout: 6000 });
  const productionBefore = await page.evaluate(() => {
    const match = window.__rts.match;
    const state = match.state;
    const before = state.entityById([...state.selection][0])?.prodProgress ?? 0;
    match.net.off("snapshot", match.onSnapshot);
    return before;
  });
  let productionProgress;
  try {
    // CI software rendering can take longer than 300 ms to present a frame. Wait for
    // the behavior under test while keeping authoritative snapshots disconnected.
    await page.waitForFunction((before) => {
      const match = window.__rts.match;
      const entity = match.state.entityById([...match.state.selection][0]);
      return !match.predictionAdapter.ready ||
        (entity?.progressPredicted === true && entity.prodProgress > before);
    }, { timeout: 5000 }, productionBefore).catch(() => {});
    productionProgress = await page.evaluate((before) => {
      const match = window.__rts.match;
      const entity = match.state.entityById([...match.state.selection][0]);
      return {
        before,
        after: entity?.prodProgress ?? 0,
        predicted: entity?.progressPredicted === true,
        queue: entity?.prodQueue ?? 0,
        prodKind: entity?.prodKind ?? null,
        prodWaiting: entity?.prodWaiting ?? null,
        progressPredictionEligible: match.progressPredictionEligible,
        predictionReady: match.predictionAdapter.ready,
        predictionEnabled: match.prediction.enabled,
        predictionDiagnostics: match.predictionAdapter.diagnostics(),
      };
    }, productionBefore);
  } finally {
    await page.evaluate(() => {
      const match = window.__rts.match;
      match.net.on("snapshot", match.onSnapshot);
    });
  }

  ok(
    productionProgress.queue > 0 && (
      !productionProgress.predictionReady || (
        productionProgress.predicted &&
        productionProgress.after > productionProgress.before
      )
    ),
    `PRODUCTION PROGRESS: selected train bar advances during snapshot gap (${JSON.stringify(productionProgress)})`,
  );

  await page.keyboard.down("Tab");
  await page.waitForFunction(() => !document.getElementById("tab-menu")?.hidden, { timeout: 2000 });
  const initialAutoBuild = await page.evaluate(() => ({
    authoritative: window.__rts.match.state.autoBuild,
    menu: window.__rts.match.tabMenu.status(),
  }));
  ok(
    initialAutoBuild.authoritative?.reserveSteel === 0 &&
      initialAutoBuild.authoritative?.reserveOil === 0 &&
      initialAutoBuild.menu.reservations.steel === 0 &&
      initialAutoBuild.menu.reservations.oil === 0,
    `TAB MENU: new players start with zero resource floors (${JSON.stringify(initialAutoBuild)})`,
  );
  await page.keyboard.press("2");
  await page.keyboard.press("3");
  await page.keyboard.press("4");
  await page.keyboard.press("4");
  await page.keyboard.press("Space");
  await page.evaluate(() => window.__rts.hotkeyProfiles.setActiveProfile("preset.classicRts"));
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () => {
      const settings = window.__rts.match.state.autoBuild;
      return settings?.paused === false &&
        settings.reserveSteel === 100 &&
        settings.reserveOil === 200;
    },
    { timeout: 2000 },
  );
  const tabMenuPrototype = await page.evaluate(() => ({
    ...window.__rts.match.tabMenu.status(),
    repeatConsumed: !window.dispatchEvent(new KeyboardEvent("keydown", {
      code: "Tab",
      repeat: true,
      bubbles: true,
      cancelable: true,
    })),
  }));
  ok(
    tabMenuPrototype.visible &&
      tabMenuPrototype.repeatConsumed &&
      !tabMenuPrototype.paused &&
      tabMenuPrototype.pauseHotkey === "SPC" &&
      tabMenuPrototype.reservations.steel === 100 &&
      tabMenuPrototype.reservations.oil === 200,
    `TAB MENU: held Tab sends authoritative production, pause, and reserve hotkeys (${JSON.stringify(tabMenuPrototype)})`,
  );
  await page.evaluate(() => {
    window.__rts.hotkeyProfiles.setActiveProfile("preset.grid");
    window.__rts.match.tabMenu.render();
  });
  await page.keyboard.up("Tab");
  await page.waitForFunction(() => document.getElementById("tab-menu")?.hidden, { timeout: 2000 });

  const tabMenuButton = await page.$("#tab-menu-button");
  const tabMenuButtonBox = await tabMenuButton?.boundingBox();
  if (!tabMenuButtonBox) throw new Error("Auto-Build menu button is unavailable for pointer hold coverage.");
  await page.mouse.move(
    tabMenuButtonBox.x + tabMenuButtonBox.width / 2,
    tabMenuButtonBox.y + tabMenuButtonBox.height / 2,
  );
  await page.mouse.down();
  await page.waitForFunction(() => !document.getElementById("tab-menu")?.hidden, { timeout: 2000 });
  await page.mouse.up();
  await page.waitForFunction(
    () => document.getElementById("tab-menu")?.hidden && document.getElementById("settings-menu")?.hidden,
    { timeout: 2000 },
  );

  const separatedMenuControls = await page.evaluate(() => {
    const hamburger = document.getElementById("tab-menu-button");
    const settings = document.getElementById("settings-button");
    const hamburgerBox = hamburger?.getBoundingClientRect();
    const settingsBox = settings?.getBoundingClientRect();
    return {
      hamburgerLabel: hamburger?.getAttribute("aria-label"),
      settingsLabel: settings?.getAttribute("aria-label"),
      settingsText: settings?.textContent,
      hamburgerLeft: hamburgerBox?.left,
      settingsLeft: settingsBox?.left,
      settingsTop: settingsBox?.top,
    };
  });
  ok(
    separatedMenuControls.hamburgerLabel === "Open Auto-Build menu" &&
      separatedMenuControls.settingsLabel === "Settings" &&
      separatedMenuControls.settingsText === "⚙" &&
      separatedMenuControls.hamburgerLeft < separatedMenuControls.settingsLeft &&
      separatedMenuControls.settingsTop > 100,
    `MENU CONTROLS: Auto-Build hamburger and bottom-right Settings gear stay distinct (${JSON.stringify(separatedMenuControls)})`,
  );

  await page.click("#settings-button");
  await page.waitForFunction(() => !document.getElementById("settings-menu")?.hidden, { timeout: 2000 });
  await page.click('[data-settings-tab="hotkeys"]');
  await page.click("#hotkey-clone-profile");
  await page.click('#hotkey-command-card-preview [data-command-id="unit.move"]');
  await page.keyboard.press("b");
  await page.waitForFunction(() => {
    const save = document.getElementById("hotkey-save-profile");
    return save && !save.disabled;
  }, { timeout: 2000 });
  await page.click("#hotkey-save-profile");
  await page.waitForFunction(() => window.__rts?.hotkeyProfiles?.getActiveProfile?.()?.bindings?.["unit.move"] === "KeyB", { timeout: 2000 });
  ok(true, "HOTKEYS: settings editor saved a changed physical Move binding");
  await page.keyboard.press("Escape");
  await sleep(100);
  const afterMenuEscape = await page.evaluate(() => ({
    menuHidden: document.getElementById("settings-menu")?.hidden,
    selected: window.__rts.match.state.selection.size,
  }));
  ok(afterMenuEscape.menuHidden && afterMenuEscape.selected === 1,
     `ESCAPE: closes open settings menu without clearing selection (hidden=${afterMenuEscape.menuHidden}, selected=${afterMenuEscape.selected})`);

  const changedHotkey = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const worker = s.entitiesInterpolated(1).find((e) => e.owner === s.playerId && e.kind === "worker");
    if (!worker) return { worker: false, hotkey: null, target: null };
    m.clientIntent.closeCommandCardMenu();
    s.setSelection([worker.id]);
    m.hud.update();
    return {
      worker: true,
      hotkey: document.querySelector('#command-card [data-command-id="unit.move"]')?.dataset.hotkey || null,
      target: m.clientIntent.commandTarget,
    };
  });
  ok(changedHotkey.worker && changedHotkey.hotkey === "B",
    `HOTKEYS: live command card shows changed Move binding (${changedHotkey.hotkey})`);
  await page.keyboard.press("b");
  await sleep(150);
  ok(await page.evaluate(() => window.__rts.match.clientIntent.commandTarget === "move"),
    "HOTKEYS: changed Move binding activates the live command card");
  await page.keyboard.press("Escape");
  await sleep(100);
  ok(await page.evaluate(() => window.__rts.match.clientIntent.commandTarget == null && window.__rts.match.state.selection.size === 1),
    "HOTKEYS: Escape cancels changed-key Move targeting before gameplay cancel");

  await page.keyboard.press("Escape");
  await sleep(100);
  // Selection changes before the next rendered HUD frame. Wait for the card as well,
  // rather than assuming a loaded CI browser has rendered it within 100 ms.
  await page.waitForFunction(() =>
    window.__rts.match.state.selection.size === 0 &&
    document.querySelectorAll("#command-card .cmd-empty").length === 12 &&
    document.querySelectorAll("#command-card button").length === 0,
  { timeout: 3000 });
  const afterGameplayEscape = await page.evaluate(() => ({
    menuHidden: document.getElementById("settings-menu")?.hidden,
    selected: window.__rts.match.state.selection.size,
    commandCardHidden: document.getElementById("command-card")?.hidden,
    selectionPanelHidden: document.getElementById("selected-panel")?.hidden,
    commandCardDisplay: getComputedStyle(document.getElementById("command-card")).display,
    selectionPanelDisplay: getComputedStyle(document.getElementById("selected-panel")).display,
    commandSlots: document.querySelectorAll("#command-card .cmd-empty").length,
    commandButtons: document.querySelectorAll("#command-card button").length,
  }));
  ok(afterGameplayEscape.menuHidden && afterGameplayEscape.selected === 0,
     `ESCAPE: gameplay cancel clears selection without opening settings (hidden=${afterGameplayEscape.menuHidden}, selected=${afterGameplayEscape.selected})`);
  ok(afterGameplayEscape.commandCardHidden && afterGameplayEscape.selectionPanelHidden &&
     afterGameplayEscape.commandCardDisplay === "none" && afterGameplayEscape.selectionPanelDisplay === "none",
     "SELECTION HUD: clearing selection hides both the selection panel and command card");

  const beforePan = await page.evaluate(() => {
    const m = window.__rts.match, s = m.state;
    const resourceDepot = s.entitiesInterpolated(1).find((e) => e.owner === s.playerId && e.kind === "resource_depot");
    if (resourceDepot) {
      m.clientIntent.closeCommandCardMenu();
      s.setSelection([resourceDepot.id]);
    }
    return {
      x: window.__rts.match.camera.x,
      y: window.__rts.match.camera.y,
      selected: s.selection.size,
    };
  });
  await page.waitForFunction(() =>
    !document.getElementById("command-card").hidden &&
    !document.getElementById("selected-panel").hidden,
  { timeout: 3000 });
  ok(true, "SELECTION HUD: selecting an entity restores both panels");
  await page.keyboard.down("Space");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2 - 80, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await sleep(100);
  const afterPan = await page.evaluate(() => ({
    x: window.__rts.match.camera.x,
    y: window.__rts.match.camera.y,
    selected: window.__rts.match.state.selection.size,
  }));
  ok(afterPan.x !== beforePan.x || afterPan.y !== beforePan.y,
     `CAMERA: Space+drag pans the viewport (${beforePan.x.toFixed(1)},${beforePan.y.toFixed(1)} -> ${afterPan.x.toFixed(1)},${afterPan.y.toFixed(1)})`);
  ok(afterPan.selected === beforePan.selected, "CAMERA: Space+drag does not change selection");

  // Version changes during real gameplay must have no visible effect or navigation.
  const versionWarning = await page.evaluate(async () => {
    const app = window.__rts;
    window.__versionReloads = 0;
    app.versionGuard.reload = () => { window.__versionReloads++; };
    app.versionGuard.observe("smoke-new-server-build");
    app.versionGuard.refresh();
    let probes = 0;
    app.versionGuard.fetchVersion = async () => { probes++; throw new Error("unexpected probe"); };
    await app.versionGuard.check();
    return {
      active: !!app.match?.running,
      reloads: window.__versionReloads,
      notice: !!document.querySelector("#version-mismatch"),
      probes,
      tick: app.match.state.tick,
    };
  });
  ok(versionWarning.active && versionWarning.reloads === 0 && !versionWarning.notice && !versionWarning.probes,
  `VERSION: active game remains untouched (${JSON.stringify(versionWarning)})`);
  await page.waitForFunction((tick) => window.__rts.match.state.tick > tick, {}, versionWarning.tick);
  await page.evaluate(() => window.__rts.onBackToLobby());
  ok(await page.evaluate(() => window.__versionReloads === 1 && !window.__rts.match),
    "VERSION: returning to lobby refreshes once, after match teardown");

  // A disconnected lobby detects changes over HTTP and performs a real browser reload.
  const versionPage = await browser.newPage();
  let versionNavigations = 0;
  versionPage.on("framenavigated", (frame) => { if (frame === versionPage.mainFrame()) versionNavigations++; });
  await versionPage.setRequestInterception(true);
  versionPage.on("request", (request) => {
    if (new URL(request.url()).pathname === "/version") {
      void request.respond({ status: 200, contentType: "text/plain", body: "smoke-deployed-server" });
    } else void request.continue();
  });
  await versionPage.goto(TEST_URL, { waitUntil: "networkidle2", timeout: 15000 });
  await versionPage.waitForFunction(() => window.__rts?.versionGuard?.mismatch &&
    !window.__rts.versionGuard.refreshing, { timeout: 10000 });
  ok(versionNavigations === 2, "VERSION: idle lobby automatically refreshes once without a reload loop");
  ok(await versionPage.evaluate(() => !document.querySelector("#version-mismatch button").disabled &&
    window.__RTS_BUILD__ === document.querySelector('meta[name="rts-client-build"]').content),
  "VERSION: stale reload retains a manual refresh button and immutable client identity");
  await versionPage.close();

  const labVersionPage = await browser.newPage();
  await labVersionPage.goto(new URL("/lab", BASE_URL).href, { waitUntil: "networkidle2", timeout: 15000 });
  await labVersionPage.waitForFunction(() => !!window.__rts?.versionGuard);
  ok(await labVersionPage.evaluate(async () => {
    const guard = window.__rts.versionGuard;
    let reloads = 0, probes = 0;
    guard.reload = () => { reloads++; };
    guard.fetchVersion = async () => { probes++; throw new Error("unexpected probe"); };
    await guard.check();
    guard.observe("smoke-new-server-build");
    guard.refresh();
    return !guard.isLobby() && !document.querySelector("#version-mismatch") && !reloads && !probes;
  }), "VERSION: Lab entry remains untouched by version changes");
  await labVersionPage.close();

  const editorPage = await browser.newPage();
  editorPage.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  editorPage.on("pageerror", (e) => pageErrors.push(e.message));
  editorPage.on("requestfailed", recordRequestFailure);
  editorPage.on("response", (response) => {
    const status = response.status();
    if (status >= 400 && !response.url().includes("favicon")) responseErrors.push(`${status}: ${response.url()}`);
  });
  await editorPage.setViewport({ width: 780, height: 600 });
  const editorUrl = new URL(BASE_URL);
  editorUrl.pathname = "/map-editor";
  editorUrl.search = "";
  await editorPage.goto(editorUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
  await editorPage.waitForFunction(() => document.querySelectorAll(".map-editor-terrain-icon").length === 18, { timeout: 5000 });
  await editorPage.waitForFunction(() => window.__rtsRenderWorkerStats?.surface === "mapEditor"
    && window.__rtsRenderWorkerStats?.backendInfo?.backend === "webgl", { timeout: 5000 });
  const editorUi = await editorPage.evaluate(() => {
    const optionsWindow = document.querySelector(".map-editor-options-window");
    const toolsWindow = document.querySelector(".map-editor-tools-window");
    const layersWindow = document.querySelector(".map-editor-layers-window");
    const panel = toolsWindow?.querySelector(".map-editor-category-content");
    const water = document.querySelector(".map-editor-terrain-button[data-terrain=water]");
    const optionsRect = optionsWindow?.getBoundingClientRect();
    const panelRect = toolsWindow?.getBoundingClientRect();
    const layersRect = layersWindow?.getBoundingClientRect();
    const toolbarRect = document.querySelector(".map-editor-toolbar")?.getBoundingClientRect();
    const layersMoveHandle = layersWindow?.querySelector(".lab-panel-drag-handle");
    layersMoveHandle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    const movedLayersRect = layersWindow?.getBoundingClientRect();
    const noInitialStatus = document.querySelector(".map-editor-status") === null;
    water?.scrollIntoView({ block: "center" });
    const beforeScrollTop = panel?.scrollTop ?? -1;
    water?.click();
    [...document.querySelectorAll(".map-editor-tool-rail button")]
      .find((control) => control.textContent === "Erase")?.click();
    const eraseFromRail = {
      tileActive: document.querySelector(".map-editor-terrain-button[data-terrain=erase]")?.dataset.active,
      activeOperation: [...document.querySelectorAll(".map-editor-tool-rail button")]
        .find((control) => control.getAttribute("aria-pressed") === "true")?.textContent,
      toolTerrain: window.__mapEditor?.viewport?.tool?.terrain,
      eraseFeature: window.__mapEditor?.viewport?.tool?.eraseFeature,
    };
    document.querySelector(".map-editor-terrain-button[data-terrain=erase]")?.click();
    const eraseFromTile = {
      activeOperation: [...document.querySelectorAll(".map-editor-tool-rail button")]
        .find((control) => control.getAttribute("aria-pressed") === "true")?.textContent,
      eraseFeature: window.__mapEditor?.viewport?.tool?.eraseFeature,
    };
    [...document.querySelectorAll(".map-editor-tool-rail button")]
      .find((control) => control.textContent === "Box")?.click();
    const eraseWithBox = {
      tileActive: document.querySelector(".map-editor-terrain-button[data-terrain=erase]")?.dataset.active,
      activeOperation: [...document.querySelectorAll(".map-editor-tool-rail button")]
        .find((control) => control.getAttribute("aria-pressed") === "true")?.textContent,
      shape: window.__mapEditor?.viewport?.tool?.shape,
      eraseFeature: window.__mapEditor?.viewport?.tool?.eraseFeature,
    };
    document.querySelector(".map-editor-terrain-button[data-terrain=water]")?.click();
    const refreshedPanel = document.querySelector(".map-editor-tools-window .map-editor-category-content");
    const floatingChrome = [
      [optionsWindow, "map settings"],
      [layersWindow, "map editor layers"],
      [toolsWindow, "map content palette"],
    ].every(([panelWindow, label]) =>
      panelWindow?.querySelector(".lab-panel-drag-handle")?.getAttribute("aria-label") === `Move ${label} panel`
      && panelWindow?.querySelector(".lab-panel-resize-handle")?.getAttribute("aria-label") === `Resize ${label} panel`
      && Boolean(panelWindow?.querySelector(".lab-panel-collapse")));
    return {
      beforeScrollTop,
      afterScrollTop: refreshedPanel?.scrollTop ?? -1,
      maxScroll: (refreshedPanel?.scrollHeight ?? 0) - (refreshedPanel?.clientHeight ?? 0),
      terrainPreviews: [...document.querySelectorAll(".map-editor-terrain-icon")]
        .map((icon) => ({ width: icon.width, height: icon.height })),
      terrainBrush: (() => {
        const input = document.querySelector("input[aria-label='Terrain brush width in tiles']");
        return input && { type: input.type, min: input.min, max: input.max, value: input.value };
      })(),
      headers: [...document.querySelectorAll(".map-editor-header")]
        .map((header) => header.textContent?.trim() || ""),
      floatingChrome,
      noInitialStatus,
      eraseFromRail,
      eraseFromTile,
      eraseWithBox,
      terrainGroupLabels: [...document.querySelectorAll(".map-editor-tools-window .map-editor-field > span")]
        .map((label) => label.textContent),
      settingsHidden: optionsWindow?.hidden === true,
      panelsDoNotOverlap: [layersRect, panelRect].every(Boolean) &&
        (layersRect.right <= panelRect.left || panelRect.right <= layersRect.left || layersRect.bottom <= panelRect.top || panelRect.bottom <= layersRect.top),
      withinViewport: [layersRect, panelRect].every((rect) => rect &&
        rect.left >= 8 && rect.right <= window.innerWidth - 8 &&
        rect.top >= 8 && rect.bottom <= window.innerHeight - 8),
      belowToolbar: [movedLayersRect, panelRect].every((rect) => rect && toolbarRect && rect.top >= toolbarRect.bottom),
      noHorizontalOverflow: [...document.querySelectorAll(".map-editor-palette, .map-editor-player-picker")]
        .every((node) => node.scrollWidth <= node.clientWidth),
      actionButtons: [...document.querySelectorAll(".map-editor-toolbar button")]
        .map((control) => control.textContent),
      zoom: (() => {
        const section = document.querySelector(".map-editor-toolbar");
        const input = section?.querySelector("input[aria-label='Zoom percentage']");
        return section && input && {
          buttons: [...section.querySelectorAll("button")].map((control) => control.textContent),
          min: input.min,
          max: input.max,
          value: Number(input.value),
        };
      })(),
      layers: [...document.querySelectorAll(".map-editor-layer-toggle")].map((label) => ({
        label: label.querySelector("span")?.textContent || "",
        description: label.querySelector("small")?.textContent || "",
        title: label.title,
        checked: !!label.querySelector("input[type=checkbox]")?.checked,
      })),
      layerPanel: (() => {
        const list = layersWindow?.querySelector(".map-editor-layer-list");
        const toggles = [...list?.querySelectorAll(".map-editor-layer-toggle") || []];
        return layersWindow && list && layersRect && {
          outsideTools: !toolsWindow?.contains(list),
          columns: getComputedStyle(list).gridTemplateColumns.split(" ").length,
          height: layersRect.height,
          maxToggleHeight: Math.max(...toggles.map((toggle) => toggle.getBoundingClientRect().height)),
          movePreservedSize: Math.abs(movedLayersRect.left - layersRect.left - 24) <= 1 &&
            Math.abs(movedLayersRect.width - layersRect.width) <= 1 &&
            Math.abs(movedLayersRect.height - layersRect.height) <= 1,
        };
      })(),
      symmetryTitle: document.querySelector(".map-editor-symmetry-controls")?.title || "",
      symmetryOptions: [...document.querySelectorAll(".map-editor-symmetry-option")].map((option) => ({
        value: option.dataset.symmetry,
        label: option.querySelector(".map-editor-symmetry-option-label")?.textContent || "",
        previews: option.querySelectorAll(".map-editor-symmetry-preview").length,
      })),
      symmetryTrigger: document.querySelector(".map-editor-symmetry-trigger")?.getAttribute("aria-label") || "",
      symmetryMenuOpen: document.querySelector(".map-editor-symmetry-menu")?.matches(":popover-open"),
      symmetryPreview: (() => {
        const preview = document.querySelector(".map-editor-symmetry-preview");
        return preview && {
          label: preview.getAttribute("aria-label"),
          copies: preview.querySelectorAll(".map-editor-symmetry-preview-copy").length,
        };
      })(),
      blankMapWidth: (() => {
        const input = document.querySelector("input[aria-label='Map width']");
        return input && {
          type: input.type,
          value: input.value,
          min: input.min,
          max: input.max,
          width: input.getBoundingClientRect().width,
        };
      })(),
      blankMapHeight: (() => {
        const input = document.querySelector("input[aria-label='Map height']");
        return input && {
          type: input.type,
          value: input.value,
          min: input.min,
          max: input.max,
          width: input.getBoundingClientRect().width,
        };
      })(),
      hasRecipeTextarea: Boolean(document.querySelector("textarea[aria-label='Map recipe JSON']")),
    };
  });
  ok(
    editorUi.headers.some((header) => header.includes("Map settings")) &&
      editorUi.headers.some((header) => header.includes("Layers")) &&
      editorUi.headers.some((header) => header.includes("Palette")) &&
      editorUi.noInitialStatus &&
      editorUi.terrainPreviews.length === 18 &&
      editorUi.terrainPreviews.every((preview) => preview.width > 0 && preview.height > 0) &&
      editorUi.terrainBrush?.type === "number" && editorUi.terrainBrush.min === "1" &&
      editorUi.terrainBrush.max === "31" && editorUi.terrainBrush.value === "1",
    `MAP EDITOR: document settings, visibility, and palette surfaces omit initial status slop and show all 18 terrain previews (headers=${editorUi.headers.join("/")}, previews=${editorUi.terrainPreviews.length})`,
  );
  ok(
    editorUi.eraseFromRail.tileActive === "true" &&
      editorUi.eraseFromRail.activeOperation === "Brush" &&
      editorUi.eraseFromRail.eraseFeature === true &&
      editorUi.eraseFromTile.activeOperation === "Brush" &&
      editorUi.eraseFromTile.eraseFeature === true &&
      editorUi.eraseWithBox.tileActive === "true" &&
      editorUi.eraseWithBox.activeOperation === "Box" &&
      editorUi.eraseWithBox.shape === "box" &&
      editorUi.eraseWithBox.eraseFeature === true,
    `MAP EDITOR: semantic Erase remains armed across Brush and Box application shapes (${JSON.stringify({ rail: editorUi.eraseFromRail, tile: editorUi.eraseFromTile, box: editorUi.eraseWithBox })})`,
  );
  ok(
    editorUi.terrainGroupLabels.includes("Cosmetic") &&
      editorUi.terrainGroupLabels.includes("Features") &&
      !editorUi.terrainGroupLabels.includes("Cosmetic ground") &&
      !editorUi.terrainGroupLabels.includes("Semantic features"),
    `MAP EDITOR: terrain groups use the concise Cosmetic and Features labels (${editorUi.terrainGroupLabels.join(", ")})`,
  );
  ok(
    editorUi.floatingChrome && editorUi.settingsHidden && editorUi.panelsDoNotOverlap && editorUi.withinViewport && editorUi.belowToolbar && editorUi.noHorizontalOverflow,
    "MAP EDITOR: the hidden settings sheet and two visible floating panels preserve map workspace, toolbar clearance, and viewport bounds",
  );
  ok(
    ["Fill", "Fit", "−", "+"].every((label) => editorUi.zoom?.buttons.includes(label)) &&
      editorUi.zoom.min === "5" && editorUi.zoom.max === "400" && editorUi.zoom.value > 0,
    `MAP EDITOR: document bar exposes bounded framing, step, and percentage zoom controls (${JSON.stringify(editorUi.zoom)})`,
  );
  await editorPage.evaluate(async () => {
    const response = await fetch("/maps/1v1.json");
    window.__mapEditor.session.loadAuthoredMap(await response.json());
  });
  const previewButton = await editorPage.evaluateHandle(() => [...document.querySelectorAll(".map-editor-toolbar button")]
    .find((button) => button.textContent === "Preview"));
  await previewButton.hover();
  await editorPage.waitForFunction(() => {
    const popover = document.querySelector(".map-editor-minimap-preview");
    const image = popover?.querySelector("img");
    return popover && !popover.hidden && !image?.hidden && image?.src.startsWith("data:image/png;base64,");
  }, { timeout: 15000 });
  ok(true, "MAP EDITOR: hovering Preview presents the authoritative minimap without navigation");
  await editorPage.evaluate(() => {
    window.__mapEditor.minimapPreview.clipboard = {
      async write(items) {
        const blob = await items[0].getType("image/png");
        window.__mapEditorCopiedPreview = { type: blob.type, size: blob.size };
      },
    };
  });
  await previewButton.click();
  await editorPage.waitForFunction(() => document.querySelector(".map-editor-status")?.textContent
    ?.includes("Copied the 2048 px minimap PNG to the clipboard.")
    && window.__mapEditorCopiedPreview?.type === "image/png"
    && window.__mapEditorCopiedPreview?.size > 10_000, { timeout: 15000 });
  ok(true, "MAP EDITOR: clicking Preview copies the 2048 px minimap PNG to the clipboard");
  await previewButton.dispose();
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-toolbar button")]
    .find((button) => button.textContent === "Map settings")?.click());
  const settingsMode = await editorPage.evaluate(() => ({
    settingsVisible: !document.querySelector(".map-editor-options-window")?.hidden,
    paletteHidden: document.querySelector(".map-editor-tools-window")?.hidden,
    layersHidden: document.querySelector(".map-editor-layers-window")?.hidden,
    railHidden: document.querySelector(".map-editor-tool-rail")?.hidden,
    layersButtonDisabled: [...document.querySelectorAll(".map-editor-toolbar button")]
      .find((button) => button.textContent === "Layers")?.disabled,
  }));
  ok(
    settingsMode.settingsVisible && settingsMode.paletteHidden && settingsMode.layersHidden &&
      settingsMode.railHidden && settingsMode.layersButtonDisabled,
    `MAP EDITOR: Map settings temporarily replaces every editing panel instead of overlapping it (${JSON.stringify(settingsMode)})`,
  );
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-toolbar button")]
    .find((button) => button.textContent === "Map settings")?.click());
  ok(
    editorUi.layers.length === 12 && editorUi.layers.every((layer) => layer.checked && layer.description) &&
      editorUi.layers.every((layer) => layer.title === `${layer.label} — ${layer.description}`) &&
      editorUi.layerPanel?.outsideTools && editorUi.layerPanel.columns === 2 &&
      editorUi.layerPanel.height < 210 && editorUi.layerPanel.maxToggleHeight < 32 &&
      editorUi.layerPanel.movePreservedSize &&
      ["Ground, features & bases", "Forest", "Concealment", "No vehicles", "No buildings", "No entrenchment", "Damage reduction", "Slowed movement", "Unwalkable", "Trees", "Gameplay doodads", "Decorative doodads"]
        .every((label) => editorUi.layers.some((layer) => layer.label === label)),
    `MAP EDITOR: compact floating Layers panel exposes twelve independent visibility toggles (${JSON.stringify(editorUi.layerPanel)})`,
  );
  await editorPage.click("input[aria-label='Show Concealment']");
  await editorPage.waitForFunction(() => window.__mapEditor?.viewport?.layerVisibilitySnapshot?.().concealment === false);
  await editorPage.click("input[aria-label='Show Concealment']");
  await editorPage.waitForFunction(() => window.__mapEditor?.viewport?.layerVisibilitySnapshot?.().concealment === true);
  ok(true, "MAP EDITOR: layer checkbox changes reach the live worker presentation path");
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-category-tab")]
    .find((button) => button.textContent === "Zones")?.click());
  const zoneUi = await editorPage.evaluate(() => ({
    effects: [...document.querySelectorAll(".map-editor-overlay-toggle")].map((label) => ({
      label: label.textContent?.trim() || "",
      checked: !!label.querySelector("input[type=checkbox]")?.checked,
    })),
    enabledOperations: [...document.querySelectorAll(".map-editor-tool-rail button:not(:disabled)")]
      .map((button) => button.textContent),
  }));
  ok(
    ["Concealment", "No vehicles", "Damage reduction", "Slowed movement"]
      .every((label) => zoneUi.effects.some((effect) => effect.label === label)) &&
      zoneUi.effects.filter((effect) => effect.checked).map((effect) => effect.label).join(",") === "Concealment" &&
      ["Brush", "Box", "Erase"].every((label) => zoneUi.enabledOperations.includes(label)),
    `MAP EDITOR: Zones separates effect content from compatible operations (${JSON.stringify(zoneUi)})`,
  );
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-category-tab")]
    .find((button) => button.textContent === "Objects")?.click());
  await editorPage.waitForFunction(() => [...document.querySelectorAll(".map-editor-doodad-palette button")]
    .some((button) => button.textContent === "Tank Trap"));
  const objectUi = await editorPage.evaluate(() => ({
    content: [...document.querySelectorAll(".map-editor-doodad-palette button")].map((button) => button.textContent),
    enabledOperations: [...document.querySelectorAll(".map-editor-tool-rail button:not(:disabled)")]
      .map((button) => button.textContent),
  }));
  ok(
    ["Single flowers", "Flower cluster", "Tank Trap"]
      .every((label) => objectUi.content.includes(label)) &&
      ["Oak", "Pine", "Spruce", "Alder"].every((label) => !objectUi.content.includes(label)) &&
      ["Place", "Spray", "Erase"].every((label) => objectUi.enabledOperations.includes(label)),
    `MAP EDITOR: Objects omits raw trees while retaining place/spray/erase for supported doodads (${JSON.stringify(objectUi)})`,
  );
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-category-tab")]
    .find((button) => button.textContent === "Locations")?.click());
  const locationUi = await editorPage.evaluate(() => ({
    clearanceSection: [...document.querySelectorAll(".map-editor-readout")]
      .find((node) => node.textContent === "Bases and starts reserve a passable grass area.")
      ?.closest("fieldset")?.querySelector("legend")?.textContent || "",
    enabledOperations: [...document.querySelectorAll(".map-editor-tool-rail button:not(:disabled)")]
      .map((button) => button.textContent),
  }));
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-category-tab")]
    .find((button) => button.textContent === "Textures")?.click());
  await editorPage.evaluate(() => [...document.querySelectorAll(".map-editor-tool-rail button")]
    .find((button) => button.textContent === "Brush")?.click());
  await editorPage.waitForSelector("input[aria-label='Terrain brush width in tiles']");
  await editorPage.evaluate(() => {
    const input = document.querySelector("input[aria-label='Terrain brush width in tiles']");
    input.value = "7";
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await editorPage.waitForFunction(() => window.__mapEditor?.viewport?.tool?.kind === "terrain"
    && window.__mapEditor.viewport.tool.width === 7);
  ok(true, "MAP EDITOR: terrain brush number controls update the active paint width");
  ok(
    editorUi.actionButtons.includes("Import") &&
      editorUi.actionButtons.includes("Export") &&
      editorUi.actionButtons.includes("Check") &&
      editorUi.actionButtons.includes("Preview") &&
      editorUi.actionButtons.includes("Open in Lab") &&
      !editorUi.actionButtons.includes("Apply recipe JSON") &&
      !editorUi.hasRecipeTextarea &&
      !editorUi.actionButtons.includes("Save on this device") &&
      !editorUi.actionButtons.includes("Load saved map"),
    `MAP EDITOR: materialized map JSON actions omit agent recipe controls (${editorUi.actionButtons.join("/")})`,
  );
  ok(
    editorUi.maxScroll > 0 && editorUi.beforeScrollTop > 0 && editorUi.beforeScrollTop === editorUi.afterScrollTop,
    `MAP EDITOR: selecting terrain keeps sidebar scroll position (${editorUi.beforeScrollTop} -> ${editorUi.afterScrollTop})`,
  );
  ok(
    editorUi.symmetryTitle === "Symmetry applies to terrain, zones, objects, forests, roads, and locations." &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Half-turn (180°)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("3-way rotation (120°, square-grid approximation)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Radial (4-way)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Quadrant mirror (4-way)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Diagonal ↘ (top-left ↔ bottom-right)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Diagonal ↙ (top-right ↔ bottom-left)") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Diagonal ↘ · flipped copy") &&
      editorUi.symmetryOptions.map(({ label }) => label).includes("Diagonal ↙ · flipped copy") &&
      editorUi.symmetryOptions.length === 11 && editorUi.symmetryOptions.every(({ previews }) => previews === 1) &&
      editorUi.symmetryTrigger === "Symmetry: None" && editorUi.symmetryMenuOpen === false &&
      editorUi.symmetryPreview?.label === "No symmetry preview" &&
      editorUi.symmetryPreview.copies === 1 &&
      editorUi.blankMapWidth?.type === "number" &&
      editorUi.blankMapWidth.value === "126" &&
      editorUi.blankMapWidth.min === "16" &&
      editorUi.blankMapWidth.max === "256" &&
      editorUi.blankMapWidth.width <= 80 &&
      editorUi.blankMapHeight?.type === "number" &&
      editorUi.blankMapHeight.value === "126" &&
      editorUi.blankMapHeight.min === "16" &&
      editorUi.blankMapHeight.max === "256" &&
      editorUi.blankMapHeight.width <= 80 &&
      locationUi.clearanceSection === "Start and base locations" &&
      ["Add", "Move", "Remove"].every((label) => locationUi.enabledOperations.includes(label)),
    "MAP EDITOR: symmetry, independent blank-map dimensions, and grass-clearance controls are presented correctly",
  );
  await editorPage.click(".map-editor-symmetry-trigger");
  await editorPage.waitForFunction(() => document.querySelector(".map-editor-symmetry-menu")?.matches(":popover-open"));
  const symmetryMenu = await editorPage.evaluate(() => {
    const menu = document.querySelector(".map-editor-symmetry-menu");
    const rect = menu.getBoundingClientRect();
    menu.scrollTop = menu.scrollHeight;
    return {
      open: menu.matches(":popover-open"),
      overflowY: getComputedStyle(menu).overflowY,
      scrollable: menu.scrollHeight > menu.clientHeight,
      scrolled: menu.scrollTop > 0,
      insideViewport: rect.top >= 0 && rect.bottom <= window.innerHeight,
      topLayerHit: document.elementFromPoint(rect.left + rect.width / 2, rect.top + 8)?.closest(".map-editor-symmetry-menu") === menu,
    };
  });
  ok(
    symmetryMenu.open && symmetryMenu.overflowY === "auto" && symmetryMenu.scrollable && symmetryMenu.scrolled &&
      symmetryMenu.insideViewport && symmetryMenu.topLayerHit,
    `MAP EDITOR: the visual symmetry menu scrolls above overlapping editor chrome (${JSON.stringify(symmetryMenu)})`,
  );
  await editorPage.click(".map-editor-symmetry-option[data-symmetry='diagonalMainFlip']");
  await editorPage.waitForFunction(() => window.__mapEditor?.viewport?.symmetry === "diagonalMainFlip");
  const composedSymmetry = await editorPage.evaluate(() => ({
    mode: window.__mapEditor?.viewport?.symmetry,
    label: document.querySelector(".map-editor-symmetry-trigger .map-editor-symmetry-preview")?.getAttribute("aria-label") || "",
    copies: document.querySelectorAll(".map-editor-symmetry-trigger .map-editor-symmetry-preview-copy").length,
    distinctCopies: new Set([...document.querySelectorAll(".map-editor-symmetry-trigger .map-editor-symmetry-preview-copy")]
      .map((copy) => copy.getAttribute("points"))).size,
  }));
  ok(
    composedSymmetry.mode === "diagonalMainFlip" &&
      composedSymmetry.label === "Main diagonal with flipped partner preview with two copies" &&
      composedSymmetry.copies === 2 && composedSymmetry.distinctCopies === 2,
    `MAP EDITOR: the visual symmetry picker selects a two-copy diagonal with flipped partner (${JSON.stringify(composedSymmetry)})`,
  );
  await editorPage.setViewport({ width: 600, height: 360 });
  const mobileLayers = await editorPage.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
    const body = document.querySelector(".map-editor-layers-body");
    const lastToggle = body?.querySelector(".map-editor-layer-toggle:last-child");
    const layerWindow = document.querySelector(".map-editor-layers-window");
    const layerRect = layerWindow?.getBoundingClientRect();
    const centreHit = layerRect && document.elementFromPoint(
      layerRect.left + layerRect.width / 2,
      layerRect.top + Math.min(layerRect.height / 2, 80),
    );
    const toolbar = document.querySelector(".map-editor-toolbar");
    const workflowButtons = ["Import", "Export", "Check", "Preview", "Open in Lab"]
      .map((label) => [...toolbar?.querySelectorAll("button") || []].find((button) => button.textContent === label));
    if (body) body.scrollTop = body.scrollHeight;
    const bodyRect = body?.getBoundingClientRect();
    const lastRect = lastToggle?.getBoundingClientRect();
    resolve({
      scrollable: body && body.scrollHeight > body.clientHeight && getComputedStyle(body).overflowY === "auto",
      lastToggleReachable: bodyRect && lastRect && lastRect.bottom <= bodyRect.bottom + 1,
      layerHitTest: !!centreHit?.closest?.(".map-editor-layers-window"),
      workflowVisible: workflowButtons.every((button) => button && getComputedStyle(button).display !== "none"),
      toolbarScrollable: toolbar && toolbar.scrollWidth >= toolbar.clientWidth,
    });
  })));
  ok(
    mobileLayers.lastToggleReachable && mobileLayers.layerHitTest && mobileLayers.workflowVisible && mobileLayers.toolbarScrollable,
    `MAP EDITOR: mobile Layers wins hit-testing and every document workflow remains horizontally reachable (${JSON.stringify(mobileLayers)})`,
  );
  await editorPage.close();

  ok(pageErrors.length === 0, `no uncaught page errors (${pageErrors.length})`);
  ok(consoleErrors.length === 0, `no console errors (${consoleErrors.length})`);
  ok(responseErrors.length === 0, `no HTTP error responses (${responseErrors.length})`);
  if (pageErrors.length) console.log("  -- pageErrors:\n" + pageErrors.map((e) => "     " + e).join("\n"));
  if (consoleErrors.length) console.log("  -- consoleErrors:\n" + consoleErrors.slice(0, 12).map((e) => "     " + e).join("\n"));
  if (responseErrors.length) console.log("  -- responseErrors:\n" + responseErrors.slice(0, 12).map((e) => "     " + e).join("\n"));
} finally {
  await browser.close();
}
if (failures > 0) console.log(`\nCLIENT SMOKE: ${failures} FAILURE(S) ❌`);
process.exit(failures === 0 ? 0 : 1);
