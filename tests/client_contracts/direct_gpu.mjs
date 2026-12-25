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
};
const group = {
  T, scene: { children: [batch] }, targets: [body, { ...body }],
  offsets: [[11, 21], [31, 41]], prepareBatches() { return [batch]; },
};

const views = [{frame:{x:0,y:0,width:80,height:80}}, {frame:{x:80,y:0,width:68,height:68}}];
direct.draw(group, views);
assert.deepEqual(direct.gpu.draws, [[group.scene, surface, true]]);
const { screenBox, modelDepth, modelLens } = batch.geometry.attributes;
assert.equal(screenBox.meshPerAttribute, 2);
assert.equal(modelLens.meshPerAttribute, 2);
assert.deepEqual([...modelLens.array], [-.25, .125, .5, -.25, .125, .5]);
assert.deepEqual([...screenBox.array], [80, 0, 148, 68, 0, 0, 80, 80]);
assert.deepEqual([...modelDepth.array], [31, 41, 0, 11, 21, 0]);
assert.equal(gl.fb, surface);
const shader = { uniforms: {}, vertexShader: "#include <project_vertex>", fragmentShader: T.ShaderLib.basic.fragmentShader };
batch.material.onBeforeCompile(shader, direct.gpu);
assert.match(shader.fragmentShader, /greaterThanEqual\(gl_FragCoord.xy, tileBounds.zw\)/);
assert.match(shader.fragmentShader, /lessThan\(gl_FragCoord.xy, tileBounds.xy\)/);
assert.match(shader.fragmentShader, /if \(!modelNight\) gl_FragColor/);
for (const night of [false, true, false]) {
  owner._map = { night };
  direct.draw(group, views);
  assert.equal(shader.uniforms.modelNight.value, night, "reused programs follow the map");
}
for (const body of group.targets) body.perspective = null;
for (const [width, height, resolution, zoom] of [[320,200,.25,1], [481,321,1,1], [1280,800,2.2,3]]) {
  system.viewport = { width, height };
  renderer.resolution = resolution;
  owner.world.scale.x = zoom;
  direct.draw(group, views);
  assert.deepEqual([...modelLens.array], [0,0,0,0,0,0]);
  assert.deepEqual([...screenBox.array], [80, 0, 148, 68, 0, 0, 80, 80]);
  assert.deepEqual(gl.view, [0, 0, width, height]);
  assert.deepEqual(direct.uniforms.directSheet.value.toArray(), [2 / width, 2 / height]);
}
direct.gpu.fail = true;
assert.throws(() => direct.draw(group, views), /draw failed/);
assert.equal(system.renderSurface, surface);
assert.equal(system.renderTarget, target);
assert.equal(gl.fb, surface);
assert.deepEqual(gl.view, [0, 0, 1280, 800]);

direct.gpu.fail = false;
const standard = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial(), 4);
standard.directSlots = batch.directSlots;
standard.directCopies = batch.directCopies;
group.scene.children = [standard];
group.prepareBatches = () => [standard];
owner._map = { night: true };
owner._night = { blockers: () => {}, modelHeadlights: new Map([[group.targets[1], [1, 0, 0, 0.5]]]) };
direct.draw(group, views, { stride: 80, columns: 2 });
const litShader = { ...T.ShaderLib.standard, uniforms: {} };
standard.material.onBeforeCompile(litShader, direct.gpu);
const { headlightMap, headlightPage } = litShader.uniforms;
assert.match(litShader.vertexShader, /texelFetch\(headlightMap/);
assert.match(litShader.fragmentShader, /dot\(normal, modelHeadlight.xyz\)/);
assert.deepEqual([...headlightPage.value], [80, 2]);
assert.deepEqual([...headlightMap.value.image.data.slice(0, 8)], [0, 0, 0, 0, 1, 0, 0, 0.5]);
owner._night.modelHeadlights.clear();
direct.draw(group, views, { stride: 80, columns: 2 });
assert.equal(headlightPage.value[0], 0, "an unlit page does not sample the previous page's light");

let disposals = 0;
direct.target.addEventListener("dispose", () => disposals++);
headlightMap.value.addEventListener("dispose", () => disposals++);
direct.destroy();
assert.equal(disposals, 2);
assert.equal(direct.gpu.disposed, true);
console.log("Model tile projection, clipping and framebuffer restoration passed");
