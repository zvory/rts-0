globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({});
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import fs from "node:fs";
export async function load(name) {
  let data = fs.readFileSync(
    "../../client/assets/rigs/bow-disciple-full16-candidate-v1/references/" + name + ".glb",
  );
  let {
    scene,
    animations: [clip],
  } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, "");
  let mixer = new T.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  return {
    duration: clip.duration,
    pose(t) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      let p = {};
      scene.traverse((o) => (p[o.name] = o.getWorldPosition(new T.Vector3())));
      return p;
    },
  };
}
