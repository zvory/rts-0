import { combineBuildingParts, rodSides } from "./building_geometry.js";
const graphite = 0x363734,
  metal = 0x737875,
  ice = 0xcecfc4,
  brass = 0xc2a563,
  rust = 0x794d3a,
  teamPaint = 0x373c42;

export const steelMine = (T) => build(T, true);
export const pumpJack = (T) => build(T, false);
function build(T, isMine) {
  // Merged geometry already includes each part's local transform. Its
  // identity mesh can use the pivot's palette entry, even as the pivot moves.
  function combinePivot(pivot) {
    combineBuildingParts(T, pivot);
    for (const part of pivot.children) {
      if (part.isMesh) part.userData.extractorPivot = true;
    }
  }
  const animations = [];
  const canvas = new OffscreenCanvas(128, 128),
    g = canvas.getContext("2d");
  g.fillStyle = "#eeeae4";
  g.fillRect(0, 0, 128, 128);
  let grain = 127;
  const random = () => (grain = (grain * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1900; i++) {
    g.fillStyle = i % 2 ? "#30281a35" : "#ffffff77";
    g.fillRect(random() * 128, random() * 128, random() * 4, random() * 5);
  }
  for (let i = 0; i < 45; i++) {
    g.fillStyle = "#62422c33";
    g.fillRect(random() * 128, random() * 128, random() * 6, random() * 30);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  function group(parent, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  const root = new T.Group();
  root.rotation.y = isMine ? -0.24 : 0.32;
  const painted = new T.MeshStandardMaterial({ color: teamPaint, map, roughness: 0.67 });
  const fixed = new T.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.67 });
  function shape(parent, geo, c, x, y, z) {
    if (c !== teamPaint) {
      const rgb = new T.Color(c);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
      geo.setAttribute("color", new T.BufferAttribute(colors, 3));
    }
    const m = new T.Mesh(geo, c === teamPaint ? painted : fixed);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (p, c, x, y, z, w, h, d) => shape(p, new T.BoxGeometry(w, h, d), c, x, y, z);
  const drum = (p, c, x, y, z, r, h, n = rodSides(r), rb = r) => shape(p, new T.CylinderGeometry(r, rb, h, n), c, x, y, z);
  function link(p, c, x, y, X, Y, z, w, d = w) {
    const b = box(p, c, (x + X) / 2, (y + Y) / 2, z, w, Math.hypot(X - x, Y - y), d);
    b.rotation.z = Math.atan2(x - X, Y - y);
    return b;
  }
  function axle(p, c, x, y, z, r, d) {
    const part = drum(p, c, x, y, z, r, d);
    part.rotation.x = Math.PI / 2;
    return part;
  }
  const tau = Math.PI * 2;
  const pipe = (p, c, r, ...pts) =>
    shape(
      p,
      new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((a) => new T.Vector3(...a))), (pts.length - 1) * 3, r, 6, false),
      c,
      0,
      0,
      0,
    );
  if (isMine) {
    // The resource layer already draws the actual deposit, including depletion.
    const tool = group(root);
    const shell = group(tool);
    const bit = group(tool, 0, 1.5);
    drum(bit, 0xc3cbd0, 0, 7, 0, 1.78, 13, 8);
    drum(bit, 0x8b969e, 0, 0.9, 0, 2.12, 4.8, 6, 0.59);
    drum(bit, 0x484d50, 0, 4.2, 0, 2.08, 1.25, 8);
    drum(shell, graphite, 0, 11, 0, 2.44, 4, 8, 2.08);
    drum(shell, metal, 0, 14, 0, 2.52, 3);
    drum(shell, teamPaint, 0, 20, 0, 3.52, 10, 12, 2.55);
    for (const y of [15, 18, 24, 27]) {
      drum(shell, graphite, 0, y - 0.52, 0, y < 18 ? 3.15 : 3.98, 0.72);
      drum(shell, ice, 0, y, 0, y < 18 ? 3.2 : 4.1, 0.92);
    }
    drum(shell, teamPaint, 0, 25.5, 0, 3.8, 2.1);
    drum(shell, metal, 0, 28, 0, 2.8, 1.3);
    drum(shell, brass, 0, 29, 0, 1.6, 1);
    for (const s of [-1, 1]) {
      drum(shell, metal, s * 3.12, 19, 1, 0.47, 9, 7);
      for (const y of [18.8, 24.9]) drum(shell, brass, s * 3.16, y, 1, 0.78, 1.2, 6);
      pipe(
        shell,
        ice,
        0.88,
        [s * 3, 21, 0],
        [s * 6.9, 23, 0],
        [s * 8.3, 27, 0],
        [s * 7.8, 30, 0],
        [s * 3.3, 30, 0],
        [s * 3, 27, 0],
      );
      box(shell, graphite, s * 6.7, 30.2, 0, 6.7, 2.45, 2.6);
      box(shell, metal, s * 3.66, 30.2, 0, 0.82, 2.7, 2.8);
    }
    // Move the point across the deposit. Each pass visits both outside
    // shards, alternating the higher rear ridge and the low front face.
    const start = new T.Vector3(),
      end = new T.Vector3(),
      tip = new T.Vector3();
    function noise(index, id) {
      let n = Math.imul(index, 1664525) + Math.imul(id, 1013904223);
      n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
      n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
      return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
    }
    function target(hit, id, out) {
      // Vary the turnaround from pass to pass so adjacent tools do not march in sync.
      const cycle = Math.floor(hit / 10),
        n = hit % 10;
      const turn = 5 + Math.round(noise(cycle + 971, id) * 1.45);
      const leg = cycle * 2 + (n >= turn ? 1 : 0);
      const along = n < turn ? n / turn : (10 - n) / (10 - turn);
      const arc = 4 * along * (1 - along);
      const rear = (leg % 2 === 0) === noise(cycle + 133, id) > 0;
      const offset = noise(leg * 11, id);
      const x = (along * 2 - 1) * 7.3 + 0.86 * noise(hit * 7, id);
      const z = 1.1 + along + arc * (rear ? -5.1 : 3.6) + 1.2 * offset + 0.59 * noise(hit * 7 + 1, id);
      const height = 5.1 + arc * (rear ? 4.7 : -0.9) + 0.33 * noise(hit * 7 + 2, id);
      out.set(x, height, z);
    }
    combinePivot(shell);
    combinePivot(bit);
    const flecks = Array.from({ length: 3 }, (_, i) => box(root, i === 0 ? ice : brass, 0, 0, 0, 1, 1, 1));
    return {
      root,
      update(time, color, e) {
        painted.color.setHex(color);
        const beat = e.extractorActive ? time * 6.3 + e.id * 0.37 : 0;
        const stroke = Math.floor(beat),
          u = beat - stroke;
        // Hold the point steady through contact, then travel while airborne.
        const travel = Math.max(0, Math.min(1, (u - 0.16) / 0.67));
        // Traverse each segment in three blows without slowing the piston.
        const step = (stroke + travel * travel * (3 - 2 * travel)) / 3;
        const hit = Math.floor(step) + (e.id % 16);
        target(hit, e.id, start);
        target(hit + 1, e.id, end);
        tip.lerpVectors(start, end, step - Math.floor(step));
        const pitch = 0.041 * Math.sin(step * 0.67 + e.id);
        const lean = 0.067 * Math.sin(step * 0.53 + e.id * 2) + 0.02 * Math.sin(step * 1.15);
        tool.rotation.set(pitch, 0.24, lean);
        const flight = Math.max(0, Math.min(1, (u - 0.115) / 0.77));
        const jump = 4 * flight * (1 - flight);
        // Put the pivot at the chisel's point. Slide the housing along its axis.

        shell.position.y = 4.6 - 6.1 * jump;
        tool.position.copy(tip);
        tool.position.y += jump * (stroke % 3 === 2 ? 14 : 10);
        for (const [i, f] of flecks.entries()) {
          f.visible = e.extractorActive && u < 0.44;
          if (!f.visible) continue;
          const t = u / 0.44,
            angle = (i * tau) / 3 + stroke;
          f.position.copy(tip);
          f.position.x += Math.cos(angle) * (1 + 4 * t);
          f.position.z += Math.sin(angle) * (1 + 4 * t);
          f.position.y += 10 * t * (1 - t);
          f.scale.setScalar(1.45 * (1 - t));
        }
      },
    };
  }
  // Paired skids and a braced, open Samson post.

  for (const s of [-1, 1]) {
    box(root, graphite, -1, 1.2, s * 4.6, 33, 1.8, 1.75);
    box(root, metal, -1, 2.2, s * 4.6, 33, 0.38, 2.2);
    box(root, metal, 12, 1.8, s * 2.3, 6, 1.6, 4.8);
    for (const x of [-6.8, 6.8]) {
      link(root, teamPaint, x, 2.2, 0, 25, s * 3.6, 1.52, 1.5);
      box(root, metal, x, 2.7, s * 3.6, 3, 1.2, 2.6);
    }
    box(root, teamPaint, 0, 11, s * 3.6, 9.2, 1, 1.25);
    link(root, metal, -5.6, 4, 4.2, 11, s * 3.6, 0.68);
    link(root, metal, 4, 11, -1.8, 18, s * 3.6, 0.65);
    box(root, teamPaint, 0, 24.5, s * 3.6, 4.3, 1.2, 2.75);
  }
  for (const x of [-15, -7, 6, 14]) box(root, graphite, x, 1.85, 0, 1.75, 1.3, 10);
  // Wellhead and delivery line.
  drum(root, graphite, -16, 3, 0, 1.65, 5);
  for (const y of [2.4, 5.2]) drum(root, brass, -16, y, 0, 2.18, 0.75);
  pipe(root, rust, 0.68, [-16, 4, 0], [-16, 4, 5], [-12, 3, 7], [-7, 2, 7], [-6, 0, 7]);
  // The piston, cables and pitman rods move independently of the fixed base.
  axle(root, teamPaint, 11, 7.4, 0, 4.32, 7);
  axle(root, metal, 11, 10, 0, 1.75, 11.3);
  combinePivot(root);
  const carrier = group(root, -16, 16, 0);
  axle(carrier, metal, 0, 0, 0, 0.75, 3.9);
  const piston = drum(root, ice, -16, 10, 0, 0.66, 1);
  const cables = [];
  // Walking beam with a thin web and continuous flanges.
  const arm = group(root, 0, 25);
  box(arm, graphite, -1, 0, 0, 25, 2.16, 0.93);
  for (const s of [-1, 1]) {
    box(arm, brass, -1, s * 1.16, 0, 25, 0.54, 2.76);
    cables.push(drum(root, graphite, -16, 20, 1.33 * s, 0.39, 1));
  }
  axle(arm, metal, 0, 0, 0, 1.56, 9.7);
  axle(arm, ice, 0, 0, 0, 0.73, 10.35);
  axle(arm, metal, 11, 0, 0, 1.07, 13.5);
  // Circular horsehead keeps the bridle tangent to a fixed vertical line.
  const head = new T.Shape();
  head.moveTo(-11.7, 1.5);
  for (let i = 0; i <= 18; i++) {
    const t = 0.47 - i * 0.057;
    head.lineTo(-16 * Math.cos(t), 16 * Math.sin(t));
  }
  head.lineTo(-11.7, -2);
  head.closePath();
  for (const s of [-1, 1]) {
    shape(arm, new T.ExtrudeGeometry(head, { depth: 0.66, bevelEnabled: false }), 0xbd6937, 0, 0, s * 1.44 - 0.33);
  }
  axle(arm, metal, -13, 0, 0, 1.15, 4.2);
  combinePivot(arm);
  // Crank throws, eccentric counterweights and pitman rods.
  for (const s of [-1, 1]) {
    const crank = group(root, 11, 10, 4.8 * s);
    box(crank, graphite, -0.28, 0, 0, 10.6, 1.73, 1.28);
    axle(crank, rust, -3.6, 0, 0, 2.78, 1.78);
    axle(crank, brass, 4.2, 0, s, 1.04, 2.6);
    axle(crank, ice, 0, 0, s * 0.88, 0.86, 0.57);
    combinePivot(crank);
    const pitman = box(root, ice, 0, 0, 6.1 * s, 1.02, 15, 1.02);
    animations.push((phase, angle, x, y) => {
      crank.rotation.z = phase;
      const X = 11 * Math.cos(angle),
        Y = 25 + 11 * Math.sin(angle);
      pitman.position.set((x + X) / 2, (y + Y) / 2, 6.1 * s);
      pitman.rotation.z = Math.atan2(x - X, Y - y);
    });
  }
  return {
    root,
    update(time, color, e) {
      painted.color.setHex(color);
      const phase = e.extractorActive ? tau * (time / 2.4 + e.id * 0.17) : 0;
      const x = 11 + 4.2 * Math.cos(phase),
        y = 10 + 4.2 * Math.sin(phase);
      const distance = Math.hypot(x, y - 25);
      const angle = Math.atan2(y - 25, x) + Math.acos((distance * distance + 121 - 225) / (22 * distance));
      arm.rotation.z = angle;
      const height = 16 - 16 * angle;
      carrier.position.y = height;
      piston.position.y = (height + 5) / 2;
      piston.scale.y = height - 5;
      for (const cable of cables) {
        cable.position.y = (25 + height) / 2;
        cable.scale.y = 25 - height;
      }
      for (const animate of animations) animate(phase, angle, x, y);
    },
  };
}
