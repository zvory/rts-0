import { isDiscipleKind } from "../protocol.js";
import { COLORS } from "../config.js";

const STRIDE = 8;
const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec4 aRect;
in vec4 aColor;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
out vec4 vColor;
void main(){
  vec2 p = aRect.xy + aPosition * aRect.zw;
  gl_Position = vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(p,1.)).xy,0.,1.);
  vColor = aColor;
}`;
const fragment = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 finalColor;
void main(){ finalColor = vColor; }`;

// Reuse the pool's insertion order so overlapping bars composite in the
// same order even when interpolation changes the order of visible entities.
export class HpBarBatch {
  constructor(P, layer) {
    this.data = new Float32Array(1024 * STRIDE);
    this.buffer = new P.Buffer({
      data: this.data, usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST, shrinkToFit: false,
    });
    const row = offset => ({ buffer: this.buffer, format: "float32x4", instance: true, stride: STRIDE * 4, offset });
    const geometry = new P.Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array([0,0, 1,0, 1,1, 0,1]), format: "float32x2" },
        aRect: row(0), aColor: row(16),
      },
      indexBuffer: new Uint16Array([0,1,2, 0,2,3]),
    });
    const shader = P.Shader.from({ gl: { vertex, fragment, name: "hp-rectangles" }, resources: {} });
    this.mesh = new P.Mesh({ geometry, shader });
    this.mesh.visible = false;
    layer.addChild(this.mesh);
  }

  canBatch(entities) {
    // Dao coronas and insight meters are interleaved with the health bars.
    return !entities.some(e => isDiscipleKind(e.kind));
  }

  rect(x, y, w, h, color, alpha) {
    const i = this.count++ * STRIDE;
    if (i === this.data.length) {
      const larger = new Float32Array(i * 2);
      larger.set(this.data);
      this.data = larger;
    }
    const a = this.data;
    a[i] = x;
    a[i+1] = y;
    a[i+2] = w;
    a[i+3] = h;
    a[i+4] = ((color >> 16) & 255) * alpha / 255;
    a[i+5] = ((color >> 8) & 255) * alpha / 255;
    a[i+6] = (color & 255) * alpha / 255;
    a[i+7] = alpha;
  }

  flush(pool, seen) {
    this.count = 0;
    if (this.active) for (const [id, g] of pool) {
      if (!seen.has(id) || !g.rtsBatchVisible) continue;
      const { x, y, rtsHalfWidth: half, rtsBarHeight: h, rtsDividers: ticks } = g;
      const left = x - half;
      this.rect(left - 1, y - 1, half * 2 + 2, h + 2, COLORS.hpBack, 229 / 255);
      this.rect(left, y, half * 2 * g.rtsFraction, h, g.rtsColor, 1);
      for (let i = 0; i < ticks.length; i += 2) {
        this.rect(x + ticks[i], y, ticks[i+1], h, 0, 242 / 255);
      }
    }
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.geometry.instanceCount = this.count;
    this.buffer.setDataWithSize(this.data, this.count * STRIDE, true);
  }

  destroy() {
    this.mesh.geometry.destroy(true);
    this.mesh.shader.destroy();
    this.mesh.destroy();
  }
}
