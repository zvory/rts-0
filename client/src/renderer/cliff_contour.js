import { buildCliffLandform, CLIFF_FIELD_STEP } from "./cliff_field.js";
import { shadowSunModel } from "./unified_gpu_shadows.js";
import { bakeCliffModel } from "./cliff_model.js";

const PIXEL = 2;

export function rebuildCliffs(renderer, map) {
  const started = performance.now();
  renderer._cliffs?.destroy();
  renderer._cliffs = null;
  if (!map) return;
  map.visualCliffHeight = null;
  const ts = map.tileSize,
    chunks = new Map();
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++)
      if (map.terrain[y * map.width + x] === 1) {
        const key = `${Math.floor(x / 16)},${Math.floor(y / 16)}`;
        if (!chunks.has(key)) chunks.set(key, []);
        chunks.get(key).push([x, y]);
      }
  if (!chunks.size) return;
  const field = buildCliffLandform(map);
  const sun = shadowSunModel(map.sun);
  const container = new PIXI.Container();
  renderer.layers.terrain.addChild(container);
  renderer._cliffs = {
    destroy() {
      container.parent?.removeChild(container);
      container.destroy({ children: true, texture: true, textureSource: true });
    },
  };
  let texturePixels = 0;
  try {
    for (const tiles of chunks.values()) {
      const minX = Math.min(...tiles.map((t) => t[0])) * ts,
        minY = Math.min(...tiles.map((t) => t[1])) * ts;
      const width = (Math.max(...tiles.map((t) => t[0])) + 1) * ts - minX,
        height = (Math.max(...tiles.map((t) => t[1])) + 1) * ts - minY;
      const resource = bakeCliffModel(
        field,
        sun,
        minX,
        minY,
        width,
        height,
        PIXEL,
        ts,
      );
      // Mask projected faces at tile boundaries so passable cells stay clear.
      for (let y = 0; y < height; y += ts)
        for (let x = 0; x < width; x += ts) {
          if (field.rock((minX + x) / ts, (minY + y) / ts)) continue;
          for (let dy = 0; dy < ts; dy += PIXEL) {
            const start = (4 * (((y + dy) * width) / PIXEL + x)) / PIXEL;
            resource.fill(0, start, start + (4 * ts) / PIXEL);
          }
        }
      const source = new PIXI.BufferImageSource({
        resource,
        width: width / PIXEL,
        height: height / PIXEL,
        format: "rgba8unorm",
        scaleMode: "nearest",
      });
      let texture, sprite;
      try {
        texture = new PIXI.Texture({ source });
        sprite = new PIXI.Sprite(texture);
        sprite.position.set(minX, minY);
        sprite.width = width;
        sprite.height = height;
        container.addChild(sprite);
      } finally {
        if (!texture) source.destroy();
        else if (!sprite?.parent) texture.destroy(true);
      }
      texturePixels += resource.length / 4;
    }
    map.visualCliffHeight = {
      width: field.w,
      height: field.h,
      step: CLIFF_FIELD_STEP,
      data: field.heightData,
    };
  } catch (error) {
    renderer._cliffs?.destroy();
    renderer._cliffs = null;
    throw error;
  }
  renderer._cliffContourEvidence = {
    technique: "sandstone-mesh",
    buildMs: performance.now() - started,
    texturePixels,
    chunks: chunks.size,
  };
}
