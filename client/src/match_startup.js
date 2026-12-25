import { dom } from './bootstrap.js';
import { createPixiBackendBundle } from './renderer/backend_bundle.js';
import { prepareRenderer } from './renderer/preparation.js';
import { claimCountdownBattlefield } from './countdown_preparation.js';
import { createMatchStartupInbox } from './match_startup_inbox.js';

export async function createMatchWithPreparedRenderer(MatchClass, net, payload, toast, devWatch, audio, statusBadge, diagnostics = null, options = {}) {
    const backendBundle = options.rendererBackendBundle || createPixiBackendBundle();
    const startupInbox = createMatchStartupInbox(net, diagnostics);
    let match = null;
    let renderer = null;
    let rendererPreparation = null;
    try {
      // Own snapshots throughout countdown preparation/disposal.
      if (options.rendererPreparation) {
        rendererPreparation = await options.rendererPreparation;
      }
      if (!rendererPreparation) {
        rendererPreparation = await prepareRenderer(dom.viewport, backendBundle);
      }
      let preparedBattlefield = claimCountdownBattlefield(rendererPreparation, payload, options, dom.viewport);
      if (preparedBattlefield === false) {
        rendererPreparation.destroy();
        rendererPreparation = await prepareRenderer(dom.viewport, backendBundle);
        preparedBattlefield = null;
      }
      renderer = rendererPreparation.renderer;
      if (options.isStartCurrent?.() === false) {
        rendererPreparation.destroy();
        renderer = null;
        return null;
      }
      match = new MatchClass(net, payload, toast, devWatch, audio, statusBadge, diagnostics, {
        ...options,
        rendererBackendBundle: backendBundle,
        rendererInstance: renderer,
        preparedBattlefield,
      });
      rendererPreparation.attach(match);
      if (preparedBattlefield) { preparedBattlefield.adopted = true; preparedBattlefield.renderClock.setRate(1); }
      renderer?.setRenderClock?.(match.renderClock);
    } catch (error) {
      rendererPreparation?.destroy?.();
      throw error;
    } finally {
      startupInbox.stop();
    }

    startupInbox.flush(match);
    return match;
}

export function recoverReplayRenderer(match, error) {
  if (!match.running || !match.replayViewer || !match.replayHasSeeked ||
      error?.message !== "Cannot read properties of null (reading 'alphaMode')") return false;
  if (match.replayRendererRecovery) return true;
  if (match.replayRendererRecoveryAttempted) return false;
  match.replayRendererRecoveryAttempted = true;
  const failedRenderer = match.renderer;

  match.replayRendererRecovery = prepareRenderer(dom.viewport, match.rendererBackendBundle)
    .then((replacement) => {
      if (!match.running || match.renderer !== failedRenderer) {
        replacement.destroy();
        return;
      }
      const renderer = replacement.renderer;
      try {
        renderer.resize(dom.viewport.clientWidth, dom.viewport.clientHeight);
        renderer.setRenderClock?.(match.renderClock);
        // Restore durable marks to the empty worker without replaying old death effects.
        match.state.requeueAuthoritativeGroundDecals();
        replacement.attach(match);
      } catch (error) {
        replacement.destroy();
        throw error;
      }
      match.renderer = renderer;
      match.lastFrame = performance.now();
      failedRenderer.destroy();
    })
    .catch((error) => {
      console.error("[RTS_RENDER] replay renderer recovery failed", error);
      if (match.running && match.renderer === failedRenderer) match.stop();
    })
    .finally(() => { match.replayRendererRecovery = null; });
  return true;
}
