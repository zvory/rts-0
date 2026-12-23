import { drawInfantryPose, gunnerStances } from "./infantry_fall.js";
import { gunnerTurn, gunnerDeploymentAnchor, infantrySoleBase, prepareGunnerDeployment } from "./gunner_deployment.js";
import { bakeClips } from "./infantry_clip.js";
import { createModelLighting, MODEL_CAMERA_ELEVATION } from "./model_lighting.js";
import { mergeHuman } from "./merge_infantry.js";
import { mergeGeometries } from "/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js";
import { outlineDirection, recordModelOutline } from "./model_outline.js";
import { ModelAtlas } from "./model_atlas.js";
import { modelViewport } from "./lab_model_render.js";
import { KIND, SETUP, WEAPON_KIND } from "../protocol.js";
import { INFANTRY_MODEL_WORLD_PX_PER_METER } from "./rigs/infantry_visual_scale.js";
import { equipPanzerfaust } from "./panzerfaust_model.js";
import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

import { rigContainerScale } from "./rigs/animation.js";
import { hexToInt } from "./shared.js";
import { infantryGroundAnchor } from "./rigs/infantry_ground_alignment.js";
const stanceIndex = { idle: 0, run: 1, shoot: 2, setup: 3, trench: 4, windup: 5, launch: 6 };

export async function createRifleman3dExperiment(panzerfaust = false) {
  const pixels = new URL(self.location.href).searchParams.get("modelPixels");
  const SIZE = modelViewport(384, null, pixels);
  const models = panzerfaust
    ? [await loadModel("rifleman", true)]
    : await Promise.all([loadModel("rifleman"), loadModel("machine-gunner")]);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const gpu = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gpu.setSize(SIZE, SIZE, false);
  gpu.outputColorSpace = THREE.SRGBColorSpace;
  gpu.toneMapping = THREE.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const lighting = createModelLighting(THREE, scene);
  const span = 384 / 90;
  const worldScale = INFANTRY_MODEL_WORLD_PX_PER_METER * span / SIZE;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 30);
  const target = new THREE.Vector3(0, 1.16, 0);
  const elevation = MODEL_CAMERA_ELEVATION;
  camera.position.set(0, target.y + Math.sin(elevation) * 5, Math.cos(elevation) * 5);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);
  // Clip and anchor at a single world height so turning never moves the trench cut.
  const soilY = 1.21;
  const trenchBase = (1 - new THREE.Vector3(0, soilY, 0).project(camera).y) / 2;
  const atlas = new ModelAtlas(THREE, gpu, scene, camera, SIZE, soilY, mergeGeometries);
  const instances = new Set();
  configureInfantryMaterials(models[0].resources, soilY);
  if (models[1]) configureInfantryMaterials(models[1].resources, soilY, true);
  const sole = new THREE.Vector3();
  const tip = new THREE.Vector3();
  return {
    flush: () => atlas.flush(),
    render(renderer, entity, options) {
      lighting.sync(renderer._map?.sun);
      const gunner = entity.kind === KIND.MACHINE_GUNNER;
      const { human, kit, actions, paint, shoeMatrices, packedShoes, muzzle } = models[gunner ? 1 : 0];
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
      const moving = !entrenched && !mounted && !windup && !launch && !firing && (context.frameStripMoving ?? entity.state === "move");
      if (moving) {
        instance.shot = null;
        instance.raised = false;
      }
      if (firing) {
        const shot = now - 420 * (context.recoilPhase ?? 0);
        if (instance.shot == null || shot > instance.shot + 150) {
          instance.raised = instance.shot != null && now - instance.shot < 1500;
          instance.shot = shot;
        }
      }
      const age = instance.shot == null ? Infinity : (now - instance.shot) / 1000;
      const aiming = entrenched || windup || launch || age < 1.35 || (!moving && entity.targetId != null && instance.shot != null);
      const heldGun = gunner && entrenched;
      const clip = heldGun ? "trench" : mounted ? (burst ? "shoot" : "setup") : moving ? "run" : aiming ? "shoot" : "idle";
      const color = hexToInt(context.teamColor);
      for (const m of paint) m.color.setHex(color).multiplyScalar(m.userData.teamPaint);
      const facing = (moving ? entity.facing : entity.weaponFacing) ?? entity.facing ?? 0;
      human.rotation.y = Math.PI / 2 - facing;
      const action = actions.get(clip);
      const t = heldGun ? (burst ? context.recoilPhase : 0) : mounted
        ? burst
          ? context.recoilPhase
          : context.setupVisual.frameProgress ?? context.setupVisual.prongFactor
        : aiming
          ? Math.min(0.94, Math.max(instance.raised ? 0.305 : 0, age))
          : (now / 1000 + entity.id * 0.283) % action.duration;
      const progress = windup ? entity.panzerfaustWindupProgress : 0;
      const release = launch ? (context.recoilPhase ?? 0) : 0;
      const stepping = mounted && !entrenched;
      const turn = gunner ? gunnerTurn(THREE, instance, human.rotation.y,
        stepping ? (burst ? 1 : t) : 0, now) : null;
      human.baked.pose(windup ? actions.get("windup") : launch ? actions.get("launch") : action,
        windup ? progress : launch ? release : t,
        windup || launch || entity.panzerfaustLoaded === true, launch,
        windup ? progress === 0 : launch ? release >= 1 : true, turn);
      const groundBase = entrenched ? trenchBase : (1 - ground.y) / 2;
      const anchor = stepping
        ? gunnerDeploymentAnchor(THREE, entity, context, burst ? 1 : t,
          infantrySoleBase(packedShoes, camera, sole, human.matrix), groundBase)
        : infantryGroundAnchor(entity, context);
      instance.container.position.set(anchor.x, anchor.y);
      instance.container.rotation = 0;
      instance.container.scale.set(rigContainerScale(context));
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      // The trench rim sits at y + 0.001. Only the above-soil geometry draws over it.
      if (entrenched) instance.container.zIndex += 0.002;
      // Register the stance to the selection oval, retaining the jog's vertical bounce.
      const base = entrenched ? trenchBase : moving ? groundBase + 0.057
        : anchor.base ?? infantrySoleBase(shoeMatrices, camera, sole);
      instance.sprite.anchor.set(0.5, base);
      const scale = INFANTRY_MODEL_WORLD_PX_PER_METER * instance.container.scale.x;
      const shadow = renderer._projectedUnitShadows?.modelShadow(entity.id, options.poolName,
        anchor.x, anchor.y + (groundBase - base) * span * scale, scale, entrenched ? soilY : 0);
      // Hold the body steady through stride and idle loops. Track large
      // stance changes as the gun deploys or the launcher comes up.
      const stance = windup ? "windup" : launch ? "launch" : clip;
      const phase = windup ? progress : launch ? release : mounted || aiming ? t : 0;
      const pose = outlineDirection(facing) | (stanceIndex[stance] << 6) |
        (entity.panzerfaustLoaded ? 1 << 9 : 0) | (gunner ? 1 << 10 : 0) |
        (Math.round(phase * 8) << 11) |
        (turn ? (outlineDirection(turn.yaw) << 15) | (Math.round(2 + 2 * turn.shift) << 21) : 0);
      if (options.poolName === "liveUnitRigs") {
        instance.lastPose = entrenched ? null : {
          kind: entity.kind, owner: entity.owner, clip: stance, color, facing, shadow,
          t: windup ? progress : launch ? release : t, gunner, mounted, launcher: !!kit,
          loaded: windup || launch || entity.panzerfaustLoaded === true,
          turn: turn && { yaw: turn.yaw, shift: turn.shift },
          alpha: instance.container.alpha, draw: drawFall,
        };
      }
      atlas.push(human, entity.kind, instance, entrenched, shadow, pose);
      tip.setFromMatrixPosition((kit && (windup || launch) ? kit.tip : muzzle).matrixWorld).project(camera);
      const unit = SIZE * worldScale * instance.container.scale.x;
      instance.muzzle = { x: anchor.x + (tip.x * unit) / 2, y: anchor.y + ((1 - tip.y) / 2 - base) * unit };
      instance.launchMuzzle = launch || windup ? instance.muzzle : null;
      instance.sprite.visible = true;
      updateUprightUnitSprite(renderer, instance);
      recordModelOutline(renderer, entity, instance);
      return instance;
    },
    destroy() {
      for (const instance of [...instances]) instance.destroy();
      for (const model of models) model.destroy();
      atlas.destroy();
      gpu.dispose();
      gpu.forceContextLoss();
    },
  };
  function drawFall(renderer, instance, pose, age, shadow) {
    const model = models[pose.gunner ? 1 : 0];
    for (const m of model.paint) m.color.setHex(pose.color).multiplyScalar(m.userData.teamPaint);
    drawInfantryPose(THREE, model, pose, age);
    atlas.push(model.human, pose.kind, instance, false, shadow, undefined, true);
  }
  function createInstance() {
    const container = new PIXI.Container();
    const sprite = new PIXI.Sprite();
    sprite.scale.set(worldScale);
    // Directional shadow supplied by the game.
    container.addChild(sprite);
    const instance = {
      rawRifleman3d: true,
      container,
      sprite,
      strip: { uprightBillboard: true, frameWidth: SIZE, frameHeight: SIZE },
      destroy() {
        if (!instances.delete(instance)) return;
        container.destroy({ children: true });
      },
    };
    instances.add(instance);
    return instance;
  }
}

async function loadModel(name, panzerfaust = false) {
  const gunner = name === "machine-gunner";
  const gltf = await new GLTFLoader().loadAsync(`/assets/experiments/rifleman-live-3d/${name}-animated.glb`);
  const human = gltf.scene;
  const kit = panzerfaust ? equipPanzerfaust(THREE, human) : null;
  mergeHuman(THREE, human, gltf, mergeGeometries);
  for (const clip of gunner ? ["idle", "run", "setup", "shoot", "trench"] : ["idle", "run", "shoot"])
    if (!gltf.animations.some(c => c.name === clip)) throw Error(`Missing ${name} clip: ${clip}`);
  const resources = new Set();
  human.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.material.transparent && !o.material.isMeshBasicMaterial;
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
  human.baked = bakeClips(THREE, human, gltf.animations, shoes, muzzle, kit, gunner);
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
    const gain = gunner ? (teamPaint ? "0.3325" : "0.85") : teamPaint && !applyCloth ? "0.665" : "1.0";
    material.customProgramCacheKey = function () {
      return (applyCloth ? "camo" : gain) + (this.userData.entrenched ? "-trench" : "");
    };
    material.onBeforeCompile = function (shader) {
      applyCloth?.(shader);
      shader.vertexShader = "varying float heightAboveSoil;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
          heightAboveSoil = (instanceMatrix * vec4(transformed, 1.0)).y - ${soilY};`,
      );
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
