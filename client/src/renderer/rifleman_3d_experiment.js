import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

import { SETUP, WEAPON_KIND } from "../protocol.js";
import { hexToInt } from "./shared.js";
import { infantryGroundAnchor } from "./rigs/infantry_ground_alignment.js";
const SIZE = 384,
  PPM = 90,
  WORLD_METRES = 23.5;
// A shared, depth-tested Three renderer draws the animated model every submitted
// frame. Pixi composites each live canvas in its existing fog/depth layer. This is an
// intentionally small-scene experiment, not an army-scale rendering architecture.
export async function createRifleman3dExperiment() {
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
  const models = await Promise.all(["rifleman", "machine-gunner"].map(loadModel));
  for (const { human } of models) scene.add(human);
  const span = SIZE / PPM;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 30);
  const target = new THREE.Vector3(0, 1.16, 0);
  const elevation = (55 * Math.PI) / 180;
  camera.position.set(0, target.y + Math.sin(elevation) * 5, Math.cos(elevation) * 5);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);
  const instances = new Set();
  const sole = new THREE.Vector3();
  const tip = new THREE.Vector3();
  return {
    render(renderer, entity, options) {
      const gunner = entity.kind === "machine_gunner";
      const { human, mixer, actions, paint, shoes, muzzle } = models[gunner ? 1 : 0];
      for (const model of models) model.human.visible = model.human === human;
      const pool = renderer._liveRigPools[options.poolName];
      let instance = pool.get(entity.id);
      if (!instance?.rawRifleman3d) {
        instance?.destroy();
        instance = createInstance();
        pool.set(entity.id, instance);
      }
      renderer._seen[options.poolName]?.add(entity.id);
      if (!instance.container.parent) renderer.layers[options.layerName].addChild(instance.container);
      const context = options.renderContext || {};
      const now = Number.isFinite(context.now) ? context.now : 0;
      const firing = !gunner && context.recoilWeaponKind === "rifleman_rifle" && context.recoilProgress > 0;
      const mounted = gunner && entity.setupState && entity.setupState !== SETUP.PACKED;
      const burst =
        mounted && context.recoilWeaponKind === WEAPON_KIND.MACHINE_GUNNER_MG && context.recoilProgress > 0;
      const moving = !mounted && !firing && (context.frameStripMoving ?? entity.state === "move");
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
      const aiming = age < 1.35 || (!moving && entity.targetId != null && instance.shot != null);
      const clip = mounted ? (burst ? "shoot" : "setup") : moving ? "run" : aiming ? "shoot" : "idle";
      const color = hexToInt(context.teamColor);
      for (const m of paint) m.color.setHex(color).multiplyScalar(m.userData.teamPaint);
      const facing = (moving ? entity.facing : entity.weaponFacing) ?? entity.facing ?? 0;
      human.rotation.y = Math.PI / 2 - facing;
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
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      gpu.render(scene, camera);
      instance.context.clearRect(0, 0, SIZE, SIZE);
      instance.context.drawImage(canvas, 0, 0);
      instance.texture.source.update();
      const anchor = infantryGroundAnchor(entity, context);
      instance.container.position.set(anchor.x, anchor.y);
      instance.container.rotation = 0;
      instance.container.scale.set(context.visualScale || 1);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      // Register the stance to the selection oval, retaining the jog's vertical bounce.
      let bottom = -Infinity;
      for (const shoe of shoes) {
        for (const z of [-0.106, 0.21]) {
          sole.set(0, -0.082, z).applyMatrix4(shoe.matrixWorld).project(camera);
          bottom = Math.max(bottom, (1 - sole.y) / 2);
        }
      }
      const base = moving ? (1 - ground.y) / 2 + 0.057 : bottom;
      instance.sprite.anchor.set(0.5, base);
      muzzle.getWorldPosition(tip).project(camera);
      const unit = ((SIZE * WORLD_METRES) / PPM) * instance.container.scale.x;
      instance.muzzle = { x: anchor.x + (tip.x * unit) / 2, y: anchor.y + ((1 - tip.y) / 2 - base) * unit };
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
    const texture = PIXI.Texture.from(output);
    texture.source.scaleMode = "nearest";
    const container = new PIXI.Container();
    const sprite = new PIXI.Sprite(texture);
    sprite.scale.set(WORLD_METRES / PPM);
    // Directional shadow supplied by the game.
    container.addChild(sprite);
    const instance = {
      rawRifleman3d: true,
      container,
      sprite,
      texture,
      strip: { uprightBillboard: true, frameWidth: SIZE, frameHeight: SIZE },
      context: output.getContext("2d"),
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

async function loadModel(name) {
  const gunner = name === "machine-gunner";
  const gltf = await new GLTFLoader().loadAsync(`/assets/experiments/rifleman-live-3d/${name}-animated.glb`);
  const human = gltf.scene;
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
  // Apply the rifleman's ACES correction and the gunner's directional paint and kit values.
  for (const material of resources) {
    if (!material.isMaterial) continue;
    const gain = material.userData.teamPaint ? 0.665 * (gunner ? 0.5 : 1) : gunner ? 0.85 : 1;
    if (gain === 1) continue;
    material.customProgramCacheKey = () => String(gain);
    material.onBeforeCompile = (shader) => {
      const output = "#include <colorspace_fragment>";
      shader.fragmentShader = shader.fragmentShader.replace(
        output,
        output + `\n gl_FragColor.rgb *= ${gain};`,
      );
    };
  }
  const muzzle = human.getObjectByName("MuzzleFire");
  const shoes = ["shoe_l", "shoe_r"].map((id) => human.getObjectByName(id));
  if (!muzzle || shoes.some((shoe) => !shoe)) throw Error(`Missing ${name} attachment`);
  return {
    human,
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
