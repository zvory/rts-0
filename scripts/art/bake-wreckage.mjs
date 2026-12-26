// node scripts/art/bake-wreckage.mjs — offline candidate bake. Serve only
// repository assets to an isolated Chrome page, with no game server or network.
import puppeteer from "puppeteer-core";
import fs from "node:fs/promises";
import path from "node:path";

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  page.on("console", (message) => console.log(message.text()));
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = new URL(request.url());
    if (url.origin !== "http://bake.local") return request.abort();
    if (url.pathname === "/")
      return request.respond({ contentType: "text/html", body: "<title>Wreckage</title>" });
    const file = path.join("client", url.pathname);
    try {
      await request.respond({
        contentType: file.endsWith(".json") ? "application/json" : "text/javascript",
        body: await fs.readFile(file),
      });
    } catch {
      await request.abort();
    }
  });
  await page.goto("http://bake.local/");
  const png = await page.evaluate(bake);
  await fs.writeFile("client/assets/decals/wreckage.png", Buffer.from(png.split(",")[1], "base64"));
} finally {
  await browser.close();
}

async function bake() {
  const T = await import("/assets/experiments/rifleman-live-3d/three/three.module.js");
  const { mergeGeometries } =
    await import("/assets/experiments/rifleman-live-3d/three/utils/BufferGeometryUtils.js");
  const load = (name) => import("/src/renderer/" + name + ".js");
  const { createModelLighting, MODEL_CAMERA_ELEVATION: elevation } = await load("model_lighting");
  const { modelScale } = await load("lab_model_render");
  const { wreckageRows, cell, poses } = await load("decals/wreckage");
  const scene = new T.Scene();
  const { sun } = createModelLighting(T, scene);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
  sun.shadow.normalBias = 0.18;
  const ground = new T.Mesh(new T.PlaneGeometry(160, 160), new T.ShadowMaterial({ opacity: 0.63 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const gpu = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  gpu.shadowMap.enabled = true;
  gpu.setSize(cell * 2, cell * 2);
  // The terrain itself is foreshortened in game. Undo compression here
  // so the baked geometry is projected only once when stamped on the map.
  const sin = Math.sin(elevation);
  const camera = new T.OrthographicCamera(-cell / 2, cell / 2, cell * sin / 2, -cell * sin / 2, 0.01, 500);
  camera.position.set(0, sin * 220, Math.cos(elevation) * 220);
  camera.lookAt(0, 0, 0);
  const atlas = document.createElement("canvas");
  atlas.width = cell * poses;
  atlas.height = cell * wreckageRows.length;
  const ctx = atlas.getContext("2d");
  ctx.imageSmoothingQuality = "high";

  // Use the construction callback to retain individual primitives before
  // the production builders batch them by material.
  const stage = () => {};
  const surfaces = new Map();
  const works = await load("works_model");
  const vehicle = async (kind) => (await load("kj_" + kind)).build(T, kind, mergeGeometries).root;
  const tank = await vehicle("tank");
  const groupAt = (root, y, z) => {
    let found;
    root.traverse((o) => {
      if (o.isGroup && o.position.y === y && o.position.z === z) found = o;
    });
    if (!found) throw Error("Missing model joint " + [y, z]);
    return found;
  };
  const turret = groupAt(tank, 1.56, 0.25);
  const shot = turret.children.find((o) => o.isGroup && o.position.y === 0);
  const part = (root, select, scale = 1) => {
    root.updateMatrixWorld(true);
    const result = new T.Group();
    root.traverse((o) => {
      if (!o.isMesh || !select(o)) return;
      const copy = o.clone(false);
      o.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      result.add(copy);
    });
    result.scale.setScalar(scale);
    return result;
  };
  const direct = (root, group, kind) => part(root, (o) => o.parent === group, modelScale[kind]);
  const models = { turret: direct(tank, turret, "tank"), barrel: direct(tank, shot, "tank") };
  // Wheels and track pads are paired left/right in the live batches.
  // Keep only the starboard triangles, expanding the shared pad instances.
  function subset(mesh, keep) {
    const geo = mesh.geometry;
    const vertices = geo.attributes.position;
    const indices = [];
    for (let i = 0; i < (geo.index?.count ?? vertices.count); i += 3) {
      const tri = [i, i + 1, i + 2].map((n) => geo.index?.getX(n) ?? n);
      if (tri.every((n) => keep(vertices.getX(n), vertices.getY(n), vertices.getZ(n)))) indices.push(...tri);
    }
    const out = geo.clone();
    out.setIndex(indices);
    return out.toNonIndexed();
  }
  const track = new T.Group();
  tank.traverse((o) => {
    if (!o.isMesh || !(o.isInstancedMesh || o.parent.position.y === 0.481)) return;
    const geo = subset(o, (x) => x > 0);
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      const matrix = new T.Matrix4();
      if (o.isInstancedMesh) o.getMatrixAt(i, matrix);
      const mesh = new T.Mesh(geo, o.material);
      matrix.premultiply(o.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale);
      track.add(mesh);
    }
  });
  track.scale.setScalar(modelScale.tank);
  models.track = track;
  const car = await vehicle("command_car");
  const radio = part(
    car,
    (o) => o.parent.position.y === 1.779 || o.parent.parent?.position.y === 1.779,
    modelScale.command_car,
  );
  const hull = car.children[0].children[0].children[0];
  for (const mesh of direct(car, hull, "command_car").children.slice()) {
    mesh.geometry = subset(
      mesh,
      (x, y, z) => Math.abs(x) < 0.82 && z < -0.42 && z > -1.86 && y > 0.91 && y < 1.79,
    );
    if (mesh.geometry.attributes.position.count) radio.add(mesh);
  }
  models.radio = radio;
  const scout = await vehicle("scout_car");
  const mount = groupAt(scout, 2.12, -1.2);
  models.machineGun = part(
    scout,
    (o) => o.parent === mount || o.parent.parent === mount,
    modelScale.scout_car,
  );
  for (const name of ["artillery", "anti_tank_gun"]) {
    const root = await vehicle(name);
    const slide = root.children[0].children[0].children[0].children[0];
    slide.parent.rotation.x = 0;
    models[name] = direct(root, slide, name);
  }
  const rocket = await vehicle("rocket_launcher");
  models.rack = direct(rocket, groupAt(rocket, 16, -14.2), "rocket_launcher");

  const depot = (await load("resource_depot_model")).build(T, false, stage, surfaces).root;
  models.silo = part(
    depot,
    ({ position: p, geometry: g }) =>
      g.type === "CylinderGeometry" && Math.hypot(p.x + 2.5, p.z + 2.5) < 0.47,
  );
  const steel = works.steelworks(T, stage, surfaces).root;
  models.stack = part(
    steel,
    ({ position: p, geometry: g }) =>
      Math.hypot(p.x + 4.36, p.z - 0.81) < 0.01 && p.y > 4.6 && g.type !== "BoxGeometry",
  );
  const factory = works.factory(T, stage, surfaces).root;
  models.skylight = part(
    factory,
    ({ position: p }) => p.y > 5.9 && p.y < 7.1 && Math.abs(p.x + 0.25) < 1.5 && p.z < 4 && p.z > -2.2,
  );
  const barracks = (await load("barracks_model")).build(T, stage, surfaces).root;
  models.roof = part(
    barracks,
    ({ geometry: g, position: p }) =>
      g.type === "ExtrudeGeometry" && p.x === 0 && g.parameters.options.depth !== 7.2,
  );
  const lab = (await load("engineering_complex_model")).build(T, stage, surfaces).root;
  models.dome = part(lab, ({ position: p, geometry: g, parent, material }) => {
    if (parent !== lab || !(material.transparent || g.type === "CylinderGeometry")) return false;
    g.computeBoundingBox();
    const center = g.boundingBox.getCenter(new T.Vector3()).add(p);
    return center.y > 5.64 && center.x >= -0.01 && center.z > -0.31 && center.x < 4.7 && center.z < 4.5;
  });
  const school = (await load("training_centre_model")).build(T, stage, surfaces).root;
  models.canopy = part(
    school,
    ({ position: p }) => p.x < 1.1 && p.y > 2.3 && p.y < 2.7 && p.z >= 3.13 && p.z < 4.1,
  );
  const extractors = await load("extractor_models");
  const pump = extractors.pumpJack(T).root;
  models.beam = direct(pump, groupAt(pump, 25, 0), "pump_jack");
  const mine = extractors.steelMine(T).root;
  models.bit = direct(mine, groupAt(mine, 1.5, 0), "steel_mine");
  const tower = await (await fetch("/assets/rigs/observation-post/references/model.json")).json();
  const deck = new T.Group();
  const vector = ([x, z, y]) => new T.Vector3(x, y, z);
  for (const p of tower.primitives.filter((p) => /^(deck-board|rail-post|top-rail)/.test(p.id))) {
    const mat = new T.MeshStandardMaterial({ color: new T.Color("rgb(" + p.color.join(",") + ")") });
    if (p.shape === "box") {
      const board = new T.Mesh(new T.BoxGeometry(...vector(p.size).toArray()), mat);
      board.position.copy(vector(p.center));
      deck.add(board);
    } else {
      const a = vector(p.start),
        b = vector(p.end);
      const beam = new T.Mesh(new T.CylinderGeometry(p.radius, p.radius, a.distanceTo(b), 8), mat);
      beam.position.lerpVectors(a, b, 0.5);
      beam.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
      deck.add(beam);
    }
  }
  deck.scale.setScalar(64);
  models.deck = deck;
  const bounds = (o) => new T.Box3().setFromObject(o, true);
  for (const [row, name] of wreckageRows.entries()) {
    const mesh = models[name];
    // Warp the original vertices in the component's own frame, before yaw.
    // Shared vertices get the same displacement so seams stay welded.
    const raw = bounds(mesh);
    const middle = raw.getCenter(new T.Vector3());
    const span = raw.getSize(new T.Vector3());
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      const geo = (o.geometry = o.geometry.clone());
      const pos = geo.attributes.position;
      const inverse = o.matrixWorld.clone().invert();
      const v = new T.Vector3();
      for (let j = 0; j < pos.count; j++) {
        v.fromBufferAttribute(pos, j).applyMatrix4(o.matrixWorld);
        const u = (v.z - middle.z) / span.z;
        const t = (v.y - middle.y) / span.y;
        if (name === "silo" || name === "stack") {
          v.x -= Math.max(0, v.x - middle.x) * 0.48 * Math.exp(-32 * (t + 0.14) ** 2);
        } else if (name === "barrel" || name === "roof" || name === "track" || name === "skylight") {
          v.x += Math.max(0, u - 0.12) ** 2 * span.z * 0.49;
          v.y -= Math.max(0, u - 0.04) ** 2 * span.y * 0.85;
        }
        v.applyMatrix4(inverse);
        pos.setXYZ(j, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
      geo.computeBoundingBox();
    });
    const box = bounds(mesh);
    console.log(name, mesh.children.length, box.getSize(new T.Vector3()).toArray().map(Math.round).join("x"));
    if (box.isEmpty()) throw Error("Empty " + name);
    mesh.position.sub(box.getCenter(new T.Vector3()));
    const rig = new T.Group();
    rig.add(mesh);
    scene.add(rig);
    rig.traverse((o) => {
      if (!o.isMesh) return;
      const m = (o.material = o.material.clone());
      m.side = T.DoubleSide;
      o.castShadow = o.receiveShadow = true;
      if (m.transparent) m.opacity = 0.65;
      if (m.color.getHex() === 0xffffff && !m.map && !m.vertexColors) m.color.setHex(0x875637);
      if (m.color.getHex() === 0x2885c9) m.color.setHex(0x935c36);
      if (name === "turret" && o.geometry.attributes.color.getX(0) > 0.4) {
        m.color.setHex(0x775040);
        const { position, color } = o.geometry.attributes;
        for (let j = 0; j < position.count; j++) {
          const x = position.getX(j),
            z = position.getZ(j);
          const soot = 0.12 + 0.88 * Math.min(1, Math.hypot(x - 0.72, z + 0.6) / 1.7);
          color.setXYZ(j, color.getX(j) * soot, color.getY(j) * soot, color.getZ(j) * soot);
        }
      }
      if (name === "dome" && m.transparent) m.opacity = 0.75;
      m.color.multiplyScalar(0.64);
    });
    for (let i = 0; i < poses; i++) {
      const yaw = (i * 2 * Math.PI) / poses + (name === "silo" || name === "stack" ? 0.59 : 0.21);
      const roll =
        {
          stack: 1.5,
          silo: Math.PI / 2,
          radio: Math.PI / 2,
          bit: Math.PI / 2,
          track: Math.PI / 2,
          roof: 0.67,
          rack: 0.28,
          machineGun: 1.4,
          dome: 0.55,
          turret: 0.23,
          skylight: -0.2063,
        }[name] ?? 0;
      rig.rotation.set(name === "dome" ? -0.57 : 0, yaw, roll, "YXZ");
      rig.position.set(0, 0, 0);
      const groundBox = bounds(rig);
      const center = groundBox.getCenter(new T.Vector3());
      rig.position.set(-center.x, -groundBox.min.y, -center.z);
      gpu.render(scene, camera);
      ctx.drawImage(gpu.domElement, i * cell, row * cell, cell, cell);
    }
    scene.remove(rig);
  }
  return atlas.toDataURL();
}
