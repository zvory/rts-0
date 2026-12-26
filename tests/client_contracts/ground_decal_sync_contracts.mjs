import { soilMaskPixels } from "../../client/src/renderer/churned_ground.js";
import { decodeCompactEvent } from "../../client/src/protocol_snapshot_events.js";
import { KIND_CODE } from "../../client/src/protocol_constants.js";
import { assert } from "./assertions.mjs";
import { GroundDecalSync } from "../../client/src/match_ground_decal_sync.js";
import { GroundDecalBuffer } from "../../client/src/state_ground_decals.js";
import { GroundDecalLayer } from "../../client/src/renderer/decals.js";
import { TrenchDecalLayer } from "../../client/src/renderer/trenches.js";
import { KIND, TERRAIN, msg } from "../../client/src/protocol.js";
import { installFakePixi } from "./pixi_fakes.mjs";

const inlineDecal = (id, overrides = {}) => ({
  id,
  decalClass: "infantry",
  sourceKind: KIND.RIFLEMAN,
  x: 32 + id,
  y: 48,
  owner: 1,
  seed: id,
  ...overrides,
});

assert(
  JSON.stringify(msg.requestGroundDecals(3, 7)) === JSON.stringify({
    t: "requestGroundDecals", requestId: 3, afterRevision: 7,
  }),
  "ground-decal request builder mirrors the reliable wire contract",
);

{
  const buffer = new GroundDecalBuffer();
  const sync = new GroundDecalSync({ state: { groundDecals: buffer } });
  const row = [2, 929, 53, 48, KIND_CODE[KIND.TANK]];
  assert(!decodeCompactEvent(row, 0).quietWreck, "legacy deaths retain explosive wrecks");
  sync.observeSnapshot(1, {
    afterRevision: 0,
    decals: [inlineDecal(21, { decalClass: "scorch", sourceKind: KIND.TANK })],
  }, [decodeCompactEvent([...row, true], 0)]);
  const mark = buffer.peekPending()[0];
  assert(mark.deathEntityId === 929 && mark.quietWreck === true
    && !("quietWreck" in buffer.authoritativeDecals.get(21)),
    "the light-hit cue travels only with the visible tank's live wreck");
}

{
  const requests = [];
  const timers = [];
  const cleared = new Set();
  const buffer = new GroundDecalBuffer();
  const context = { players: [{ id: 1, color: "#4878c8" }], tileSize: 32 };
  const state = {
    groundDecals: buffer,
    applyAuthoritativeGroundDecals: (message) => buffer.applyAuthoritativeBatch(message, context),
    resetAuthoritativeGroundDecals: () => buffer.clear(),
  };
  const sync = new GroundDecalSync({
    net: {
      requestGroundDecals(requestId, afterRevision) {
        requests.push({ requestId, afterRevision });
        return true;
      },
    },
    state,
    retryDelaysMs: [10],
    setTimer(fn, ms) { const id = timers.length; timers.push({ fn, ms }); return id; },
    clearTimer(id) { cleared.add(id); },
  });

  sync.observeSnapshot(2, { afterRevision: 0, decals: [inlineDecal(20)] });
  assert(buffer.authoritativeRevision === 2 && buffer.pendingCount === 1 && requests.length === 0,
    "a contiguous snapshot decal delta advances immediately without repair");
  assert(buffer.peekPending()[0].animateInfantryDeath === false,
    "the initial inline history establishes time without resurrecting old deaths");
  sync.observeSnapshot(2, { afterRevision: 0, decals: [inlineDecal(20)] });
  assert(buffer.pendingCount === 1,
    "a repeated snapshot decal delta is idempotent by stable decal id");
  sync.observeSnapshot(3, {
    afterRevision: 1,
    decals: [inlineDecal(20), inlineDecal(21)],
  }, [{ e: "death", id: 929, kind: KIND.RIFLEMAN, x: 53, y: 48 }]);
  assert(buffer.authoritativeRevision === 3 && buffer.pendingCount === 2,
    "an overlapping covered range advances and queues only the newly learned row");
  assert(buffer.peekPending().find((decal) => decal.id === 21)?.animateInfantryDeath === true,
    "new deaths on later inline snapshots retain transient presentation eligibility");

  assert(buffer.peekPending().find(d => d.id === 21).deathEntityId === 929
    && !("deathEntityId" in buffer.authoritativeDecals.get(21)),
    "the visible event ID only accompanies transient delivery, never durable repair");
  sync.observeSnapshot(70, { afterRevision: 6, decals: [inlineDecal(22)] });
  assert(buffer.authoritativeRevision === 3 && buffer.pendingCount === 3,
    "a forward gap presents entitled recent rows without claiming missing cache coverage");
  assert(requests.length === 1 && requests[0].afterRevision === 3,
    "a forward gap falls back to repair from the last complete cursor");
  assert(buffer.peekPending().find((decal) => decal.id === 22)?.animateInfantryDeath === false,
    "newly discovered historical deaths do not replay without a matching transient death event");
  sync.observeSnapshot(70, { afterRevision: 6, decals: [inlineDecal(22)] });
  assert(requests.length === 1 && buffer.pendingCount === 3,
    "repeated gapped deltas coalesce repair and do not duplicate presentation rows");

  sync.observeSnapshot(70, {
    afterRevision: 3,
    decals: [inlineDecal(22), inlineDecal(23)],
  });
  assert(buffer.authoritativeRevision === 70 && buffer.pendingCount === 4,
    "a later covering delta can satisfy the outstanding repair target");
  assert(sync.outstandingRequestId === null && cleared.has(0),
    "catching up through the fast path cancels the obsolete repair retry");

  sync.reset({ resetPresentation: false });
  sync.observeSnapshot(80, { afterRevision: 70, decals: [inlineDecal(24)] });
  assert(buffer.authoritativeRevision === 0 && buffer.pendingCount === 0,
    "the first queued snapshot after a perspective reset cannot inject old-view inline rows");
  assert(requests.at(-1).afterRevision === 0,
    "perspective replacement still uses correlated repair from zero");
  sync.observeSnapshot(81, { afterRevision: 70, decals: [inlineDecal(25)] });
  assert(buffer.authoritativeRevision === 0 && buffer.pendingCount === 0,
    "all queued old-perspective snapshot tails stay blocked until correlated repair");
  assert(requests.length === 2,
    "additional queued snapshots coalesce behind the perspective repair");
  assert(sync.applyResponse({
    requestId: requests.at(-1).requestId,
    revision: 1,
    decals: [inlineDecal(26)],
  }), "the correlated repair establishes replacement perspective authority");
  assert(buffer.authoritativeRevision === 1 && buffer.pendingCount === 1 &&
    buffer.authoritativeDecals.has(26) && !buffer.authoritativeDecals.has(24) &&
    !buffer.authoritativeDecals.has(25),
  "old-perspective inline rows never enter the replacement cache");
  sync.destroy();
}

{
  const requests = [];
  const buffer = new GroundDecalBuffer();
  const sync = new GroundDecalSync({
    net: {
      requestGroundDecals(requestId, afterRevision) {
        requests.push({ requestId, afterRevision });
        return true;
      },
    },
    state: {
      groundDecals: buffer,
      applyAuthoritativeGroundDecals: (message) => buffer.applyAuthoritativeBatch(message),
      resetAuthoritativeGroundDecals: () => buffer.clear(),
    },
    setTimer() { return 1; },
    clearTimer() {},
  });

  sync.reset();
  sync.observeSnapshot(0);
  assert(requests.length === 1 && requests[0].afterRevision === 0,
    "a zero-revision reset still requests correlated perspective authority");
  sync.observeSnapshot(0);
  assert(sync.outstandingRequestId === requests[0].requestId,
    "repeated zero-revision snapshots cannot cancel the establishing repair");
  sync.observeSnapshot(2, { afterRevision: 0, decals: [inlineDecal(27)] });
  assert(buffer.pendingCount === 0,
    "a later queued old snapshot stays blocked after an initial zero-revision snapshot");
  assert(sync.applyResponse({ requestId: requests[0].requestId, revision: 0, decals: [] }),
    "a zero-revision correlated response settles the replacement perspective");
  sync.destroy();
}

{
  const requests = [];
  const timers = [];
  const cleared = new Set();
  let resets = 0;
  let emptyCompletions = 0;
  let labResultHandler = null;
  let labUnsubscribed = 0;
  const buffer = new GroundDecalBuffer();
  const state = {
    groundDecals: buffer,
    applyAuthoritativeGroundDecals: (message) => buffer.applyAuthoritativeBatch(message, {
      players: [{ id: 1, color: "#4878c8" }],
      tileSize: 32,
    }),
    resetAuthoritativeGroundDecals: () => buffer.clear(),
  };
  const sync = new GroundDecalSync({
    net: {
      requestGroundDecals(requestId, afterRevision) {
        requests.push({ requestId, afterRevision });
        return true;
      },
    },
    state,
    labClient: {
      subscribeResult(handler) {
        labResultHandler = handler;
        return () => { labUnsubscribed += 1; };
      },
    },
    resetPresentation: (action) => {
      if (action === "complete") emptyCompletions += 1;
      else resets += 1;
    },
    retryDelaysMs: [10, 20],
    setTimer(fn, ms) { const id = timers.length; timers.push({ fn, ms }); return id; },
    clearTimer(id) { cleared.add(id); },
  });

  assert(sync.observeSnapshot(3) && requests[0].requestId === 1 && requests[0].afterRevision === 0,
    "a newer snapshot revision requests authoritative changes after the applied revision");
  assert(!sync.observeSnapshot(3) && requests.length === 1,
    "repeated snapshots coalesce while one revision request is outstanding");
  assert(timers[0].ms === 10, "the first lost response uses the bounded retry schedule");
  timers[0].fn();
  assert(requests[1].requestId === 1 && requests[1].afterRevision === 0,
    "a lost authoritative response retries the same correlated request");

  assert(sync.applyResponse({
    t: "groundDecals",
    requestId: 1,
    revision: 3,
    decals: [
      { id: 10, decalClass: "infantry", sourceKind: KIND.RIFLEMAN, x: 32, y: 48, owner: 1, seed: 5 },
      { id: 10, decalClass: "infantry", sourceKind: KIND.RIFLEMAN, x: 32, y: 48, owner: 1, seed: 5 },
    ],
  }), "a valid authoritative delta advances applied state");
  assert(buffer.authoritativeRevision === 3 && buffer.pendingCount === 1,
    "authoritative application advances only from the response and deduplicates decal ids");
  assert(buffer.peekPending()[0].animateInfantryDeath === false,
    "durable repair history cannot resurrect transient infantry death presentation");
  assert(requests.length === 2,
    "a correlated response supersedes the snapshot target that prompted it");

  sync.observeSnapshot(4);
  assert(requests.at(-1).requestId === 2 && requests.at(-1).afterRevision === 3,
    "a later snapshot starts a new request after the applied revision");

  sync.applyResponse({
    t: "groundDecals",
    requestId: 2,
    revision: 3,
    decals: [
      { id: 10, decalClass: "infantry", sourceKind: KIND.RIFLEMAN, x: 32, y: 48, owner: 1, seed: 5 },
      { id: 11, decalClass: "mortarBlast", sourceKind: KIND.MORTAR_TEAM, x: 64, y: 80, owner: 0, seed: 6, radiusTiles: 1 },
    ],
  });
  assert(buffer.authoritativeRevision === 3 && buffer.peekPending().length === 2,
    "overlapping server deltas stamp each authoritative mark once");
  buffer.consumePending();
  assert(buffer.requeueAuthoritative() === 2 && buffer.peekPending().length === 2,
    "normalized authoritative records remain available to repaint a replacement renderer generation");
  assert(buffer.peekPending().every((decal) => decal.animateInfantryDeath === false),
    "replacement generations rebuild durable marks without replaying transient deaths");
  assert(!sync.applyResponse({ requestId: 2, revision: 2, decals: [] }) && buffer.authoritativeRevision === 3,
    "late responses cannot move the applied revision backward");

  labResultHandler({ ok: true, op: "setVision" });
  assert(buffer.authoritativeRevision === 0 && buffer.pendingCount === 0 && resets === 1,
    "Lab perspective changes clear local decal records, pixels, and applied revision");
  assert(!sync.applyResponse({ requestId: 2, revision: 4, decals: [] }),
    "a response from the old perspective is ignored until its replacement snapshot arrives");
  sync.observeSnapshot(9);
  assert(requests.at(-1).requestId === 3 && requests.at(-1).afterRevision === 0,
    "the first post-reset snapshot requests full history with a fresh id");
  assert(sync.applyResponse({ requestId: 3, revision: 0, decals: [] }),
    "the correlated replacement response can settle below a stale old-perspective snapshot");
  assert(buffer.authoritativeRevision === 0 && sync.targetRevision === 0,
    "an empty replacement perspective does not keep chasing the stale snapshot revision");
  assert(emptyCompletions === 1,
    "an empty replacement perspective tells the renderer to atomically publish its clean surface");
  const requestCountAfterEmptyReplacement = requests.length;
  sync.observeSnapshot(0);
  assert(requests.length === requestCountAfterEmptyReplacement,
    "the replacement perspective's zero revision remains fully reconciled");
  assert(!sync.applyResponse({
    requestId: 3,
    revision: 4,
    decals: [{
      id: 99, decalClass: "infantry", sourceKind: KIND.RIFLEMAN,
      x: 16, y: 16, owner: 1, seed: 9,
    }],
  }) && buffer.authoritativeRevision === 0,
  "a delayed duplicate response is rejected after the replacement request settles");
  sync.destroy();
  assert(cleared.size > 0 && labUnsubscribed === 1,
    "destroy cancels outstanding repair work and its Lab result subscription");
}

{
  const restorePixi = installFakePixi();
  const priorPerformance = globalThis.performance;
  let now = 0;
  globalThis.performance = { now: () => now };
  try {
    const map = { width: 4, height: 4, tileSize: 32 };
    const layer = new PIXI.Container();
    const decalLayer = new GroundDecalLayer({ layer });
    decalLayer.resetForMap(map);
    decalLayer.stampBatch([{
      id: 1,
      decalClass: "infantry",
      kind: KIND.RIFLEMAN,
      x: 32,
      y: 32,
      owner: 1,
      color: "#4878c8",
      seed: 1,
      facing: 0,
    }]);
    assert(decalLayer.texture.sourceUpdateCount === 1 && decalLayer.texture.textureUpdateCount === 0,
      "ground decals upload dynamic canvas pixels through Pixi v8 TextureSource.update");

    const animated = [];
    const fills = [];
    const deaths = new GroundDecalLayer({
      layer: new PIXI.Container(),
      falls: {
        start(decal) {
          animated.push(decal.deathEntityId);
          return decal.deathEntityId === 929;
        },
        reset() {},
      },
    });
    deaths.resetForMap(map);
    deaths.ctx.fill = function () { fills.push(this.fillStyle); };
    const mark = {
      id: 55, decalClass: "infantry", kind: KIND.RIFLEMAN, x: 32, y: 32,
      seed: 4, color: "#4878c8", animateInfantryDeath: true, deathEntityId: 929,
    };
    assert(deaths.stampBatch([
      mark,
      { ...mark, id: 56, x: 64, kind: KIND.MACHINE_GUNNER, deathEntityId: 930, color: "#d55e00" },
      { ...mark, id: 57, x: 96, kind: KIND.PANZERFAUST, animateInfantryDeath: false },
    ]) === 3 && animated.join() === "929,930",
    "only live deaths attempt a fall, including when the last pose is missing");
    assert(fills.filter(color => color.startsWith("rgba(72,120,200,")).length === 6 &&
      fills.filter(color => color.startsWith("rgba(213,94,0,")).length === 3,
    "animated, missing-pose and historical infantry each leave a team-colored stain");
    assert(deaths.layer.children.length === 1 && deaths.texture.sourceUpdateCount === 1,
      "the batch updates one permanent surface without adding body sprites");
    deaths.destroy();

    const tank = { id: 40, kind: KIND.TANK, owner: 2, hp: 100, x: 40, y: 80, facing: 0 };
    assert(decalLayer.stampLiveTankTreads([tank]) === 0,
      "the first visible enemy tank pose initializes tread contact without painting");
    assert(decalLayer.stampLiveTankTreads([{ ...tank, x: 48, facing: 0.12 }]) === 1,
      "ordinary fog-filtered poses paint precise live tracks for every visible tank");
    assert(decalLayer.texture.sourceUpdateCount === 1 &&
      decalLayer.diagnostics().tankTreads.tileCount === 1 &&
      layer.children[1].texture.sourceUpdateCount === 1,
    "treads upload one bounded tile without modifying the whole-map permanent decal texture");

    for (const [kind, strength] of [
      [KIND.COMMAND_CAR, 0.42 / 3], [KIND.SCOUT_CAR, 0.42 / 3], [KIND.ROCKET_LAUNCHER, 0.42 / 2],
    ]) {
      const tireFills = [];
      const wheels = new GroundDecalLayer({
        layer: new PIXI.Container(),
        createCanvas() {
          const canvas = new OffscreenCanvas(1, 1);
          const ctx = canvas.getContext("2d");
          ctx.fillRect = (x, y, w, h) => tireFills.push({ h, color: ctx.fillStyle });
          return canvas;
        },
      });
      wheels.resetForMap(map);
      const vehicle = { ...tank, kind };
      wheels.stampLiveTankTreads([vehicle]);
      assert(wheels.stampLiveTankTreads([{ ...vehicle, facing: 1 }]) === 0,
        "stationary steering leaves no tire marks");
      assert(wheels.stampLiveTankTreads([{ ...vehicle, x: 52 }]) === 1 &&
        tireFills.length === 2 && tireFills.every(({ h, color }) =>
          h < 2 && color === `rgba(84,72,40,${strength})`),
      `${kind} paints two narrow tire strips at its assigned strength`);
      const row = { id: 1, sourceKind: kind, poses: [[160, 320, 0], [208, 320, 0]] };
      const visible = { isVisible: (x, y) => x === 1 && y === 2 };
      const history = new GroundDecalBuffer();
      history.applySnapshotDelta({ afterRevision: 0, revision: 1, tankTrails: [row] });
      wheels.stampBatch(history.consumePending(), { fog: visible });
      assert(tireFills.length === 2, "inline history does not double-paint live tires");
      wheels.stampBatch([{ ...row, id: 2, decalClass: "tankTreads", sourceKind: KIND.TANK }],
        { fog: visible });
      assert(tireFills.length > 4, "tire coverage never suppresses tank treads");
      wheels.stampLiveTankTreads([]);
      wheels.tankTreads.nextUploadAt = 0;
      assert(wheels.stampLiveTankTreads([vehicle]) === 0, "tires never bridge a fog gap");
      const sync = new GroundDecalSync({
        net: { requestGroundDecals: () => true },
        state: {
          groundDecals: history,
          resetAuthoritativeGroundDecals: () => history.clear(),
          applyAuthoritativeGroundDecals: message => history.applyAuthoritativeBatch(message),
        },
        resetPresentation: () => wheels.resetForMap(map),
      });
      sync.reset();
      tireFills.length = 0;
      sync.observeSnapshot(1);
      assert(sync.applyResponse({ requestId: 1, revision: 1, tankTrails: [row] }),
        "a correlated seek response restores the trail");
      const restored = history.consumePending();
      wheels.stampBatch(restored, { fog: { isVisible: () => false } });
      assert(tireFills.length === 0, "hidden tire history stays unpainted");
      wheels.stampLiveTankTreads([], visible);
      wheels.stampBatch(restored, { fog: visible });
      assert(tireFills.length === 2 && tireFills.every(({ h, color }) =>
        h < 2 && color === `rgba(84,72,40,${strength})`),
      "revealed history restores the correct tires exactly once");
      sync.destroy();
      wheels.destroy();
    }

    // At a backing-canvas corner only the southeast map cell is visible.
    // The tank moves due east, with its left belt entirely north of the clip.
    const corner = new GroundDecalLayer({
      layer: new PIXI.Container(),
      createCanvas() {
        const canvas = new OffscreenCanvas(1, 1);
        const ctx = canvas.getContext("2d");
        ctx.fills = [];
        ctx.fillRect = (...args) => ctx.fills.push(args);
        return canvas;
      },
    });
    corner.resetForMap({ width: 32, height: 32, tileSize: 32 });
    corner.stampBatch([{
      id: 90, decalClass: "tankTreads", poses: [[2048, 2048, 0], [2064, 2048, 0]],
    }], { fog: { isVisible: (tx, ty) => tx === 16 && ty === 16 } });
    const tiles = corner.tankTreads.tiles;
    assert(tiles.size === 4 && corner.tankTreads.textureUpdateCount === 4,
      "historical culling preserves backing canvas allocation and upload cadence");
    for (const [key, { ctx }] of tiles) {
      if (key === "1:1") {
        assert(ctx.fills.length > 4 && ctx.fills.every(([, y]) => y > 0),
          "only the visible right belt paints contact beds and shoes");
      } else {
        assert(ctx.fills.length === 0, "no fills reach canvases disjoint from the visibility clip");
      }
    }
    corner.destroy();

    const roadMap = {
      width: 4,
      height: 4,
      tileSize: 32,
      terrain: Array(16).fill(TERRAIN.GRASS),
    };
    roadMap.terrain.splice(8, 4, ...Array(4).fill(TERRAIN.ROAD_HORIZONTAL));
    const terrain = [TERRAIN.GRASS, TERRAIN.DIRT_A, TERRAIN.DIRT_B, TERRAIN.DIRT_C,
      TERRAIN.ROAD_HORIZONTAL, TERRAIN.WATER, TERRAIN.GRAVEL_A];
    const mask = soilMaskPixels({ terrain, width: terrain.length, height: 1 });
    assert(terrain.map((_, i) => mask[i * 4]).join() === "255,255,255,0,0,0,0" &&
      terrain.map((_, i) => mask[i * 4 + 1]).join() === "0,0,0,0,255,0,0",
    "only grass and unsanded dirt churn, and road pixels suppress filtered track edges");

    const muddy = new GroundDecalLayer({ layer: new PIXI.Container() });
    const wetTexture = PIXI.Texture.from(new OffscreenCanvas(1, 1));
    muddy.wetSoil = { texture: wetTexture };
    muddy.resetForMap({ width: 32, height: 32, tileSize: 32, terrain: Array(1024).fill(TERRAIN.GRASS) });
    const tireTrail = { id: 91, decalClass: "tankTreads", sourceKind: KIND.ROCKET_LAUNCHER,
      poses: [[2048, 2048, 0], [2112, 2048, 0]] };
    muddy.stampBatch([tireTrail], { fog: { isVisible: () => false } });
    assert(!muddy.tankTreads.tiles.size, "unseen history cannot populate the mud mask");
    muddy.stampLiveTankTreads([], { isVisible: (x, y) => x === 16 && y === 16 });
    const surfaces = [...muddy.tankTreads.tiles.values()];
    const soil = muddy.tankTreads.soil;
    assert(surfaces.length === 4 && surfaces.every(({ canvas, ctx, texture, sprite }) =>
      canvas.width === 544 && canvas.height === 544 && texture.source.autoGenerateMipmaps &&
      ctx.clipRects.at(-1).join() === "512,512,32,32" &&
      sprite.shader.options.resources.uMud === wetTexture.source &&
      sprite.shader.options.resources.uSoil === soil.source),
    "all four backing tiles share the material and duplicate the visible clip into filter gutters");
    muddy.beginPerspectiveTransition();
    muddy.completePerspectiveTransition();
    assert(soil.destroyed && surfaces.every(({ sprite, texture }) => sprite.destroyed &&
      sprite.shader.destroyed && sprite.geometry.destroyed && texture.destroyed) &&
      muddy.tankTreads.wetSoil === wetTexture && !wetTexture.destroyed,
    "perspective changes retire the old tile resources and retain the renderer-owned soil");
    muddy.destroy();
    wetTexture.destroy(true);

    const roadLayer = new GroundDecalLayer({ layer: new PIXI.Container() });
    roadLayer.resetForMap(roadMap);
    roadLayer.stampLiveTankTreads([tank]);
    roadLayer.stampLiveTankTreads([{ ...tank, x: 48, facing: 0.12 }]);
    assert(roadLayer.tankTreads.tiles.get("0:0")?.ctx.clearRects
      .some((rect) => rect.join(",") === "0,32,16,16"),
    "live tank treads clear road-tile pixels after stamping");
    const roadDiagnostics = roadLayer.diagnostics().tankTreads;
    roadLayer.stampBatch([{
      id: 79,
      decalClass: "tankTreads",
      poses: [[160, 320, 0], [192, 320, 1252]],
    }]);
    assert(roadLayer.stampLiveTankTreads([], {
      visibleRevision: 1,
      isVisible: (tx, ty) => tx === 1 && ty === 2,
    }) === 0 &&
      roadLayer.diagnostics().tankTreads.totalSegments === roadDiagnostics.totalSegments &&
      roadLayer.diagnostics().tankTreads.textureUpdateCount === roadDiagnostics.textureUpdateCount,
    "later-discovered authoritative road trails are discarded without raster or upload work");
    roadLayer.destroy();
    assert(decalLayer.stampBatch([{
      id: 77,
      decalClass: "tankTreads",
      poses: [[160, 320, 0], [192, 320, 1252]],
    }]) === 1 && decalLayer.diagnostics().tankTreads.totalSegments === 1,
    "authoritative history already painted precisely from live poses does not darken twice");
    assert(decalLayer.stampBatch([{
      id: 78,
      decalClass: "tankTreads",
      poses: [[256, 256, 0], [320, 256, 0]],
    }]) === 1 && decalLayer.diagnostics().tankTreads.totalSegments === 1,
    "unseen checkpointed trail chunks cache without painting outside current vision");
    let visibilityChecks = 0;
    const firstDiscoveryFog = {
      visibleRevision: 1,
      isVisible: (tx, ty) => {
        visibilityChecks += 1;
        return tx === 2 && ty === 2;
      },
    };
    assert(decalLayer.stampLiveTankTreads([], firstDiscoveryFog) === 1 &&
      decalLayer.diagnostics().tankTreads.totalSegments === 2 &&
      decalLayer.tankTreads.tiles.get("0:0")?.ctx.clipRects.at(-1)?.join(",") === "32,32,16,16",
    "authoritative history paints only through the newly visible 32px world-tile clip");
    const checksAfterDiscovery = visibilityChecks;
    assert(decalLayer.stampLiveTankTreads([], firstDiscoveryFog) === 0 &&
      decalLayer.diagnostics().tankTreads.totalSegments === 2 &&
      visibilityChecks === checksAfterDiscovery,
    "an unchanged fog revision neither rescans history nor darkens an already stamped tile");
    const expandedFog = {
      visibleRevision: 2,
      isVisible: (tx, ty) => (tx === 2 || tx === 1) && ty === 2,
    };
    assert(decalLayer.stampLiveTankTreads([], expandedFog) === 1 &&
      decalLayer.diagnostics().tankTreads.totalSegments === 3,
    "cached authoritative geometry expands into an adjacent tile as vision discovers it");

    now = 40;
    decalLayer.stampLiveTankTreads([]);
    now = 80;
    assert(decalLayer.stampLiveTankTreads([{ ...tank, x: 96 }]) === 0 &&
      decalLayer.tankTreads.poses.get(tank.id)?.x === 96,
    "a tank that leaves fog is forgotten even between uploads, so reappearance starts a new trail");

    const wrecks = [];
    const wreckLayer = new GroundDecalLayer({
      layer: new PIXI.Container(),
      falls: { start: (decal) => wrecks.push(decal.deathEntityId), reset() {} },
    });
    wreckLayer.resetForMap(map);
    wreckLayer.assetStatus = "ready";
    const groundDecals = new GroundDecalBuffer();
    const sync = new GroundDecalSync({ state: { groundDecals } });
    const tankMark = inlineDecal(57, { sourceKind: KIND.TANK, decalClass: "scorch" });
    sync.observeSnapshot(1, { afterRevision: 0, decals: [tankMark] },
      [{ e: "death", id: 930, kind: KIND.TANK, x: tankMark.x, y: tankMark.y }]);
    assert(wreckLayer.stampBatch(groundDecals.consumePending()) === 1 && wrecks.join() === "930"
      && wreckLayer.texture.sourceUpdateCount === 1, "visible tank breakup still stamps its permanent scorch");
    groundDecals.requeueAuthoritative();
    assert(wreckLayer.stampBatch(groundDecals.consumePending()) === 1 && wrecks.join() === "930"
      && wreckLayer.texture.sourceUpdateCount === 2, "rebuilding the scorch never plays the wreck twice");
    sync.destroy();
    wreckLayer.destroy();

    const trenchLayer = new TrenchDecalLayer({ layer: new PIXI.Container() });
    trenchLayer.resetForMap(map);
    trenchLayer.drawSnapshot([{ id: 2, x: 64, y: 64, radiusTiles: 0.375 }], { tileSize: 32 });
    assert(trenchLayer.texture.sourceUpdateCount === 1 && trenchLayer.texture.textureUpdateCount === 0,
      "trenches upload dynamic canvas pixels through Pixi v8 TextureSource.update");
  } finally {
    globalThis.performance = priorPerformance;
    restorePixi();
  }
}
