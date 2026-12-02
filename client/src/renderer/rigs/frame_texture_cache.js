// Shared frame sub-textures, one per (TextureSource, rectangle).
//
// Pixi 8 subscribes every Texture to its source's "resize" event, and Texture.destroy()
// unsubscribes with a linear scan. Creating per-instance frame textures therefore made
// unit teardown quadratic in the number of live instances sharing an atlas. Rig instances
// borrow these textures and must never destroy or mutate them; the cache drops a source's
// entries when that source is destroyed by its owner.
const FRAME_TEXTURES = new WeakMap();

export function sharedFrameTexture(pixiFactory, source, x, y, width, height) {
  if (!source || (typeof source !== "object" && typeof source !== "function")) {
    return pixiFactory.createTexture(source, pixiFactory.createRectangle(x, y, width, height));
  }
  let byRect = FRAME_TEXTURES.get(source);
  if (!byRect) {
    byRect = new Map();
    FRAME_TEXTURES.set(source, byRect);
    source.once?.("destroy", () => releaseSharedFrameTextures(source));
  }
  const key = `${x},${y},${width},${height}`;
  let texture = byRect.get(key);
  if (!texture || texture.destroyed) {
    texture = pixiFactory.createTexture(source, pixiFactory.createRectangle(x, y, width, height));
    byRect.set(key, texture);
  }
  return texture;
}

function releaseSharedFrameTextures(source) {
  const byRect = FRAME_TEXTURES.get(source);
  if (!byRect) return;
  FRAME_TEXTURES.delete(source);
  for (const texture of byRect.values()) texture?.destroy?.(false);
}
