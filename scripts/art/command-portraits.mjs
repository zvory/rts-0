// Run from the repository root. Set CHROME to override the local Chrome binary.
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import puppeteer from "puppeteer-core";
import { COMMAND_PORTRAITS } from "../../client/src/renderer/rigs/command_portraits.js";
import { PLAYER_PALETTE } from "../../client/src/config.js";

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/") return res.end("<!doctype html><title>Portrait bake</title>");
  if (/^\/(src|assets)\/[\w./-]+\.(js|glb)$/.test(path)) {
    try {
      const bytes = await readFile("client" + path);
      res.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript" : "application/octet-stream");
      return res.end(bytes);
    } catch { /* missing asset */ }
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const webp = await page.evaluate(render, COMMAND_PORTRAITS, PLAYER_PALETTE);
  await writeFile("client/assets/command-portraits.webp", Buffer.from(webp.split(",")[1], "base64"));
} finally {
  await browser?.close();
  server.close();
}

async function render(kinds, colors) {
  const path = "/assets/experiments/rifleman-live-3d/three/";
  const T = await import(path + "three.module.js");
  const { GLTFLoader } = await import(path + "loaders/GLTFLoader.js");
  const { mergeGeometries } = await import(path + "utils/BufferGeometryUtils.js");
  const { createModelLighting } = await import("/src/renderer/model_lighting.js");
  const { equipPanzerfaust } = await import("/src/renderer/panzerfaust_model.js");
  const gpu = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  gpu.setSize(512, 512);
  gpu.toneMapping = T.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.15;
  gpu.debug.onShaderError = () => { throw Error("Portrait shader failed"); };

  // Desired full-body height and top offset in CSS pixels. Crop to show the weapon.
  const crops = {
    worker: [55, 0], rifleman: [72, 0], machine_gunner: [66, 0], panzerfaust: [76, -9],
    command_car: [38, -6], warrior: [47, 0], bow_novice: [60, -7], magic_adept: [58, 0],
    war_adept: [43, 0], wind_adept: [39, 0],
  };
  const atlas = document.createElement("canvas");
  atlas.width = 80 * kinds.length;
  atlas.height = 68 * colors.length;
  const ctx = atlas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const frame = document.createElement("canvas");
  frame.width = frame.height = 512;
  const pixels = frame.getContext("2d", { willReadFrequently: true });

  for (const [column, kind] of kinds.entries()) {
    const scene = new T.Scene();
    createModelLighting(T, scene);
    const infantry = ["rifleman", "machine_gunner", "panzerfaust"].includes(kind);
    let root, paint;
    if (infantry) {
      const name = kind === "machine_gunner" ? "machine-gunner" : "rifleman";
      const gltf = await new GLTFLoader().loadAsync(path + "../" + name + "-animated.glb");
      root = gltf.scene;
      const kit = kind === "panzerfaust" ? equipPanzerfaust(T, root) : null;
      const mixer = new T.AnimationMixer(root);
      mixer.clipAction(gltf.animations.find(a => a.name === (kit ? "shoot" : "idle"))).play();
      mixer.update(.1);
      kit?.pose(1, false, true, "shoot", .1);
      const paints = new Set();
      root.traverse(o => {
        if (o.material?.userData.teamPaint) paints.add(o.material);
        if (o.name === "MuzzleFire") o.visible = false;
      });
      // The bake renders individual meshes instead of the game's instanced batch.
      for (const material of paints) {
        if (!material.userData.cloth) continue;
        const apply = material.onBeforeCompile;
        material.onBeforeCompile = shader => {
          apply(shader);
          shader.vertexShader = shader.vertexShader.replaceAll("instanceMatrix", "modelMatrix");
        };
      }
      paint = color => {
        for (const m of paints) m.color.setHex(color).multiplyScalar(m.userData.teamPaint);
      };
    } else {
      const { build } = await import("/src/renderer/kj_" + kind + ".js");
      const model = build(T, kind, mergeGeometries);
      root = model.root;
      paint = color => model.update({
        wheelsState: {}, time: .1, shotAge: kind === "warrior" ? .195 : Infinity, moveBlend: 0, distance: 0, fire: 0,
        aim: 0, turretKick: 0, color, setupProgress: 1, rocketRackCount: 6,
      });
    }

    scene.add(root);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 2000);
    root.rotation.y = infantry ? 1.2 : kind === "warrior" ? 1.55 : .8;
    paint(0xffffff);
    const box = new T.Box3().setFromObject(root, true);
    const center = box.getCenter(new T.Vector3());
    camera.position.copy(center).add(new T.Vector3(0, infantry ? .04 : .74, 1).multiplyScalar(600));
    camera.lookAt(center);
    camera.zoom = 1.99 / box.getSize(new T.Vector3()).length();
    camera.updateProjectionMatrix();

    for (const [row, hex] of colors.entries()) {
      paint(parseInt(hex.slice(1), 16));
      gpu.render(scene, camera);
      pixels.clearRect(0, 0, 512, 512);
      pixels.drawImage(gpu.domElement, 0, 0);
      const { data } = pixels.getImageData(0, 0, 512, 512);
      let left = 512, top = 512, right = 0, bottom = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 64) continue;
        const x = (i >> 2) % 512, y = i >> 11;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      if (left >= right) throw Error("Empty portrait for " + kind);
      const w = right - left + 1, h = bottom - top + 1;
      const [height, offset] = crops[kind] || [Math.min(32, 38 * h / w), null];
      const width = height * w / h;
      ctx.save();
      ctx.translate(column * 80, row * 68);
      ctx.beginPath();
      ctx.rect(2, 2, 76, 64);
      ctx.clip();
      ctx.drawImage(frame, left, top, w, h, 40 - width, offset == null ? 34 - height : 2 + offset * 2,
        width * 2, height * 2);
      if (offset != null) {
        const fade = ctx.createLinearGradient(0, 58, 0, 66);
        fade.addColorStop(0, "black");
        fade.addColorStop(1, "transparent");
        ctx.globalCompositeOperation = "destination-in";
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, 80, 68);
      }
      ctx.restore();
    }
  }
  return atlas.toDataURL("image/webp", .97);
}
