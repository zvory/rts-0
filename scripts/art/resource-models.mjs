import * as T from "/assets/experiments/rifleman-live-3d/three/three.module.js";

// Orthographic model bake. One unit = one world pixel. Y up, +Z toward camera.
const graphite = 0x252935,
  metal = 0x566379,
  ice = 0xc8e3ef,
  brass = 0xffb22f,
  rust = 0xa54b21,
  teamPaint = 0x373c42;

let gpu;
function render(kind, frame) {
  if (!gpu) {
    gpu = new T.WebGLRenderer({
      canvas: new OffscreenCanvas(384, 384),
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    gpu.shadowMap.enabled = true;
    gpu.shadowMap.type = T.PCFShadowMap;
  }
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-32, 32, 32, -32, 0.1, 300);
  camera.position.set(0, 86, 88);
  camera.lookAt(0, 0, 0);
  const sun = new T.DirectionalLight(0xfff3da, 2.65);
  sun.position.set(-38, 65, 28);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -36,
    right: 36,
    bottom: -36,
    top: 36,
    near: 1,
    far: 150,
  });
  sun.shadow.mapSize.set(512, 512);
  sun.shadow.normalBias = 0.095;
  scene.add(sun, new T.HemisphereLight(0xdceaff, 0x978795, 1.65));
  const floor = new T.Mesh(
    new T.PlaneGeometry(96, 96),
    new T.ShadowMaterial({ opacity: 0.4 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  function group(parent, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  const root = group(scene);
  root.rotation.y = kind === "pump_jack" ? 0.31 : -0.24;
  function shape(parent, geo, c, x, y, z) {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        color: c,
        flatShading: true,
        roughness: 0.67,
      }),
    );
    m.userData.paint = c === teamPaint;
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (p, c, x, y, z, w, h, d) =>
    shape(p, new T.BoxGeometry(w, h, d), c, x, y, z);
  const drum = (p, c, x, y, z, r, h, n = 12, rb = r) =>
    shape(p, new T.CylinderGeometry(r, rb, h, n), c, x, y, z);
  function link(p, c, x, y, X, Y, z, w, d = w) {
    const b = box(
      p,
      c,
      (x + X) / 2,
      (y + Y) / 2,
      z,
      w,
      Math.hypot(X - x, Y - y),
      d,
    );
    b.rotation.z = Math.atan2(x - X, Y - y);
    return b;
  }
  function axle(p, c, x, y, z, r, d) {
    drum(p, c, x, y, z, r, d, 16).rotation.x = Math.PI / 2;
  }
  const tau = Math.PI * 2;
  let seed = 431;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function stone(p, x, y, z, r, h, c) {
    const m = shape(p, new T.DodecahedronGeometry(1), c, x, y, z);
    m.scale.set(r, h, r * 0.83);
    m.rotation.set(0.16 * rnd(), rnd() * 4, rnd() * 0.6 - 0.3);
    return m;
  }
  const oil = kind === "oil" || kind === "pump_jack",
    bare = kind === "oil" || kind === "steel";
  const bed = group(root);
  bed.scale.setScalar(bare ? 1 : 0.91);
  drum(bed, oil ? 0x372c2b : 0x554740, 0, 0.3, 0, 12.8, 0.55, 11, 14);
  for (let i = 0; i < 19; i++) {
    const a = (tau * i) / 19,
      r = 11 + rnd() * 2;
    stone(
      bed,
      r * Math.sin(a),
      0.65,
      r * Math.cos(a),
      1.6 + rnd() * 2,
      1 + rnd() * 1.6,
      [0x685047, 0x95775a, 0x504548, 0x76655b][i % 4],
    );
  }
  const pipe = (p, c, r, ...pts) =>
    shape(
      p,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(pts.map((a) => new T.Vector3(...a))),
        20,
        r,
        8,
        false,
      ),
      c,
      0,
      0,
      0,
    );
  if (kind === "oil") {
    // Broad irregular seep, a jet of glossy crude and falling beads.
    bed.scale.set(0.94, 0.65, 0.94);
    const tar = 0x0b0b16,
      shine = 0xa2b8db;
    for (const [x, z, r] of [
      [0, 0, 12],
      [-8, 4, 7],
      [8, -3, 6],
      [5, 7, 6],
      [-5, -8, 5],
      [-12, -4, 4],
    ]) {
      drum(root, tar, x, 1.54, z, r, 0.55, 24, r + 0.5);
    }
    function sheen(x, z, r, a, b, c, t) {
      const m = shape(root, new T.TorusGeometry(r, t, 5, 30, b), c, x, 1.91, z);
      m.rotation.set(-Math.PI / 2, 0, a);
    }
    sheen(0, 0, 10.6, -1.9, 1.82, 0x565484, 0.61);
    sheen(0, 0, 9.3, -1.7, 1.22, 0x4591a5, 0.38);
    sheen(-6, 4, 6.7, 2.97, 1.58, 0x7887b2, 0.42);
    sheen(0, 0, 6, 3.1, 2.52, 0x696894, 0.56);
    function bead(x, y, z, r, h) {
      shape(root, new T.SphereGeometry(1, 16, 12), tar, x, y, z).scale.set(
        r,
        h,
        r,
      );
      shape(
        root,
        new T.SphereGeometry(1, 12, 8),
        shine,
        x - r * 0.49,
        y + h * 0.57,
        z + r * 0.58,
      ).scale.set(0.26 * r, 0.21 * h, 0.23 * r);
    }
    bead(0, 2, 0, 4, 2.8);
    pipe(
      root,
      tar,
      2.74,
      [0, 2, 0],
      [0, 10, 0],
      [-1, 17, 0],
      [-4, 21, 0],
      [-7, 20, 0],
    );
    pipe(
      root,
      0xc5ddff,
      0.66,
      [-1.2, 6, 2.41],
      [-1.65, 12, 2.39],
      [-2.6, 17, 2.2],
      [-5, 22, 2.14],
      [-7, 21.8, 1.9],
    );
    pipe(root, 0x55618b, 0.48, [2.1, 6, 1.86], [2.2, 11, 1.6], [1, 17, 1.85]);
    bead(-7, 20, 0, 2.76, 2.86);
    bead(-9, 13, 0, 1.58, 2.67);
    bead(-10, 6, 0, 1, 1.35);
    bead(5, 16, -1, 1.85, 2.38);
    bead(7, 9, -1, 1.1, 1.65);
    sheen(0, 0, 7.8, 3.28, 1.66, 0xcadbf7, 0.59);
    sheen(0, 0, 10, 5.5, 0.88, 0x91badc, 0.53);
  } else if (oil) {
    for (const [x, z, r] of [
      [0, 0, 10.8],
      [-7, 4, 5],
      [5, -6, 5],
      [6, 5, 5.7],
    ]) {
      drum(bed, 0x111328, x, 1, z, r, 0.86, 15, r + 0.55);
    }
    function arc(x, z, r, a, b, c, t) {
      const m = shape(bed, new T.TorusGeometry(r, t, 5, 22, b), c, x, 1.57, z);
      m.rotation.set(-Math.PI / 2, 0, a);
    }
    arc(0, 0, 9.3, 0.67, 1.9, 0x646999, 0.52);
    arc(0, 0, 8, -1.93, 1.36, 0x41466d, 0.42);
  } else {
    for (let i = 0; i < 9; i++) {
      const a = (tau * i) / 9;
      stone(
        bed,
        9 * Math.sin(a),
        1,
        9 * Math.cos(a),
        3.8,
        2 + rnd() * 3,
        metal,
      );
    }
    if (bare)
      for (const [x, z, r, h, c] of [
        [-6, 0, 5, 9, 0x83accb],
        [1, -3, 6, 13, 0xaacde3],
        [7, 2, 4, 8, 0x718fae],
        [-1, 5, 5, 6, 0xbadbea],
        [-7, 7, 3, 4, 0x728fa7],
      ]) {
        const shard = group(bed, x, 1, z);
        shard.rotation.z = -x * 0.064;
        shard.rotation.y = rnd() * 0.8;
        drum(shard, c, 0, h * 0.45, 0, r * 0.77, h * 0.9, 5, r);
        drum(shard, 0xe2f3fa, 0, h * 0.96, 0, r * 0.48, h * 0.12, 5, r * 0.77);
        drum(shard, 0x45566e, 0, h * 0.31, 0, r * 0.97, 0.88, 5, r);
      }
  }
  if (!bare && oil) {
    for (const s of [-1, 1]) {
      box(root, graphite, 0, 2, s * 7, 27, 3, 4);
      box(root, metal, 0, 3.7, s * 7, 26, 0.8, 3.6);
      for (const x of [-11, 11]) box(root, brass, x, 4.2, s * 7, 2, 0.45, 3.7);
    }
    const a = (tau * frame) / 72,
      cx = 9 + 3.6 * Math.cos(a),
      cy = 9 + 3.6 * Math.sin(a);
    const L = Math.hypot(cx, cy - 21),
      theta =
        Math.atan2(cy - 21, cx) + Math.acos((L * L + 81 - 144) / (18 * L));
    for (const s of [-1, 1]) {
      for (const x of [-6, 6]) link(root, teamPaint, x, 4, 0, 21, 4 * s, 2.4, 2.7);
      box(root, graphite, 0, 5, 4 * s, 15, 2, 3);
      box(root, ice, 0, 12, 4 * s, 7, 1, 2.4);
    }
    box(root, graphite, 9, 6, 0, 8, 6, 11);
    box(root, teamPaint, 9, 9, 0, 7, 2, 10);
    axle(root, metal, 9, 9, 0, 4.6, 12);
    for (const s of [-1, 1]) {
      link(root, brass, 9, 9, cx, cy, 6 * s, 3, 1.2);
      link(
        root,
        ice,
        cx,
        cy,
        9 * Math.cos(theta),
        21 + 9 * Math.sin(theta),
        7 * s,
        1.45,
      );
      axle(root, graphite, cx, cy, s * 8, 1.1, 0.7);
    }
    const arm = group(root, 0, 21);
    arm.rotation.z = theta;
    box(arm, graphite, -1, 0, 0, 23, 3, 5);
    box(arm, brass, -1, 1.45, 0, 23, 1.2, 5.6);
    axle(arm, metal, 0, 0, 0, 2.3, 11);
    axle(arm, ice, 0, 0, 0, 1.1, 11.6);
    axle(arm, metal, 9, 0, 0, 1.25, 15);
    const profile = new T.Shape();
    profile.moveTo(-10, 3);
    profile.lineTo(-14, 3);
    profile.quadraticCurveTo(-16, -2, -13, -8);
    profile.lineTo(-10, -5);
    profile.closePath();
    shape(
      arm,
      new T.ExtrudeGeometry(profile, { depth: 6, bevelEnabled: false }),
      0xff8024,
      0,
      0,
      -3,
    );
    axle(arm, rust, -12, -1, 0, 1.4, 6.4);
    drum(root, graphite, -13, 4, 0, 3, 7);
    drum(root, brass, -13, 7, 0, 3.4, 1.6);
    const top = 21 - 14 * Math.sin(theta);
    drum(root, ice, -14, (top + 6) / 2, 0, 0.72, top - 6);
  }
  if (kind === "steel_mine") {
    root.rotation.y = 0.47;
    bed.scale.set(0.96, 0.57, 0.92);
    const paint = 0xd6963f,
      dark = 0x323638,
      iron = 0x535352,
      trim = teamPaint,
      steel = 0xb4babe;
    const cycle = frame ?? 0,
      stroke = [0, 1.5, 3.9, 5.6, 5, 3.2][cycle];
    const recoil = stroke * 0.49;
    // Anchored swivel platform and hydraulic power unit
    box(root, dark, 6, 2, 0, 16, 3.5, 20);
    box(root, iron, 6, 4, 0, 17, 1, 20);
    for (const x of [0, 12])
      for (const z of [-8, 8]) drum(root, steel, x, 4.75, z, 0.8, 0.64, 6);
    drum(root, dark, 5, 5, 1, 6.3, 2, 20);
    drum(root, trim, 5, 6.5, 1, 5.8, 1.5, 20);
    box(root, trim, 7, 9, -6, 13, 9, 6);
    box(root, iron, 7, 13.6, -6, 13.6, 0.8, 6.5);
    for (let x = 3; x < 12; x += 1.4)
      box(root, dark, x, 14.08, -6, 0.8, 0.28, 4);
    drum(root, dark, 12, 15, -5, 1, 5);
    drum(root, iron, 12, 17.6, -5, 1.3, 0.6);
    const rig = group(root, 0, 0, 2);
    const joint = (x, y, z, d, r) => {
      axle(rig, dark, x, y, z, r, d);
      axle(rig, steel, x, y, z, r * 0.54, d + 0.53);
    };
    const ram = (x, y, X, Y, z) => {
      link(rig, steel, x, y, X, Y, z, 1.12);
      link(rig, iron, x, y, x + 0.59 * (X - x), y + 0.59 * (Y - y), z, 2.05);
      joint(x, y, z, 2.4, 1.24);
      joint(X, Y, z, 1.6, 1);
    };
    const elbow = 34 + recoil * 0.5,
      head = 25 + recoil;
    for (const k of [-1, 1]) {
      link(rig, iron, 6, 7, 6, 12, k * 2.7, 5, 1.6);
      link(rig, paint, 6, 11, 1, elbow, k * 1.8, 4.4, 1.4);
      link(rig, paint, 1, elbow, -10, head, k * 1.6, 3.65, 1.5);
    }
    ram(10, 8, 3, elbow - 4, 3.45);
    ram(-0.5, elbow - 2, -8, head - 3, 3.1);
    joint(6, 11, 0, 8, 1.85);
    joint(1, elbow, 0, 6, 2.1);
    pipe(
      rig,
      0x171a1d,
      0.55,
      [9, 8, -1],
      [10, 18, -2],
      [4, elbow + 1, -2],
      [0, elbow + 2, -2],
      [-10, head + 4, -2],
      [-12, head - 3, -1],
    );
    pipe(
      rig,
      dark,
      0.39,
      [8, 10, 1],
      [9, 18, 1],
      [4, elbow, 1],
      [0, elbow + 2, 1],
      [-8, head + 4, 1],
      [-10, head, 1],
    );
    const hammer = group(rig, -10, 5 + recoil, 0);
    box(hammer, iron, 0, 18, 0, 4, 6, 4);
    joint(-10, head, 0, 6.3, 1.32);
    drum(hammer, paint, 0, 14, 0, 3, 8, 8, 2.52);
    drum(hammer, dark, 0, 10, 0, 2.65, 2, 10, 2);
    drum(hammer, iron, 0, 9, 0, 1.96, 1.65, 10);
    for (const k of [-1, 1])
      box(hammer, dark, k * 1.85, 14, 1.95, 0.46, 7, 0.54);
    const bit = group(rig, -10, 1.4 + stroke, 0);
    drum(bit, steel, 0, 9.7, 0, 1.48, 8.6, 10);
    drum(bit, 0xf5f7ff, 0, 2.8, 0, 1.48, 5.6, 8, 0.05);
    if (frame !== null)
      for (let i = 0; i < 8; i++) {
        const u = ((frame + (i % 2)) % 6) / 6,
          a = i * 2.4;
        stone(
          rig,
          -10 + Math.cos(a) * (1 + 5 * u),
          1.5 + 11 * u * (1 - u),
          Math.sin(a) * (1 + 6 * u),
          0.76 * (1 - u),
          0.83 * (1 - u),
          i % 2 ? 0xb29978 : 0x797368,
        );
      }
  }

  // Render the lit metal and owner paint separately, preserving occlusion.
  gpu.render(scene, camera);
  copy(0);
  if (!bare) {
    scene.traverse((o) => {
      if (!o.isMesh || o === floor) return;
      if (o.userData.paint) o.material.color.setHex(0xeeeeee);
      else {
        o.material.colorWrite = false;
        o.renderOrder = -1;
      }
    });
    floor.visible = false;
    gpu.render(scene, camera);
    copy(1);
  }
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  sun.shadow.dispose();
}
const sheet = document.createElement("canvas");
const columns = 13, cell = 156;
sheet.width = sheet.height = columns * cell;
const ctx = sheet.getContext("2d");
ctx.imageSmoothingQuality = "high";
let slot = 0;
function copy(layer) {
  const index = slot * 2 + layer;
  ctx.drawImage(
    gpu.domElement,
    (index % columns) * cell,
    Math.floor(index / columns) * cell,
    cell,
    cell,
  );
}
export function bake() {
  for (let i = 0; i < 72; i++, slot++) render("pump_jack", i);
  for (let i = 0; i < 6; i++, slot++) render("steel_mine", i);
  render("steel_mine", null);
  slot++;
  render("steel", 0);
  slot++;
  render("oil", 0);
  gpu.dispose();
  return sheet.toDataURL();
}
