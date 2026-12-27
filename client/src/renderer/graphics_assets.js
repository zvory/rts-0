import { loadWetSoil } from "./churned_ground.js";
import { fetchImageBitmap } from "./raster_primitives.js";

export async function ensureGraphicsAssets() {
  if (this._groundDecals && !this._assetReadiness.has("wreckage")) {
    const bitmap = fetchImageBitmap("/assets/decals/wreckage.png").then(image => {
      if (this._destroyed) {
        image.close();
        return null;
      }
      this._groundDecals.wreckageAtlas = image;
      return image;
    });
    this._trackVisualAsset("wreckage", bitmap, { source: "groundDecal", required: false });
  }
  if (this._groundDecals && !this._assetReadiness.has("wet-soil")) {
    const asset = loadWetSoil(this._groundDecals.pixi).then(soil => {
      if (this._destroyed) {
        soil.destroy();
        return null;
      }
      this._groundDecals.wetSoil = soil;
      return soil;
    });
    this._trackVisualAsset("wet-soil", asset, { source: "groundDecal", required: false });
  }
  this._loadLiveFrameStrips();
  this._loadBuildingPngRigAtlases();
  // A completed load may register another texture. Drain all pending assets
  // under one deadline, allowing optional art to fall back on failure.
  let timeout;
  let expired = false;
  const deadline = new Promise(resolve => {
    timeout = setTimeout(() => { expired = true; resolve(); }, 15_000);
  });
  try {
    while (true) {
      const { ready, failedAssets, pendingAssets } = this.startupAssetReadiness();
      const failed = failedAssets[0];
      if (failed) throw new Error(`Graphics asset ${failed.id} failed: ${failed.message}`);
      if (ready) return;
      if (expired) {
        const required = pendingAssets.filter(asset => asset.required !== false);
        if (required.length) {
          throw new Error(`Graphics assets did not become ready within 15 seconds: ${required.map(asset => asset.id).join(", ")}`);
        }
        for (const asset of pendingAssets) {
          asset.status = "failed";
          asset.message = "Optional graphics asset timed out.";
        }
        return;
      }
      await Promise.race([Promise.all(pendingAssets.map(asset => asset.promise)), deadline]);
    }
  } finally {
    clearTimeout(timeout);
  }
}

export function startupAssetReadiness() {
  const assets = [...this._assetReadiness.values()];
  const pendingAssets = assets.filter((asset) => asset.status === "pending");
  const failedAssets = assets.filter((asset) => asset.required && asset.status === "failed");
  return {
    ready: pendingAssets.length === 0 && failedAssets.length === 0,
    failedAssets,
    fallbackAssets: assets.filter((asset) => !asset.required && asset.status === "failed"),
    pendingAssets,
  };
}
