import fs from "node:fs";
import puppeteer from "puppeteer-core";
import http from "node:http";
fs.mkdirSync("target", { recursive: true });
const dir = "client/assets/experiments/rifleman-live-3d";
const srv = http.createServer((req, res) => {
  if (req.url === "/") return res.end("<html></html>");
  if (!/^\/[\w./-]+$/.test(req.url) || req.url.includes("..") || !fs.existsSync(dir + req.url))
    return res.writeHead(404).end();
  res.setHeader("content-type", req.url.endsWith(".js") ? "text/javascript" : "model/gltf-binary");
  fs.createReadStream(dir + req.url).pipe(res);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const b = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
try {
  const page = await b.newPage();
  await page.goto("http://127.0.0.1:" + srv.address().port);
  for (let elev of [14, 55]) {
    let data = await page.evaluate(async (elev) => {
      const T = await import("/three/three.module.js"),
        { GLTFLoader } = await import("/three/loaders/GLTFLoader.js");
      const gpu = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      gpu.setSize(420, 420);
      gpu.toneMapping = T.ACESFilmicToneMapping;
      gpu.toneMappingExposure = 1.15;
      const scene = new T.Scene();
      scene.add(new T.HemisphereLight(0xe3ebf5, 0x4c4941, 2));
      for (let [c, i, x, y, z] of [
        [0xffecd4, 3, 3, 5, 4],
        [0xb7d4f3, 1.1, -3, 2, -4],
      ]) {
        let sun = new T.DirectionalLight(c, i);
        sun.position.set(x, y, z);
        scene.add(sun);
      }
      const { scene: man, animations } = await new GLTFLoader().loadAsync("/rifleman-animated.glb");
      scene.add(man);
      const mixer = new T.AnimationMixer(man),
        out = document.createElement("canvas");
      out.width = 1520;
      out.height = 852;
      const c = out.getContext("2d");
      c.fillStyle = "#19212c";
      c.fillRect(0, 0, 1520, 852);
      const cam = new T.OrthographicCamera(-1.23, 1.23, 1.23, -1.23, 0.01, 30),
        rad = (elev * Math.PI) / 180;
      cam.position.set(0, 0.91 + Math.sin(rad) * 5, Math.cos(rad) * 5);
      cam.lookAt(0, 0.91, 0);
      for (let row = 0; row < 2; row++)
        for (let col = 0; col < 4; col++) {
          let x = col * 380 + 190,
            y = row * 426,
            ang = (row ? [45, 90, 180, -45] : [0, -45, -90, 135])[col];
          let grad = c.createRadialGradient(x, y + 196, 20, x, y + 200, 280);
          grad.addColorStop(0, "#455466");
          grad.addColorStop(1, "#26303e");
          c.fillStyle = grad;
          c.fillRect(x - 188, y + 2, 376, 422);
          mixer.stopAllAction();
          mixer.clipAction(animations[row]).reset().play();
          mixer.setTime(row ? [0.065, 0.4, 0.22, 0.5][col] : 0.3);
          man.rotation.y = (ang * Math.PI) / 180;
          gpu.render(scene, cam);
          c.drawImage(gpu.domElement, x - 210, y - 10);
          c.fillStyle = "#c9d4df";
          c.font = "bold 16px system-ui";
          c.textAlign = "center";
          c.fillText(
            (row ? "RUN" : "IDLE") +
              "    /    " +
              { 0: "S", "-45": "SW", "-90": "W", 135: "NE", 45: "SE", 90: "E", 180: "N" }[ang] +
              "    /    " +
              elev +
              "°",
            x,
            y + 399,
          );
        }
      return out.toDataURL().split(",")[1];
    }, elev);
    fs.writeFileSync("target/rifleman-3d-views-" + elev + ".png", Buffer.from(data, "base64"));
  }
} finally {
  await b.close();
  srv.close();
}
