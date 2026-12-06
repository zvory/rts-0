import assert from 'node:assert/strict';
import { readFramebufferPixels } from '../../client/src/renderer/framebuffer_readback.js';
import { validateRenderWorkerResponse } from '../../client/src/renderer/worker_messages.js';

// Fractional scaling can leave Pixi's reported dimensions just below the
// integer framebuffer size. Exercise actual readback sizing and row orientation.
const gl = {
  drawingBufferWidth: 3,
  drawingBufferHeight: 2,
  RGBA: 0x1908,
  UNSIGNED_BYTE: 0x1401,
  readPixels(x, y, width, height, format, type, target) {
    assert.deepEqual([x, y, width, height, format, type], [0, 0, 3, 2, this.RGBA, this.UNSIGNED_BYTE]);
    assert.equal(target.length, 24);
    target.set(Array.from({ length: 24 }, (_, index) => index));
  },
};
const renderer = { width: 2.9999999999999996, height: 2.0000000000000004, gl };
const pixels = readFramebufferPixels(renderer.gl);
assert.deepEqual([pixels.width, pixels.height], [3, 2]);
assert.deepEqual([...pixels.rgba], [...Array.from({ length: 12 }, (_, i) => i + 12),
  ...Array.from({ length: 12 }, (_, i) => i)]);
validateRenderWorkerResponse({ version: 1, type: 'presented', generation: 1, payload: {
  frameId: 1, captureId: 1, workerUpdateMs: 0, workerPresentMs: 0,
  width: pixels.width, height: pixels.height, rgba: pixels.rgba.buffer,
} });
for (const unavailable of [null, { ...gl, drawingBufferWidth: 0 }, { ...gl, drawingBufferHeight: 0 }]) {
  assert.throws(() => readFramebufferPixels(unavailable), /no readable WebGL surface/);
}
