import { rasterTexture } from "./raster_primitives.js";

// The static map owns one upload across all materials and grass style changes.
// Flat grass needs no sampler. Sand and roads can request a neutral texel.
export class TerrainLighting {
  constructor(pixi, field) {
    this.pixi = pixi;
    this.field = field;
    this.hasRelief = !!field;
  }

  get texture() {
    if (!this._texture) {
      const { width, height, pixels } = this.field ?? {
        width: 1, height: 1, pixels: new Uint8ClampedArray([128, 128, 128, 255]),
      };
      this._texture = rasterTexture(this.pixi, width, height, pixels, "linear");
      this.field = null;
    }
    return this._texture;
  }

  destroy() {
    this._texture?.destroy(true);
  }
}

/** Encode the cached terrain's lighting multiplier. Neutral 128 preserves the selected flat-map art. */
export function terrainLightingPixels(before, after, width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) {
      pixels[i + channel] = Math.min(255, Math.round(128 * after[i + channel] / Math.max(1, before[i + channel])));
    }
    pixels[i + 3] = 255;
  }
  return { width, height, pixels };
}
