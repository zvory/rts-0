export function readFramebufferPixels(gl) {
  // Pixi's logical screen size multiplied by resolution can retain fractional
  // rounding error. WebGL owns the actual integer pixel dimensions for readback.
  const width = gl?.drawingBufferWidth || 0;
  const height = gl?.drawingBufferHeight || 0;
  if (!gl || width <= 0 || height <= 0) throw new Error("Pixi worker capture has no readable WebGL surface.");
  const bottomUp = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bottomUp);
  const rgba = new Uint8Array(bottomUp.length);
  const stride = width * 4;
  for (let y = 0; y < height; y += 1) {
    rgba.set(bottomUp.subarray(y * stride, (y + 1) * stride), (height - y - 1) * stride);
  }
  return { rgba, width, height };
}
