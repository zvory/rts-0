import { STATE } from '../../protocol.js';
import { unitLoopFrame } from './unit_animation_timing.js';

export function bowFull16CandidatePose(entity, context, directional) {
  const moving = context.frameStripMoving ?? (entity.state === STATE.MOVE);
  const aiming = !moving && (entity.targetId != null || entity.state === STATE.ATTACK);
  const firing = !moving && context.recoilProgress > 0;
  const facing = (aiming || firing) && Number.isFinite(entity.weaponFacing)
    ? entity.weaponFacing
    : Number.isFinite(entity.facing) ? entity.facing : 0;
  const { directionCount, firstFacing } = directional;
  const index = Math.round((facing - firstFacing) / (2 * Math.PI) * directionCount);
  const heading = ((index % directionCount) + directionCount) % directionCount;
  return { heading, moving, aiming, firing };
}

// The draw and release clock is visual. Shot feedback never delays arrows or damage.
export function bowFull16CandidateFrame(instance, entity, context = {}, strip = instance.strip) {
  const now = Number(context.now) || 0;
  const { heading, moving, aiming, firing } = bowFull16CandidatePose(entity, context, strip.directional);
  const direction = Math.max(0, strip.directional.storedDirections.indexOf(heading));
  let phase = 0;
  if (moving) {
    phase = 1 + unitLoopFrame(entity, now, 1000 / strip.fps, 4);
    instance.bowDrawStartedAt = null;
  } else if (firing) {
    phase = (context.recoilPhase ?? 0) < 0.45 ? 8 : 9;
    instance.bowDrawStartedAt = now;
  } else if (aiming) {
    if (instance.bowTarget !== entity.targetId || !Number.isFinite(instance.bowDrawStartedAt)) {
      instance.bowDrawStartedAt = now;
    }
    phase = 5 + Math.min(2, Math.floor(Math.max(0, now - instance.bowDrawStartedAt) / 240));
  } else {
    instance.bowDrawStartedAt = null;
  }
  instance.bowTarget = entity.targetId;
  return direction * 10 + phase;
}
