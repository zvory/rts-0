import { KIND, WEAPON_KIND } from "../protocol.js";
import { modelScale } from "./lab_model_render.js";

// The commander's target can differ from the cannon's. Use only shot feedback
// already visible to this recipient, ignoring queued rounds until launch.
export function collectPintleShots(shots, feedback, now) {
  shots.clear();
  for (const flash of feedback.muzzleFlashes ?? []) {
    if (flash.weaponKind !== WEAPON_KIND.TANK_COAX || flash.createdAt > now) continue;
    if (shots.get(flash.from)?.time > flash.createdAt) continue;
    const target = feedback.entityById(flash.to);
    const point = target ?? flash.targetPos;
    if (point) shots.set(flash.from, { time: flash.createdAt, x: point.x, y: point.y, kind: target?.kind });
  }
}

// Approximate torso and upper hull heights in world pixels.
export function pintleTargetHeight(kind) {
  return kind === KIND.SCOUT_CAR || kind === KIND.COMMAND_CAR ? 15 : 12;
}

export function pintlePitch(instance, tank, context, shot) {
  if (shot) {
    const range = Math.hypot(shot.x - tank.x, shot.y - tank.y);
    if (Number.isFinite(range)) {
      // World pixels above ground at the bore, upper hull or torso.
      const bore = instance.model.pintleHeight * modelScale[KIND.TANK] * (context.visualScale || 1);
      const height = pintleTargetHeight(shot.kind);
      instance.pintlePitchTime = shot.time;
      instance.pintlePitch = Math.min(Math.PI / 6, Math.atan2(bore - height, range));
    }
  }
  // Bridge the 12-tick firing interval, then return smoothly to level.
  const age = context.now - instance.pintlePitchTime;
  if (!(age >= 0 && age < 700)) {
    instance.pintlePitchTime = undefined;
    return 0;
  }
  const t = Math.max(0, (age - 500) / 200);
  return instance.pintlePitch * (1 - t * t * (3 - 2 * t));
}
