import { binocularsPose, equipBinoculars, equipRiflemanBinoculars } from "./binoculars_model.js";
import { equipGestures } from "./infantry_gestures.js";
import { watchPose } from "./infantry_watch.js";
import { modelMuzzle } from "./model_perspective.js";
import { drawInfantryPose, gunnerStances } from "./infantry_fall.js";
import { gunnerTurn, gunnerDeploymentAnchor, infantrySoleBase, prepareGunnerDeployment } from "./gunner_deployment.js";
import { jogPhase } from "./infantry_jog.js";
import { bakeClips } from "./infantry_clip.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION } from "./model_lighting.js";
import { mergeHuman } from "./merge_infantry.js";
import { mergeGeometries } from "/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { recordModelOutline } from "./model_outline.js";
import { ModelBatches } from "./model_batches.js";
import { ModelGroups } from "./model_groups.js";
import { KIND, SETUP, WEAPON_KIND } from "../protocol.js";
import { INFANTRY_MODEL_WORLD_PX_PER_METER } from "./rigs/infantry_visual_scale.js";
import { addLoadedOutline, equipPanzerfaust } from "./panzerfaust_model.js";
import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { applyWorldYDepth } from "./world_y_depth.js";

import { rigContainerScale } from "./rigs/animation.js";
import { hexToInt } from "./shared.js";
import { infantryGroundAnchor, infantryModelHelmetHeight } from "./rigs/infantry_ground_alignment.js";

export async function createRifleman3dExperiment(panzerfaust = false) {
  const models = panzerfaust
    ? [await loadModel("rifleman", true)]
    : await Promise.all([loadModel("rifleman"), loadModel("machine-gunner"), loadModel("rifleman", false, true)]);
  const scene = new THREE.Scene();
  const lighting = createModelLighting(THREE, scene);
  const span = 384 / 90;
  const modelSize = INFANTRY_MODEL_WORLD_PX_PER_METER * span;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 30);
  const target = new THREE.Vector3(0, 1.16, 0);
  const elevation = MODEL_CAMERA_ELEVATION;
  camera.position.set(0, target.y + Math.sin(elevation) * 5, Math.cos(elevation) * 5);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);
  // Clip and anchor at a single world height so turning never moves the trench cut.
  const soilY = 0.91;
  const trenchBase = (1 - new THREE.Vector3(0, soilY, 0).project(camera).y) / 2;
  const groups = new ModelGroups(ModelBatches, THREE, scene, camera, modelSize, mergeGeometries);
  const instances = new Set();
  configureInfantryMaterials(models[0].resources, soilY);
  if (models[1]) configureInfantryMaterials(models[1].resources, soilY, true);
  if (models[2]) configureInfantryMaterials(models[2].resources, soilY);
  const sole = new THREE.Vector3();
  const tip = new THREE.Vector3();
  return {
    groups,
    render(renderer, entity, options) {
      lighting.sync(renderer._map?.sun, renderer._map?.darkness ?? renderer._map?.night);
      const observer = entity.kind === KIND.BINOCULARS;
      const focusing = entity.kind === KIND.RIFLEMAN && entity.setupState != null
        && entity.setupState !== SETUP.PACKED;
      const gunner = entity.kind === KIND.MACHINE_GUNNER;
      const { human, kit, actions, paint, shoeMatrices, packedShoes, muzzle } = models[observer ? 2 : gunner ? 1 : 0];
      const pool = renderer._liveRigPools[options.poolName];
      let instance = pool.get(entity.id);
      if (!instances.has(instance)) {
        instance?.destroy();
        instance = createInstance();
        pool.set(entity.id, instance);
      }
      renderer._seen[options.poolName]?.add(entity.id);
      if (!instance.container.parent) renderer.layers[options.layerName].addChild(instance.container);
      const context = options.renderContext || {};
      const now = Number.isFinite(context.now) ? context.now : 0;
      const firing = !gunner && context.recoilWeaponKind === WEAPON_KIND.RIFLEMAN_RIFLE && context.recoilProgress > 0;
      const mounted = gunner && entity.setupState && entity.setupState !== SETUP.PACKED;
      const burst =
        mounted && (context.occupiedTrench || entity.setupState === SETUP.DEPLOYED)
        && context.recoilWeaponKind === WEAPON_KIND.MACHINE_GUNNER_MG && context.recoilProgress > 0;
      const windup = kit && Number.isFinite(entity.panzerfaustWindupProgress);
      const launch =
        kit && context.recoilWeaponKind === WEAPON_KIND.PANZERFAUST_LOADED_SHOT && context.recoilProgress > 0;
      const entrenched = Boolean(context.occupiedTrench);
      const displaced = context.frameStripMoving ?? entity.state === "move";
      const moving = !entrenched && !mounted && !windup && !launch && !firing && displaced;
      if (moving) {
        instance.shot = null;
      }
      if (firing) {
        const shot = now - 420 * (context.recoilPhase ?? 0);
        if (instance.shot == null || shot > instance.shot + 150) {
          instance.shot = shot;
        }
      }
      const age = instance.shot == null ? Infinity : (now - instance.shot) / 1000;
      const aiming = entrenched || windup || launch || age < 1.35 || (!moving && entity.targetId != null && instance.shot != null);
      const heldGun = gunner && entrenched;
      const bearing = (moving ? entity.facing : entity.weaponFacing) ?? entity.facing ?? 0;
      const watch = !observer && watchPose(instance, entity, renderer._infantryFrame,
        options.poolName === "liveUnitRigs" && !focusing && !displaced && !burst && !aiming && !firing, bearing);
      const cycling = !observer && !gunner && !windup && !launch && age >= 0 && age < actions.get("cycle").duration;
      const clip = observer ? (moving ? "run" : "focus") : focusing ? "riflemanFocus" : watch ? watch.clip : cycling ? "cycle" : heldGun ? "trench" : mounted ? (burst ? "shoot" : "setup") : moving ? "run" : aiming ? "shoot" : "idle";
      const color = hexToInt(context.teamColor);
      for (const m of paint) m.color.setHex(color).multiplyScalar(m.userData.teamPaint);
      const scan = observer && binocularsPose(instance, entity, context, moving, now, bearing);
      const facing = scan ? scan.facing
        : focusing ? (entity.setupFacing ?? entity.facing ?? bearing) : bearing + (watch?.yaw ?? 0);
      human.rotation.y = Math.PI / 2 - facing;
      const action = actions.get(clip);
      const displayScale = rigContainerScale(context);
      const scale = INFANTRY_MODEL_WORLD_PX_PER_METER * displayScale;
      const t = clip === "run" ? jogPhase(instance, entity, now, scale) * action.duration
        : clip === "focus" ? scan.lift
        : focusing ? (context.setupVisual?.prongFactor ?? 0)
        : watch ? watch.t : cycling ? age : heldGun ? (burst ? context.recoilPhase : 0) : mounted
        ? burst
          ? context.recoilPhase
          : context.setupVisual.frameProgress ?? context.setupVisual.prongFactor
        : aiming
          // MuzzleFire first becomes visible 350 ms into the rifle clip.
          ? Math.min(0.94, age + 0.35)
          : (now / 1000 + entity.id * 0.283) % action.duration;
      const progress = windup ? entity.panzerfaustWindupProgress : 0;
      const release = launch ? (context.recoilPhase ?? 0) : 0;
      const stepping = mounted && !entrenched;
      const deployment = burst || watch ? 1 : t;
      const turn = gunner ? gunnerTurn(THREE, instance, human.rotation.y,
        stepping ? deployment : 0, now) : null;
      human.baked.pose(windup ? actions.get("windup") : launch ? actions.get("launch") : action,
        windup ? progress : launch ? release : t,
        windup || launch || entity.panzerfaustLoaded === true, launch,
        windup ? progress === 0 : launch ? release >= 1 : !focusing, turn);
      const groundBase = entrenched ? trenchBase : (1 - ground.y) / 2;
      const anchor = stepping
        ? gunnerDeploymentAnchor(THREE, entity, context, deployment,
          infantrySoleBase(packedShoes, camera, sole, human.matrix), groundBase)
        : infantryGroundAnchor(entity, context);
      instance.container.position.set(anchor.x, anchor.y);
      instance.container.rotation = 0;
      instance.container.scale.set(displayScale);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      // The trench rim sits at y + 0.001. Only the above-soil geometry draws over it.
      if (entrenched) instance.container.zIndex += 0.002;
      // Register the stance to the selection oval, retaining the jog's vertical bounce.
      // The lowest projected toe changes as a foot lifts. Keep the ground
      // registration fixed through the turn or the planted boot slides.
      const base = watch && !mounted ? (instance.watch.base ??= infantrySoleBase(shoeMatrices, camera, sole))
        : entrenched ? trenchBase : moving ? groundBase + 0.057
        : anchor.base ?? infantrySoleBase(shoeMatrices, camera, sole);
      instance.modelAnchor = base;

      // Keep the light blocker at the animated feet or the soil line.
      const body = options.poolName === "liveUnitRigs" ? renderer._night?.bodies.get(entity.id) : null;
      if (body) {
        body.receiver = instance;
        body.x = anchor.x;
        body.y = anchor.y + (entrenched ? 0 : (groundBase - base) * span * scale);
        body.angle = facing;
        body.height = (entrenched ? .83 : mounted ? .64 : 1.74) * scale;
      }
      const shadow = renderer._projectedUnitShadows?.modelShadow(entity.id, options.poolName,
        anchor.x, anchor.y + (groundBase - base) * span * scale, scale, entrenched ? soilY : 0);
      const stance = windup ? "windup" : launch ? "launch" : clip;
      if (options.poolName === "liveUnitRigs") {
        instance.lastPose = entrenched ? null : {
          kind: entity.kind, owner: entity.owner, clip: stance, color, facing, shadow,
          t: windup ? progress : launch ? release : t, gunner, mounted, launcher: !!kit,
          loaded: windup || launch || entity.panzerfaustLoaded === true,
          turn: turn && { yaw: turn.yaw, shift: turn.shift },
          alpha: instance.container.alpha, draw: drawFall,
        };
      }
      groups.push(renderer, human, entity.kind, instance, entrenched, shadow);
      instance.groundAnchor = anchor;
      const helmetHeight = infantryModelHelmetHeight(gunner, entrenched,
        stepping ? deployment : 0, human.rotation.y);
      instance.visualTopY = anchor.y - helmetHeight * instance.container.scale.x;
      tip.setFromMatrixPosition((kit && (windup || launch) ? kit.tip : muzzle).matrixWorld);
      instance.muzzle = modelMuzzle(tip, camera, instance);
      instance.launchMuzzle = launch || windup ? instance.muzzle : null;
      recordModelOutline(renderer, entity, instance, facing, entrenched, mounted);
      return instance;
    },
    destroy() {
      for (const instance of [...instances]) instance.destroy();
      for (const model of models) model.destroy();
      groups.destroy();
    },
  };
  function drawFall(renderer, instance, pose, age, shadow) {
    const model = models[pose.kind === KIND.BINOCULARS ? 2 : pose.gunner ? 1 : 0];
    for (const m of model.paint) m.color.setHex(pose.color).multiplyScalar(m.userData.teamPaint);
    if (model.riflemanOptics) model.riflemanOptics.gear.visible = pose.clip === "riflemanFocus";
    drawInfantryPose(THREE, model, pose, age);
    groups.push(renderer, model.human, pose.kind, instance, false, shadow, true);
  }
  function createInstance() {
    const container = new PIXI.Container();
    const instance = {
      rawRifleman3d: true,
      container,
      modelSize,
      destroy() {
        if (!instances.delete(instance)) return;
        container.destroy({ children: true });
      },
    };
    instances.add(instance);
    return instance;
  }
}

async function loadModel(name, panzerfaust = false, observer = false) {
  const gunner = name === "machine-gunner";
  const gltf = await new GLTFLoader().loadAsync(`/assets/experiments/rifleman-live-3d/${name}-animated.glb`);
  const human = gltf.scene;
  const kit = panzerfaust ? equipPanzerfaust(THREE, human) : null;
  const glasses = observer ? equipBinoculars(THREE, human) : null;
  const riflemanOptics = !observer && !panzerfaust && !gunner ? equipRiflemanBinoculars(THREE, human) : null;
  mergeHuman(THREE, human, gltf, mergeGeometries);
  const outline = kit && addLoadedOutline(THREE, kit.head);
  for (const clip of gunner ? ["idle", "run", "setup", "shoot", "trench"] : ["idle", "run", "shoot"])
    if (!gltf.animations.some(c => c.name === clip)) throw Error(`Missing ${name} clip: ${clip}`);
  const gestures = !observer && equipGestures(THREE, human);
  const resources = new Set();
  human.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.userData.gesture && !o.material.transparent && !o.material.isMeshBasicMaterial;
    for (let parent = o; parent; parent = parent.parent) {
      if (parent.name === "MuzzleFire") o.castShadow = false;
    }
    resources.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) resources.add(m);
  });
  const paint = [...resources].filter((m) => m.userData?.teamPaint);
  const muzzle = human.getObjectByName("MuzzleFire");
  const shoes = ["shoe_l", "shoe_r"].map((id) => human.getObjectByName(id));
  if (!muzzle || shoes.some((shoe) => !shoe)) throw Error(`Missing ${name} attachment`);
  if (gunner) prepareGunnerDeployment(THREE, human, gltf.animations);
  human.baked = bakeClips(THREE, human, gltf.animations, shoes, muzzle, kit, gunner, gestures, glasses, riflemanOptics);
  // Only live clips show readiness. Falls traverse the original model directly.
  outline?.removeFromParent();
  const packedShoes = [];
  if (gunner) {
    human.baked.pose(human.baked.actions.get("setup"), 0);
    for (const shoe of shoes) packedShoes.push(shoe.matrixWorld.clone());
  }
  return {
    stances: gunner ? gunnerStances(THREE, human, gltf.animations) : null,
    packedShoes,
    human,
    kit,
    resources,
    riflemanOptics,
    actions: human.baked.actions,
    paint,
    shoeMatrices: shoes.map(shoe => shoe.matrixWorld),
    muzzle,
    destroy() {
      human.baked?.texture.dispose();
      for (const resource of resources) resource.dispose();
    },
  };
}

function configureInfantryMaterials(resources, soilY, gunner = false) {
  for (const material of resources) {
    if (!material.isMaterial) continue;
    // The trench shadow covers only the lower body, leaving the barrel above the lip.
    const teamPaint = Boolean(material.userData.teamPaint);
    const applyCloth = material.userData.cloth ? material.onBeforeCompile : null;
    // Keep the Panzerfaust camouflage at full display brightness.
    const gain = gunner
      ? (teamPaint ? "mix(0.3325, 0.44, modelDarkness)" : "mix(0.85, 0.93, modelDarkness)")
      : teamPaint && !applyCloth ? "mix(0.665, 0.78, modelDarkness)" : "1.0";
    material.customProgramCacheKey = function () {
      return (this.userData.loadedOutline ? "loadedOutline" : applyCloth ? "camo" : gain) + (this.userData.entrenched ? "-trench" : "");
    };
    material.onBeforeCompile = function (shader) {
      applyCloth?.(shader);
      shader.vertexShader = "varying float heightAboveSoil;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
          heightAboveSoil = (instanceMatrix * vec4(transformed, 1.0)).y - ${soilY};`,
      );
      // The unlit rim already specifies its final display color. Keep the soil
      // cut, but skip lighting and the direct renderer's contrast adjustment.
      if (material.userData.loadedOutline) {
        const ivory = material.color.clone().convertLinearToSRGB().toArray();
        shader.fragmentShader = "varying float heightAboveSoil;\n" + shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          `${this.userData.entrenched ? "if (heightAboveSoil < 0.0) discard;" : ""}
           gl_FragColor.rgb = vec3(${ivory.join(",")});`,
        );
        return;
      }
      // Match the directional sprite's display brightness after ACES, including highlights.
      shader.fragmentShader = "varying float heightAboveSoil; \n" + shader.fragmentShader.replace(
        "#include <colorspace_fragment>",
        `#include <colorspace_fragment>
          ${this.userData.entrenched ? "if (heightAboveSoil < 0.0) discard; gl_FragColor.rgb *= smoothstep(-0.03, 0.32, heightAboveSoil);" : ""}
          gl_FragColor.rgb *= ${gain};`,
      );
    };
  }
}
