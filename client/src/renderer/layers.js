import { SWEEP_EVICT_FRAMES } from "./palette.js";

// Layer names in back-to-front draw order. Index in this array == child index in `world`.
export const LAYERS = [
  "terrain",
  "decals",
  "trenches",
  "visualSamples",
  "doodadUnderstory",
  "resources",
  "groundFeedback",
  "buildingShadows",
  "buildings",
  "buildingEffects",
  "unitShadows",
  "trenchOccupantShadows",
  "trenchOccupantLips",
  "selectionRings",
  "chargeStreaks",
  "units",
  "forestUnitOutlines",
  "smokes",
  "buildingOverlays", // 3D buildings share the depth-sorted units layer.
  "hpBars",
  "carriedItems",
  "fog",
  "concealmentUnitOutlines",
  "visualSampleLabels",
  "shotRevealShadows",
  "shotReveals",
  "aboveFogHpBars",
  "aboveFogCarriedItems",
  "feedback",
  "placement",
];

export function createWorldLayers(pixi, world) {
  const layers = {};
  for (const name of LAYERS) {
    const container = new pixi.Container();
    layers[name] = container;
    world.addChild(container);
  }
  return layers;
}

// The same pools are swept and disposed by the renderer lifecycle.
export function createEntityPools() {
  return Object.fromEntries([
    "resources",
    "buildingShadows",
    "buildings",
    "buildingEffects",
    "buildingOverlays",
    "unitShadows",
    "trenchOccupantShadows",
    "units",
    "trenchOccupantLips",
    "selectionRings",
    "chargeStreaks",
    "hpBars",
    "carriedItems",
    "shotRevealShadows",
    "shotReveals",
    "aboveFogHpBars",
    "aboveFogCarriedItems",
  ].map((name) => [name, new Map()]));
}

export function _sweep() {
  // Tally which ids were touched in any pool this frame, then bump/reset the
  // shared per-id unseen counter so an id alive in one layer isn't evicted
  // from another (e.g. a building's body + its production overlay).
  const seenAny = new Set();
  for (const key of Object.keys(this._seen)) {
    for (const id of this._seen[key]) seenAny.add(id);
  }

  const evict = new Set();
  const ids = new Set([...this._unseen.keys()]);
  for (const key of Object.keys(this._pools)) {
    for (const id of this._pools[key].keys()) ids.add(id);
  }
  if (this._queueLabelPool) for (const id of this._queueLabelPool.keys()) ids.add(id);
  if (this._liveRigPools) {
    for (const pool of Object.values(this._liveRigPools)) {
      for (const id of pool.keys()) ids.add(id);
    }
  }
  for (const id of ids) {
    if (seenAny.has(id)) {
      this._unseen.delete(id);
    } else {
      const n = (this._unseen.get(id) || 0) + 1;
      if (n >= SWEEP_EVICT_FRAMES) evict.add(id);
      else this._unseen.set(id, n);
    }
  }

  for (const key of Object.keys(this._pools)) {
    const pool = this._pools[key];
    const seen = this._seen[key];
    for (const [id, g] of pool) {
      if (seen.has(id)) continue;
      if (evict.has(id)) {
        const parent = g.parent ?? this.layers[key];
        parent.removeChild(g);
        if (parent.rtsTrapContacts && !parent.children.length) {
          this.layers[key].removeChild(parent);
          parent.destroy();
        }
        g.destroy(key === "hpBars" || key === "aboveFogHpBars" ? { children: true } : undefined);
        pool.delete(id);
        this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.destroyed.${key}`);
      } else {
        g.visible = false;
        this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.hidden.${key}`);
      }
    }
  }
  if (this._queueLabelPool) {
    const seen = this._seen.buildings;
    for (const [id, t] of this._queueLabelPool) {
      if (seen.has(id)) continue;
      if (evict.has(id)) {
        this.layers.buildingOverlays.removeChild(t);
        t.destroy();
        this._queueLabelPool.delete(id);
        this._recordRenderDiagnostic?.("renderer.pixi.displayObject.destroyed.queueText");
      } else {
        t.visible = false;
        this._recordRenderDiagnostic?.("renderer.pixi.displayObject.hidden.queueText");
      }
    }
  }
  if (this._liveRigPools) {
    for (const route of Object.values(this._liveRigRoutes || {})) {
      const pool = this._liveRigPools[route.poolName];
      const seen = this._seen[route.poolName] || new Set();
      for (const [id, instance] of pool) {
        if (seen.has(id)) continue;
        if (evict.has(id)) {
          this.layers[route.layerName]?.removeChild?.(instance.container);
          instance.destroy();
          pool.delete(id);
          this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.destroyed.${route.poolName}`);
        } else {
          instance.container.visible = false;
          this._recordRenderDiagnostic?.(`renderer.pixi.displayObject.hidden.${route.poolName}`);
        }
      }
    }
  }
  for (const id of evict) this._destroyForestUnitOutlineGroup?.(id);
  for (const id of evict) this._unseen.delete(id);
}
