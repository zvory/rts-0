import { mulberry32 } from "./decals/selection.js";
import { modelPixels } from "./model_pixels.js";
import { TERRAIN } from "../protocol.js";

// Add the displacement fields before shading. Neighbouring strikes share
// one contour, so the rim never crosses the floor of an older impact.
function noise(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function height(f) {
  const edge = (f - 0.2) / 0.09;
  return (
    0.32 * Math.exp(-edge * edge) -
    2.4 * Math.min(1, Math.max(0, (f - 0.21) / 0.6))
  );
}

function carve(chunk, cx, cy, radius, span, map, tile, x, y, water, tick) {
  const { field, surface } = chunk;
  const stride = span + 2;
  const i0 = Math.max(-1, Math.floor(cx - 1.9 * radius)),
    i1 = Math.min(span, Math.ceil(cx + 1.9 * radius));
  const j0 = Math.max(-1, Math.floor(cy - 1.9 * radius)),
    j1 = Math.min(span, Math.ceil(cy + 1.9 * radius));
  // One-cell halo for identical normals on either side of a texture seam.
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const r2 = ((i - cx) ** 2 + (j - cy) ** 2) / (radius * radius);
      const n = noise((x + i) >> 1, (y + j) >> 1);
      const k = (j + 1) * stride + i + 1;
      field[k] = Math.min(1, field[k] + Math.exp(-2 * r2 * (0.82 + 0.36 * n)));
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
      if (water && f >= 0.36) water.stamp(X, Y, f, tick);
      const n = noise(X, Y);
      const dx = (height(field[k + 1]) - height(field[k - 1])) * 0.5;
      const dy = (height(field[k + stride]) - height(field[k - stride])) * 0.5;
      const light = (0.58 * dx + 0.78 * dy + 0.6) / Math.hypot(1, dx, dy);
      const floor = Math.min(1, Math.max(0, (f - 0.22) / 0.52));
      const rim = Math.exp(-(((f - 0.2) / 0.09) ** 2));
      const chip = f < 0.135 && n > 0.927;
      const tone = chip
        ? 95
        : (74 + 31 * rim - 41 * floor) *
          (0.48 + 0.76 * light) *
          (0.8 + 0.4 * n);
      const offset = ((j - top) * w + i - left) * 4;
      patch.data[offset] = tone + 9;
      patch.data[offset + 1] = tone * 0.78 + 8;
      patch.data[offset + 2] = tone * 0.56 + 7;
      patch.data[offset + 3] = chip
        ? 195
        : 255 * Math.min(1, Math.max(0, (f - 0.045) / 0.23));
    }
  surface.putImageData(patch, left, top);
}

// Keep the original soft soot surface. Only allocate model resolution where hit.
export function stampCrater(layer, decal, dirty) {
  if (!layer.ctx.createImageData || !layer.ctx.putImageData) return;
  const rng = mulberry32(decal.seed || decal.id || 1);
  const radius =
    (decal.decalClass === "artilleryBlast" ? 17 : 10.5) * (0.88 + 0.24 * rng());
  const size = modelPixels(2 * (Math.ceil(radius * 1.9) + 2));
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
        const sprite = new layer.pixi.Sprite(texture);
        sprite.position.set(x, y);
        if (layer.water) layer.sprite.addChildAt(sprite, layer.sprite.children.length - 1);
        else layer.sprite.addChild(sprite);
        chunk = { sprite, surface, field: new Float32Array((span + 2) ** 2) };
        layer.craters.set(key, chunk);
      }
      carve(chunk, decal.x - x, decal.y - y, radius, span, map, tile, x, y, layer.water, layer.tick);
      dirty.add(chunk.sprite.texture);
    }
  }
}
