import { equipGunner, makeMount, bentElbow, barrelOffset } from "./gunner.mjs";
const mg = process.argv.includes("--gunner");
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { load } from "./bones.mjs";
import fs from "node:fs";
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const V = (...a) => new T.Vector3(...a),
  Y = V(0, 1, 0),
  model = new T.Group(),
  parts = {},
  mats = {};
const wool = 0xc91a79,
  hem = 0x86144e,
  trim = 0xfa459e,
  steel = 0x34323c,
  black = 0x241b27,
  leather = 0x58302a,
  light = 0x935034,
  skin = 0xffba86,
  wood = 0xa4592e,
  brass = 0xeab663;
function part(name) {
  let g = new T.Group();
  g.name = name;
  model.add(g);
  parts[name] = g;
  return g;
}
function mesh(g, geo, color, x, y, z) {
  const mat = (mats[color] ??= new T.MeshStandardMaterial({
    color,
    roughness: color === steel ? 0.44 : 0.77,
    metalness: color === steel ? 0.4 : 0.02,
  }));
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}
function box(g, c, x, y, z, w, h, d, r = 0.009) {
  return mesh(g, new RoundedBoxGeometry(w, h, d, 1, r), c, x, y, z);
}
function orb(g, c, x, y, z, w, h, d) {
  const m = mesh(g, new T.SphereGeometry(1, 16, 10), c, x, y, z);
  m.scale.set(w, h, d);
  return m;
}
function rings(g, c, profile, ratio = 1) {
  let m = mesh(
    g,
    new T.LatheGeometry(
      profile.map(([y, x]) => new T.Vector2(x, y)),
      24,
    ),
    c,
    0,
    0,
    0,
  );
  m.scale.z = ratio;
  return m;
}
const trunk = part("Coat"),
  head = part("Helmet"),
  skirt = part("Skirt"),
  gun = part(mg ? "MG42" : "Rifle");
rings(
  trunk,
  wool,
  [
    [-0.09, 0],
    [-0.09, 0.191],
    [0.07, 0.18],
    [0.31, 0.242],
    [mg ? 0.41 : 0.365, 0.24],
    [0.47, 0.17],
    [0.47, 0],
  ],
  0.755,
);
rings(
  trunk,
  leather,
  [
    [-0.045, 0],
    [-0.045, 0.204],
    [0.036, 0.201],
    [0.036, 0],
  ],
  0.79,
);
box(trunk, brass, 0, 0, 0.164, 0.107, 0.066, 0.02);
box(trunk, leather, 0, 0, 0.177, 0.072, 0.04, 0.01);
box(trunk, hem, 0, 0.219, 0.173, 0.013, 0.35, 0.019);
for (let y of [0.115, 0.195, 0.276, 0.357]) orb(trunk, brass, 0.015, y, 0.185, 0.013, 0.013, 0.009);
rings(
  trunk,
  hem,
  [
    [0.39, 0],
    [0.39, 0.153],
    [0.48, 0.165],
    [0.48, 0],
  ],
  0.92,
);
rings(
  skirt,
  hem,
  [
    [-0.47, 0],
    [-0.47, 0.302],
    [-0.44, 0.304],
    [-0.44, 0],
  ],
  0.82,
);
rings(
  skirt,
  wool,
  [
    [-0.452, 0],
    [-0.452, 0.31],
    [-0.39, 0.299],
    [-0.04, 0.196],
    [0.015, 0.18],
    [0.015, 0],
  ],
  0.82,
);
for (let s of [-1, 1]) {
  box(skirt, hem, 0, -0.24, 0.208 * s, 0.016, 0.422, 0.014).rotation.x = -s * 0.23;
  box(trunk, trim, 0.111 * s, 0.407, 0.15, 0.15, 0.115, 0.044).rotation.z = 0.48 * s;
  box(trunk, hem, 0.212 * s, mg ? 0.431 : 0.413, 0, 0.155, 0.032, 0.115, 0.012).rotation.z = -s * (mg ? 0.22 : 0.39);
  orb(trunk, brass, 0.163 * s, mg ? 0.459 : 0.448, 0, 0.019, 0.009, 0.019);
  let pouch = box(trunk, leather, s * 0.167, -0.016, -0.112, 0.103, 0.12, 0.069);
  pouch.rotation.y = -s * 0.57;
  box(trunk, light, s * 0.169, 0.014, -0.123, 0.112, 0.052, 0.075).rotation.y = -s * 0.57;
}
orb(head, skin, 0, -0.052, -0.023, 0.097, 0.12, 0.095);
box(head, skin, 0, 0.066, 0.023, 0.239, 0.271, 0.227, 0.084);
box(head, 0x612f29, 0, 0.089, -0.054, 0.259, 0.224, 0.171, 0.06);
box(head, skin, 0, 0.047, 0.145, 0.042, 0.062, 0.048, 0.016);
for (let s of [-1, 1]) {
  orb(head, skin, 0.126 * s, 0.058, 0.011, 0.03, 0.051, 0.031);
  box(head, black, 0.053 * s, 0.082, 0.137, 0.023, 0.028, 0.012);
  box(head, leather, 0.053 * s, 0.103, 0.139, 0.067, 0.013, 0.012).rotation.z = s * 0.14;
  box(head, leather, 0.112 * s, 0.027, 0.074, 0.016, 0.151, 0.026).rotation.x = 0.23;
}
box(head, 0x9a4e41, 0, 0.001, 0.134, 0.059, 0.009, 0.009);
rings(
  head,
  0x64103e,
  [
    [0.087, 0],
    [0.087, 0.182],
    [0.109, 0.195],
    [0.135, 0],
  ],
  1.09,
);
rings(
  head,
  0xb71b6c,
  [
    [0.095, 0],
    [0.095, 0.19],
    [0.114, 0.197],
    [0.144, 0.177],
    [0.21, 0.167],
    [0.266, 0.137],
    [0.307, 0.076],
    [0.315, 0],
  ],
  1.085,
);
rings(
  head,
  0x99145b,
  [
    [0.137, 0.176],
    [0.164, 0.176],
    [0.165, 0.168],
  ],
  1.09,
);
for (let s of [-1, 1]) orb(head, trim, 0.175 * s, 0.177, 0.019, 0.012, 0.014, 0.014);
if (!mg) head.scale.set(0.79, 0.708, 0.806);
const barrel = mg ? part("Barrel") : gun;
if (mg) {
  gun.add(barrel);
  equipGunner({ T, trunk, head, gun, barrel, box, orb, mesh, leather, brass, steel, black, wood });
} else {
  // Rifle local X runs from butt through the trigger hand to the muzzle.
  box(gun, wood, -0.198, -0.025, 0, 0.391, 0.103, 0.069, 0.024).rotation.z = 0.112;
  box(gun, steel, -0.394, -0.046, 0, 0.035, 0.118, 0.074);
  box(gun, wood, 0.272, 0.003, 0, 0.662, 0.072, 0.074, 0.018);
  box(gun, steel, 0.078, 0.047, 0, 0.213, 0.052, 0.073);
  box(gun, steel, 0.49, 0.051, 0, 0.697, 0.038, 0.041, 0.015);
  for (let x of [0.208, 0.435, 0.582]) box(gun, steel, x, 0.016, 0, 0.027, 0.099, 0.08);
  box(gun, black, 0.77, 0.078, 0, 0.025, 0.047, 0.021);
  box(gun, steel, 0.829, 0.051, 0, 0.049, 0.05, 0.05);
  orb(gun, black, 0.854, 0.051, 0, 0.003, 0.016, 0.016);
  orb(gun, steel, 0.032, 0.042, 0.068, 0.024, 0.023, 0.024);
}
// Stack elliptical cross sections from the welt up to the ankle.
function walkingBoot(shoe) {
  function shell(color, sections) {
    const geo = new T.LatheGeometry(sections.map(([y, radius]) => new T.Vector2(radius, y)), 20);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const [, radius, depth, center] = sections[i % sections.length];
      const z = radius ? pos.getZ(i) / radius : 0;
      pos.setXYZ(i, pos.getX(i) * (1 + 0.12 * z), pos.getY(i), center + depth * z);
    }
    geo.computeVertexNormals();
    mesh(shoe, geo, color, 0, 0, 0);
  }
  shell(black, [
    [-0.082, 0, 0, 0.057],
    [-0.082, 0.064, 0.149, 0.057],
    [-0.063, 0.068, 0.154, 0.057],
    [-0.06, 0, 0, 0.057],
  ]);
  shell(leather, [
    [-0.064, 0.065, 0.15, 0.057],
    [-0.039, 0.064, 0.15, 0.057],
    [-0.019, 0.061, 0.14, 0.05],
    [-0.01, 0.058, 0.112, 0.025],
    [0.019, 0.057, 0.088, 0.006],
    [0.054, 0.056, 0.064, 0],
    [0.056, 0, 0, 0],
  ]);
}
for (let side of ["l", "r"]) {
  let leg = part("leg_" + side),
    boot = part("boot_" + side),
    shoe = part("shoe_" + side),
    arm = part("arm_" + side),
    sleeve = part("sleeve_" + side),
    hand = part("hand_" + side);
  if (mg) {
    for (const limb of [arm, sleeve, boot]) limb.scale.set(1.24, 1, 1.24);
    hand.scale.setScalar(1.17);
    shoe.scale.x = 1.14;
  }
  if (!mg) {
    arm.scale.set(0.82, 1, 0.82);
    sleeve.scale.set(0.82, 1, 0.82);
    boot.scale.set(0.88, 1, 0.88);
  }
  rings(
    leg,
    wool,
    [
      [-0.11, 0],
      [0.015, 0.098],
      [0.62, 0.118],
      [0.81, 0.125],
      [0.82, 0],
    ],
    1.08,
  );
  rings(
    leg,
    hem,
    [
      [0.8, 0.126],
      [0.86, 0.119],
      [0.86, 0],
    ],
    1.08,
  );
  for (let [g, c, a, b] of [
    [leg, hem, 0.114, 0.093],
    [boot, leather, 0.098, mg ? 0.076 : 0.063],
    [arm, wool, 0.112, 0.092],
    [sleeve, wool, 0.098, 0.078],
  ]) {
    rings(g, c, [
      [-0.08, 0],
      [-0.03, a * 0.92],
      [0.11, a],
      [0.82, b],
      [1, b * 0.96],
      [1.07, 0],
    ]);
  }
  orb(arm, wool, 0, 0.045, 0, 0.112, 0.31, 0.112);
  rings(sleeve, hem, [
    [0.806, 0.083],
    [0.948, 0.086],
    [0.969, 0.075],
  ]);
  rings(boot, light, [
    [0.12, 0.102],
    [0.22, 0.101],
  ]);
  if (mg) {
    box(shoe, leather, 0, 0.012, 0.053, 0.167, 0.157, 0.325, 0.057);
    box(shoe, black, 0, -0.056, 0.054, 0.171, 0.052, 0.339, 0.022);
    orb(shoe, 0x733d2b, 0, 0.008, 0.153, 0.084, 0.066, 0.096);
  } else walkingBoot(shoe);
  box(hand, skin, 0, -0.015, 0.001, 0.109, 0.117, 0.112, 0.04);
  orb(hand, skin, 0.009, 0.028, -0.043, 0.055, 0.032, 0.033);
}
const add = (a, ...b) => a.clone().add(V(...b));
function link(o, a, b) {
  o.position.copy(a);
  const d = b.clone().sub(a);
  o.scale.y = d.length();
  o.quaternion.setFromUnitVectors(Y, d.normalize());
}
// Mesh child of the barrel. The animation controls its geometry in model space.
const flash = new T.Group();
flash.name = "MuzzleFire";
barrel.add(flash);
parts.MuzzleFire = flash;
flash.position.set(mg ? 1.1 : 0.854, mg ? 0.078 : 0.051, 0);
function flame(color, length, radius, angle, roll, offset = 0) {
  const geo = new T.ConeGeometry(radius, length, 7);
  geo.translate(0, length / 2, 0);
  geo.rotateZ(-Math.PI / 2 + angle);
  geo.rotateX(roll);
  const mat = new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.1, roughness: 1 });
  const spike = new T.Mesh(geo, mat);
  spike.position.x = offset;
  flash.add(spike);
}
flame(0xff9415, 0.43, 0.087, 0, 0);
for (let i = 0; i < 7; i++) flame(0xff6207, i % 2 ? 0.224 : 0.15, 0.045, 0.82, (i * 2 * Math.PI) / 7, 0.043);
flame(0xfff597, 0.31, 0.071, 0, 0, 0.048);
for (let i = 0; i < 5; i++) flame(0xffec79, 0.16, 0.05, 0.48, (i * 2 * Math.PI) / 5, 0.048);
for (const [color, factor] of [
  [wool, 1],
  [hem, 0.43],
  [trim, 1.53],
  [0x64103e, 0.28],
  [0xb71b6c, 0.86],
  [0x99145b, 0.58],
]) {
  mats[color].userData.teamPaint = factor;
  mats[color].name = "Team_" + color.toString(16);
}
const mount = mg && makeMount({ T, V, part, box, orb, gun, link, steel, black, brass });
function pose(p, run, t = -1, setup = 0, phase = 0, trench = false) {
  const shot = t - 0.35;
  const raise = t < 0 ? 0 : T.MathUtils.smoothstep(t, 0.015, 0.3);
  // A sharp stock impulse travels down through the stance. The knees
  // absorb it a few frames later, then the shooter leans back onto the sights.
  const pulse = (start, peak, end) =>
    T.MathUtils.smoothstep(shot, start, peak) * (1 - T.MathUtils.smoothstep(shot, peak, end));
  const kick = pulse(0, 0.083, 0.355) - 0.105 * pulse(0.32, 0.412, 0.55);
  const brace = pulse(0.024, 0.137, 0.438) - 0.05 * pulse(0.405, 0.49, 0.58);
  const settle = V(0.023 * brace, -0.067 * brace, -0.11 * brace);
  const shoulderShift = settle.clone().add(V(0.024 * kick, 0.015 * kick, -0.129 * kick));
  const burst = shot < -0.0001 || shot > 0.136 ? 0 : Math.max(0, 1 - shot / 0.136);
  flash.scale.set(burst * (1 + 0.22 * Math.sin(shot * 80)), Math.sqrt(burst), Math.sqrt(burst));
  if (run) {
    const travel = p.pelvis.z;
    for (const v of Object.values(p)) v.z -= travel;
  }
  let hip = p.pelvis,
    neck = p.neck_01,
    twist = Math.atan2(p.upperarm_r.z - p.upperarm_l.z, p.upperarm_l.x - p.upperarm_r.x) * 0.32;
  trunk.position.copy(hip).lerp(neck, 0.145);
  trunk.rotation.set(run ? 0.34 : 0.065, twist, -(neck.x - hip.x) * 1.45, "YXZ");
  const standing = !mg && !run;
  const rest = standing ? 1 - raise : 0;
  if (standing) {
    trunk.position.x -= 0.057 * rest;
    trunk.rotation.z -= 0.056 * rest;
    trunk.rotation.x += 0.045 * rest;
    // Turn the right shoulder forward with the stock, leaving the hips planted.
    trunk.rotation.y += 0.085 * rest;
  }
  skirt.position.copy(trunk.position);
  skirt.rotation.set(run ? 0.34 : 0, twist * 0.6, 0);
  skirt.scale.set(run ? 0.88 : 1, run ? 0.72 : 1, run ? 0.96 : 1);
  if (standing) {
    skirt.scale.set(0.85, 1, 0.8);
    skirt.rotation.z = 0.065 * rest;
  }
  if (mg) skirt.scale.set(1.04, 0.44, 1);
  head.position.copy(p.Head);
  if (!run) head.position.z -= 0.09 * (1 - raise);
  head.rotation.set(run ? -0.09 : -0.15, twist * 0.46, 0);
  trunk.rotation.y -= 0.48 * raise;
  trunk.position.add(settle);
  skirt.position.add(settle);
  skirt.rotation.x -= 0.12 * brace;
  trunk.rotation.x += 0.09 * raise - 0.312 * kick;
  trunk.rotation.y -= 0.08 * kick;
  trunk.rotation.z += 0.065 * kick;
  head.position.add(V(-0.068 * raise, -0.06 * raise, 0.084 * raise - 0.047 * kick)).add(shoulderShift);
  head.rotation.set(head.rotation.x + 0.18 * raise - 0.216 * kick, head.rotation.y, -0.19 * raise);
  if (standing) {
    head.position.add(V(-0.026, -0.012, 0.046).multiplyScalar(rest));
    head.rotation.x += 0.24 * rest;
    head.rotation.y -= 0.21 * rest;
    head.rotation.z += 0.065 * rest;
  }
  const local = (x, y, z) => V(x, y, z).applyQuaternion(trunk.quaternion).add(trunk.position);
  let gripMount;
  if (mg) {
    gun.position.copy(local(-0.204, 0.166, 0.47));
    gun.rotation.set(-0.05, twist - 0.35, run ? 0.18 : 0.12, "YXZ");
    gripMount = mount(setup, phase, trunk, head, trench);
    barrel.position.x = barrelOffset(T, phase);
    flash.scale.setScalar(phase > 0 ? Math.max(0, 2.08 - 4.6 * phase) : 0);
  } else if (run) {
    gun.position.copy(local(-0.173, 0.126, 0.295));
    gun.rotation.set(-0.055, twist - 0.48, 0.32, "YXZ");
  } else {
    // Carry the butt between the right sleeve and ribs, below the shoulder.
    // Seat the receiver against the coat and run the stock behind the sleeve.
    gun.position.copy(local(-0.098, 0.253, 0.194));
    gun.quaternion.copy(trunk.quaternion).multiply(
      new T.Quaternion().setFromEuler(new T.Euler(-0.04, -0.30, 0.49, "YXZ")),
    );
  }
  const rise = 0.245 * kick;
  gun.position.lerp(
    V(-0.133, 1.407 + 0.35 * Math.sin(rise), 0.405 + 0.35 * (Math.cos(rise) - 1)).add(shoulderShift),
    raise,
  );
  gun.quaternion.slerp(new T.Quaternion().setFromEuler(new T.Euler(0, -Math.PI / 2, rise, "YXZ")), raise);
  for (let side of ["l", "r"]) {
    const s = side === "l" ? 1 : -1,
      knee = p["calf_" + side],
      ankle = p["foot_" + side],
      toe = p["ball_" + side];
    if (standing) {
      // Right leg carries the hip, left knee eases forward. Both feet stay put through recoil.
      ankle.set(0.15 * s, 0.082, 0.046 * s);
      toe.copy(ankle).add(V(s > 0 ? 0.21 : -0.13, 0, 1));
      p["thigh_" + side].x -= 0.057 * rest;
      knee.set(0.143 * s - 0.015 * rest, 0.529, s > 0 ? 0.102 : -0.008);
    }
    p["thigh_" + side].add(settle);
    knee.add(V(0.028 * s * brace, -0.016 * brace, 0.043 * brace));
    link(parts["leg_" + side], p["thigh_" + side], knee);
    link(parts["boot_" + side], knee, ankle);
    parts["leg_" + side].scale.x = run ? 1.2 : 0.84;
    parts["leg_" + side].scale.z = run ? 1.26 : 0.85;
    const shoe = parts["shoe_" + side],
      d = toe.clone().sub(ankle);
    shoe.position.copy(ankle);
    shoe.rotation.set(standing ? 0 : -Math.atan2(d.y, Math.hypot(d.x, d.z)) - 0.54, Math.atan2(d.x, d.z), 0, "YXZ");
    const h = parts["hand_" + side];
    h.position.copy(
      V(s > 0 ? 0.378 : 0, -0.02, 0)
        .multiply(gun.scale)
        .applyQuaternion(gun.quaternion)
        .add(gun.position),
    );
    h.quaternion.copy(gun.quaternion);
    gripMount?.(h, s);
    const shoulder = local((mg ? 0.27 : 0.221) * s, 0.37 - 0.028 * rest, 0.022 * rest),
      elbow = mg
        ? bentElbow(shoulder, h.position, s)
        : run
          ? local(s * 0.324, s > 0 ? 0.141 : 0.091, s > 0 ? 0.207 : 0.005)
          : s > 0 ? local(0.237, 0.133, 0.137) : local(-0.351, 0.064, 0.251);
    if (standing) {
      // Keep the upper sleeve seated beneath the epaulette as the elbow folds forward.
      shoulder.lerp(local(0.214 * s, 0.343, 0.03), rest);
    }
    elbow.lerp(s > 0 ? V(0.097, 1.167, 0.472) : V(-0.456, 1.255, 0.034), raise);
    elbow.add(shoulderShift).add(V(s * 0.04 * kick, (s > 0 ? 0.139 : 0.088) * kick, -0.02 * kick));
    link(parts["arm_" + side], shoulder, elbow);
    link(parts["sleeve_" + side], elbow, h.position);
  }
}
const animations = [];
for (const [name, src] of [
  ["idle", "KinemIQ_Mannequin"],
  ["run", "Run_jog_forwards"],
  ...(mg ? [["setup", "KinemIQ_Mannequin"], ["trench", "KinemIQ_Mannequin"]] : []),
  ["shoot", "KinemIQ_Mannequin"],
]) {
  const burst = mg && (name === "shoot" || name === "trench");
  const staged = burst || name === "setup";
  let clip = await load(src),
    duration = staged ? 1 : name === "shoot" ? 0.95 : clip.duration,
    count = Math.round(duration * (burst || name === "shoot" ? 60 : 30)),
    times = [],
    values = {};
  for (let i = 0; i <= count; i++) {
    let t = (i * duration) / count;
    times.push(t);
    if (staged) pose(clip.pose(0), false, -1, name === "setup" ? t : 1, burst ? t : 0, name === "trench");
    else
      pose(clip.pose(name === "shoot" ? 0 : i === count ? 0 : t), name === "run", name === "shoot" ? t : -1);
    for (let [key, g] of Object.entries(parts))
      for (let f of ["position", "quaternion", "scale"])
        (values[key + "." + f] ??= []).push(...g[f].toArray());
  }
  animations.push(
    new T.AnimationClip(
      name,
      duration,
      Object.entries(values).map(
        ([key, v]) =>
          new (key.endsWith("quaternion") ? T.QuaternionKeyframeTrack : T.VectorKeyframeTrack)(key, times, v),
      ),
    ),
  );
}
model.scale.set(0.96, 1.22, 0.96);
if (mg) model.scale.multiplyScalar(1.06);
flash.scale.setScalar(0);
const buffer = await new GLTFExporter().parseAsync(model, { binary: true, animations, onlyVisible: false });
fs.writeFileSync(
  `../../client/assets/experiments/rifleman-live-3d/${mg ? "machine-gunner" : "rifleman"}-animated.glb`,
  Buffer.from(buffer),
);
