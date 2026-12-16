import { KIND } from '../protocol.js';
import { SCOUT_SIXTEEN_STRIP } from './rigs/scout_sixteen_metadata.js';
import { SCOUT_SHADOW_MODEL } from './rigs/scout_shadow_metadata.js';
import { TANK_EIGHT_STRIP } from './rigs/tank_eight_metadata.js';
import { tankEightDirection } from './rigs/tank_eight_animation.js';
import { TANK_SHADOW_MODEL } from './rigs/tank_shadow_metadata.js';

const TANK_SHADOW_SCALE = 0.9;
const ppu = TANK_EIGHT_STRIP.worldPerMetre * TANK_SHADOW_SCALE;
const parts = TANK_SHADOW_MODEL.parts.map(part => ({
  ...part, center: part.center.map(n => n * ppu), size: part.size.map(n => n * ppu),
}));
const [pivotForward, pivotRight] = TANK_SHADOW_MODEL.rotationPivot.map(n => n * ppu);

// Three boxes replace the one legacy prism only for experimental Tank artwork.
// Use the same discrete heading as the bitmap and rotate the turret about the hull's ring.
export function experimentalTankShadowVolumes(entity) {
  if (entity?.kind === KIND.SCOUT_CAR) {
    const count = SCOUT_SIXTEEN_STRIP.directional.directionCount;
    const facing = -Math.PI / 2 + tankEightDirection(entity.facing, count) * Math.PI * 2 / count;
    return SCOUT_SHADOW_MODEL.parts.map(part => ({
      center: part.center.map(n => n * SCOUT_SIXTEEN_STRIP.worldPerMetre),
      size: part.size.map(n => n * SCOUT_SIXTEEN_STRIP.worldPerMetre),
      yaw: part.yaw, pitch: part.pitch, facing,
    }));
  }
  if (entity?.kind !== KIND.TANK) return null;
  const count = TANK_EIGHT_STRIP.directional.directionCount;
  const body = -Math.PI / 2 + tankEightDirection(entity.facing, count) * Math.PI * 2 / count;
  const weapon = -Math.PI / 2 + tankEightDirection(entity.weaponFacing ?? entity.facing, count) * Math.PI * 2 / count;
  const delta = body - weapon;
  const forward = pivotForward * Math.cos(delta) - pivotRight * Math.sin(delta);
  const right = pivotForward * Math.sin(delta) + pivotRight * Math.cos(delta);
  return parts.map(part => part.group === 'hull'
    ? { center: part.center, size: part.size, yaw: part.yaw, pitch: part.pitch, facing: body }
    : { center: [part.center[0] - pivotForward + forward,
      part.center[1] - pivotRight + right, part.center[2]],
      size: part.size, yaw: part.yaw, pitch: part.pitch, facing: weapon });
}
