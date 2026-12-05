export async function ensureGraphicsModeAssets(enabled, { allowPendingGrounding = false } = {}) {
  if (enabled) {
    // These two replacements are used unconditionally whenever experimental mode is enabled.
    this._experimentalRiflemanFrameStrip();
    this._experimentalTankFrameStrip();
  } else {
    // A prepared experimental worker can be adopted after the lobby preference changes.
    // Load its skipped tank atlas before the worker accepts the first classic frame.
    this._loadLivePngRigAtlases(false);
    this._loadLiveFrameStrips();
  }
  const required = [...this._assetReadiness.values()].filter((asset) => asset.required
    && (!allowPendingGrounding || asset.source !== "grounding"));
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
