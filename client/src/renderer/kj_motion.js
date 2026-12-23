import { vehicleSuspension } from "./vehicle_suspension.js";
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
    // Ease into stride and settle from the last foot placement. Multiple
    // passes at the same timestamp must not advance the transition twice.
    const moving = context.frameStripMoving;
    const dt = context.now - instance.motionTime;
    instance.motionTime = context.now;
    if (!(dt >= 0) || dt > 250 || step >= 32) {
      instance.travel = 0;
      instance.gait = moving ? 1 : 0;
    } else {
      const change = moving ? dt / 115 : -dt / 145;
      instance.gait = Math.max(0, Math.min(1, instance.gait + change));
      if (moving) instance.travel += step;
      else if (!instance.gait) instance.travel = 0;
    }
    const moveBlend = instance.gait ** 2 * (3 - 2 * instance.gait);
    // Stagger footfalls and breathing deterministically across a formation.
    const phase = ((entity.id ?? 0) * 0.61803398875) % 1;
    const distance = instance.travel / (modelScale[entity.kind] * (context.visualScale || 1));
    return {
      distance: distance + phase * 32,
      time: context.now / 1000 + phase * 2,
      moveBlend,
      shotAge: disciplePoseAge(instance, entity, context, shotAge),
    };
  }
  return {
    ...vehicleSuspension(instance, entity, context),
    shotAge,
    pintleAim: context.carriageVisualFacing - context.commanderFacing,
    pintleFire: context.commanderRecoilProgress,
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
