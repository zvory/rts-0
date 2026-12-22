import { modelScale, modelViewport, renderModel } from "./lab_model_render.js";
import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { mergeGeometries } from "/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

import { modelMotion } from "./kj_motion.js";
import { hexToInt } from "./shared.js";
import { build as artillery } from "./kj_artillery.js";
import { build as command_car } from "./kj_command_car.js";
import { build as scout_car } from "./kj_scout_car.js";
import { build as scout_plane } from "./kj_scout_plane.js";
import { build as worker } from "./kj_worker.js";

import { build as anti_tank_gun } from "./kj_anti_tank_gun.js";
import { build as mortar_team } from "./kj_mortar_team.js";
import { build as rocket_launcher } from "./kj_rocket_launcher.js";
import { build as tank } from "./kj_tank.js";
const builders = {
  tank,
  rocket_launcher,
  mortar_team,
  anti_tank_gun,
  artillery,
  command_car,
  scout_car,
  scout_plane,
  worker,
};
const SIZE = 640;
const span = (640 * 23.5) / 90;
// A shared, depth-tested Three renderer draws the animated model every submitted
// frame. Pixi composites each live canvas in its existing fog/depth layer. This is an
// intentionally small-scene experiment, not an army-scale rendering architecture.
export function createKjExperiment() {
  const pixels = new URL(self.location.href).searchParams.get("modelPixels");
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const gpu = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gpu.setSize(SIZE, SIZE, false);
  gpu.outputColorSpace = THREE.SRGBColorSpace;
  gpu.toneMapping = THREE.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe3ebf5, 0x4c4941, 2));
  const sun = new THREE.DirectionalLight(0xffecd4, 3);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb7d4f3, 1.1);
  fill.position.set(-3, 2, -4);
  scene.add(fill);

  const stage = new THREE.Group();
  scene.add(stage);
  gpu.shadowMap.enabled = true;
  gpu.shadowMap.type = THREE.PCFShadowMap;
  sun.position.multiplyScalar(32);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 1, far: 400 });
  sun.shadow.normalBias = 0.17;
  sun.shadow.bias = -0.0002;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(270, 270), new THREE.ShadowMaterial({ opacity: 0.36 }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.1;
  plane.receiveShadow = true;
  scene.add(plane);

  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 500);
  const elevation = (55 * Math.PI) / 180;
  camera.position.set(0, 15 + Math.sin(elevation) * 220, Math.cos(elevation) * 220);
  camera.lookAt(0, 15, 0);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);

  const tip = new THREE.Vector3();
  const instances = new Set();
  // Pay the cold shader, shadow and canvas-copy costs during renderer setup,
  // before the timed battlefield countdown. Keep this instance for the first
  // Worker. It has no entity, ownership or visibility until render attaches it.
  let warmWorker;
  try {
    warmWorker = createInstance("worker");
    stage.add(warmWorker.model.root);
    stage.scale.setScalar(modelScale.worker);
    renderModel(gpu, scene, camera, warmWorker, modelViewport(SIZE, "worker", pixels));
    stage.clear();
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    supports: (kind) => Object.hasOwn(builders, kind),
    render(renderer, entity, options) {
      const { kind } = entity;
      const pool = renderer._liveRigPools[options.poolName];
      let instance = pool.get(entity.id);
      if (instance?.kjKind !== kind) {
        instance?.destroy();
        if (kind === "worker" && warmWorker) {
          instance = warmWorker;
          warmWorker = null;
        } else {
          instance = createInstance(kind);
        }
        pool.set(entity.id, instance);
      }
      renderer._seen[options.poolName]?.add(entity.id);
      if (!instance.container.parent) renderer.layers[options.layerName].addChild(instance.container);
      const context = options.renderContext;
      const facing = context.carriageVisualFacing;
      stage.clear();
      stage.add(instance.model.root);
      stage.scale.setScalar(modelScale[kind]);
      stage.rotation.y = Math.PI / 2 - facing;
      stage.position.y = kind === "scout_plane" ? 30 : 0;
      plane.visible = renderer._castShadowsEnabled;
      const motion = modelMotion(instance, entity, context);
      instance.model.update({
        ...motion,
        time: context.now / 1000,
        moving: context.frameStripMoving,

        aim: facing - context.weaponVisualFacing,
        color: hexToInt(context.teamColor),
      });
      renderModel(gpu, scene, camera, instance, modelViewport(SIZE, entity.kind, pixels));
      instance.container.position.set(entity.x, entity.y);
      instance.container.rotation = 0;
      instance.container.scale.set(context.visualScale || 1);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      instance.sprite.anchor.set(0.5, (1 - ground.y) / 2);
      if (instance.model.muzzle) {
        instance.model.muzzle.getWorldPosition(tip).project(camera);
        const half = (span * instance.container.scale.x) / 2;
        instance.muzzle = { x: entity.x + tip.x * half, y: entity.y + (ground.y - tip.y) * half };
      }
      instance.sprite.visible = true;
      updateUprightUnitSprite(renderer, instance);
      return instance;
    },
    destroy,
  };
  function destroy() {
    for (const instance of [...instances]) instance.destroy();
    sun.shadow.dispose();
    plane.geometry.dispose();
    plane.material.dispose();
    gpu.dispose();
    gpu.forceContextLoss();
  }
  function createInstance(kind) {
    const output = new OffscreenCanvas(SIZE, SIZE);
    const texture = PIXI.Texture.from(output);
    texture.source.scaleMode = "nearest";
    const container = new PIXI.Container();
    const sprite = new PIXI.Sprite(texture);
    sprite.scale.set(span / SIZE);
    container.addChild(sprite);
    const model = builders[kind](THREE, kind, mergeGeometries);
    const assets = new Set();
    model.root.traverse((part) => {
      if (part.isMesh && !part.material.transparent) part.castShadow = part.receiveShadow = true;
      if (part.geometry) assets.add(part.geometry);
      if (part.material) assets.add(part.material);
      if (part.isInstancedMesh) assets.add(part);
    });
    const instance = {
      kjKind: kind,
      model,
      container,
      sprite,
      texture,
      strip: { uprightBillboard: true, frameWidth: SIZE, frameHeight: SIZE },
      context: output.getContext("2d"),
      destroy() {
        if (!instances.delete(instance)) return;
        model.root.removeFromParent();
        for (const asset of assets) asset.dispose();
        container.destroy({ children: true });
        texture.destroy(true);
      },
    };
    instances.add(instance);
    return instance;
  }
}
