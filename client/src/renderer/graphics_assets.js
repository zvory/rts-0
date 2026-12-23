import { KIND } from "../protocol.js";
import { LOADED_RIFLEMAN_RIG_KEY } from "./rigs/live_routing.js";

// Test the actual installed families. Masters have distinct sprite keys, and
// an unloaded Panzerfaust shares the Rifleman fallback if its model failed.
export function modelReplacesSprite(renderer, key) {
  if (key === KIND.RIFLEMAN) return !!renderer._rifleman3dExperiment && !!renderer._panzerfaust3dExperiment;
  if (key === KIND.MACHINE_GUNNER) return !!renderer._rifleman3dExperiment;
  if (key === LOADED_RIFLEMAN_RIG_KEY) return !!renderer._panzerfaust3dExperiment;
  return renderer._kjExperiment?.supports(key) ?? false;
}

export async function ensureGraphicsAssets() {
  this._loadLivePngRigAtlases();
  this._loadLiveFrameStrips();
  if (!this._rifleman3dExperiment) this._infantryFrameStrip();
  if (!modelReplacesSprite(this, KIND.TANK)) this._vehicleFrameStrip();
  // A completed load may register another texture. Drain all pending assets
  // under one deadline, allowing optional art to fall back on failure.
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      const pending = this.startupAssetReadiness().pendingAssets.map(asset => asset.id);
      reject(new Error(`Graphics assets did not become ready within 15 seconds: ${pending.join(", ")}`));
    }, 15_000);
  });
  try {
    while (true) {
      const { ready, failedAssets, pendingAssets } = this.startupAssetReadiness();
      const failed = failedAssets[0];
      if (failed) throw new Error(`Graphics asset ${failed.id} failed: ${failed.message}`);
      if (ready) return;
      await Promise.race([Promise.all(pendingAssets.map(asset => asset.promise)), deadline]);
    }
  } finally {
    clearTimeout(timeout);
  }
}
