import { uprightWorldPoint } from '../upright_unit_sprite.js';

// Sample the actual sprite transform at release, including movement since the shot.
export function candidateBowLaunchOrigin(renderer, instance) {
  const strip = instance?.strip;
  if (!strip?.bowFull16Candidate || !instance.container.visible) return null;
  const point = strip.poseGeometry?.bowRestByFrame?.[instance._frameIndex];
  if (!point) return null;
  const { container, sprite } = instance;
  const anchor = { x: container.x, y: container.y };
  const bodyPoint = {
    x: anchor.x + ((point[0] - strip.frameWidth * sprite.anchor.x) * sprite.scale.x + sprite.x) * container.scale.x,
    y: anchor.y + ((point[1] - strip.frameHeight * sprite.anchor.y) * sprite.scale.y + sprite.y) * container.scale.y,
  };
  return uprightWorldPoint(renderer, anchor, bodyPoint);
}
