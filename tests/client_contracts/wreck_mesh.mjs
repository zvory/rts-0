import assert from "node:assert/strict";
import { particleMesh } from "../../client/src/renderer/particle_mesh.js";
import { drawWreckEffect, wreckKinds } from "../../client/src/renderer/wreck_effect.js";

let released = 0;
class Mesh {
  constructor({ geometry }) {
    this.geometry = geometry;
    this.position = this.scale = { copyFrom() {} };
  }
  on(event, callback) {
    assert.equal(event, "destroyed");
    this.destroy = callback;
  }
}

const P = {
  Mesh,
  Shader: {
    from: () => ({
      destroy() {
        released++;
      },
    }),
  },
  BufferUsage: { VERTEX: 1, COPY_DST: 2 },
  Geometry: class {
    constructor({ attributes }) {
      this.buffer = attributes.aPosition.buffer;
      this.indexBuffer = {};
    }
    destroy(buffers) {
      assert.equal(buffers, true);
      released++;
    }
  },
  Buffer: class {
    setDataWithSize(data, count) {
      this.data = data;
      this.count = count;
    }
  },
};

// Packed tint and opacity are quantized once per particle. Keep disk and
// spark indices in insertion order even when a frame reuses a larger buffer.
const mesh = particleMesh(P);
mesh.disk(2, 4, 1, 0x123456, 0.5);
mesh.spark(0, 0, 1, 0, 2, 0xff0000, 1);
mesh.finish();
const { buffer, indexBuffer } = mesh.geometry;
assert.equal(buffer.count, (17 + 4) * 3);
assert.deepEqual([...buffer.data.slice(0, 2)], [2, 4]);
assert.equal(new Uint32Array(buffer.data.buffer)[2], 0x7f563412);
for (let i = 0; i < 16; i++) {
  assert.deepEqual([...indexBuffer.data.slice(3 * i, 3 * i + 3)], [i + 1, 0, i || 16]);
}
assert.deepEqual([...indexBuffer.data.slice(-6)], [17, 18, 19, 18, 19, 20]);
mesh.spark(0, 0, 1, 0, 2, 0xff0000, 1);
mesh.disk(3, 5, 1, 0x777777, 1);
mesh.finish();
assert.deepEqual([...indexBuffer.data.slice(6, 12)], [5, 4, 20, 6, 4, 5]);
assert.equal(indexBuffer.data.length, 6 + 16 * 3);
mesh.finish();
assert.equal(mesh.visible, false);
mesh.destroy();

const saved = globalThis.PIXI;
try {
  globalThis.PIXI = P;
  for (const kind of wreckKinds)
    for (let variant = 0; variant < 3; variant++) {
      const container = { parent: { addChild: (m) => m }, alpha: 0.75, zIndex: 4 };
      const body = { container };
      let first;
      for (let age = 0; age < 1150; age += 23) {
        drawWreckEffect(body, kind, variant, age);
        const m = body.plume;
        first ??= m;
        assert.equal(first, m);
        assert.equal(m.zIndex, 5);
        assert.equal(m.alpha, 0.75);
        // The opening sparks give way to smoke through the end of the fall.
        assert.equal(m.visible, true, `${kind} variant ${variant} at ${age}ms`);
        const { buffer: b, indexBuffer: indices } = m.geometry;
        assert(indices.data.length > 0 && indices.data.length % 3 === 0);
        for (let i = 0; i < b.count; i += 3) assert(Number.isFinite(b.data[i] + b.data[i + 1]));
        for (const index of indices.data) assert(index < b.count / 3);
      }
      first.destroy();
    }
} finally {
  if (saved === undefined) delete globalThis.PIXI;
  else globalThis.PIXI = saved;
}
assert.equal(released, 2 * (1 + 3 * wreckKinds.size));
console.log("Wreck mesh ordering, reuse, bounds and teardown passed");
