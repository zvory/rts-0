// Pixi 8.19 overwrites the same GPU storage when a batch still fits. Earlier
// draws can be using it. These two batch buffers replace their entire live prefix,
// so use fresh stream storage without changing their buffer handles or draw data.
export function installPixiBatchBufferStreaming(renderer, pixiVersion) {
  if (pixiVersion !== "8.19.0" || renderer.context.webGLVersion !== 2) return;

  const previousUpdate = renderer.buffer.updateBuffer;
  renderer.buffer.updateBuffer = function updateBatchBuffer(buffer) {
    const label = buffer.descriptor?.label;
    const data = buffer.data;
    const attributes = label === "attribute-batch-buffer" && data instanceof Float32Array;
    const indices = label === "index-batch-buffer"
      && (data instanceof Uint16Array || data instanceof Uint32Array);
    if (!attributes && !indices) return previousUpdate.call(this, buffer);

    const count = buffer._updateSize / data.BYTES_PER_ELEMENT;
    if (!Number.isInteger(count) || count <= 0 || count > data.length) {
      return previousUpdate.call(this, buffer);
    }

    const gl = renderer.gl;
    const glBuffer = this.getGlBuffer(buffer);
    if (glBuffer.type !== (attributes ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER)) {
      return previousUpdate.call(this, buffer);
    }
    if (buffer._updateID !== glBuffer.updateID) {
      gl.bindBuffer(glBuffer.type, glBuffer.buffer);
      gl.bufferData(glBuffer.type, data, gl.STREAM_DRAW, 0, count);
      glBuffer.byteLength = buffer._updateSize;
      glBuffer.updateID = buffer._updateID;
    }
    return glBuffer;
  };
}
