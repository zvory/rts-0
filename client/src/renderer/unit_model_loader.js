const loadVehicles = () => import("./kj_experiment.js");
const loadInfantry = () => import("./rifleman_3d_experiment.js");

// Match and Lab share a worker. Keep each model family optional so a failed
// asset fetch leaves its sprite route intact.
export async function ensureUnitModels(renderer, surface, params, vehicles = loadVehicles, infantry = loadInfantry) {
  if (surface !== "match" || !renderer._experimentalGraphicsEnabled) return;
  if (!renderer._kjExperiment && params.get("kj3d") !== "0") {
    try {
      const { createKjExperiment } = await vehicles();
      renderer._kjExperiment = createKjExperiment();
    } catch (error) {
      console.warn("Using unit sprites because vehicle models failed to load", error);
    }
  }
  if (params.get("rifleman3d") === "0" ||
      (renderer._rifleman3dExperiment && renderer._panzerfaust3dExperiment)) return;
  try {
    const { createRifleman3dExperiment } = await infantry();
    renderer._rifleman3dExperiment ??= await createRifleman3dExperiment();
    renderer._panzerfaust3dExperiment ??= await createRifleman3dExperiment(true);
  } catch (error) {
    console.warn("Using sprites for unavailable infantry models", error);
  }
}

export function resetUnitModels(renderer) {
  renderer._directModels?.reset();
  renderer._kjExperiment?.groups.reset();
  renderer._rifleman3dExperiment?.groups.reset();
  renderer._panzerfaust3dExperiment?.groups.reset();
}

export function destroyUnitModels(renderer) {
  renderer._directModels?.reset();
  renderer._kjExperiment?.destroy();
  renderer._rifleman3dExperiment?.destroy();
  renderer._panzerfaust3dExperiment?.destroy();
  renderer._directModels?.destroy();
}
