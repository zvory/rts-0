import { prepareCountdownBattlefield, resizeCountdownBattlefield, battlefieldMatches, battlefieldPreferences, abortable } from './countdown_battlefield.js';

export function prepareAppCountdown(app, payload, dom) {
  const countdownId = Number(payload?.countdownId);
  if (!Number.isInteger(countdownId) || countdownId <= 0 || countdownId > 0xffffffff) return;
  const slot = app.rendererPreparationSlot;
  if (!payload.preparation) {
    app.countdownBattlefieldPayload = null;
    app.countdownBattlefieldKey = null;
    app.countdownBattlefieldIdentityKey = null;
    if (slot.current?.battlefield) slot.discard();
    const state = slot.current || app.warmMatchRenderer();
    if (state) slot.armCountdown(countdownId, Math.max(1000, Number(payload.durationMs) || 3000));
    return;
  }
  const options = countdownOptions(app);
  const identity = JSON.stringify([countdownId, payload.preparation.start?.matchRunId,
    payload.preparation.start?.playerId, !!payload.preparation.start?.spectator,
    battlefieldPreferences(options), app.rendererBackendBundle?.id || 'pixi']);
  const key = `${identity}:${dom.app.clientWidth}:${dom.app.clientHeight}:${globalThis.devicePixelRatio || 1}`;
  if (app.countdownBattlefieldKey === key && slot.current) return;
  const resizeOnly = slot.current?.battlefield
    && app.countdownBattlefieldIdentityKey === identity
    && slot.current.compatibilityKey === (app.rendererBackendBundle?.id || 'pixi');
  if (slot.current?.battlefield) {
    if (slot.current.acknowledged) app.net.matchLoadReady(countdownId, false);
    if (!resizeOnly) slot.discard();
  }
  app.countdownBattlefieldPayload = payload;
  app.countdownBattlefieldKey = key;
  app.countdownBattlefieldIdentityKey = identity;
  const deadline = performance.now() + 20_000;
  const state = slot.current || app.warmMatchRenderer();
  if (!state) return;
  if (resizeOnly && state.preparation?.battlefield) state.preparation.battlefield.ready = false;
  slot.prepareCountdown(async (preparation, signal) => {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(() => controller.abort(new Error('Battlefield preparation exceeded 20 seconds.')), Math.max(0, deadline - performance.now()));
    try {
      if (resizeOnly && preparation.battlefield) {
        await abortable(resizeCountdownBattlefield(preparation, preparation.countdownSurface, controller.signal), controller.signal);
        return;
      }
      const surface = dom.viewport.ownerDocument.createElement('div');
      surface.className = 'countdown-battlefield-preparation';
      surface.setAttribute('aria-hidden', 'true');
      surface.inert = true;
      surface.style.cssText = 'position:absolute;inset:0;visibility:hidden;pointer-events:none;overflow:hidden;';
      dom.app.appendChild(surface);
      const invalidate = () => refreshAppCountdown(app, dom);
      const view = surface.ownerDocument.defaultView;
      view.addEventListener('resize', invalidate);
      preparation.releaseCountdownSurface = () => {
        view.removeEventListener('resize', invalidate);
        surface.remove();
      };
      const destroyRenderer = preparation.destroy.bind(preparation);
      let destroyed = false;
      preparation.countdownSurface = surface;
      preparation.destroy = () => {
        if (destroyed) return;
        destroyed = true;
        try { preparation.battlefield?.destroy(); }
        finally {
          try { destroyRenderer(); } finally { preparation.releaseCountdownSurface(); }
        }
      };
      await abortable(prepareCountdownBattlefield(preparation, payload.preparation, {
        backendBundle: preparation.backendBundle || app.rendererBackendBundle, options, surface, signal: controller.signal,
      }), controller.signal);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  }, countdownId, payload.durationMs);
}

export function refreshAppCountdown(app, dom) {
  if (app.countdownBattlefieldPayload && app.rendererPreparationSlot.current?.battlefield) {
    prepareAppCountdown(app, app.countdownBattlefieldPayload, dom);
  }
}

export function releaseAppCountdown(app) {
  app.countdownBattlefieldPayload = null;
  app.countdownBattlefieldKey = null;
  app.countdownBattlefieldIdentityKey = null;
  app.rendererPreparationSlot?.releaseCountdown?.();
}

export function claimCountdownBattlefield(preparation, payload, options, viewport) {
  const world = preparation?.battlefield;
  if (!world) return null;
  if (!battlefieldMatches(world, payload, options)
    || world.viewportSize.width !== viewport.clientWidth || world.viewportSize.height !== viewport.clientHeight) return false;
  preparation.mount?.(viewport);
  preparation.releaseCountdownSurface?.();
  world.state.startInfo = payload;
  return world;
}

function countdownOptions(app) {
  return {
    experimentalGraphicsEnabled: app.experimentalGraphicsEnabled,
    projectedUnitShadowsEnabled: app.projectedUnitShadowsEnabled,
    healthBarsAlwaysEnabled: app.healthBarsAlwaysEnabled,
    unitRangesEnabled: app.unitRangesEnabled,
  };
}

// Preserve layout for camera/HUD sizing, but keep the lobby visible until ownership is transferred.
export async function createMatchBehindCountdown(app, dom, createMatch) {
  if (!app.countdownBattlefieldPayload) return createMatch();
  const screen = dom.gameScreen;
  const lease = app.countdownStartScreenLease || {
    visibility: screen.style.visibility, inert: screen.inert,
  };
  const owner = {};
  lease.owner = owner;
  app.countdownStartScreenLease = lease;
  screen.style.visibility = 'hidden';
  screen.inert = true;
  dom.lobbyScreen.hidden = false;
  let match = null;
  try {
    match = await createMatch();
    return match;
  } finally {
    if (lease.owner === owner) {
      screen.hidden = !match;
      dom.lobbyScreen.hidden = !!match;
      screen.style.visibility = lease.visibility;
      screen.inert = lease.inert;
      app.countdownStartScreenLease = null;
      app.countdownBattlefieldPayload = null;
      app.countdownBattlefieldKey = null;
      app.countdownBattlefieldIdentityKey = null;
    }
  }
}
