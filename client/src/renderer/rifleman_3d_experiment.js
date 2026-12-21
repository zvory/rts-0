import * as THREE from "/assets/experiments/rifleman-live-3d/three/three.module.js";
import { GLTFLoader } from "/assets/experiments/rifleman-live-3d/three/loaders/GLTFLoader.js";
import { updateUprightUnitSprite } from "./upright_unit_sprite.js";
import { applyWorldYDepth } from "./world_y_depth.js";

const SIZE = 256,
  PPM = 90,
  WORLD_METRES = 22;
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
  const gltf = await new GLTFLoader().loadAsync("/assets/experiments/rifleman-live-3d/rifleman-animated.glb");
  const human = gltf.scene;
  scene.add(human);
  const mixer = new THREE.AnimationMixer(human);
  const actions = new Map(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  for (const name of ["idle", "run"])
    if (!actions.has(name)) throw Error(`Missing raw rifleman clip: ${name}`);
  const span = SIZE / PPM;
  const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.01, 30);
  const target = new THREE.Vector3(0, 0.94, 0);
  const elevation = (55 * Math.PI) / 180;
  camera.position.set(0, target.y + Math.sin(elevation) * 5, Math.cos(elevation) * 5);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ground = new THREE.Vector3().project(camera);
  const instances = new Set();
  const resources = new Set();
  human.traverse((o) => {
    if (o.isMesh) {
      resources.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) resources.add(m);
    }
  });
  return {
    render(renderer, entity, options) {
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
      const moving = context.frameStripMoving ?? entity.state === "move";
      const clip = moving ? "run" : "idle";
      const now = Number.isFinite(context.now) ? context.now : 0;
      const facing = (moving ? entity.facing : entity.weaponFacing) ?? entity.facing ?? 0;
      // GLB +Z is model-forward. World +Y points down the screen.
      human.rotation.y = Math.PI / 2 - facing;
      mixer.stopAllAction();
      const action = actions.get(clip);
      action.reset().play();
      mixer.setTime((now / 1000 + entity.id * 0.283) % action.getClip().duration);
      scene.updateMatrixWorld(true);
      gpu.render(scene, camera);
      instance.context.clearRect(0, 0, SIZE, SIZE);
      instance.context.drawImage(canvas, 0, 0);
      instance.texture.source.update();
      instance.container.position.set(entity.x, entity.y);
      instance.container.rotation = 0;
      instance.container.scale.set(context.visualScale || 1);
      instance.container.alpha = context.shotRevealAlpha ?? options.alpha ?? 1;
      instance.container.visible = true;
      applyWorldYDepth(instance.container, entity);
      instance.sprite.anchor.set(0.5, (1 - ground.y) / 2);
      instance.sprite.visible = true;
      updateUprightUnitSprite(renderer, instance);
      return instance;
    },
    destroy() {
      for (const instance of [...instances]) instance.destroy();
      mixer.stopAllAction();
      mixer.uncacheRoot(human);
      for (const resource of resources) resource.dispose();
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
