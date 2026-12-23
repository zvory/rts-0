import { KIND } from "../protocol.js";

// Classify intact parts once in the authored, unscaled coordinate system.
// Bounds refer to each model's local axes. The horizontal delay staggers adjacent bays.
// Return the start fraction, duration and height that stays fixed during the rise.
function schedule(T, part, kind) {
  const b = new T.Box3().setFromObject(part, true);
  if (b.isEmpty()) return null;
  const { x, y, z } = b.getCenter(new T.Vector3()),
    { x: w, y: h, z: d } = b.getSize(new T.Vector3());
  const top = b.max.y,
    bottom = b.min.y;
  const delay = Math.max(0, Math.min(1, 0.5 + x / 15)) * 0.085;

  if (
    top < 0.34 &&
    bottom < 0.32 &&
    (w > 2 || d > 2 || kind === KIND.TRAINING_CENTRE || kind === KIND.BARRACKS)
  )
    return [0, 0.14, 0];
  if (kind === KIND.BARRACKS) {
    if (part.geometry?.type === "ExtrudeGeometry" && d < 0.2) return [0.13 + (z + 4) * 0.017, 0.14, 0.28];
    if (d > 7) return [0.49 + Math.round(x / 3.4) * 0.085, 0.17, 0.28];
    if (d > 0.5 && h > 1.7) return [0.72 + delay, 0.1, 0.28];
    return [0.8 + delay, 0.09, Math.max(0.18, bottom - 0.22)];
  }
  if (kind === KIND.RESOURCE_DEPOT) {
    if (x < 0 && z > 1.6 && y < 1.5 && w < 1.5) return [0.83, 0.14, 0];
    if (w > 4 && h > 2) return [0.39, 0.17, 0];
    if (x < -1 && z < 1) return [0.48 + (z > -1.5 ? 0.09 : 0), 0.17, 0];
    if (y > 2.8 && z < 1) return [w > 4 && d > 4 ? 0.66 : 0.79, 0.12, 2.86];
    if (z > 1.6 && x < 0) return [0.68, 0.16, 0];
    if (z < 1.6) return [0.58, 0.11, 0];
  }
  if (kind === KIND.TRAINING_CENTRE) {
    if (h > 1.8 && w < 0.25 && d < 0.25) return [0.15 + delay, 0.13, 0];
    if ((d > 8 || w > 4) && h > 0.3) return [0.41 + delay, 0.14, 0];
    if (y > 2.2 && z > 2) return [0.68, 0.12, 2.25];
    return [0.57 + delay + (part.isGroup ? 0.18 : 0), 0.13, Math.max(0, bottom - 0.25)];
  }
  if (kind === KIND.FACTORY) {
    if (Math.abs(x) > 5.8 && z < -3 && w < 2 && y > 5.8) return [0.82, 0.16, 5.75];
    if (y > 5.1 && Math.abs(x) < 7.45) return [0.68 + 0.07 * Math.round(x / 4.8), 0.13, 5.35];
    if (h > 4 && w < 0.4 && d < 0.5) return [0.15 + delay, 0.14, 0];
    if (part.isGroup) return [0.78 + delay, 0.13, 0];
    if (Math.abs(x) > 5.8 && z < -3 && w < 2) return [0.82, 0.16, 0];
    return [0.38 + delay, 0.14, 0];
  }
  if (kind === KIND.STEELWORKS) {
    if (z > 4 && y > 4 && w > 5) return [0.29, 0.09, 0];
    if (y > 4.6 && x < -3 && z > -0.35 && z < 2 && d < 3) return [0.81, 0.16, 4.65];
    if (y > 4.5) return [x < -2.5 ? 0.61 : 0.69, 0.13, 4.6];
    if (h > 4 && d < 0.5 && w < 0.5) return [0.2, 0.15, 0];
    if (z < -1.3 || x < -2.5) return [0.39 + delay, 0.14, 0];
    return [0.72, 0.17, 0];
  }
  if (kind === KIND.ENGINEERING_COMPLEX) {
    if (bottom >= 5.05 && y > 6.3 && Math.abs(x) > 4.7) return [0.88, 0.11, 5.35];
    if (bottom >= 5.05) return [y > 5.7 ? 0.79 : 0.64, 0.16, 5.1];
    if (h > 4 && w < 0.3 && d < 0.3) return [0.15 + delay, 0.14, 0];
    if (h > 4 || d > 9 || w > 10) return [0.38 + delay, 0.14, 0];
    return [0.51 + delay, 0.11, 0];
  }
  return [0.82 + delay, 0.09, Math.max(0, bottom - 0.1)];
}

// Construction and finished rigs have separate batch keys. Parts with the same
// motion still share material batches, including the temporary support frames.
export function stageBuilding(T, root, kind, combine) {
  const groups = new Map();
  const tracks = [];
  function track(o, start, len, anchor = 0, wide = start === 0, temporary = false) {
    const key = [start, len, anchor, wide, temporary].join(":");
    const existing = groups.get(key);
    if (existing) {
      existing.add(o);
      return;
    }
    const group = new T.Group();
    groups.set(key, group);
    root.add(group);
    group.add(o);
    tracks.push((p) => {
      const t = Math.max(0, Math.min(1, (p - start) / len));
      group.visible = t > 0 && (!temporary || p < 0.63);
      if (!group.visible) return;
      const a = t * t * (3 - 2 * t),
        s = a - 0.065 * Math.sin(a * Math.PI * 2);
      group.scale.y = s;
      group.position.y = anchor * (1 - s);
      if (wide) group.scale.x = group.scale.z = 0.84 + 0.16 * s;
      if (temporary && p > 0.54) group.scale.y *= 1 - (p - 0.54) / 0.09;
    });
  }

  for (const o of [...root.children]) {
    const timing = schedule(T, o, kind);
    if (timing) track(o, ...timing);
  }
  // The Barracks already has its own curved metal ribs.
  const metal = new T.MeshStandardMaterial({ color: 0x665e50 }),
    edge = new T.MeshStandardMaterial({ color: 0xb8aca0 });
  function bay(x, z, w, d, h, n) {
    for (let j = 0; j <= n; j++) {
      const g = new T.Group(),
        v = z - d / 2 + (d * j) / n;
      function beam(a, b, c, l, m, r, mat = metal) {
        const o = new T.Mesh(new T.BoxGeometry(l, m, r), mat);
        o.position.set(a, b, c);
        g.add(o);
      }
      for (const s of [-1, 1]) {
        beam(x + s * (w / 2 - 0.1), h / 2, v, 0.17, h, 0.18);
        beam(x + s * (w / 2 - 0.1), 0.14, v, 0.35, 0.28, 0.36, edge);
        if (j < n) beam(x + s * (w / 2 - 0.1), h, v + d / n / 2, 0.15, 0.16, d / n, edge);
      }
      beam(x, h, v, w, 0.18, 0.18, edge);
      combine(g);
      track(g, 0.14 + (0.115 * j) / n, 0.125, 0, false, true);
    }
  }
  if (kind === KIND.RESOURCE_DEPOT) {
    const slab = new T.Mesh(new T.BoxGeometry(4.56, 0.16, 4.56), edge);
    slab.position.set(1.6, 0.08, -1.6);
    track(slab, 0, 0.13, 0, true);
    bay(1.6, -1.6, 4.46, 4.35, 2.78, 3);
  }
  if (kind === KIND.TRAINING_CENTRE) bay(3.12, 0, 4.4, 9.15, 2, 4);
  if (kind === KIND.FACTORY) for (const x of [-4.8, 0, 4.8]) bay(x, -0.63, 4.77, 9.8, 5.35, 3);
  if (kind === KIND.STEELWORKS) {
    bay(-4.17, -0.65, 3.36, 8.2, 4.6, 3);
    bay(1.7, -3.2, 8.1, 3.1, 4.5, 1);
  }
  if (kind === KIND.ENGINEERING_COMPLEX) bay(0, 0, 11.8, 9.7, 5, 3);
  for (const group of groups.values()) combine(group);
  return (progress) => {
    // Leave a visible foundation when construction is paused at zero.
    const p = Math.max(0.045, Math.min(1, progress));
    for (const pose of tracks) pose(p);
  };
}
