import { createRigAnimationStage } from "./animation.js";

const UNIT_RIG_POOL_FAMILIES = Object.freeze([
  Object.freeze([
    "liveUnitRigShadows",
    "liveUnitRigs",
    "liveUnitRigOverlays",
    "liveUnitRigEffects",
  ]),
  Object.freeze([
    "liveShotRevealRigShadows",
    "liveShotRevealRigs",
    "liveShotRevealRigOverlays",
    "liveShotRevealRigEffects",
  ]),
  Object.freeze([
    "forestUnitOutlineRigs",
    "forestUnitOutlineRigOverlays",
  ]),
  Object.freeze([
    "concealmentUnitOutlineRigs",
    "concealmentUnitOutlineRigOverlays",
  ]),
]);
const UNIT_RIG_POOL_FAMILY_BY_NAME = new Map();
for (const family of UNIT_RIG_POOL_FAMILIES) {
  for (const poolName of family) UNIT_RIG_POOL_FAMILY_BY_NAME.set(poolName, family);
}

const FRAME_STRIP_DRAW_PLAN_CACHE = new WeakMap();
const ANIMATION_STAGE_CACHE = new WeakMap();

/**
 * @typedef {object} DrawPlan
 * @property {ReadonlySet<string>} sampledParts Stable identity used to cache one mutable animation stage.
 * @property {readonly string[]} activePoolNames Complete pool set for synchronous per-frame reconciliation.
 * @property {import("./live_routing.js").LiveRigRoute|null} [shadowRoute]
 * @property {import("./live_routing.js").LiveRigRoute} [unitRoute]
 */

/**
 * Return the renderer-private mutable stage for a definition and stable part selection.
 * The caller must sample and consume it synchronously; a later sample overwrites its object graph.
 *
 * @param {object} definition
 * @param {ReadonlySet<string>} sampledParts
 * @returns {import("./animation.js").AnimationStage}
 */
export function animationStageFor(definition, sampledParts) {
  let byParts = ANIMATION_STAGE_CACHE.get(definition);
  if (!byParts) {
    byParts = new WeakMap();
    ANIMATION_STAGE_CACHE.set(definition, byParts);
  }
  let stage = byParts.get(sampledParts);
  if (!stage) {
    stage = createRigAnimationStage(definition, { includeParts: sampledParts });
    byParts.set(sampledParts, stage);
  }
  return stage;
}

/** @returns {DrawPlan} */
export function frameStripDrawPlanFor(routePlan) {
  const cached = FRAME_STRIP_DRAW_PLAN_CACHE.get(routePlan);
  if (cached) return cached;
  const shadowRoute = routePlan.shadowRoute;
  const unitRoute = routePlan.routes.find((route) => route !== shadowRoute);
  const plan = Object.freeze({
    shadowRoute,
    unitRoute,
    sampledParts: new Set(shadowRoute?.parts || []),
    activePoolNames: Object.freeze([
      ...(shadowRoute ? [shadowRoute.poolName] : []),
      unitRoute.poolName,
    ]),
  });
  FRAME_STRIP_DRAW_PLAN_CACHE.set(routePlan, plan);
  return plan;
}

/**
 * Reconcile only the pool family used by this draw. Normal units and shot reveals may share an
 * entity id and must never destroy one another's retained instances.
 */
export function reconcileActiveLiveRigPools(renderer, entityId, activePoolNames) {
  const active = new Set(activePoolNames || []);
  const families = new Set();
  for (const poolName of active) {
    const family = UNIT_RIG_POOL_FAMILY_BY_NAME.get(poolName);
    if (family) families.add(family);
  }
  for (const family of families) {
    for (const poolName of family) {
      if (active.has(poolName)) continue;
      const pool = renderer._liveRigPools?.[poolName];
      const instance = pool?.get?.(entityId);
      if (!instance) continue;
      instance.destroy?.();
      pool.delete(entityId);
      renderer._seen?.[poolName]?.delete?.(entityId);
      renderer._recordRenderDiagnostic?.(`renderer.rig.instance.destroyed.unused.${poolName}`);
    }
  }
}
