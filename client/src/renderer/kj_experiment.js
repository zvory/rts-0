import { collapse, savePose } from "./articulated_fall.js";
import { isDiscipleKind, KIND } from "../protocol.js";
import { updateItemRadiance, destroyItemRadiance } from "./item_radiance.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION, VEHICLE_TILE_SPAN as span } from "./model_lighting.js";
import { outlineDirection, recordModelOutline } from "./model_outline.js";
import { VehicleAtlas } from "./vehicle_atlas.js";
import { modelScale, modelViewport } from "./lab_model_render.js";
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
import { build as magic_adept } from "./kj_magic_adept.js";
import { build as war_adept } from "./kj_war_adept.js";
import { build as wind_adept } from "./kj_wind_adept.js";
import { build as warrior } from "./kj_warrior.js";
import { build as bow_novice } from "./kj_bow_novice.js";
const builders = {
  magic_adept, war_adept, wind_adept, warrior, bow_novice,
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
export function createKjExperiment() {
  const pixels = new URL(self.location.href).searchParams.get("modelPixels");
  const SIZE = modelViewport(640, null, pixels);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const gpu = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gpu.setSize(SIZE, SIZE, false);
  gpu.outputColorSpace = THREE.SRGBColorSpace;
  gpu.toneMapping = THREE.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const lighting = createModelLighting(THREE, scene);
  const { sun } = lighting;
  const stage = new THREE.Group();
  gpu.shadowMap.enabled = true;
  gpu.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = true;
  const resolution = Math.min(3072, gpu.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(resolution, resolution);
  Object.assign(sun.shadow.camera, { left: -2350, right: 2350, top: 2350, bottom: -2350, near: -3000, far: 3000 });
  sun.shadow.normalBias = 0.17;
  sun.shadow.bias = -0.000018;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 500);
  const elevation = MODEL_CAMERA_ELEVATION;
  camera.position.set(0, Math.sin(elevation) * 220, Math.cos(elevation) * 220);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);

  const tip = new THREE.Vector3();
  const atlas = new VehicleAtlas(THREE, gpu, scene, camera, SIZE, -Infinity, mergeGeometries);
  const instances = new Set();
  const shared = new Map();
  // Pay the cold shader, shadow and canvas-copy costs during renderer setup,
  // before the timed battlefield countdown. Keep this instance for the first
  // Worker. It has no entity, ownership or visibility until render attaches it.
  let warmWorker;
  try {
    warmWorker = createInstance("worker");
    stage.add(warmWorker.model.root);
    stage.scale.setScalar(modelScale.worker);
    atlas.push(stage, "worker", warmWorker);
    atlas.flush();
    stage.clear();
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    supports: (kind, entity) => !entity?.daoMaster && Object.hasOwn(builders, kind),
    flush: () => atlas.flush(),
    render(renderer, entity, options) {
      const atlasShadow = lighting.sync(renderer._map?.sun);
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
      const disciple = isDiscipleKind(kind);
      const motion = modelMotion(instance, entity, context);
      const facing = disciple && Number.isFinite(entity.weaponFacing) &&
        (motion.shotAge < 0.8 || (!context.frameStripMoving && entity.targetId != null))
        ? entity.weaponFacing : context.carriageVisualFacing;
      stage.clear();
      stage.add(instance.model.root);
      stage.scale.setScalar(modelScale[kind]);
      stage.rotation.y = Math.PI / 2 - facing;
      stage.position.y = kind === "scout_plane" ? 30 : 0;
      sun.castShadow = gpu.shadowMap.enabled =
        renderer._castShadowsEnabled && renderer._projectedUnitShadows?.unitShadowsEnabled === true && atlasShadow;
      const params = {
        wheelsState: instance.wheelsState,
        gpuTracks: true,
        time: context.now / 1000,
        ...motion,
        moving: context.frameStripMoving,

        aim: facing - context.weaponVisualFacing,
        color: hexToInt(context.teamColor),
      };
      instance.model.update(params);
      instance.container.position.set(entity.x, entity.y);
      instance.container.rotation = 0;
      instance.container.scale.set(context.visualScale || 1);
      const shadow = renderer._projectedUnitShadows?.modelShadow(entity.id, options.poolName,
        entity.x, entity.y, instance.container.scale.x);
      // Ignore cosmetic tread motion, breathing and recoil. The tank turret
      // is excluded from the click body even when independently aimed.
      const heading = outlineDirection(facing);
      const aim = kind === KIND.TANK ? 0 : outlineDirection(context.weaponVisualFacing);
      const setup = Math.round((motion.setupProgress ?? 0) * 8);
      // Six bits per direction, four for deployment, three flags, then rack count.
      const pose = heading | (aim << 6) | (setup << 12) |
        (context.frameStripMoving ? 1 << 16 : 0) | (context.busy ? 1 << 17 : 0) |
        (motion.shotAge < 0.8 ? 1 << 18 : 0) | (motion.rocketRackCount << 19);
      atlas.push(stage, kind, instance, false, shadow, pose);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      if (options.poolName === "liveUnitRigs") {
        instance.lastPose = (disciple || kind === KIND.WORKER) && !context.occupiedTrench
          ? { kind, owner: entity.owner, params, facing, shadow, alpha: instance.container.alpha, draw: drawFall }
          : null;
      }
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      instance.sprite.anchor.set(0.5, (1 - ground.y) / 2);
      if (instance.model.muzzle) {
        instance.model.muzzle.getWorldPosition(tip).project(camera);
        const half = (span * instance.container.scale.x) / 2;
        instance.muzzle = { x: entity.x + tip.x * half, y: entity.y + (ground.y - tip.y) * half };
      }
      instance.sprite.visible = true;
      if (disciple) {
        // Leave room for the upright bow and lifted mantle without making bars bob with each step.
        const clearance = kind === KIND.BOW_NOVICE ? 42 : kind === KIND.MAGIC_ADEPT ? 39 : 35;
        instance.visualTopY = entity.y - clearance * modelScale[kind] * instance.container.scale.x;
        updateItemRadiance(instance, entity, context.now);
      }
      // Picking uses the original uncropped camera. Re-anchor only the displayed quad.
      instance.strip.frameWidth = SIZE;
      recordModelOutline(renderer, entity, instance);
      const tile = atlas.layout && instance.packedTile;
      instance.strip.frameHeight = tile ? tile.height : SIZE;
      if (tile) {
        instance.strip.frameWidth = tile.width;
        instance.sprite.anchor.set(0.5, (tile.top - ground.y * SIZE / 2) / tile.height);
      }
      updateUprightUnitSprite(renderer, instance);
      return instance;
    },
    destroy,
  };
  function drawFall(renderer, instance, pose, age, shadow) {
    const { model } = instance;
    const { kind, facing, params } = pose;
    stage.clear();
    stage.add(model.root);
    stage.scale.setScalar(modelScale[kind]);
    stage.rotation.y = Math.PI / 2 - facing;
    stage.position.y = 0;
    // Shared builders update only the axes animated by their regular clips.
    const restore = savePose(model.root);
    try {
      model.update(params);
      collapse(THREE, kind, model, age);
      // The dropped shovel can extend beyond a packed standing Worker tile.
      atlas.push(stage, kind === KIND.WORKER ? "fallenWorker" : kind, instance, false, shadow);
      const tile = atlas.layout && instance.packedTile;
      instance.strip.frameWidth = tile ? tile.width : SIZE;
      instance.strip.frameHeight = tile ? tile.height : SIZE;
      instance.sprite.anchor.set(0.5, tile ? (tile.top - ground.y * SIZE / 2) / tile.height : (1 - ground.y) / 2);
    } finally {
      restore();
    }
  }
  function destroy() {
    for (const instance of [...instances]) instance.destroy();
    for (const rig of shared.values()) rig.dispose();
    shared.clear();
    atlas.destroy();
    sun.shadow.dispose();
    gpu.dispose();
    gpu.forceContextLoss();
  }
  function buildRig(kind) {
    const model = builders[kind](THREE, kind, mergeGeometries);
    const assets = new Set();
    model.root.traverse((part) => {
      // Muzzle flashes emit light. Casting their shadows can spill into adjacent tiles.
      if (part.isMesh) {
        part.castShadow = part.receiveShadow = !part.material.transparent && !part.material.isMeshBasicMaterial;
      }
      if (part.geometry) assets.add(part.geometry);
      if (part.material) assets.add(part.material);
      if (part.isInstancedMesh) assets.add(part);
    });
    return {
      model,
      dispose() {
        model.root.removeFromParent();
        for (const asset of assets) asset.dispose();
      },
    };
  }
  function createInstance(kind) {
    const container = new PIXI.Container();
    const sprite = new PIXI.Sprite();
    sprite.scale.set(span / SIZE);
    container.addChild(sprite);
    // Snapshotting into the atlas finishes before the next entity poses.
    // Wheel and tread travel live on the entity, outside the shared scratch rig.
    const rig = shared.get(kind) ?? buildRig(kind);
    shared.set(kind, rig);
    const instance = {
      kjKind: kind,
      model: rig.model,
      wheelsState: {},
      container,
      sprite,
      strip: { uprightBillboard: true, frameWidth: SIZE, frameHeight: SIZE },
      destroy() {
        if (!instances.delete(instance)) return;
        if (isDiscipleKind(kind)) destroyItemRadiance(instance);
        container.destroy({ children: true });
      },
    };
    instances.add(instance);
    return instance;
  }
}
