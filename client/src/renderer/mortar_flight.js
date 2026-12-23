import { gfxCircle, gfxEllipse, gfxFill, gfxRect, gfxReset } from "./native_graphics.js";
import { uprightWorldPoint } from "./upright_unit_sprite.js";
import { modelViewport } from "./lab_model_render.js";
import { MODEL_CAMERA_ELEVATION, VEHICLE_MODEL_SPAN } from "./model_lighting.js";
import {
  MORTAR_PITCH, MORTAR_PIVOT, MORTAR_REST, MORTAR_LENGTH, MORTAR_VISUAL_SCALE,
} from "./mortar_geometry.js";

const lift = Math.cos(MODEL_CAMERA_ELEVATION);
const depth = Math.sin(MODEL_CAMERA_ELEVATION);

export function mortarFlight(renderer, shell) {
  const base = { x: shell.fromX, y: shell.fromY };
  const heading = shell.facing ?? Math.atan2(shell.toY - base.y, shell.toX - base.x);
  const reach = (MORTAR_REST + MORTAR_LENGTH * Math.cos(MORTAR_PITCH)) * MORTAR_VISUAL_SCALE;
  const height = (MORTAR_PIVOT + MORTAR_LENGTH * Math.sin(MORTAR_PITCH)) * MORTAR_VISUAL_SCALE;
  const x = base.x + reach * Math.cos(heading);
  const y = base.y + reach * Math.sin(heading) * depth;
  const dx = shell.toX - x, dy = shell.toY - y;
  // Constant planar speed. Solve the quadratic for the bore slope at
  // launch and zero altitude at the authoritative impact time.
  const speed = Math.hypot(dx, dy);
  const vz = speed * Math.tan(MORTAR_PITCH);
  const lip = uprightWorldPoint(renderer, base, { x, y: y - height * lift });
  const start = uprightWorldPoint(renderer, { x, y }, { x, y: y - height * lift });
  function sample(t) {
    const ground = { x: x + dx * t, y: y + dy * t };
    const z = (1 - t) * (height + (vz + height) * t);
    const point = uprightWorldPoint(renderer, ground, { x: ground.x, y: ground.y - z * lift });
    // The model billboard is anchored at the wheels, the projectile at its shadow.
    return { x: point.x + (1 - t) * (lip.x - start.x),
      y: point.y + (1 - t) * (lip.y - start.y), ground, z,
      slope: (vz - 2 * (vz + height) * t) / (speed || 1) };
  }
  return { sample, heading: Math.atan2(dy, dx), speed };
}

const pixels = globalThis.location?.href && new URL(globalThis.location.href).searchParams.get("modelPixels");
const texel = VEHICLE_MODEL_SPAN * MORTAR_VISUAL_SCALE / modelViewport(640, "mortar_team", pixels);

// Rasterize each convex face on the carriage's texel grid. Keep the grid
// local to the shell so its center can move smoothly along the arc.
function drawPixelFace(g, point, vertices) {
  const ys = vertices.filter((_, i) => i % 2 === 1);
  const first = Math.ceil(Math.min(...ys) / texel - 0.5);
  const end = Math.ceil(Math.max(...ys) / texel - 0.5);
  for (let row = first; row < end; row++) {
    const y = (row + 0.5) * texel;
    let left = Infinity, right = -Infinity;
    for (let i = 0; i < ys.length; i++) {
      const j = (i + 1) % ys.length;
      if ((ys[i] > y) === (ys[j] > y)) continue;
      const t = (y - ys[i]) / (ys[j] - ys[i]);
      const x = vertices[2 * i] * (1 - t) + vertices[2 * j] * t;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    const start = Math.ceil(left / texel - 0.5);
    const width = Math.ceil(right / texel - 0.5) - start;
    if (width > 0) gfxRect(g, point.x + start * texel, point.y + row * texel, width * texel, texel);
  }
}

// Revolve a bomb profile around the instantaneous 3D velocity.
// Project the rings with the same orthographic elevation as the gun.
function drawBomb(g, point, heading, travel) {
  const pitch = Math.atan(point.slope);
  const c = Math.cos(heading), s = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rings = [[-7, 0.01], [-7, 1.85], [-5, 1.85], [-4, 0.8], [-2, 0.8], [0, 2.2],
    [3, 2.2], [3.8, 2], [5.5, 1], [6, 0]];
  const shades = [0x15171a, 0x343b40, 0x191e21, 0x33393b, 0x384036, 0x464f41, 0xd8ae59, 0x444d40, 0x252927];
  const faces = [];
  let prev;
  for (const [i, [offset, radius]] of rings.entries()) {
    // Clip the tail at the bore plane until the round clears the tube.
    const axis = Math.max(-travel, offset);
    if (offset < -travel && rings[i + 1]?.[0] <= -travel) continue;
    const ring = [];
    for (let j = 0; j < 8; j++) {
      const side = radius * Math.cos(j * Math.PI / 4);
      const up = radius * Math.sin(j * Math.PI / 4);
      const forward = axis * cp - up * sp;
      const y = forward * s + side * c, z = axis * sp + up * cp;
      ring.push([forward * c - side * s, y * depth - z * lift, y * lift + z * depth]);
    }
    if (prev) for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      const a = prev[j], b = prev[k], d = ring[j];
      const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
      if (area <= 0) continue;
      const angle = (j + 0.5) * Math.PI / 4;
      const light = 0.55 + 0.9 * Math.max(0, Math.sin(angle) * cp + s * 0.3 * Math.cos(angle));
      const color = shades[i - 1];
      const channel = shift => Math.min(255, Math.round(((color >> shift) & 255) * light));
      faces.push({ depth: a[2] + b[2] + d[2] + ring[k][2], tint: channel(16) << 16 | channel(8) << 8 | channel(0),
        vertices: [a[0], a[1], b[0], b[1], ring[k][0], ring[k][1], d[0], d[1]] });
    }
    prev = ring;
  }
  for (const face of faces.sort((a, b) => a.depth - b.depth)) {
    gfxFill(g, face.tint);
    drawPixelFace(g, point, face.vertices);
  }
}

export function drawMortarFlight(renderer, shell, t, color, alpha) {
  const g = renderer._feedbackGfx;
  const { sample, speed, heading } = mortarFlight(renderer, shell);
  const ground = renderer._groundFeedbackGfx;
  gfxReset(g);
  gfxFill(g, color, alpha);
  const count = Math.min(90, Math.ceil(speed / 10));
  for (let i = Math.floor(t * count) + 1; i < count; i++) {
    const dot = sample(i / count);
    gfxCircle(g, dot.x, dot.y, 1.55);
  }
  const point = sample(t);
  gfxReset(ground);
  gfxFill(ground, 0x14120e, 0.32 / (1 + point.z / 100));
  gfxEllipse(ground, point.ground.x, point.ground.y, 4.4, 2.2);
  gfxReset(ground);
  gfxReset(g);
  drawBomb(g, point, heading, t * speed / Math.cos(MORTAR_PITCH));
  gfxReset(g);
}

// A low-poly hemisphere seen from the camera. Reuse its lit facets for
// every dust particle, sorting the translucent particles back to front.
const dustFacets = Array.from({ length: 9 }, (_, i) => {
  const angle = i * 2 * Math.PI / 9;
  const next = (i + 1) * 2 * Math.PI / 9;
  const shade = [0xb29771, 0x977c5a, 0x937856, 0xa68c66, 0xc4ab84,
    0xe9d4ae, 0xedd9b8, 0xddc399, 0xcab08a][i];
  return { shade, x: Math.cos(angle), y: Math.sin(angle), u: Math.cos(next), v: Math.sin(next) };
});

export function drawMortarDust(renderer, launch, t) {
  const g = renderer._feedbackGfx;
  const ground = renderer._groundFeedbackGfx;
  const spread = 1 - (1 - t) ** 3;
  const opacity = Math.min(1, t * 14) * (1 - t) ** 1.5;
  gfxReset(g);
  gfxReset(ground);
  gfxFill(ground, 0x624c33, 0.26 * opacity);
  const heading = launch.facing ?? Math.atan2(launch.toY - launch.y, launch.toX - launch.x);
  const c = Math.cos(heading), s = Math.sin(heading);
  const puffs = [];
  for (let i = 0; i < 9; i++) {
    const phase = (launch.seed ?? 0) % 17 + i * 17;
    const size = 0.8 + 0.2 * Math.sin(phase);
    // Start at the rear of the carriage and fan out perpendicular to the shot.
    const back = 12 + spread * (12 + size * 9 + 6 * Math.cos(phase * 3));
    const side = (i - 4 + 0.4 * Math.cos(phase)) * (2 + spread * 4);
    const x = launch.x - back * c - side * s;
    const y = launch.y - back * s + side * c;
    const z = size * (5 * spread + 15 * t);
    const radius = size * (3 + spread * 10);
    puffs.push({ x, y, z, radius });
  }
  for (const { x, y, z, radius } of puffs.sort((a, b) => a.y - b.y)) {
    const p = uprightWorldPoint(renderer, { x, y }, { x, y: y - z * lift });
    // Snap both layers to one grid so overlapping puffs share pixel boundaries.
    const snap = value => Math.round(value / texel) * texel;
    const center = { x: launch.x + snap(p.x - launch.x), y: launch.y + snap(p.y - launch.y) };
    drawPixelFace(ground, launch, dustFacets.flatMap(face =>
      [x - launch.x + radius * face.x, y - launch.y + radius * face.y * 0.55]));
    for (const face of dustFacets) {
      gfxFill(g, face.shade, 0.72 * opacity);
      drawPixelFace(g, center, [-radius * 0.21, -radius * 0.29,
        radius * face.x, radius * face.y, radius * face.u, radius * face.v]);
    }
  }
  gfxReset(ground);
  gfxReset(g);
}
