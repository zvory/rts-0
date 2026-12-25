import { makeNight } from "./night_gpu.js";
import { buildBlockers } from "./night_blockers.js";
import { lightModels } from "./night_receivers.js";

// Grade the landscape before drawing the depth-sorted models. Their own cool
// fill stays readable between flashes and outside headlight beams.
// Fog, reveal ghosts, health bars, orders and editor controls stay in Pixi's
// normal draw order and never participate in the shadow-caster list.
export function installNight(renderer) {
  (renderer._cycleNight ?? renderer._night)?.destroy();
  renderer._night = renderer._cycleNight = null;
  const cycling = renderer._map?.weatherCycle?.nightSeconds;
  if ((!renderer._map?.night && !cycling) || !globalThis.PIXI?.RenderContainer || !renderer.app?.renderer?.gl) return;

  const node = new PIXI.RenderContainer({ render: () => draw(renderer, scene) });
  const scene = {
    lamps: [],
    interiorSpills: [],
    flashes: [],
    rockets: [],
    smokes: [],
    bodies: new Map(),
    modelHeadlights: new Map(),
    blockers: null,
    gpu: null,
    now: 0,
    disabled: false,
    darkness: 1,
    setDarkness(value) {
      node.visible = value > 0;
      this.darkness = value;
    },
    beginFrame() {
      this.lamps.length = this.flashes.length = this.rockets.length = this.smokes.length = 0;
      this.interiorSpills.length = 0;
      this.bodies.clear();
      this.modelHeadlights.clear();
      this.blockers = null;
    },
    prepare() {
      if (this.disabled) return;
      const blockers = buildBlockers(renderer, this);
      if (this.lamps.length) lightModels(renderer, this, blockers);
      this.blockers = blockers;
    },
    destroy() {
      node.parent?.removeChild(node);
      node.destroy();
      this.gpu?.destroy();
      this.gpu = null;
    },
  };
  if (cycling) {
    renderer._cycleNight = scene;
    scene.setDarkness(0);
  } else renderer._night = scene;
  renderer.world.addChildAt(node, renderer.world.getChildIndex(renderer.layers.units));
}

function draw(renderer, scene) {
  const pixi = renderer.app.renderer;
  const { gl, renderTarget: system } = pixi;
  const { renderTarget, renderSurface, viewport } = system;
  // Never composite into offscreen passes such as unit masks or minimap textures.
  if (!scene.blockers || scene.disabled || !renderTarget.isRoot || gl.isContextLost()) return;
  const { width, height, x = 0, y = 0 } = viewport;
  try {
    scene.gpu ??= makeNight(gl);
    scene.gpu.render(renderer, scene, scene.now);
  } catch (error) {
    // Keep the original battlefield visible on unsupported or exhausted hardware.
    scene.gpu?.destroy();
    scene.gpu = null;
    scene.disabled = true;
    renderer._recordRenderError?.("nightLighting", error);
  } finally {
    // Match the direct-model pass when returning control to Pixi mid-frame.
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.activeTexture(gl.TEXTURE0);
    pixi.resetState();
    system.renderTarget = renderTarget;
    system.renderSurface = renderSurface;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(x, y, width, height);
  }
}
