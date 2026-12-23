const loadVehicles = () => import("./kj_experiment.js");
const loadInfantry = () => import("./rifleman_3d_experiment.js");

// Lab uses the match surface too. Propagate any failed family through the
// worker initialization barrier so the host never receives a partial roster.
export async function ensureUnitModels(renderer, surface, vehicles = loadVehicles, infantry = loadInfantry) {
  if (surface !== "match") return;
  let family = "unit and building";
  try {
    if (!renderer._kjExperiment) {
      const { createKjExperiment } = await vehicles();
      renderer._kjExperiment = createKjExperiment();
    }
    if (renderer._rifleman3dExperiment && renderer._panzerfaust3dExperiment) return;
    family = "infantry";
    const { createRifleman3dExperiment } = await infantry();
    renderer._rifleman3dExperiment ??= await createRifleman3dExperiment();
    family = "Panzerfaust";
    renderer._panzerfaust3dExperiment ??= await createRifleman3dExperiment(true);
  } catch (cause) {
    const error = new Error(`Required 3D ${family} models failed to load. ${cause?.message || cause}`, { cause });
    error.code = "modelLoadFailed";
    throw error;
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
