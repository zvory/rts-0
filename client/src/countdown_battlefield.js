import { GameState } from './state.js';
import { Fog } from './fog.js';
import { RenderClock } from './visual_clock.js';
import { autoSpectatorCameraMinZoom } from './match_auto_spectator.js';
import { initializeCameraView } from './camera_view_selection.js';
import { buildFrameEntityViews } from './frame_entity_views.js';
import { prepareEntitySnapshots } from './presentation/entity_snapshot.js';
import { PresentationFrameAssembler } from './presentation/frame.js';
import { buildRendererFeedbackView } from './renderer/feedback_view_model.js';
import { MinimapUnitIcons } from './minimap_unit_icons.js';
import { createMinimapAnimation } from './renderer/rigs/minimap_animation.js';
import { createMinimapUnitIconLoader } from './minimap_icon_image.js';
import { liveUnitIconMarkupFor } from './renderer/rigs/unit_icon_sources.js';
import { CAMERA, STATS } from './config.js';
import { isUnit, isResource } from './protocol.js';

export function battlefieldPreferences(options) {
  return JSON.stringify([options.experimentalGraphicsEnabled === true,
    options.projectedUnitShadowsEnabled !== false, options.unitRangesEnabled !== false,
    !!options.healthBarsAlwaysEnabled]);
}

export function battlefieldMatches(world, payload, options) {
  return !!world?.ready && typeof payload?.matchRunId === 'string' && !!payload.matchRunId
    && world.startPayload.matchRunId === payload.matchRunId
    && world.startPayload.playerId === payload.playerId
    && !!world.startPayload.spectator === !!payload.spectator
    && world.preferences === battlefieldPreferences(options);
}

// This is a render-only world. It never mounts Match's controls, audio, input, socket handlers or RAF.
export async function prepareCountdownBattlefield(preparation, { start, snapshot }, {
  options = {}, backendBundle, surface, signal,
} = {}) {
  if (!start?.map || !snapshot || snapshot.tick !== 0 || !start.matchRunId) {
    throw new Error('Countdown preparation requires the actual frozen starting battlefield.');
  }
  const renderClock = new RenderClock(0, { rate: 0 });
  const state = new GameState(start, { renderClock });
  Object.assign(state, {
    experimentalGraphicsEnabled: options.experimentalGraphicsEnabled === true,
    showProjectedUnitShadowsEnabled: options.projectedUnitShadowsEnabled !== false,
    showUnitRangesEnabled: options.unitRangesEnabled !== false,
    showHealthBarsAlwaysEnabled: !!options.healthBarsAlwaysEnabled,
  });
  state.applySnapshot(snapshot, 0);
  const camera = backendBundle.createCamera({
    minZoom: autoSpectatorCameraMinZoom({}, start), maxZoom: options.cameraMaxZoom,
    maxVisibleWorldPx: !start.spectator ? CAMERA.maxVisibleTilesPerAxis * state.map.tileSize : undefined,
  });
  camera.setMapTilt(state.experimentalGraphicsEnabled ? CAMERA.experimentalMapTilt : 0);
  camera.setMapBounds(state.map.width * state.map.tileSize, state.map.height * state.map.tileSize);
  const viewportSize = { width: surface.clientWidth, height: surface.clientHeight };
  camera.resize(viewportSize.width, viewportSize.height);
  const restored = initializeCameraView(camera, options.initialCamera);
  const me = state.players.find(player => player.id === state.playerId);
  if (!restored) camera.focusAt({ x: me ? (me.startTileX + .5) * state.map.tileSize : state.map.width * state.map.tileSize / 2,
    y: me ? (me.startTileY + .5) * state.map.tileSize : state.map.height * state.map.tileSize / 2 });
  const fog = new Fog(state.map.width, state.map.height, state.map.terrain);
  const presentationAssembler = new PresentationFrameAssembler({ map: state.map, entityStats: STATS });
  const minimapUnitIcons = new MinimapUnitIcons({
    animation: createMinimapAnimation(),
    loadImage: createMinimapUnitIconLoader(liveUnitIconMarkupFor, surface),
    createCanvas: () => surface.ownerDocument.createElement('canvas'),
  });
  const world = { startPayload: start, state, camera, fog, presentationAssembler, renderClock,
    minimapUnitIcons, viewportSize, initialRendererAssetsReady: preparation.assetsReady,
    rendererAssetsPrimed: false, ready: false, adopted: false, preferences: battlefieldPreferences(options),
    destroy() { if (!world.adopted) { fog.destroy?.(); minimapUnitIcons.destroy(); } },
  };
  preparation.battlefield = world;
  preparation.attach(world);
  preparation.mount?.(surface);
  const renderer = preparation.renderer;
  renderer.resize(viewportSize.width, viewportSize.height);
  renderer.setProjectedUnitShadowsEnabled(state.showProjectedUnitShadowsEnabled);
  renderer.setExperimentalGraphicsEnabled(state.experimentalGraphicsEnabled);
  const entities = state.entitiesInterpolated(1);
  const iconRequests = entities.filter(entity => isUnit(entity.kind)).map(entity => ({
    kind: entity.kind, color: state.players.find(player => player.id === entity.owner)?.color || '#ffffff',
  }));
  const iconsReady = world.initialIconsReady = minimapUnitIcons.prepare(iconRequests);
  void iconsReady.catch(() => {});
  await warmStartingViews(world, renderer, signal);
  await abortable(iconsReady, signal);
  await abortable(preparation.assetsReady, signal);
  // readPixels fences uploads and shader work already submitted by the final ready presentation.
  await abortable(renderer.readPresentedPixels(world.lastPresentedFrameId, { signal }), signal);
  assertActive(signal);
  world.ready = true;
  return world;
}

// A viewport-only invalidation keeps the frozen world and its GPU context. The
// new dimensions still require ready presentations and a completed upload fence.
export async function resizeCountdownBattlefield(preparation, surface, signal) {
  const world = preparation.battlefield;
  assertActive(signal);
  world.ready = false;
  world.viewportSize = { width: surface.clientWidth, height: surface.clientHeight };
  world.camera.resize(world.viewportSize.width, world.viewportSize.height);
  preparation.renderer.resize(world.viewportSize.width, world.viewportSize.height);
  await warmStartingViews(world, preparation.renderer, signal);
  await abortable(world.initialIconsReady, signal);
  await abortable(preparation.assetsReady, signal);
  await abortable(preparation.renderer.readPresentedPixels(world.lastPresentedFrameId, { signal }), signal);
  assertActive(signal);
  world.ready = true;
  return world;
}

async function warmStartingViews(world, renderer, signal) {
  const entities = world.state.entitiesInterpolated(1);
  // Each focused view covers a whole starting cluster; only admitted snapshot entities participate.
  const home = world.camera.snapshot();
  let uncovered = entities.filter(entity => !isResource(entity.kind));
  try {
    while (uncovered.length) {
      assertActive(signal);
      world.camera.focusAt(uncovered[0]);
      await renderUntilReady(world, renderer, signal);
      const next = uncovered.filter(entity => !world.camera.containsProjected({ x: entity.x, y: entity.y, heightPx: 0 }, 0));
      // A clamped edge focus must still make progress for unusually large entity bounds.
      uncovered = next.length < uncovered.length ? next : next.slice(1);
    }
  } finally { world.camera.restore(home); }
  await renderUntilReady(world, renderer, signal);
}

async function renderUntilReady(world, renderer, signal) {
  let consecutive = 0;
  while (consecutive < 2) {
    assertActive(signal);
    const views = buildFrameEntityViews(world.state, { alpha: 1 });
    const prepared = prepareEntitySnapshots(views.interpolatedEntities);
    world.fog.update(views.fogSourceEntities, world.state.map.tileSize,
      world.state.visibleTiles, world.state.exploredTiles);
    const ground = world.state.reconcilePendingGroundDecals?.() || [];
    const frame = world.presentationAssembler.assemble({
      map: world.state.map, frameContext: { ...views, preparedEntities: prepared.entries },
      projection: world.camera.projectionSnapshot(), fog: world.fog,
      feedback: buildRendererFeedbackView(world.state, { entities: views.interpolatedEntities, now: 0 }),
      rememberedBuildings: world.state.rememberedBuildings, trenches: world.state.trenches,
      groundDecals: Array.isArray(ground) ? ground : ground.decals || [],
      groundDecalRevision: Array.isArray(ground) ? 0 : ground.revision || 0,
      selectionIds: world.state.selection, players: world.state.players,
      playerId: world.state.playerId, spectator: world.state.spectator,
      visualTimeMs: 0, sourceTick: 0,
    });
    const outcome = await abortable(renderer.render(frame).settled, signal);
    if (outcome?.status !== 'presented') throw new Error(outcome?.error?.message || 'Countdown battlefield was not presented.');
    world.lastPresentedFrameId = frame.frameId;
    const readiness = renderer.captureReadiness();
    // Prime the real scene once while images load, then wait on their explicit
    // barrier rather than repeatedly presenting the same incomplete hidden view.
    if (!world.rendererAssetsPrimed) {
      await abortable(world.initialRendererAssetsReady, signal);
      world.rendererAssetsPrimed = true;
    }
    if (readiness.failedAssets?.length) throw new Error(readiness.failedAssets[0].message || 'Countdown asset failed.');
    const ready = readiness.ready && !readiness.renderErrors?.length && !readiness.missingTextureSubjectIds?.length;
    consecutive = ready ? consecutive + 1 : 0;
    if (!ready) await abortable(new Promise(resolve => setTimeout(resolve, 16)), signal);
  }
}

export function abortable(promise, signal) {
  if (!signal) return promise;
  assertActive(signal);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new Error('Countdown preparation cancelled.'));
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
function assertActive(signal) {
  if (signal?.aborted) throw signal.reason || new Error('Countdown preparation cancelled.');
}
