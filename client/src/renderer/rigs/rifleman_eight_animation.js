import { unitLoopFrame, unitFiringRate } from "./unit_animation_timing.js";
import { infantryTrenchHeading } from "../../config.js";
// Directional idle, locomotion and weapon-handling presentation.
export function riflemanEightFrame(strip, entity, context, instance = {}) {
  const now = Number(context.now) || 0, spec = strip.directional;
  const moving = !context.occupiedTrench && context.frameStripMoving === true;
  const facing = moving ? entity.facing : entity.weaponFacing ?? entity.facing;
  const count = spec.directionCount, step = Math.PI * 2 / count;
  const direction = context.occupiedTrench && count === 16 ? infantryTrenchHeading(entity)
    : ((Math.round(((facing || 0) - spec.firstFacing) / step) % count) + count) % count;
  if (context.recoilProgress > 0 && context.recoilWeaponKind === 'rifleman_rifle') {
    const shot = now - (context.recoilPhase || 0) * 420;
    if (instance.riflemanShot == null || shot > instance.riflemanShot + 150) instance.riflemanShot = shot;
  }
  if (moving) { instance.riflemanShot = null; return spec.runStart + direction * 8 + unitLoopFrame(entity, now, 1000 / strip.fps, 8); }
  const age = (now - (instance.riflemanShot ?? -Infinity)) * unitFiringRate(entity) - 350;
  if (age < 490) return spec.firingStart + direction * 8 + Math.max(0, Math.min(7, 1 + Math.floor(age / 70)));
  if (context.occupiedTrench || entity.targetId != null) return spec.firingStart + direction * 8;
  return direction * 4;
}
