import { gfxFill, gfxNoFill, gfxPoly, gfxStroke } from "./native_graphics.js";
import { MODEL_CAMERA_ELEVATION } from "./model_lighting.js";
import { INFANTRY_MODEL_WORLD_PX_PER_METER as scale } from "./rigs/infantry_visual_scale.js";

// Launcher-local metres along +X: paint, start, end, rear and front radii.
export const WARHEAD = [
  [0x69613a, 0.55, 0.635, 0.045, 0.068],
  [0xaa894c, 0.635, 0.75, 0.068, 0.12],
  [0xc4a364, 0.75, 0.755, 0.12],
  [0x343630, 0.755, 0.77, 0.121],
  [0xc4a364, 0.77, 0.829, 0.12, 0.119],
  [0x93452b, 0.829, 0.849, 0.121],
  [0xc4a364, 0.849, 0.86, 0.119, 0.118],
  [0xaa894c, 0.86, 0.934, 0.118, 0.088],
  [0x786138, 0.934, 0.951, 0.088, 0.081],
];

const faces = [];
// Bake top light and a cooler underside into the small facets.
function shade(color, up) {
  const channel = shift => Math.round(((color >> shift) & 255) * (0.85 + 0.45 * up));
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

function ring(x, radius) {
  return Array.from({ length: 8 }, (_, i) => {
    const a = i * Math.PI / 4;
    return [x - 0.55, radius * Math.cos(a), radius * Math.sin(a)];
  });
}

for (const [color, a, b, r, s = r] of [[0x51452e, 0.15, 0.55, 0.04], ...WARHEAD]) {
  const rear = ring(a, r), front = ring(b, s);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const up = Math.sin((i + 0.5) * Math.PI / 4);
    faces.push({ color: shade(color, up), vertices: [rear[i], rear[j], front[j], front[i]] });
  }
}
faces.push({ color: 0x786138, vertices: ring(0.951, 0.081) });
faces.push({ color: 0x302e26, vertices: ring(0.15, 0.04).reverse() });
for (let i = 0; i < 4; i++) {
  const a = Math.PI / 4 + i * Math.PI / 2;
  const fin = (x, r) => [x, r * Math.cos(a), r * Math.sin(a)];
  faces.push({ color: shade(0x625f48, Math.sin(a)), twoSided: true, vertices: [
    fin(-0.4, 0.035), fin(-0.4, 0.123), fin(-0.33, 0.123), fin(-0.23, 0.035),
  ] });
}

// Orthographic projection into the feedback layer. Undo ground compression
// on the flight vector so the nose follows the trail at every heading.
const sin = Math.sin(MODEL_CAMERA_ELEVATION), cos = Math.cos(MODEL_CAMERA_ELEVATION);
export function drawRound(g, { x, y, ux, uy, travelFade }) {
  const angle = Math.atan2(uy / sin, ux);
  const u = Math.cos(angle), v = Math.sin(angle);
  const visible = [];
  for (const { color, vertices, twoSided } of faces) {
    let depth = 0;
    const points = [];
    for (const [forward, side, up] of vertices) {
      const groundY = forward * v + side * u;
      depth += groundY * cos + up * sin;
      points.push(x + scale * (forward * u - side * v), y + scale * (groundY * sin - up * cos));
    }
    const [ax, ay, bx, by, cx, cy] = points;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!twoSided && area <= 0) continue;
    visible.push({ points, color, depth: depth / vertices.length });
  }
  gfxStroke(g, 0);
  for (const face of visible.sort((a, b) => a.depth - b.depth)) {
    gfxFill(g, face.color, travelFade);
    gfxPoly(g, face.points);
  }
  gfxNoFill(g);
}
