import { createPixiBackendBundle } from "./backend_bundle.js";

export async function prepareRenderer(canvasParent, backendBundle, options = {}) {
  const resolvedBackendBundle = backendBundle || createPixiBackendBundle();
  const source = { match: null };
  const renderer = await resolvedBackendBundle.createRenderer(canvasParent, {
    state: () => source.match?.state,
    profiler: () => source.match?.frameProfiler,
    visualProfile: () => source.match?.visualProfile,
    staticMap: () => source.match?.presentationAssembler?.staticMap,
    renderIncident: () => source.match?.netReporter?.sendRenderWorkerIncident?.(),
  }, options);
  return {
    backendBundle: resolvedBackendBundle,
    renderer,
    assetsReady: renderer.whenAssetsReady?.() || Promise.resolve(),
    mount(parent) { renderer.mount?.(parent); },
    attach(match) {
      source.match = match;
    },
    destroy() {
      source.match = null;
      renderer?.destroy?.();
    },
  };
}
