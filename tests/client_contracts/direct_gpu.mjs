import assert from "node:assert/strict";
import * as Three from "../../client/assets/experiments/rifleman-live-3d/three/three.module.js";
import { DirectGpu } from "../../client/src/renderer/direct_gpu.js";

// Model state and Pixi's borrowed framebuffer have different owners. Simulate
// both renderer resets, including the case where submission throws.
const calls = [];
const gl = {
  DEPTH_BUFFER_BIT: 256,
  pixelStorei(_, value) { assert.equal(value, false); },
  depthRange: (...args) => calls.push(args),
  clear: bits => assert.equal(bits, 256),
  bindFramebuffer(_, fb) { this.fb = fb; },
  viewport(...args) { this.view = args; },
  bindVertexArray() {}, clearDepth() {}, enable() {}, disable() {}, depthMask() {},
  useProgram() {}, depthFunc() {}, invalidateFramebuffer() {},
};
class WebGLRenderer {
  shadowMap = {};
  state = { setMaterial: (_, cw) => { this.clockwise = cw; } };
  resetState() { gl.fb = null; }
  setRenderTargetFramebuffer(target, fb) { this.borrowed = target; this.fb = fb; }
  getRenderTarget() { return this.current; }
  setRenderTarget(target) {
    this.current = target;
    gl.fb = target === this.borrowed ? this.fb : target;
  }
  clear(...args) {
    assert.equal(gl.fb, direct.pixels.target);
    assert.deepEqual(args, [true, true, false]);
  }
  draws = [];
  render(scene) {
    if (this.fail) throw new Error("draw failed");
    this.state.setMaterial(scene.material ?? scene.children[0].material, false);
    this.draws.push([scene, gl.fb, this.clockwise]);
  }
  dispose() { this.disposed = true; }
}
const T = { ...Three, WebGLRenderer };
const surface = {};
const target = { isRoot: false };
const system = {
  renderSurface: surface, renderTarget: target, viewport: { width: 480, height: 320 },
  ensureDepthStencil() { assert.equal(target.isRoot, false); },
  getGpuRenderTarget() { return { framebuffer: target.isRoot ? null : surface }; },
};
const renderer = {
  gl, renderTarget: system, screen: { width: 240, height: 160 }, resolution: 2,
  resetState() { system.renderSurface = system.renderTarget = null; },
};
const owner = {
  app: { renderer }, world: { scale: { x: 2 }, x: 20, y: 30, tint: 0xabcdef },
  _mapTiltDegrees: 35, _mapTiltPresentation: { sheet: { crop: { x: 16, y: 23 } } },
};
const direct = new DirectGpu(owner);
const batch = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 4);
batch.directSlots = [1, 0];
batch.directCopies = 2;
const body = {
  perspective: { x: -.25, y: .125, scale: .5 },
  container: { x: 5, y: 8, scale: { x: 1 } }, modelSize: 24, modelAnchor: .75, directDepth: .5,
};
const group = {
  T, scene: { children: [batch] }, targets: [body, { ...body, directDepth: -.5 }],
  offsets: [[11, 21], [31, 41]], prepareBatches() {},
};

direct.draw([group], 2);
const { target: pixels, quad } = direct.pixels;
assert.deepEqual([pixels.width, pixels.height], [120, 80]);
assert.equal(pixels.texture.internalFormat, "RGBA8");
assert.equal(quad.material.uniforms.colorMap.value, pixels.texture);
assert.equal(pixels.texture.magFilter, T.NearestFilter);
assert.equal(pixels.depthTexture.magFilter, T.NearestFilter);
assert.equal(quad.material.uniforms.depthMap.value, pixels.depthTexture);
assert.deepEqual(direct.gpu.draws, [[group.scene, pixels, true], [quad, surface, false]]);
const { screenBox, modelDepth } = batch.geometry.attributes;
assert.equal(screenBox.meshPerAttribute, 2);
const lens = batch.geometry.attributes.modelLens;
assert.equal(lens.meshPerAttribute, 2);
assert.deepEqual([...lens.array], [-.25, .125, .5, -.25, .125, .5]);
assert.deepEqual([...screenBox.array.slice(0, 4)], [-194, -91, 24, -12]);
assert.deepEqual([...modelDepth.array], [31, 41, -.5, 11, 21, .5]);
direct.marker(.4);
direct.finish();
assert.deepEqual(calls.slice(-2), [[.4, .4], [0, 1]]);
assert.equal(gl.fb, surface);
direct.draw([group], 1, true);
assert.equal(direct.gpu.draws.length, 3);
assert.deepEqual([...lens.array.slice(0, 3)], [-.25, .125, .5], "filtered tiles retain model perspective");
assert.deepEqual(direct.gpu.draws[2], [group.scene, surface, true]);
assert.deepEqual([...screenBox.array.slice(0, 4)], [0, 0, 1, 0]);
assert.deepEqual(direct.uniforms.directTint.value.toArray(), [1, 1, 1]);
direct.finish();

target.isRoot = true;
owner._worldProjection = { degrees: 35 };
direct.draw([group], 2);
assert.deepEqual([...screenBox.array.slice(0, 4)], [-90, -34, 24, -12]);
assert.deepEqual(direct.gpu.draws.slice(-2), [[group.scene, pixels, false], [quad, null, false]]);
const angle = 35 * Math.PI / 180;
assert.equal(direct.uniforms.directTilt.value.z, Math.sin(angle) / 480);
assert.equal(direct.uniforms.directTilt.value.w, Math.cos(angle));
assert.equal(direct.uniforms.directSheet.value.y, -2 / 160);
direct.finish();
owner._worldProjection.degrees = 0;
owner._mapTiltDegrees = 0;
for (const target of group.targets) target.perspective = null;
direct.draw([group], 2);
assert.deepEqual([...screenBox.array.slice(0, 4)], [-90, -34, 24, -12]);
assert.deepEqual([...lens.array], [0, 0, 0, 0, 0, 0], "flat mode clears reused lens attributes");
assert.equal(gl.fb, null);
direct.finish();
target.isRoot = false;
direct.gpu.fail = true;
assert.throws(() => direct.draw([group], 2), /draw failed/);
assert.equal(system.renderSurface, surface);
assert.equal(system.renderTarget, target);
assert.equal(gl.fb, surface);
assert.deepEqual(gl.view, [0, 0, 480, 320]);
direct.gpu.fail = false;
// Reuse one pass across resizes, resolution changes and camera zoom.
target.isRoot = true;
for (const [width, height, resolution, zoom, expected] of [
  [320, 200, .25, 1, [320, 200]],
  [481, 321, 1, 1, [241, 161]],
  [1280, 800, 1, 1, [640, 400]],
  [2560, 1600, 2, 1, [640, 400]],
  [2816, 1760, 2.2, 1, [640, 400]],
  [2816, 1760, 2.2, 3, [640, 400]],
  [2825, 1762, 2.2, 3, [642, 401]], // 1284 × 801 CSS, rounded in opposite directions
  [1601, 1001, 1.25, 1, [641, 401]],
]) {
  system.viewport = { width, height };
  renderer.resolution = resolution;
  renderer.screen = { width: width / resolution, height: height / resolution };
  owner.world.scale.x = zoom;
  direct.draw([group], 2);
  assert.equal(direct.pixels.target, pixels);
  assert.deepEqual([pixels.width, pixels.height], expected);
  assert.deepEqual(gl.view, [0, 0, width, height]);
  assert.equal(direct.uniforms.directSheet.value.x, 2 * resolution / width);
  assert.equal(screenBox.array[2], 12 * zoom);
  direct.finish();
}
let disposals = 0;
for (const resource of [pixels, quad.geometry, quad.material]) {
  resource.addEventListener("dispose", () => disposals++);
}
direct.destroy();
assert.equal(disposals, 3);
assert.equal(direct.gpu.disposed, true);
console.log("Direct GPU projection, depth markers, isolation and framebuffer restoration passed");
