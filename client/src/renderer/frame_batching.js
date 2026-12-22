// Hellhole at 2880×1800 showed longer stalls when dispatch and packing
// ran ahead of GPU work. Limit these paths to the tested 1080p budget.
// Width and height are framebuffer pixels, including the display scale.
export function useFrameBatching({ width, height }) {
  return width * height <= 1920 * 1080;
}

export function configureOverlayBatching(renderer) {
  const enabled = useFrameBatching(renderer.app.renderer);
  const layer = renderer.layers.buildingShadows;
  renderer.layers.hpBars.rtsBatchEnabled = enabled;
  if (layer.rtsBatchEnabled === enabled) return;
  layer.rtsBatchEnabled = enabled;
  for (const child of layer.children) {
    if (child.rtsTrapContacts) child.isRenderGroup = enabled;
  }
}
