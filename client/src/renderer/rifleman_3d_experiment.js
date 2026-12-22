import { KIND, SETUP, WEAPON_KIND } from "../protocol.js";
import { infantryModelWorldScale } from "./rigs/infantry_visual_scale.js";
import { equipPanzerfaust } from "./panzerfaust_model.js";
import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

import { rigContainerScale } from "./rigs/animation.js";
import { hexToInt } from "./shared.js";
import { infantryGroundAnchor } from "./rigs/infantry_ground_alignment.js";
const SIZE = 384,
  RIFLEMAN_SIZE = SIZE / 4,
  PPM = 90;
// A shared, depth-tested Three renderer draws the animated model every submitted
// frame. Pixi composites each live canvas in its existing fog/depth layer. This is an
// intentionally small-scene experiment, not an army-scale rendering architecture.
export async function createRifleman3dExperiment(panzerfaust = false) {
  const worldScale = infantryModelWorldScale(panzerfaust ? KIND.PANZERFAUST : KIND.RIFLEMAN) / PPM;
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
  const models = panzerfaust
    ? [await loadModel("rifleman", true)]
    : await Promise.all([loadModel("rifleman"), loadModel("machine-gunner")]);
  for (const { human } of models) scene.add(human);
  const span = SIZE / PPM;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 30);
  const target = new THREE.Vector3(0, 1.16, 0);
  const elevation = (55 * Math.PI) / 180;
  camera.position.set(0, target.y + Math.sin(elevation) * 5, Math.cos(elevation) * 5);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);
  // Clip and anchor at a single world height so turning never moves the trench cut.
  const soilY = 1.21;
  const trenchPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -soilY)];
  const openPlanes = [];
  const trenchBase = (1 - new THREE.Vector3(0, soilY, 0).project(camera).y) / 2;
  const instances = new Set();
  const inSoil = { value: 0 };
  configureRiflemanMaterials(models[0].resources, inSoil, soilY);
  const sole = new THREE.Vector3();
  const tip = new THREE.Vector3();
  return {
    render(renderer, entity, options) {
      const gunner = entity.kind === KIND.MACHINE_GUNNER;
      const { human, kit, mixer, actions, paint, shoes, muzzle } = models[gunner ? 1 : 0];
      for (const model of models) model.human.visible = model.human === human;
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
        mounted && context.recoilWeaponKind === WEAPON_KIND.MACHINE_GUNNER_MG && context.recoilProgress > 0;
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
      const clip = mounted ? (burst ? "shoot" : "setup") : moving ? "run" : aiming ? "shoot" : "idle";
      const color = hexToInt(context.teamColor);
      for (const m of paint) m.color.setHex(color).multiplyScalar(m.userData.teamPaint);
      const facing = (moving ? entity.facing : entity.weaponFacing) ?? entity.facing ?? 0;
      human.rotation.y = Math.PI / 2 - facing;
      inSoil.value = entrenched ? 1 : 0;
      gpu.clippingPlanes = entrenched ? trenchPlanes : openPlanes;
      mixer.stopAllAction();
      const action = actions.get(clip);
      action.reset().play();
      const t = mounted
        ? burst
          ? context.recoilPhase
          : context.setupVisual.frameProgress
        : aiming
          ? Math.min(0.94, Math.max(instance.raised ? 0.305 : 0, age))
          : (now / 1000 + entity.id * 0.283) % action.getClip().duration;
      const progress = windup ? entity.panzerfaustWindupProgress : 0;
      const release = launch ? (context.recoilPhase ?? 0) : 0;
      mixer.setTime(windup ? Math.min(0.297, progress * 0.78) : launch ? 0.35 + release * 0.55 : t);
      kit?.pose(
        launch
          ? 1 - THREE.MathUtils.smoothstep(release, 0.65, 1)
          : THREE.MathUtils.smoothstep(progress, 0, 0.68),
        launch,
        windup || launch || entity.panzerfaustLoaded === true,
      );
      scene.updateMatrixWorld(true);
      // Keep the shared canvas at full resolution for the other infantry models.
      const size = entity.kind === KIND.RIFLEMAN ? RIFLEMAN_SIZE : SIZE;
      gpu.setViewport(0, SIZE - size, size, size);
      gpu.render(scene, camera);
      instance.context.clearRect(0, 0, SIZE, SIZE);
      instance.context.drawImage(canvas, 0, 0, size, size, 0, 0, SIZE, SIZE);
      instance.texture.source.update();
      const anchor = infantryGroundAnchor(entity, context);
      instance.container.position.set(anchor.x, anchor.y);
      instance.container.rotation = 0;
      instance.container.scale.set(rigContainerScale(context));
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      // The trench rim sits at y + 0.001. Only the above-soil geometry draws over it.
      if (entrenched) instance.container.zIndex += 0.002;
      // Register the stance to the selection oval, retaining the jog's vertical bounce.
      let bottom = -Infinity;
      for (const shoe of shoes) {
        for (const z of [-0.106, 0.21]) {
          sole.set(0, -0.082, z).applyMatrix4(shoe.matrixWorld).project(camera);
          bottom = Math.max(bottom, (1 - sole.y) / 2);
        }
      }
      const base = entrenched ? trenchBase : moving ? (1 - ground.y) / 2 + 0.057 : bottom;
      instance.sprite.anchor.set(0.5, base);
      (kit && (windup || launch) ? kit.tip : muzzle).getWorldPosition(tip).project(camera);
      const unit = SIZE * worldScale * instance.container.scale.x;
      instance.muzzle = { x: anchor.x + (tip.x * unit) / 2, y: anchor.y + ((1 - tip.y) / 2 - base) * unit };
      instance.launchMuzzle = launch || windup ? instance.muzzle : null;
      instance.sprite.visible = true;
      updateUprightUnitSprite(renderer, instance);
      return instance;
    },
    destroy() {
      for (const instance of [...instances]) instance.destroy();
      for (const model of models) model.destroy();
      gpu.dispose();
      gpu.forceContextLoss();
    },
  };
  function createInstance() {
    const output = new OffscreenCanvas(SIZE, SIZE);
    const context = output.getContext("2d");
    context.imageSmoothingEnabled = false;
    const texture = PIXI.Texture.from(output);
    texture.source.scaleMode = "nearest";
    const container = new PIXI.Container();
    const sprite = new PIXI.Sprite(texture);
    sprite.scale.set(worldScale);
    // Directional shadow supplied by the game.
    container.addChild(sprite);
    const instance = {
      rawRifleman3d: true,
      container,
      sprite,
      texture,
      strip: { uprightBillboard: true, frameWidth: SIZE, frameHeight: SIZE },
      context,
      destroy() {
        if (!instances.delete(instance)) return;
        container.destroy({ children: true });
        texture.destroy(true);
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
  const kit = panzerfaust ? equipPanzerfaust(human) : null;
  const mixer = new THREE.AnimationMixer(human);
  const actions = new Map(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  for (const clip of gunner ? ["idle", "run", "setup", "shoot"] : ["idle", "run", "shoot"])
    if (!actions.has(clip)) throw Error(`Missing ${name} clip: ${clip}`);
  if (gunner) {
    for (const name of ["setup", "shoot"]) {
      const action = actions.get(name);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
  }
  const resources = new Set();
  human.traverse((o) => {
    if (!o.isMesh) return;
    resources.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) resources.add(m);
  });
  const paint = [...resources].filter((m) => m.userData?.teamPaint);
  if (gunner) configureGunnerMaterials(resources);
  const muzzle = human.getObjectByName("MuzzleFire");
  const shoes = ["shoe_l", "shoe_r"].map((id) => human.getObjectByName(id));
  if (!muzzle || shoes.some((shoe) => !shoe)) throw Error(`Missing ${name} attachment`);
  return {
    human,
    kit,
    resources,
    mixer,
    actions,
    paint,
    shoes,
    muzzle,
    destroy() {
      mixer.stopAllAction();
      mixer.uncacheRoot(human);
      for (const resource of resources) resource.dispose();
    },
  };
}

function configureGunnerMaterials(resources) {
  for (const material of resources) {
    if (!material.isMaterial) continue;
    const gain = material.userData.teamPaint ? 0.665 * 0.5 : 0.85;
    material.customProgramCacheKey = () => String(gain);
    material.onBeforeCompile = (shader) => {
      const output = "#include <colorspace_fragment>";
      shader.fragmentShader = shader.fragmentShader.replace(
        output,
        output + `\n gl_FragColor.rgb *= ${gain};`,
      );
    };
  }
}

function configureRiflemanMaterials(resources, inSoil, soilY) {
  for (const material of resources) {
    if (!material.isMaterial) continue;
    // The trench shadow covers only the lower body, leaving the barrel above the lip.
    const teamPaint = Boolean(material.userData.teamPaint);
    const applyCloth = material.userData.cloth ? material.onBeforeCompile : null;
    material.customProgramCacheKey = () => applyCloth ? "camo" : teamPaint ? "paint" : "fixed";
    material.onBeforeCompile = (shader) => {
      applyCloth?.(shader);
      shader.uniforms.inSoil = inSoil;
      shader.vertexShader = "varying float heightAboveSoil;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
          heightAboveSoil = (modelMatrix * vec4(transformed, 1.0)).y - ${soilY};`,
      );
      // Match the directional sprite's display brightness after ACES, including highlights.
      shader.fragmentShader = "varying float heightAboveSoil; uniform float inSoil;\n" + shader.fragmentShader.replace(
        "#include <colorspace_fragment>",
        `#include <colorspace_fragment>
          gl_FragColor.rgb *= ${teamPaint ? "0.665" : "1.0"} * mix(1.0, smoothstep(-0.03, 0.32, heightAboveSoil), inSoil);`,
      );
    };
  }
}
