import { buildingOutsideView } from "./upright_building_sprite.js";
import { updateModelPerspective } from "./model_perspective.js";
import { VEHICLE_MODEL_SPAN } from "./model_lighting.js";
import { DirectModels } from "./direct_models.js";

const BUILDING_WARMUP_INTERVAL = 12;

// Each family owns its lights, camera and animation data. Additional groups
// bound joint palette sizes, not the number of units we can draw in a frame.
export class ModelGroups {
  constructor(Batches, T, scene, camera, size, merge, pendingBuildingMaps) {
    this.pendingBuildingMaps = pendingBuildingMaps;
    this.nextBuildingWarmup = BUILDING_WARMUP_INTERVAL;
    this.lights = scene.children.filter(child => child.isLight);
    this.create = (isolated = false) => {
      const target = new T.Scene();
      // Page meshes stay at identity. All pose transforms live in instance
      // data or joint palettes, so only the lights need a world matrix update.
      target.matrixWorldAutoUpdate = false;
      for (const light of this.lights) target.add(light.clone());
      const group = new Batches(T, target, camera, size, merge);
      if (isolated || size === VEHICLE_MODEL_SPAN) {
        group.capacity = isolated ? 1 : 64;
        // Bound vehicle pages to 8 × 8 even with enlarged mortars. Keep
        // shadow-map density constant on the smaller light grid.
        const factor = isolated ? 1 / 8 : 8 / 15;
        for (const {shadow} of target.children) {
          if (!shadow) continue;
          // The light sees both color meshes and out-of-view casters.
          shadow.camera.layers.enable(1);
          shadow.mapSize.multiplyScalar(factor).floor();
          for (const edge of ["left", "right", "top", "bottom"]) shadow.camera[edge] *= factor;
          shadow.camera.updateProjectionMatrix();
        }
      }
      return group;
    };
    this.groups = [];
    this.index = 0;
  }

  start(group) {
    group.selfShadow = this.selfShadow;
    for (let i = 0; i < this.lights.length; i++) {
      const light = this.lights[i], copy = group.scene.children[i];
      // Pages can survive a Lab map replacement. Keep their shadow cameras intact.
      copy.color.copy(light.color);
      copy.intensity = light.intensity;
      if (light.isHemisphereLight) copy.groundColor.copy(light.groundColor);
      copy.position.copy(light.position);
      copy.castShadow = light.castShadow;
      copy.updateMatrixWorld();
    }
  }

  push(renderer, root, kind, instance, entrenched, shadow, articulated) {
    const direct = renderer._directModels ??= new DirectModels(renderer);
    const { container } = instance;
    updateModelPerspective(renderer, instance);
    // Each page tile already composites a whole body before Pixi applies
    // container alpha. Retain immediate textures for external layers and
    // glow, and keep the original light grid for self-shadowed fades.
    if (container.parent !== renderer.layers.units || (container.alpha !== 1 && this.selfShadow) || instance.radiant) {
      const group = this.effect ??= this.create(true);
      this.start(group);
      try {
        group.push(root, kind, instance, entrenched, shadow, articulated);
        direct.isolate(group, instance);
      } finally {
        group.reset();
      }
      return;
    }
    const current = this.groups[this.index];
    if (current && current.targets.length === current.capacity) this.index++;
    const group = this.groups[this.index] ??= this.create();
    if (!group.targets.length) {
      this.start(group);
      direct.groups.push(group);
    }
    // Keep the page dimensions, tile addresses and painter order identical.
    // A building has no unit pick outline. Its pose and ground cast are
    // updated independently, even when the complete color tile is offscreen.
    if (instance.building && !shadow && buildingOutsideView(renderer, instance)) {
      if (!group.selfShadow) {
        // Use the already reserved tile once to populate this page's geometry,
        // materials and shader programs. Wait for the paint uploads and share
        // one allowance across all pages, even when many buildings arrive.
        if (renderer._renderFrameCount >= this.nextBuildingWarmup &&
            this.pendingBuildingMaps?.size === 0 && !group.plans.has(instance.model.root)) {
          this.nextBuildingWarmup = renderer._renderFrameCount + BUILDING_WARMUP_INTERVAL;
          group.push(root, kind, instance, entrenched, shadow, articulated);
          return;
        }
        group.begin(instance, null);
        return;
      }
      // At an MSAA edge, the pixel center can lie far outside the
      // covered triangle. Its shadow lookup can reach a distant caster.
      if (group.pushBuildingDepth) {
        group.pushBuildingDepth(root, instance);
        return;
      }
    }
    group.push(root, kind, instance, entrenched, shadow, articulated);
  }

  reset() {
    for (let i = 0; i <= this.index; i++) this.groups[i]?.reset();
    this.index = 0;
  }

  destroy() {
    for (const group of [...this.groups, this.effect]) {
      if (!group) continue;
      for (const child of group.scene.children) if (child.isLight) child.shadow?.dispose();
      group.destroy();
    }
  }
}
