import { craterMesh } from "./crater_lighting.js";
import { mulberry32 } from "./decals/selection.js";
import { WATERLINE } from "./crater_water.js";
import { modelPixels } from "./model_pixels.js";
import { TERRAIN } from "../protocol.js";

// All ground samples use world coordinates, including the one-pixel chunk halo.
function noise(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Soil varies over several pixels. Sample in world space so adjoining
// chunks and overlapping strikes follow the same ridges and hollows.
function soil(x, y) {
  const aX = (0.8 * x + 0.6 * y) / 7, aY = (0.8 * y - 0.6 * x) / 7;
  const i = Math.floor(aX), j = Math.floor(aY);
  const u = aX - i, v = aY - j;
  const a = noise(i, j), b = noise(i, j + 1);
  return (1 - v) * (a + u * (noise(i + 1, j) - a)) +
    v * (b + u * (noise(i + 1, j + 1) - b)) - 0.5;
}

// Render relief only. A shallow saucer and a low lip share one profile.
// A second strike removes part of the remaining bank, never digging a deeper pit.
function bank(f) {
  return Math.max(0, 1 - Math.abs(f - 0.22) / 0.19);
}

function height(f) {
  return 0.15 * bank(f) - 0.82 * Math.max(0, (f - 0.22) / 0.78);
}

export function craterRadius(decal) {
  const rng = mulberry32(decal.seed || decal.id || 1);
  return (decal.decalClass === "artilleryBlast" ? 17 : 10.5) * (0.88 + 0.24 * rng());
}

function carve(chunk, cx, cy, shape, span, map, tile, x, y, water, tick, lighting) {
  const { day, night } = lighting;
  const { radius, axisX, axisY, skew } = shape;
  const { field, surface } = chunk;
  const stride = span + 2;
  const i0 = Math.max(-1, Math.floor(cx - 1.6 * radius)),
    i1 = Math.min(span, Math.ceil(cx + 1.6 * radius));
  const j0 = Math.max(-1, Math.floor(cy - 1.6 * radius)),
    j1 = Math.min(span, Math.ceil(cy + 1.6 * radius));
  // One-cell halo for identical normals on either side of a texture seam.
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const dx = (i - cx) / radius, dy = (j - cy) / radius;
      const along = dx * axisX + dy * axisY;
      const across = dy * axisX - dx * axisY;
      const r2 = along * along * (1 - skew) + across * across * (1 + skew);
      if (r2 >= 1.95) continue;
      const roughness = soil(x + i, y + j);
      const n = noise((x + i) >> 1, (y + j) >> 1);
      const k = (j + 1) * stride + i + 1;
      const r = r2 * (1 + 0.58 * roughness + 0.24 * (n - 0.5));
      const cut = Math.max(0, 1 - 0.79 * r);
      // Smooth union keeps individual low points and erases intersecting rims.
      field[k] += (1 - field[k]) * cut * (0.62 + 0.38 * cut);
    }
  const left = Math.max(0, i0 - 1),
    top = Math.max(0, j0 - 1);
  const w = Math.min(span, i1 + 2) - left,
    h = Math.min(span, j1 + 2) - top;
  if (w <= 0 || h <= 0) return;
  const patch = surface.createImageData(w, h);
  for (let j = top; j < top + h; j++)
    for (let i = left; i < left + w; i++) {
      const X = x + i,
        Y = y + j;
      if (
        X >= map.width * tile ||
        Y >= map.height * tile ||
        map.terrain?.[
          Math.floor(Y / tile) * map.width + Math.floor(X / tile)
        ] === TERRAIN.WATER
      )
        continue;
      const k = (j + 1) * stride + i + 1,
        f = field[k];
      if (f < 0.014) continue;
      const clods = soil(X + 31, Y - 17);
      if (water && f >= 0.5) {
        // A horizontal waterline intersects the same saucer that shades the soil.
        const depth = (f - 0.22) / 0.78 - 0.18 * clods * (1 - f);
        if (depth >= 1 - WATERLINE) water.stamp(X, Y, depth, tick);
      }
      const n = noise(X, Y);
      const dx = height(field[k + 1]) - height(field[k - 1]);
      const dy = height(field[k + stride]) - height(field[k - stride]);
      const exposure = Math.min(1, Math.max(0.15, 0.79 + clods * 1.55));
      const sunlight = exposure * Math.max(-38, Math.min(44, day.x * dx + day.y * dy));
      const moonlight = exposure * Math.max(-19, Math.min(19, night.x * dx + night.y * dy));
      const lip = bank(f);
      const rubble = noise(X >> 1, Y >> 1);
      const chip = rubble > 0.76 && n > 0.24 ? 24 : 0;
      const grit = 17 * (n - 0.5) + 24 * clods + 11 * (rubble - 0.5);
      const tone = 91 - 51 * f + lip * (7 + 58 * clods) + grit + chip * (1 - f);
      const offset = ((j - top) * w + i - left) * 4;
      patch.data[offset] = tone + sunlight;
      patch.data[offset + 1] = tone + moonlight;
      // Let the persistent scorch show through the floor, leaving the lip intact.
      const opacity = 209 - 64 * Math.max(0, (f - 0.32) / 0.68);
      patch.data[offset + 3] = opacity * Math.min(1, f * (2.6 + 3.3 * clods + n));
    }
  surface.putImageData(patch, left, top);
}

// Only allocate model resolution where hit.
export function stampCrater(layer, decal, dirty) {
  if (!layer.ctx.createImageData || !layer.ctx.putImageData) return;
  const rng = mulberry32((decal.seed || decal.id || 1) ^ 0x528da31);
  const radius = craterRadius(decal);
  const angle = rng() * Math.PI;
  const shape = { radius, axisX: Math.cos(angle), axisY: Math.sin(angle), skew: 0.06 + 0.19 * rng() ** 2 };
  const size = modelPixels(2 * (Math.ceil(radius * 1.6) + 2));
  const left = Math.round(decal.x) - size / 2,
    top = Math.round(decal.y) - size / 2;
  const map = layer._map,
    tile = map.tileSize || 32,
    span = tile * 8;
  for (
    let y = Math.max(0, Math.floor(top / span) * span);
    y < Math.min(top + size, map.height * tile);
    y += span
  ) {
    for (
      let x = Math.max(0, Math.floor(left / span) * span);
      x < Math.min(left + size, map.width * tile);
      x += span
    ) {
      const key = x + "," + y;
      let chunk = layer.craters.get(key);
      if (!chunk) {
        const canvas = layer.createCanvas();
        canvas.width = span;
        canvas.height = span;
        const surface = canvas.getContext("2d");
        if (!surface) continue;
        const texture = layer.pixi.Texture.from(canvas);
        texture.source.scaleMode = "nearest";
        const mesh = craterMesh(layer.pixi, texture, layer.craterLight.blend, x, y, span);
        if (layer.water) layer.sprite.addChildAt(mesh, layer.sprite.children.length - 1);
        else layer.sprite.addChild(mesh);
        chunk = { x, y, right: x + span, bottom: y + span, mesh, surface, field: new Float32Array((span + 2) ** 2) };
        layer.craters.set(key, chunk);
      }
      carve(chunk, decal.x - x, decal.y - y, shape, span, map, tile, x, y, layer.water, layer.tick, layer.craterLight);
      dirty.add(chunk.mesh.texture);
    }
  }
}
