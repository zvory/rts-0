import { installBuildingFloodlights, poseBuildingFloodlights } from "./building_floodlights.js";
import { buildingFinishes } from "./building_finishes.js";
import { barracksPaint, depotPaint, trainingPaint, industrialPaint, worksPaint } from "./building_palettes.js";
import { VEHICLE_HULLS } from "../config.js";
import { damageTier } from "./vehicle_damage.js";
import { groupDiscipleParts } from "./disciple_parts.js";
import { stageBuilding } from "./building_construction.js";
import { buildingOutsideView } from "./upright_building_sprite.js";
import { isConstructionScaffold, isExtractorKind } from "./entity_state.js";
import { drawWreckEffect, wreckKinds } from "./wreck_effect.js";
import { collapse, savePose } from "./articulated_fall.js";
import { isDiscipleKind, KIND } from "../protocol.js";
import { cultivatorItemTier, updateItemRadiance, destroyItemRadiance } from "./item_radiance.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION, VEHICLE_MODEL_SPAN as span } from "./model_lighting.js";
import { recordModelOutline } from "./model_outline.js";
import { posedGroupMatrix, VehicleBatches } from "./vehicle_batches.js";
import { pintlePitch } from "./pintle.js";
import { uprightWorldPoint } from "./upright_unit_sprite.js";
import { modelMuzzle } from "./model_perspective.js";
import { ModelGroups } from "./model_groups.js";
import { modelScale } from "./lab_model_render.js";
import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { mergeGeometries } from "/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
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
import { build as resourceDepot } from "./resource_depot_model.js";
import { build as barracks } from "./barracks_model.js";
import { build as trainingCentre } from "./training_centre_model.js";
import { factory, steelworks } from "./works_model.js";
import { build as engineeringComplex } from "./engineering_complex_model.js";
import { steelMine, pumpJack } from "./extractor_models.js";
import { cultivatorBuilding } from "./cultivator_buildings.js";
import { cultivatorBuildings } from "./cultivator_models.js";
const buildingBuilders = {
  ...cultivatorBuildings,
  [KIND.STEEL_MINE]: steelMine,
  [KIND.PUMP_JACK]: pumpJack,
  [KIND.ENGINEERING_COMPLEX]: engineeringComplex,
  [KIND.FACTORY]: factory,
  [KIND.STEELWORKS]: steelworks,
  [KIND.RESOURCE_DEPOT]: (T, stage, surfaces) => resourceDepot(T, false, stage, surfaces),
  depot_lookout: (T, stage, surfaces) => resourceDepot(T, true, stage, surfaces),
  [KIND.BARRACKS]: barracks,
  [KIND.TRAINING_CENTRE]: trainingCentre,
};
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
  const scene = new THREE.Scene();
  const lighting = createModelLighting(THREE, scene);
  const { sun } = lighting;
  const stage = new THREE.Group();
  sun.shadow.mapSize.set(3072, 3072);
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
  const instances = new Set();
  const shared = new Map();
  const surfaces = new Map();
  // Shared building rigs own all paint maps until teardown. First sight of a
  // base can otherwise trigger dozens of synchronous canvas uploads together.
  const buildingMaps = new Set();
  const groups = new ModelGroups(VehicleBatches, THREE, scene, camera, span, mergeGeometries, buildingMaps);
  const preloaded = new Set();
  function* futurePaint() {
    for (const { seed, finishes } of [depotPaint, barracksPaint, trainingPaint, industrialPaint, worksPaint]) {
      yield* buildingFinishes(THREE, surfaces, seed).preload(finishes);
    }
  }
  let paint = futurePaint();
  return {
    supports: (kind, entity) => !entity?.daoMaster && Object.hasOwn(builders, kind),
    groups,
    warmBuildingMap(group, gpu) {
      // Only the first ordinary vehicle page draws once per frame. Isolated
      // effects and overflow pages must not multiply the upload allowance.
      if (group !== groups.groups[0]) return;
      if (!buildingMaps.size) {
        // Wait for a worker or painted building before preparing later tech.
        if (!paint || (!surfaces.size && !shared.has(KIND.WORKER))) return;
        const { done, value } = paint.next();
        if (done) paint = null;
        if (value) {
          preloaded.add(value);
          buildingMaps.add(value);
        }
        return;
      }
      const map = buildingMaps.values().next().value;
      buildingMaps.delete(map);
      gpu.initTexture(map);
    },
    renderBuilding(renderer, entity, color, time, floodlights = false) {
      const cultivator = cultivatorBuilding(entity)?.key;
      const constructing = !cultivator && isConstructionScaffold(entity);
      const modelKind = cultivator ?? (constructing ? "construction:" + entity.kind
        : entity.kind === KIND.RESOURCE_DEPOT && entity.observationPost ? "depot_lookout" : entity.kind);
      const pool = renderer._liveRigPools.liveUnitRigs;
      let instance = pool.get(entity.id);
      if (instance?.kjKind !== modelKind) {
        instance?.destroy();
        instance = createInstance(modelKind, constructing ? entity.kind : null);
        pool.set(entity.id, instance);
      }
      renderer._seen.liveUnitRigs.add(entity.id);
      const { container, model } = instance;
      if (!container.parent) renderer.layers.units.addChild(container);
      container.position.set(entity.x, entity.y);
      // Extractors have no pick outline or terrain cast in this batch. Their
      // pose depends only on current time and state, so re-entry needs no catch-up.
      const extractor = isExtractorKind(modelKind);
      container.visible = !extractor || !buildingOutsideView(renderer, instance);
      if (!container.visible) return;
      applyWorldYDepth(container, entity);
      // The extractor palette can start at the rig root. It never needs
      // the vehicle stage's facing, lift or scale.
      if (!extractor) {
        stage.clear();
        stage.add(model.root);
        stage.position.y = stage.rotation.y = 0;
        stage.scale.setScalar(1);
      }
      model.update(time, hexToInt(color), entity);
      model.assemble?.(entity.buildProgress);
      poseBuildingFloodlights(renderer, instance, entity, floodlights, camera, tip);
      const fits = lighting.sync(renderer._map?.sun, renderer._map?.night);
      sun.castShadow = groups.selfShadow =
        renderer._castShadowsEnabled && fits;
      groups.push(renderer, extractor ? model.root : stage, modelKind, instance, false, null);
    },
    render(renderer, entity, options) {
      const selfShadow = lighting.sync(renderer._map?.sun, renderer._map?.night);
      const { kind } = entity;
      const pool = renderer._liveRigPools[options.poolName];
      let instance = pool.get(entity.id);
      if (instance?.kjKind !== kind) {
        instance?.destroy();
        instance = createInstance(kind);
        pool.set(entity.id, instance);
      }
      renderer._seen[options.poolName]?.add(entity.id);
      if (!instance.container.parent) renderer.layers[options.layerName].addChild(instance.container);
      const context = options.renderContext;
      const disciple = isDiscipleKind(kind);
      const motion = modelMotion(instance, entity, context);
      if (kind === KIND.TANK) {
        motion.pintlePitch = pintlePitch(instance, entity, context, renderer._pintleShots?.get(entity.id));
      }
      const facing = disciple && Number.isFinite(entity.weaponFacing) &&
        (motion.shotAge < 0.8 || (!context.frameStripMoving && entity.targetId != null))
        ? entity.weaponFacing : context.carriageVisualFacing;
      stage.clear();
      stage.add(instance.model.root);
      stage.scale.setScalar(modelScale[kind]);
      stage.rotation.y = Math.PI / 2 - facing;
      stage.position.y = kind === "scout_plane" ? 30 : 0;
      sun.castShadow = groups.selfShadow =
        renderer._castShadowsEnabled && selfShadow;
      const params = {
        gpuTracks: !renderer._projectedUnitShadows || !!renderer._projectedUnitShadows.addRig,
        time: context.now / 1000,
        ...motion,
        moving: context.frameStripMoving,

        aim: facing - context.weaponVisualFacing,
        color: hexToInt(context.teamColor),
      };
      if (VEHICLE_HULLS[kind]) {
        const hits = entity.vehicleHits ?? 0;
        const tier = damageTier(entity);
        if (tier >= 2) {
          params.wear = tier;
          params.hitSide = (hits ? hits & (1 << 21) : entity.id % 2) ? 1 : -1;
        }
        instance.damageWord = (tier << 21) | (hits & 0x1fffff);
      }
      instance.model.update(params);
      instance.container.position.set(entity.x, entity.y);
      instance.container.rotation = 0;
      instance.container.scale.set(context.visualScale || 1);
      const shadow = renderer._projectedUnitShadows?.modelShadow(entity.id, options.poolName,
        entity.x, entity.y, instance.container.scale.x);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      const itemRadianceTier = disciple ? cultivatorItemTier(entity) : 0;
      if (options.poolName === "liveUnitRigs") {
        const wreck = wreckKinds.has(kind);
        instance.lastPose = (wreck || disciple || kind === KIND.WORKER) && !context.occupiedTrench
          ? {
              kind, owner: entity.owner, params, facing, shadow, itemRadianceTier,
              alpha: instance.container.alpha, draw: drawFall, wreck,
              variant: entity.id % 3,
            }
          : null;
      }
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      instance.radiant = !!itemRadianceTier;
      const nightBody = options.poolName === "liveUnitRigs" ? renderer._night?.bodies.get(entity.id) : null;
      if (nightBody) nightBody.receiver = instance;
      groups.push(renderer, stage, kind, instance, false, shadow);
      // The same rig can also be drawn as a fog reveal or an outline.
      // Collect only the visible, live body once.
      if (renderer._night && instance.model.lights && !entity.dead && options.poolName === "liveUnitRigs") {
        const [base, x, y, z] = instance.model.lights;
        const matrix = posedGroupMatrix(base);
        for (const side of [-1, 1]) {
          const point = modelMuzzle(tip.set(side * x, y, z).applyMatrix4(matrix), camera, instance);
          const pos = uprightWorldPoint(renderer, instance.container.position, point);
          renderer._night.lamps.push({ ...pos, facing, kind, id: entity.id });
        }
        const body = renderer._night.bodies.get(entity.id);
        if (body) body.angle = facing;
      }
      if (instance.model.muzzle) {
        if (disciple) instance.model.muzzle.getWorldPosition(tip);
        else tip.setFromMatrixPosition(posedGroupMatrix(instance.model.muzzle));
        instance.muzzle = modelMuzzle(tip, camera, instance);
        if (instance.model.pintleMuzzle) {
          tip.setFromMatrixPosition(posedGroupMatrix(instance.model.pintleMuzzle));
          instance.pintleMuzzle = modelMuzzle(tip, camera, instance);
        }
      }
      if (disciple) {
        // Leave room for the upright bow and lifted mantle without making bars bob with each step.
        const clearance = kind === KIND.BOW_NOVICE ? 42 : kind === KIND.MAGIC_ADEPT ? 39 : 35;
        instance.visualTopY = entity.y - clearance * modelScale[kind] * instance.container.scale.x;
        updateItemRadiance(instance, entity, context.now);
      }
      recordModelOutline(renderer, entity, instance, facing);
      return instance;
    },
    destroy,
  };
  function drawFall(renderer, instance, pose, age, shadow, quietWreck) {
    const { model } = instance;
    const { kind, facing, params } = pose;
    stage.clear();
    stage.add(model.root);
    stage.scale.setScalar(modelScale[kind]);
    stage.rotation.y = Math.PI / 2 - facing;
    stage.position.y = 0;
    if (pose.wreck) {
      model.update({
        ...params, moving: false, fire: 0, pintleFire: 0, shotAge: Infinity, turretKick: 0,
        wreckMs: age, wreckVariant: pose.variant, quietWreck,
      });
      groups.push(renderer, stage, kind, instance, false, shadow);
      if (renderer._night && model.lights && instance.container.alpha > .4) {
        const { x, y } = instance.container;
        renderer._night.bodies.set(instance, { id: instance, kind, x, y, angle: facing });
      }
      if (!quietWreck) drawWreckEffect(instance, kind, pose.variant, age, renderer._night);
      return;
    }
    // Shared builders update only the axes animated by their regular clips.
    const restore = savePose(model.root);
    try {
      model.update(params);
      collapse(THREE, kind, model, age);
      groups.push(renderer, stage, kind, instance, false, shadow);
    } finally {
      restore();
    }
  }
  function destroy() {
    for (const instance of [...instances]) instance.destroy();
    for (const rig of shared.values()) rig.dispose();
    shared.clear();
    surfaces.clear();
    buildingMaps.clear();
    paint = null;
    for (const map of preloaded) map.dispose();
    preloaded.clear();
    groups.destroy();
    sun.shadow.dispose();
  }
  function buildRig(kind, constructionKind) {
    const stage = constructionKind
      ? (root, combine) => stageBuilding(THREE, root, constructionKind, combine)
      : undefined;
    const model = buildingBuilders[constructionKind || kind]?.(THREE, stage, surfaces)
      ?? builders[kind](THREE, kind, mergeGeometries);
    if (!constructionKind && Object.hasOwn(buildingBuilders, kind)) {
      model.floodlights = installBuildingFloodlights(THREE, model.root, kind);
    }
    if (isDiscipleKind(kind)) groupDiscipleParts(model.root);
    const assets = new Set();
    model.root.traverse((part) => {
      // Muzzle flashes emit light and should never cast shadows.
      if (part.isMesh) {
        part.castShadow = part.receiveShadow = !part.material.transparent && !part.material.isMeshBasicMaterial;
      }
      if (part.geometry) assets.add(part.geometry);
      if (part.material) assets.add(part.material);
      if (part.material?.map) {
        const map = part.material.map;
        assets.add(map);
        if (map.isCanvasTexture && Object.hasOwn(buildingBuilders, constructionKind || kind)) {
          buildingMaps.add(map);
        }
      }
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
  function createInstance(kind, constructionKind) {
    const container = new PIXI.Container();
    // The batch captures each pose before we reuse the scratch rig.
    // Wheel and tread travel live on the entity, outside the shared scratch rig.
    const rig = shared.get(kind) ?? buildRig(kind, constructionKind);
    shared.set(kind, rig);
    const instance = {
      kjKind: kind,
      building: !!constructionKind || Object.hasOwn(buildingBuilders, kind),
      model: rig.model,
      container,
      modelSize: span,
      modelAnchor: (1 - ground.y) / 2,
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
