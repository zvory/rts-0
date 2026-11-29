import { ObserverAnalysisOverlay, shouldMountObserverAnalysisOverlay } from "./observer_analysis_overlay.js";

export class MatchObserverDiagnostics {
  constructor({
    root,
    capabilities,
    replayViewer = false,
    observerAnalysisOverlayPreferences = null,
    getEntities = () => [],
    getCameraBounds = () => null,
    getPlayers = () => [],
  }) {
    this.observerAnalysisOverlay = shouldMountObserverAnalysisOverlay({ capabilities })
      ? new ObserverAnalysisOverlay({
        root,
        replayViewer,
        preferences: observerAnalysisOverlayPreferences || undefined,
        getEntities,
        getCameraBounds,
        getPlayers,
      })
      : null;
  }

  applyObserverAnalysis(payload) {
    this.observerAnalysisOverlay?.applyObserverAnalysis(payload);
  }

  applyReplayResourceHistory(payload) {
    this.observerAnalysisOverlay?.applyReplayResourceHistory(payload);
  }

  update(frameViews = null, { profiler = null } = {}) {
    this.observerAnalysisOverlay?.update(frameViews, { profiler });
  }

  destroy() {
    this.observerAnalysisOverlay?.destroy();
    this.observerAnalysisOverlay = null;
  }
}
