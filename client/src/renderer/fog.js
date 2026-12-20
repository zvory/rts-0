import { gfxFillCurrentPath, gfxReset } from "./native_graphics.js";
import {
  COLORS,
  MAIN_MAP_FOG_EXPLORED_ALPHA,
  MAIN_MAP_FOG_UNEXPLORED_ALPHA,
} from "../config.js";
import { TERRAIN } from "../protocol.js";
import { isImpassableAt } from "./terrain_palette.js";

export function _drawFog(fog) {
  const g = this._fogGfx;
  const renderKey = fogGeometryKey.call(this, fog);
  if (
    this._fogRenderFog === fog
    && this._fogRenderMap === this._map
    && this._fogRenderKey === renderKey
  ) {
    this._recordRenderDiagnostic?.("renderer.cache.hit.fog");
    return;
  }
  this._recordRenderDiagnostic?.("renderer.cache.miss.fog");
  this._recordRenderDiagnostic?.("renderer.graphics.clear.fog");
  gfxReset(g.clear());
  if (!fog || !this._map) {
    this._fogRenderFog = fog;
    this._fogRenderMap = this._map;
    this._fogRenderKey = renderKey;
    return;
  }
  const ts = this._map.tileSize;
  const w = fog.width;
  const h = fog.height;
  const runsByLevel = [[], [], [], []];

  for (let ty = 0; ty < h; ty++) {
    // Run-length merge contiguous tiles sharing a fog level (0=clear,1=dim,2=dark,3=impassable-dim).
    let runStart = 0;
    let runLevel = this._fogLevel(fog, 0, ty);
    for (let tx = 1; tx <= w; tx++) {
      const level = tx < w ? this._fogLevel(fog, tx, ty) : -1;
      if (level !== runLevel) {
        if (runLevel > 0) {
          runsByLevel[runLevel].push([runStart * ts, ty * ts, (tx - runStart) * ts, ts]);
        }
        runStart = tx;
        runLevel = level;
      }
    }
  }
  for (let level = 1; level <= 3; level += 1) {
    const runs = runsByLevel[level];
    if (runs.length === 0) continue;
    const color = level === 2 ? COLORS.fogUnexplored : COLORS.fogExplored;
    const alpha = level === 2
      ? MAIN_MAP_FOG_UNEXPLORED_ALPHA
      : level === 3
        ? MAIN_MAP_FOG_UNEXPLORED_ALPHA * 0.56
        : MAIN_MAP_FOG_EXPLORED_ALPHA;
    for (const [x, y, width, height] of runs) g.rect(x, y, width, height);
    gfxFillCurrentPath(g, color, alpha);
  }
  this._fogRenderFog = fog;
  this._fogRenderMap = this._map;
  this._fogRenderKey = renderKey;
}

function fogGeometryKey(fog) {
  if (!fog || !this._map) return "empty";
  const prefix = `${fog.width}|${fog.height}|${this._map.tileSize}|${fog.revealAll ? 1 : 0}`;
  if (Number.isFinite(fog.revision)) {
    return `${prefix}|r:${fog.revision}|v:${fog.visibleRevision ?? ""}|e:${fog.exploredRevision ?? ""}`;
  }

  let hash = 2166136261;
  for (let ty = 0; ty < fog.height; ty += 1) {
    for (let tx = 0; tx < fog.width; tx += 1) {
      hash ^= this._fogLevel(fog, tx, ty);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  }
  return `${prefix}|h:${hash >>> 0}`;
}

export function _fogLevel(fog, tx, ty) {
  if (fog.isVisible(tx, ty)) return 0;
  const map = this._map;
  if (map && isImpassableAt(map, tx, ty) && map.terrain[ty * map.width + tx] !== TERRAIN.ROCK) {
    return fog.isExplored(tx, ty) ? 0 : 3;
  }
  if (fog.isExplored(tx, ty)) return 1;
  return 2;
}
