import { KIND, WEAPON_KIND } from "../protocol.js";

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
  return {
    shotAge,
    turretKick: cannon ? context.rawRecoilProgress : 0,
    fire: entity.kind === KIND.WORKER ? Number(context.busy) : Math.max(0, 1 - shotAge / 0.45),
    setupProgress: context.setupVisual?.frameProgress ?? context.setupVisual?.prongFactor,
    rocketRackCount: entity.rocketRackCount,
  };
}
