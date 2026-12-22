import { modelScale } from "./lab_model_render.js";
import { isDiscipleKind, KIND, WEAPON_KIND } from "../protocol.js";

// Keep the carriage returning after the shorter gameplay flash record expires.
export function modelMotion(instance, entity, context) {
  const cannon = entity.kind !== KIND.TANK || context.recoilWeaponKind === WEAPON_KIND.TANK_CANNON;
  if (cannon && Number.isFinite(context.shotElapsedMs)) {
    instance.shotStart = context.now - context.shotElapsedMs;
  }
  if (entity.kind === KIND.ROCKET_LAUNCHER) {
    if (entity.rocketRackCount < instance.rackCount) instance.shotStart = context.now;
    instance.rackCount = entity.rocketRackCount;
  }
  if (context.now < instance.shotStart) instance.shotStart = undefined;
  const shotAge = instance.shotStart == null ? Infinity : (context.now - instance.shotStart) / 1000;
  if (isDiscipleKind(entity.kind)) {
    // Each unit owns its stride phase even when sharing a posed rig.
    const step = Math.hypot(entity.x - instance.lastX, entity.y - instance.lastY);
    instance.lastX = entity.x;
    instance.lastY = entity.y;
    if (!context.frameStripMoving) instance.travel = 0;
    else if (step > 0 && step < 32) instance.travel = (instance.travel ?? 0) + step;
    const distance = (instance.travel ?? 0) / (modelScale[entity.kind] * (context.visualScale || 1));
    return { distance, shotAge: disciplePoseAge(instance, entity, context, shotAge) };
  }
  return {
    shotAge,
    turretKick: cannon ? context.rawRecoilProgress : 0,
    fire: entity.kind === KIND.WORKER ? Number(context.busy) : Math.max(0, 1 - shotAge / 0.45),
    setupProgress: context.setupVisual?.frameProgress ?? context.setupVisual?.prongFactor,
    rocketRackCount: entity.rocketRackCount,
  };
}

// Pre-draw while tracking a target. Match the arrow and orb release poses to
// the existing 100 ms flight delay without touching the simulation clock.
function disciplePoseAge(instance, entity, context, age) {
  const bow = entity.kind === KIND.BOW_NOVICE;
  if (!bow && entity.kind !== KIND.MAGIC_ADEPT) return age;
  const offset = bow ? 0.493 : 0.36;
  if (age + offset < 0.9) {
    instance.drawStart = null;
    return age + offset;
  }
  if (context.frameStripMoving || entity.targetId == null) {
    instance.drawStart = null;
    return Infinity;
  }
  if (instance.drawTarget !== entity.targetId || instance.drawStart == null || instance.drawStart > context.now) {
    instance.drawTarget = entity.targetId;
    instance.drawStart = context.now;
  }
  return Math.min(offset, (context.now - instance.drawStart) / 1000);
}
