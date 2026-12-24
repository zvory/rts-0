import { createPixiBackendBundle } from "./backend_bundle.js";

export async function prepareRenderer(canvasParent, backendBundle) {
  const resolvedBackendBundle = backendBundle || createPixiBackendBundle();
  const source = { match: null };
  const renderer = await resolvedBackendBundle.createRenderer(canvasParent, {
    state: () => source.match?.state,
    profiler: () => source.match?.frameProfiler,
    visualProfile: () => source.match?.visualProfile,
    lowGraphics: () => source.match?.lowGraphics?.enabled,
    staticMap: () => source.match?.presentationAssembler?.staticMap,
    renderIncident: () => source.match?.netReporter?.sendRenderWorkerIncident?.(),
  });
  return {
    backendBundle: resolvedBackendBundle,
    renderer,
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
