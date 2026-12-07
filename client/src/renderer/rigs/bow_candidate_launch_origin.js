import { frameStripSpriteOffset } from './frame_strip_runtime.js';
import { uprightWorldPoint } from '../upright_unit_sprite.js';

// Freeze this point per shot in the projectile renderer. Later movement/turning
// must never drag an arrow already in flight along with the unit.
export function candidateBowLaunchOrigin(renderer, instance, flash) {
  const strip = instance?.strip;
  if (!strip?.bowFull16Candidate) return null;
  const frame = instance._frameIndex;
  const point = strip.poseGeometry?.bowRestByFrame?.[frame];
  if (!point) return null;
  const scale = instance.container.scale.x;
  const offset = frameStripSpriteOffset(strip, frame);
  const anchor = { x: flash.daoOrigin.x,
    y: flash.daoOrigin.y + instance.groundOffsetY };
  const bodyPoint = {
    x: anchor.x + ((point[0] - strip.frameWidth * strip.anchorX) * strip.worldScale + offset.x) * scale,
    y: anchor.y + ((point[1] - strip.frameHeight * strip.anchorY) * strip.worldScale + offset.y) * scale,
  };
  return uprightWorldPoint(renderer, anchor, bodyPoint);
}
