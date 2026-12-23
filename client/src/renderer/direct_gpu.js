import { sync } from "./resident_stream.js";
import { ModelPixels } from "./model_pixels.js";

// Model coordinates use the original orthographic camera. Unproject the
// billboard displacement onto the tilted map, retaining homogeneous W so
// interpolation across each triangle survives the final perspective divide.
const project = `
  #include <project_vertex>
  vec4 localView = mvPosition - viewMatrix * vec4(modelDepth.x, 0., modelDepth.y, 0.);
  vec4 clip = projectionMatrix * localView;
  // Subtract the view translation so infantry and vehicles share depth zero.
  float modelZ = (localView.z - viewMatrix[3].z) * projectionMatrix[0][0] * .5;
  float lensW = max(.01, 1. - modelZ * modelLens.z);
  clip.xy = (clip.xy + vec2(2., -2.) * modelLens.xy * modelZ) / lensW;
  // Depth must be affine in screen space. Divide its displacement from
  // the model origin by the same W as XY, so a sloped face stays planar
  // across triangles. Keep even extreme zooms inside this body's layer.
  float originZ = projectionMatrix[2][2] * viewMatrix[3].z + projectionMatrix[3].z;
  clip.z = clamp(originZ + (clip.z - originZ) / lensW, -1., 1.);
  vec2 offsetPx = vec2(clip.x, -clip.y) * screenBox.z;
  offsetPx.y += screenBox.w;
  // Apply perspective at the ground anchor, keeping model offsets upright.
  if (directTilt.z > 0.) {
    float w = 1. - screenBox.y * directTilt.z;
    vec2 center = screenBox.xy * vec2(1., directTilt.w);
    gl_Position = vec4((center + offsetPx) * directSheet.xy, (modelDepth.z + clip.z * directStep) * w, w);
  } else {
    float divisor = 1. + offsetPx.y * directTilt.x;
    vec2 plane = screenBox.xy + offsetPx * vec2(1., directTilt.y);
    vec2 ndc = plane * directSheet.xy + directSheet.zw * divisor;
    gl_Position = vec4(ndc, (modelDepth.z + clip.z * directStep) * divisor, divisor);
  }
  // Keep perspective interpolation without changing layer depth.
  gl_Position *= lensW;
`;

// Batches own their geometry and materials. Extend the color shader once,
// leaving the pose palette and the separate shadow material intact.
function install(batch, T, uniforms) {
  const material = batch.material;
  const key = material.customProgramCacheKey();
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => key + "-battlefield";
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      attribute vec4 screenBox;
      attribute vec3 modelDepth;
      attribute vec3 modelLens;
      uniform vec4 directSheet;
      uniform vec4 directTilt;
      uniform float directStep;
    ` + shader.vertexShader.replace("#include <project_vertex>", project);
    shader.fragmentShader = "uniform vec3 directTint;\n" + shader.fragmentShader.replace(
      "#include <dithering_fragment>", "#include <dithering_fragment>\n gl_FragColor.rgb *= directTint;");
  };
  if (batch.streamOwner) {
    const display = batch.streamOwner.display;
    batch.geometry.setAttribute("screenBox", display.box);
    batch.geometry.setAttribute("modelDepth", display.depth);
    batch.geometry.setAttribute("modelLens", display.lens);
    return display;
  }
  const n = batch.instanceMatrix.count / batch.directCopies;
  function attribute(name, size) {
    const attr = new T.InstancedBufferAttribute(new Float32Array(n * size), size, false, batch.directCopies);
    attr.setUsage(T.DynamicDrawUsage);
    batch.geometry.setAttribute(name, attr);
    return attr;
  }
  return {
    box: attribute("screenBox", 4),
    depth: attribute("modelDepth", 3),
    lens: attribute("modelLens", 3),
  };
}

function update(group, uniforms, world, cx, cy) {
  const zoom = world?.scale.x;
  group.prepareBatches();
  for (const batch of group.scene.children) {
    if (!batch.visible || !batch.directSlots) continue;
    const { box, depth, lens } = batch.display ??= install(batch, group.T, uniforms);
    if (batch.streamOwner) continue;
    for (let i = 0; i < batch.count / batch.directCopies; ++i) {
      const slot = batch.directSlots[i];
      const body = group.targets[slot];
      if (world) {
        const { container } = body;
        const size = body.modelSize * container.scale.x * zoom;
        box.setXYZW(i, container.x * zoom + world.x - cx, container.y * zoom + world.y - cy,
          size / 2, (.5 - body.modelAnchor) * size);
      } else {
        // A filtered or translucent body fills its own Pixi texture. The
        // sprite applies its transform and opacity once after composition.
        box.setXYZW(i, 0, 0, 1, 0);
      }
      const p = body.perspective;
      lens.setXYZ(i, p?.x ?? 0, p?.y ?? 0, p?.scale ?? 0);
      const offset = group.offsets?.[slot];
      depth.setXYZ(i, offset?.[0] ?? 0, offset?.[1] ?? 0, world ? body.directDepth : 0);
    }
    const count = batch.count / batch.directCopies;
    sync(box, count);
    sync(lens, count);
    sync(depth, count);
  }
}

export class DirectGpu {
  constructor(owner) {
    this.owner = owner;
  }

  init(gl, T) {
    // Pixi may leave DOM-image unpack flags enabled. WebGL rejects both
    // when Three creates its placeholder 3D and array textures.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const gpu = this.gpu = new T.WebGLRenderer({ canvas: gl.canvas, context: gl, alpha: true });
    gpu.autoClear = false;
    gpu.outputColorSpace = T.SRGBColorSpace;
    gpu.toneMapping = T.ACESFilmicToneMapping;
    gpu.toneMappingExposure = 1.15;
    gpu.shadowMap.type = T.PCFShadowMap;
    // Three's external framebuffer path borrows Pixi's attachments. No color
    // texture is allocated. Preserve normal tone mapping on that target.
    this.target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace });
    this.target.isXRRenderTarget = true;
    this.pixels = new ModelPixels(T);
    const set = gpu.state.setMaterial;
    gpu.state.setMaterial = (material, cw) =>
      set(material, this.flippedTarget && gpu.getRenderTarget() === this.flippedTarget ? !cw : cw);
    this.uniforms = {
      directTint: { value: new T.Vector3() },
      directStep: { value: 0 },
      directTilt: { value: new T.Vector4() },
      directSheet: { value: new T.Vector4() },
    };
  }

  draw(groups, count, isolated = false) {
    if (!count) return;
    const { world, app, _mapTiltDegrees: degrees } = this.owner;
    const pixi = app.renderer;
    const { gl, renderTarget: system } = pixi;
    const { renderTarget, renderSurface, viewport } = system;
    if (!renderTarget.isRoot) system.ensureDepthStencil();
    const fb = system.getGpuRenderTarget(renderTarget).framebuffer ?? null;
    const { width, height, x = 0, y = 0 } = viewport;
    try {
      gl.bindVertexArray(null);
      if (!this.gpu) this.init(gl, groups[0].T);
      const { gpu, target, uniforms } = this;
      const screen = !isolated && this.owner._worldProjection?.degrees;
      // Shadow cameras and the fullscreen copy retain their normal winding.
      this.flippedTarget = isolated ? target : degrees && !screen ? this.pixels.target : null;
      const tilt = degrees * Math.PI / 180;
      const crop = !isolated && !screen && degrees && this.owner._mapTiltPresentation.sheet.crop;
      const cx = crop ? pixi.screen.width - crop.x : pixi.screen.width / 2;
      const cy = crop ? pixi.screen.height - crop.y : pixi.screen.height / 2;
      const sx = 2 * pixi.resolution / width, sy = 2 * pixi.resolution / height;
      const sign = this.flippedTarget ? 1 : -1;
      const tint = isolated ? 0xffffff : world.tint;
      uniforms.directTint.value.set((tint >> 16 & 255) / 255, (tint >> 8 & 255) / 255, (tint & 255) / 255);
      if (isolated) {
        uniforms.directTilt.value.set(0, 1, 0, 0);
        uniforms.directSheet.value.set(1, 1, 0, 0);
      } else {
        uniforms.directTilt.value.set(Math.tan(tilt) / (3 * pixi.screen.height), 1 / Math.cos(tilt),
          screen ? Math.sin(tilt) / (3 * pixi.screen.height) : 0, Math.cos(tilt));
        uniforms.directSheet.value.set(sx, sign * sy, cx * sx - 1, sign * (cy * sy - 1));
      }
      uniforms.directStep.value = .99 / count;
      gpu.resetState();
      target.viewport.set(x, y, width, height);
      gpu.setRenderTargetFramebuffer(target, fb);
      gpu.setRenderTarget(target);
      gl.depthRange(0, 1);
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (!isolated) this.pixels.begin(gpu, width, height, pixi.resolution);
      for (const group of groups) {
        if (!group.targets.length) continue;
        update(group, uniforms, isolated ? null : world, cx, cy);
        gpu.shadowMap.enabled = !!group.selfShadow;
        gpu.render(group.scene, group.camera);
      }
      if (!isolated) {
        gpu.setRenderTarget(target);
        gpu.render(this.pixels.quad, this.pixels.camera);
      }
      this.active = true;
    } finally {
      // Reset both state caches while preserving the in-progress Pixi pass.
      this.gpu?.resetState();
      gl.useProgram(null);
      pixi.resetState();
      system.renderTarget = renderTarget;
      system.renderSurface = renderSurface;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(x, y, width, height);
    }
  }

  marker(z) {
    if (!this.active) return;
    const gl = this.owner.app.renderer.gl;
    gl.depthRange(z, z);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    const { gl, renderTarget } = this.owner.app.renderer;
    if (renderTarget.renderTarget && !renderTarget.renderTarget.isRoot)
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    gl.depthRange(0, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  destroy() {
    this.finish();
    this.pixels?.destroy();
    this.target?.dispose();
    this.gpu?.dispose();
  }
}
