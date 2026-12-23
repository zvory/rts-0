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

export async function ensureGraphicsModeAssets(enabled) {
  this._loadLivePngRigAtlases(enabled);
  this._loadLiveFrameStrips(enabled);
  if (enabled) {
    if (!this._rifleman3dExperiment) this._experimentalRiflemanFrameStrip();
    if (!modelReplacesSprite(this, KIND.TANK)) this._experimentalTankFrameStrip();
  }
  const required = [...this._assetReadiness.values()].filter((asset) => asset.required);
  let timeout;
  try {
    await Promise.race([
      Promise.all(required.map((asset) => asset.promise)),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Graphics mode assets did not become ready within 15 seconds.")), 15_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
  const failed = required.find((asset) => asset.status === "failed");
  if (failed) throw new Error(`Graphics asset ${failed.id} failed: ${failed.message}`);
}
