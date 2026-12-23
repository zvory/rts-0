// The tighter tilted battlefield was measured through 4K. Keep larger
// framebuffers on the serial path until their GPU queue is measured.
// Width and height are framebuffer pixels, including the display scale.
export function useFrameBatching({ width, height }) {
  return width * height <= 3840 * 2160;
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
