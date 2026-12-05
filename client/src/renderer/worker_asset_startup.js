// A frozen hidden preparation may warm real scene shaders while its images load.
// READY remains the full asset barrier; ordinary visible renderers never finish early.
export async function stageWorkerAssets(renderer, {
  experimentalGraphicsEnabled, allowFrozenPreparation, coreReady, ready, failed,
}) {
  renderer._preparingFrozenAssets = allowFrozenPreparation === true;
  const complete = (async () => {
    await renderer.ensureGraphicsModeAssets(experimentalGraphicsEnabled);
    const deadline = performance.now() + 15_000;
    while (true) {
      const readiness = renderer.startupAssetReadiness();
      if (readiness.failedAssets.length) throw new Error(`Pixi worker asset ${readiness.failedAssets[0].id} failed: ${readiness.failedAssets[0].message || 'unknown error'}`);
      if (readiness.ready) break;
      if (performance.now() >= deadline) throw new Error(`Pixi worker assets did not become ready: ${readiness.pendingAssets.map(asset => asset.id).join(', ')}`);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
    renderer._preparingFrozenAssets = false;
    ready();
  })();
  if (allowFrozenPreparation) {
    void complete.catch(failed);
    // Body atlas aliases do not necessarily equal entity kinds. Resolve all
    // registered non-grounding assets before admitting scene draws; independent
    // grounding images can load while the real map/GPU programs are primed.
    await renderer.ensureGraphicsModeAssets(experimentalGraphicsEnabled, {allowPendingGrounding:true});
    const coreAssets = [...(renderer._assetReadiness?.values() || [])]
      .filter(asset => asset.source !== 'grounding');
    await Promise.all(coreAssets.map(asset => asset.promise));
    coreReady();
  } else {
    await complete;
  }
}
