import { publish } from "./resident_stream.js";
// Reuse the sun pass's static mesh buffers and pose palettes. Only nearby
// instances are submitted, with the original palette row in aFlash.w.
const PEAK_OPACITY = 0.55;
const FADE_MS = 245;
const BASE_RADIUS = 114;
const LENGTH_PER_HEIGHT = 1.75;

export class FlashMask {
  constructor(P, shader) {
    this.P = P;
    this.shader = shader;
    this.container = new P.Container();
    this.batches = new Map();
    this.uniforms = new P.UniformGroup({
      uMaskOrigin: { value: new Float32Array(2), type: "vec2<f32>" },
      uMaskScale: { value: 1, type: "f32" },
    });
  }

  create(source, model, palette, stride, key = source) {
    const P = this.P;
    const buffer = new P.Buffer({ data: new Float32Array((stride + 4) * 16),
      usage: P.BufferUsage.VERTEX | P.BufferUsage.COPY_DST, shrinkToFit: false });
    const row = { buffer, stride: (stride + 4) * 4, instance: true };
    // Pixi sizes non-indexed draws from the first attribute. Preserve
    // aCorner so growing the instance buffer cannot change the vertex count.
    const attributes = {};
    for (const [name, attr] of Object.entries(source.attributes)) {
      attributes[name] = attr.instance ? { ...attr, ...row } : { ...attr };
    }
    attributes.aFlash = { ...row, format: "float32x4", offset: stride * 4 };
    const geometry = new P.Geometry({ attributes, indexBuffer: source.indexBuffer });
    const mesh = new P.Mesh({ geometry, shader: this.shader(model, palette) });
    this.container.addChild(mesh);
    const batch = { buffer, mesh };
    this.batches.set(key, batch);
    return batch;
  }

  // A model's parts share their ground origin. Cache only this draw's
  // projections, checking both coordinates even when units line up.
  projections(x, y, shared) {
    const cache = shared && this.byX;
    const cached = cache && cache.get(x);
    if (cached && cached.y === y) return cached.hits;
    let first, second, best = 0.015, next = 0.015;
    for (const light of this.lights) {
      const r2 = (x - light.x) ** 2 + (y - light.y) ** 2;
      if (r2 < 1 || r2 >= light.radius2) continue;
      const strength = light.alpha * (1 - r2 / light.radius2);
      if (strength > best) {
        next = best; second = first; best = strength; first = light;
      } else if (strength > next) {
        next = strength; second = light;
      }
    }
    const hits = first ? [] : null;
    // Opaque mask writes leave the strongest light on top.
    for (let k = second ? 1 : 0; first && k >= 0; k--) {
      const light = k ? second : first;
      const scale = LENGTH_PER_HEIGHT / Math.hypot(x - light.x, y - light.y);
      hits.push({ dx: (x - light.x) * scale, dy: (y - light.y) * scale, strength: k ? next : best });
    }
    if (cache) cache.set(x, { y, hits });
    return hits;
  }

  submit(source, model, palette = null, rows = null) {
    const origin = source.attributes[model ? "aGround" : "aInstanceOrigin"];
    const data = origin.buffer.data, stride = origin.stride / 4;
    const key = rows ?? source;
    let batch = this.batches.get(key), offset = 0;
    const count = rows?.length ?? source.instanceCount;
    for (let row = 0; row < count; row++) {
      const i = rows ? rows[row] : row;
      const start = stride * i, base = start + origin.offset / 4;
      const x = data[base], y = data[base + 1];
      const hits = this.projections(x, y, model === true);
      if (!hits) continue;
      batch ??= this.create(source, model, palette, stride, key);
      for (const hit of hits) {
        let out = batch.buffer.data;
        if (offset === out.length) {
          out = new Float32Array(offset * 2);
          out.set(batch.buffer.data);
          batch.buffer.data = out;
        }
        out.set(data.subarray(start, start + stride), offset);
        offset += stride;
        out[offset++] = hit.dx;
        out[offset++] = hit.dy;
        out[offset++] = hit.strength;
        out[offset++] = i;
      }
    }
    if (!offset) return;
    batch.mesh.visible = true;
    batch.mesh.geometry.instanceCount = offset / (stride + 4);
    publish(batch.buffer, batch.buffer.data, offset);
    this.active = true;
  }

  draw(layer, { viewport, mask }) {
    this.lights = [];
    for (const impact of viewport.impacts) {
      const t = (viewport.now - impact.createdAt) / FADE_MS;
      if (t < 0 || t >= 1) continue;
      const radius = BASE_RADIUS * Math.max(0.55, impact.radiusTiles / 2);
      this.lights.push({ x: impact.x, y: impact.y, radius2: radius ** 2,
        alpha: PEAK_OPACITY * (1 - t) });
    }
    if (!this.lights.length) return;
    this.byX = new Map();
    this.active = false;
    for (const { mesh } of this.batches.values()) mesh.visible = false;
    this.submit(layer.unitGeometry, false);
    const batches = layer.modelBatches;
    if (batches) {
      for (const { batch, rows } of batches.parts.values()) {
        if (batch.mesh.visible) this.submit(batch.mesh.geometry, true, null, rows);
      }
      for (const group of batches.rigs.values()) for (const { mesh, clip, source } of group) {
        if (mesh.visible) this.submit(mesh.geometry, clip ? "clip" : "rig", source);
      }
    }
    if (!this.active) return;
    this.uniforms.uniforms.uMaskOrigin.set([mask.minX, mask.minY]);
    layer.flashTexture.resize(mask.widthPx * 2, mask.heightPx * 2, 1);
    layer.renderer.render({ container: this.container, target: layer.flashTexture, clear: true, clearColor: [0,0,0,0] });
    layer.uniforms.uniforms.uFlashActive = 1;
  }

  destroy() {
    for (const { mesh, buffer } of this.batches.values()) {
      mesh.geometry.destroy(false);
      mesh.shader.destroy();
      buffer.destroy();
    }
    this.container.destroy({ children: true });
    this.batches.clear();
  }
}
