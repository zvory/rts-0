import { updateModelPerspective } from "./model_perspective.js";
import { MODEL_BATCH_CAPACITY } from "./model_batches.js";
import { DirectModels } from "./direct_models.js";

// Each family owns its lights, camera and animation data. Additional groups
// bound joint palette sizes, not the number of units we can draw in a frame.
export class ModelGroups {
  constructor(Batches, T, scene, camera, size, soilY, merge) {
    this.lights = scene.children.filter(child => child.isLight);
    this.create = (isolated = false) => {
      const target = new T.Scene();
      for (const light of this.lights) target.add(light.clone());
      const group = new Batches(T, target, camera, size, soilY, merge);
      if (isolated) {
        group.capacity = 1;
        // One centered pose needs only a fraction of the light's normal
        // coverage. Shrink both dimensions to keep the same texel density.
        for (const {shadow} of target.children) {
          if (!shadow) continue;
          shadow.mapSize.multiplyScalar(1/8);
          for (const edge of ["left", "right", "top", "bottom"]) shadow.camera[edge] /= 8;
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
      copy.position.copy(light.position);
      copy.castShadow = light.castShadow;
    }
  }

  push(renderer, root, kind, instance, entrenched, shadow, pose, articulated) {
    const direct = renderer._directModels ??= new DirectModels(renderer);
    const { container } = instance;
    updateModelPerspective(renderer, instance);
    // Compositing an entire fading body or filtering its silhouette requires
    // its own alpha coverage. Keep it in Pixi's normal painter order.
    if (container.parent !== renderer.layers.units || container.alpha !== 1 || instance.radiant) {
      const group = this.effect ??= this.create(true);
      this.start(group);
      try {
        group.push(root, kind, instance, entrenched, shadow, pose, articulated);
        direct.isolate(group, instance);
      } finally {
        group.reset();
      }
      return;
    }
    if (instance.sprite) {
      instance.sprite.visible = false;
      if (instance.uprightMesh) instance.uprightMesh.visible = false;
      if (instance.uprightGlowMesh) instance.uprightGlowMesh.visible = false;
    }
    if (this.groups[this.index]?.targets.length === MODEL_BATCH_CAPACITY) this.index++;
    const group = this.groups[this.index] ??= this.create();
    if (!group.targets.length) {
      this.start(group);
      direct.groups.push(group);
    }
    group.push(root, kind, instance, entrenched, shadow, pose, articulated);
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
