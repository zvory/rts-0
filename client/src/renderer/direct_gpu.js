import { MODEL_BATCH_CAPACITY } from "./model_batches.js";
import { addScorches, scorchTexture } from "./vehicle_damage.js";
import { sync } from "./resident_stream.js";

// Remove light-camera separation and project each pose into its own Pixi
// texture frame. The upright sprite applies camera tilt and zoom afterwards.
const project = `
  #include <project_vertex>
  vec4 localView = mvPosition - viewMatrix * vec4(modelDepth.x, 0., modelDepth.y, 0.);
  vec4 clip = projectionMatrix * localView;
  // Subtract the view translation so infantry and vehicles share depth zero.
  float modelZ = (localView.z - viewMatrix[3].z) * projectionMatrix[0][0] * .5;
  float lensW = max(.01, 1. - modelZ * modelLens.z);
  clip.xy = (clip.xy + vec2(2., -2.) * modelLens.xy * modelZ) / lensW;
  float originZ = projectionMatrix[2][2] * viewMatrix[3].z + projectionMatrix[3].z;
  clip.z = clamp(originZ + (clip.z - originZ) / lensW, -1., 1.);
  tileBounds = screenBox;
  vec2 tileUV = clip.xy * vec2(.5, -.5) + .5;
  vec2 pixel = mix(screenBox.xy, screenBox.zw, tileUV);
  gl_Position = vec4(pixel * directSheet - 1., clip.z * .99, 1.) * lensW;
`;

// Batches own their geometry and materials. Extend the color shader once,
// leaving the pose palette and the separate shadow material intact.
function install(batch, T, uniforms) {
  const material = batch.material;
  const key = material.customProgramCacheKey();
  const hull = !!batch.geometry.attributes.hullPoint;
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => key + (hull ? "-battlefield-hull" : "-battlefield");
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      attribute vec4 screenBox;
      attribute vec3 modelDepth;
      attribute vec3 modelLens;
      uniform vec2 directSheet;
      flat out highp vec4 tileBounds;
    ` + shader.vertexShader.replace("#include <project_vertex>", project);
    // Clip protruding weapons and off-axis poses at the tile edge. Adjacent
    // frames share a depth buffer and must never receive another pose's pixels.
    shader.fragmentShader = "uniform float modelDarkness;\nflat in highp vec4 tileBounds;\n" + shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>", `
        #include <clipping_planes_fragment>
        if (any(lessThan(gl_FragCoord.xy, tileBounds.xy)) ||
            any(greaterThanEqual(gl_FragCoord.xy, tileBounds.zw))) discard;
      `);
    // Apply contrast in display space, after material and trench shading.
    shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", `
      #include <dithering_fragment>
      gl_FragColor.rgb = clamp((gl_FragColor.rgb - 0.38) * mix(1.26, 1., modelDarkness) + 0.38, 0.0, 1.0);
    `);
    if (material.isMeshStandardMaterial) {
      shader.vertexShader = `
        uniform bool modelNight;
        uniform highp sampler2D headlightMap;
        uniform ivec2 headlightPage;
        flat out vec4 modelHeadlight;
      ` + shader.vertexShader.replace("tileBounds = screenBox;", `
        tileBounds = screenBox;
        modelHeadlight = vec4(0.);
        if (modelNight && headlightPage.x > 0) {
          ivec2 tile = ivec2(screenBox.xy) / headlightPage.x;
          vec4 light = texelFetch(headlightMap, ivec2(tile.x + tile.y * headlightPage.y, 0), 0);
          modelHeadlight = vec4(mat3(viewMatrix) * light.xyz, light.w);
        }
      `);
      shader.fragmentShader = "flat in vec4 modelHeadlight;\n" + shader.fragmentShader.replace(
        "#include <dithering_fragment>", `
          #include <dithering_fragment>
          if (modelHeadlight.w > 0.) {
            float facingBeam = smoothstep(.08, .95, dot(normal, modelHeadlight.xyz));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1., .89, .73),
              .33 * modelDarkness * facingBeam * min(1., modelHeadlight.w));
          }
        `);
    }
    if (hull) addScorches(shader);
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

function update(group, uniforms, views) {
  for (const batch of group.prepareBatches()) {
    if (batch.shadowOnly) continue;
    const { box, depth, lens } = batch.display ??= install(batch, group.T, uniforms);
    if (batch.streamOwner) continue;
    const frames = box.array, lenses = lens.array, depths = depth.array;
    const count = batch.count / batch.directCopies;
    for (let i = 0; i < count; ++i) {
      const slot = batch.directSlots[i];
      const body = group.targets[slot];
      const { x, y, width, height } = views[slot].frame;
      frames[4*i] = x;
      frames[4*i+1] = y;
      frames[4*i+2] = x + width;
      frames[4*i+3] = y + height;
      const p = body.perspective;
      lenses[3*i] = p?.x ?? 0;
      lenses[3*i+1] = p?.y ?? 0;
      lenses[3*i+2] = p?.scale ?? 0;
      const offset = group.offsets?.[slot];
      depths[3*i] = offset?.[0] ?? 0;
      depths[3*i+1] = offset?.[1] ?? 0;
      depths[3*i+2] = body.damageWord ?? 0;
    }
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
    const set = gpu.state.setMaterial;
    gpu.state.setMaterial = (material, cw) =>
      set(material, gpu.getRenderTarget() === this.target ? !cw : cw);
    this.uniforms = {
      modelNight: { value: false },
      modelDarkness: { value: 0 },
      scorchMap: { value: scorchTexture(T) },
      directSheet: { value: new T.Vector2() },
      headlightMap: { value: null },
      headlightPage: { value: new Int32Array(2) },
    };
  }

  prepareHeadlights(group, page) {
    const { headlightMap, headlightPage, modelNight } = this.uniforms;
    headlightPage.value[0] = 0;
    const night = this.owner._night;
    if (!modelNight.value || !page || !night?.blockers || !night.modelHeadlights.size) return;
    let texture = headlightMap.value;
    for (let i = 0; i < group.targets.length; i++) {
      const light = night.modelHeadlights.get(group.targets[i]);
      if (!light) continue;
      if (!texture) {
        const T = group.T;
        texture = headlightMap.value = new T.DataTexture(
          new Float32Array(MODEL_BATCH_CAPACITY * 4), MODEL_BATCH_CAPACITY, 1, T.RGBAFormat, T.FloatType,
        );
      }
      if (!headlightPage.value[0]) {
        texture.image.data.fill(0, 0, group.targets.length * 4);
        headlightPage.value.set([page.stride, page.columns]);
        texture.needsUpdate = true;
      }
      texture.image.data.set(light, i * 4);
    }
  }

  draw(group, views, page) {
    const pixi = this.owner.app.renderer;
    const { gl, renderTarget: system } = pixi;
    const { renderTarget, renderSurface, viewport } = system;
    if (!renderTarget.isRoot) system.ensureDepthStencil();
    const fb = system.getGpuRenderTarget(renderTarget).framebuffer ?? null;
    const { width, height, x = 0, y = 0 } = viewport;
    try {
      gl.bindVertexArray(null);
      if (!this.gpu) this.init(gl, group.T);
      const { gpu, target, uniforms } = this;
      uniforms.modelDarkness.value = this.owner._map?.darkness ?? Number(this.owner._map?.night === true);
      uniforms.modelNight.value = uniforms.modelDarkness.value > 0;
      uniforms.directSheet.value.set(2 / width, 2 / height);
      this.prepareHeadlights(group, page);
      gpu.resetState();
      target.viewport.set(x, y, width, height);
      gpu.setRenderTargetFramebuffer(target, fb);
      gpu.setRenderTarget(target);
      gl.depthRange(0, 1);
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      update(group, uniforms, views);
      gpu.shadowMap.enabled = !!group.selfShadow;
      gpu.render(group.scene, group.camera);
      // Visible materials always upload in the draw above, including when a
      // camera jump outruns prefetch. Stay inside the borrowed WebGL context.
      this.owner._kjExperiment?.warmBuildingMap(group, gpu);
    } finally {
      // Reset both state caches while preserving the in-progress Pixi pass.
      this.gpu?.resetState();
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(null);
      pixi.resetState();
      system.renderTarget = renderTarget;
      system.renderSurface = renderSurface;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(x, y, width, height);
    }
  }

  destroy() {
    this.uniforms?.scorchMap.value.dispose();
    this.uniforms?.headlightMap.value?.dispose();
    this.target?.dispose();
    this.gpu?.dispose();
  }
}
