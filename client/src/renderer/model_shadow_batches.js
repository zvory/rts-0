import { changed, heightFor, publish } from "./resident_stream.js";

// Pixi terrain casts use immutable model geometry and independently indexed
// pose rows. They share these rows with the flash mask.
const STRIDE = 16;

export class ModelShadowBatches {
  constructor(pixi, shader) {
    this.pixi = pixi;
    this.shader = shader;
    this.container = new pixi.Container();
    this.parts = new Map();
    this.casters = new Map();
    this.rigs = new Map();
  }

  create(source) {
    const P = this.pixi;
    const data = new Float32Array(STRIDE * 8);
    const buffer = new P.Buffer({ data, usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST, shrinkToFit: false });
    const row = offset => ({ buffer, format: "float32x4", instance: true, stride: STRIDE * 4, offset: offset * 4 });
    const position = source.attributes.position;
    const geometry = new P.Geometry({
      attributes: {
        aCorner: { buffer: position.isInterleavedBufferAttribute ? position.clone().array : position.array, format: "float32x3" },
        aRowX: row(0), aRowY: row(4), aRowZ: row(8), aGround: row(12),
      },
      indexBuffer: source.index?.array,
    });
    const mesh = new P.Mesh({ geometry, shader: this.shader });
    this.container.addChild(mesh);
    const batch = { data, mesh, buffer, count: 0 };
    this.casters.set(source.shadowShape ?? source, batch);
    return batch;
  }

  add(source, m, { x, y, scale, soil, groundScale }) {
    // The sunlight pass writes solid white. Identical shapes can share one
    // draw even across nonadjacent parts. Flash opacity still needs part order.
    let part = this.parts.get(source);
    if (!part) {
      const batch = this.casters.get(source.shadowShape ?? source) ?? this.create(source);
      part = { batch, rows: source.shadowShape ? [] : null, count: 0 };
      this.parts.set(source, part);
    }
    const { batch, rows } = part;
    if (rows) rows[part.count++] = batch.count;
    const offset = batch.count++ * STRIDE;
    if (offset === batch.data.length) {
      const larger = new Float32Array(offset * 2);
      larger.set(batch.data);
      batch.data = larger;
    }
    // Three uses Y up. The upright camera compresses ground Z into screen Y.
    batch.data.set([
      m[0], m[4], m[8], m[12],
      m[1], m[5], m[9], m[13] - soil,
      m[2], m[6], m[10], m[14],
      x, y, scale, scale * groundScale,
    ], offset);
  }

  flush(renderer, target) {
    for (const part of this.parts.values()) {
      if (part.rows) {
        part.rows.length = part.count;
        part.count = 0;
      }
    }
    let active = false;
    for (const batch of this.casters.values()) {
      batch.mesh.visible = batch.count > 0;
      if (!batch.count) continue;
      active = true;
      batch.mesh.geometry.instanceCount = batch.count;
      publish(batch.buffer, batch.data, batch.count * STRIDE);
      batch.count = 0;
    }
    for (const group of this.rigs.values()) for (const batch of group) {
      batch.mesh.visible = batch.count > 0;
      if (!batch.count) continue;
      active = true;
      batch.mesh.geometry.instanceCount = batch.count;
      publish(batch.buffer, batch.data, batch.count * batch.stride);
      if (!batch.clip) {
        const resized = !batch.rows || batch.count > batch.rows;
        if (resized) {
          batch.rows = heightFor(batch.count, batch.capacity);
          batch.source.resize(batch.source.width, batch.rows);
        }
        if (changed(batch, batch.palette, batch.count * batch.palette.length / batch.capacity) || resized)
          batch.source.update();
      }
      batch.count = 0;
    }
    if (active) renderer.render({ container: this.container, target, clear: false });
  }

  destroy() {
    for (const group of this.rigs.values()) for (const batch of group) {
      batch.mesh.geometry.destroy(true);
      batch.shader.destroy();
      batch.source.destroy();
    }
    this.rigs.clear();
    for (const { mesh } of this.casters.values()) mesh.geometry.destroy(true);
    this.container.destroy({ children: true });
    this.casters.clear();
    this.parts.clear();
    this.shader.destroy();
  }
}
