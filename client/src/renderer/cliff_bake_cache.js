import { createWorkerSafeCanvas } from "./raster_primitives.js";
import { CLIFF_VARIANT_INDEX, CLIFF_VARIANTS } from "./cliff_variant.js";

// Bump when geometry/material/raster semantics change; the offline check also pins source bytes.
export const CLIFF_BAKE_VERSION = 1;
const ROOT = "/assets/cliff-bakes/";
let prepared = null;

export function cliffBakeSignature(map) {
  return JSON.stringify([
    CLIFF_BAKE_VERSION, CLIFF_VARIANTS[CLIFF_VARIANT_INDEX], map.width, map.height, map.tileSize,
    map.sun?.azimuthDegrees ?? 0, map.sun?.elevationDegrees ?? 45,
    Array.from(map.terrain, code => code === 1 ? 1 : 0),
  ]);
}

export function preparedCliffBake(map) {
  return prepared?.signature === cliffBakeSignature(map) ? prepared.bake : null;
}

// Preload outside render(): no network, ray marching or noise generation on a cached first frame.
// Unknown/custom maps retain the procedural path; never use a stale bake after a terrain/sun edit.
export async function prepareCliffBake(map, { fetchFn = globalThis.fetch } = {}) {
  if (!map?.terrain?.some(code => code === 1)) { prepared = null; return; }
  const signature = cliffBakeSignature(map);
  if (prepared?.signature === signature) return;
  prepared = null;
  const request = (url, cache = "force-cache") => fetchFn(url, { cache, signal: AbortSignal.timeout(15_000) });
  const index = await request(`${ROOT}index.json`, "no-cache");
  if (!index.ok) throw new Error(`Cliff bake index could not load (${index.status}).`);
  const catalog = await index.json();
  if (catalog.version !== CLIFF_BAKE_VERSION) throw new Error("Cliff bake index version mismatch.");
  const key = Object.keys(catalog.maps).find(key => catalog.maps[key].signature === signature);
  if (!key) return;
  const response = await request(`${ROOT}${key}/manifest.json`);
  if (!response.ok) throw new Error(`Cliff bake manifest could not load (${response.status}).`);
  const manifest = await response.json();
  if (manifest.signature !== signature) throw new Error("Cliff bake signature mismatch.");
  const read = async file => {
    const response = await request(`${ROOT}${key}/${file}`);
    if (!response.ok) throw new Error(`Cliff bake ${file} could not load (${response.status}).`);
    return new Response(response.body.pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  };
  const fieldBytes = await read("height.deflate");
  const field = { ...manifest.field, data: new Float32Array(fieldBytes) };
  if (field.data.length !== field.width * field.height) throw new Error("Invalid cliff height bake.");
  const chunks = new Array(manifest.chunks.length);
  let nextChunk = 0;
  const loadChunks = async () => {
    while (nextChunk < manifest.chunks.length) {
      const index = nextChunk++, record = manifest.chunks[index];
      const rgba = new Uint8ClampedArray(await read(record.file));
      if (rgba.length !== record.width * record.height * 4) throw new Error("Invalid cliff raster bake.");
      const canvas = createWorkerSafeCanvas(record.width, record.height);
      const ctx = canvas.getContext("2d");
      const image = ctx.createImageData(record.width, record.height);
      image.data.set(rgba);
      ctx.putImageData(image, 0, 0);
      chunks[index] = { ...record, canvas };
    }
  };
  // Fetch four chunks at a time without duplicating the full raw raster in memory.
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, loadChunks));
  prepared = { signature, bake: { field, chunks, scale: manifest.scale, evidence: manifest.evidence } };
}
