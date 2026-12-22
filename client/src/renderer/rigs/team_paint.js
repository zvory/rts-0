import { applyColorAdjustmentToRgba } from "./color_adjustment.js";
import { createWorkerSafeCanvas, fetchImageBitmap } from "../raster_primitives.js";
import { hexToInt } from "../shared.js";

const PALETTES = new WeakMap();

/** Composite a fixed-color layer and a shaded paint layer with ordinary source-over alpha. */
export function composeTeamPaintRgba(base, paint, teamColor, output = new Uint8ClampedArray(base.length), paintBrightness = 1) {
  if (base.length !== paint.length || output.length !== base.length || base.length % 4) {
    throw new Error("Team paint layers must have identical RGBA dimensions");
  }
  const color = hexToInt(teamColor);
  const tintR = ((color >> 16) & 255) / 255 * paintBrightness;
  const tintG = ((color >> 8) & 255) / 255 * paintBrightness;
  const tintB = (color & 255) / 255 * paintBrightness;
  for (let i = 0; i < base.length; i += 4) {
    const paintAlpha = paint[i + 3];
    if (paintAlpha === 0) {
      // Without paint the general formula reduces exactly to the base pixel (or transparent
      // black): round(base * b / b) === base and round(b * 255) === base alpha for every byte.
      const baseAlpha = base[i + 3];
      if (baseAlpha === 0) {
        output[i] = 0; output[i + 1] = 0; output[i + 2] = 0; output[i + 3] = 0;
      } else {
        output[i] = base[i]; output[i + 1] = base[i + 1]; output[i + 2] = base[i + 2]; output[i + 3] = baseAlpha;
      }
      continue;
    }
    const p = paintAlpha / 255, b = base[i + 3] / 255 * (1 - p), alpha = p + b;
    output[i] = Math.round((paint[i] * tintR * p + base[i] * b) / alpha);
    output[i + 1] = Math.round((paint[i + 1] * tintG * p + base[i + 1] * b) / alpha);
    output[i + 2] = Math.round((paint[i + 2] * tintB * p + base[i + 2] * b) / alpha);
    output[i + 3] = Math.round(alpha * 255);
  }
  return output;
}

/** Decode once; cache derived palettes per match so ordinary sprites remain batchable. */
export async function loadTeamPaintTexture(pixi, strip, adjustment) {
  if (strip.teamPaint.baseImage && strip.teamPaint.paintImage) {
    return loadSeparatedTeamPaintTexture(pixi, strip, adjustment);
  }
  const bitmap = await fetchImageBitmap(strip.image);
  try {
    const width = strip.frameWidth * strip.frameCount, height = strip.frameHeight;
    if (bitmap.width !== width || bitmap.height !== height * strip.sheetRows) {
      throw new Error(`Invalid team-paint atlas dimensions: ${strip.image}`);
    }
    const canvas = createWorkerSafeCanvas(width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Team paint requires a 2D asset canvas");
    context.drawImage(bitmap, 0, 0);
    const fixed = context.getImageData(0, height * strip.teamPaint.baseRow, width, height).data;
    const paint = context.getImageData(0, height * strip.teamPaint.paintRow, width, height).data;
    const renderRows = strip.teamPaint.renderRows ?? 2;
    if (!Number.isInteger(renderRows) || renderRows < 1 || renderRows > strip.sheetRows) {
      throw new Error(`Invalid team-paint rendered row count: ${strip.image}`);
    }
    const neutral = context.getImageData(0, 0, width, height * renderRows);
    const createTexture = (pixels) => {
      const target = createWorkerSafeCanvas(width, height * renderRows), ctx = target.getContext("2d");
      if (!ctx) throw new Error("Team paint requires a palette canvas");
      const frame = ctx.createImageData(width, height * renderRows);
      frame.data.set(pixels);
      applyColorAdjustmentToRgba(frame.data, adjustment);
      ctx.putImageData(frame, 0, 0);
      const texture = pixi.Texture.from(target);
      texture.rtsRendererOwnedTexture = true;
      texture.source.scaleMode = "nearest";
      return texture;
    };
    const texture = createTexture(neutral.data);
    const colors = new Map();
    PALETTES.set(texture, {
      colors,
      get(color) {
        const key = hexToInt(color) & 0xffffff;
        if (!colors.has(key)) {
          const pixels = new Uint8ClampedArray(neutral.data);
          composeTeamPaintRgba(fixed, paint, key, pixels.subarray(0, fixed.length), strip.teamPaint.brightnessMultiplier);
          colors.set(key, createTexture(pixels));
        }
        return colors.get(key);
      },
    });
    canvas.width = canvas.height = 0;
    return texture;
  } finally {
    bitmap.close?.();
  }
}

async function readPaintLayer(url) {
  const bitmap = await fetchImageBitmap(url);
  try {
    const canvas = createWorkerSafeCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Team paint requires a 2D asset canvas");
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    canvas.width = canvas.height = 0;
    return { width: bitmap.width, height: bitmap.height, pixels };
  } finally {
    bitmap.close?.();
  }
}

async function loadSeparatedTeamPaintTexture(pixi, strip, adjustment) {
  const layers = await Promise.all([
    strip.image, strip.teamPaint.baseImage, strip.teamPaint.paintImage,
  ].map(readPaintLayer));
  const width = strip.frameWidth * (strip.frameColumns || strip.frameCount);
  const height = strip.frameHeight * Math.ceil(strip.frameCount / (strip.frameColumns || strip.frameCount));
  if (layers.some(layer => layer.width !== width || layer.height !== height)) {
    throw new Error(`Invalid team-paint atlas dimensions: ${strip.image}`);
  }
  const [neutral, fixed, paint] = layers.map(layer => layer.pixels);
  const createTexture = pixels => {
    const canvas = createWorkerSafeCanvas(width, height), ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Team paint requires a palette canvas");
    const frame = ctx.createImageData(width, height);
    frame.data.set(pixels);
    applyColorAdjustmentToRgba(frame.data, adjustment);
    ctx.putImageData(frame, 0, 0);
    const result = pixi.Texture.from(canvas);
    result.rtsRendererOwnedTexture = true;
    result.source.scaleMode = "nearest";
    return result;
  };
  const texture = createTexture(neutral), colors = new Map();
  PALETTES.set(texture, {
    colors,
    get(color) {
      const key = hexToInt(color) & 0xffffff;
      if (!colors.has(key)) {
        const pixels = composeTeamPaintRgba(fixed, paint, key, undefined, strip.teamPaint.brightnessMultiplier);
        colors.set(key, createTexture(pixels));
      }
      return colors.get(key);
    },
  });
  return texture;
}

export function teamPaintTextureFor(texture, color) {
  return PALETTES.get(texture)?.get(color) ?? texture;
}

export function destroyTeamPaintTextures(texture) {
  const palettes = PALETTES.get(texture);
  if (!palettes) return;
  PALETTES.delete(texture);
  for (const derived of palettes.colors.values()) derived.destroy(true);
  palettes.colors.clear();
}
