import { WEAPON_KIND } from '../../protocol.js';
import { updateUprightUnitSprite } from '../upright_unit_sprite.js';
import { rigContainerScale } from './animation.js';
import { SCOUT_SHADOW_MODEL } from './scout_shadow_metadata.js';
import { TANK_SHADOW_MODEL } from './tank_shadow_metadata.js';

const GROUND_Y_PROJECTION = Math.sin(55 * Math.PI / 180);
const TURRET_RECOIL_PX = 3;
const RECOIL_PITCH_SLOPE = 0.07;
const RECOIL_PIVOT_BEHIND_PX = 18;

function cannonRecoil(context) {
  return context?.recoilWeaponKind === WEAPON_KIND.TANK_CANNON
    ? Math.max(0, Number(context.recoilProgress) || 0) : 0;
}

function tankRecoilRock(strip, weaponAngle, context) {
  const progress = strip.unit === 'tank' ? cannonRecoil(context) : 0;
  if (!progress) return null;
  const slope = RECOIL_PITCH_SLOPE * progress;
  const shear = -slope * Math.cos(weaponAngle);
  const yScale = 1 - slope * Math.sin(weaponAngle) / GROUND_Y_PROJECTION;
  // Keep the ground point behind the tank fixed as the front of the sprite lifts.
  const lift = slope * RECOIL_PIVOT_BEHIND_PX;
  return { shear, yScale, transformY: (x, y) => yScale * y + shear * x - lift };
}

function updateRockingSprite(renderer, instance, rock) {
  updateUprightUnitSprite(renderer, instance, rock?.transformY);
  const { sprite, strip } = instance;
  if (strip.unit !== 'tank') return;
  // Apply the same affine pose on flat views, where Pixi draws the sprite directly.
  sprite.skew.y = rock ? Math.atan(rock.shear) : 0;
  if (rock) {
    sprite.position.set(sprite.x, rock.transformY(sprite.x, sprite.y));
    sprite.scale.set(strip.worldScale * Math.hypot(1, rock.shear), strip.worldScale * rock.yScale);
  }
}

function spriteTop(strip, frame, x, y, rock) {
  const bounds = strip.poseGeometry.frameBounds[frame];
  const top = (bounds.y - strip.anchorY * strip.frameHeight) * strip.worldScale + y;
  if (!rock) return top;
  const edge = bounds.x + (rock.shear < 0 ? bounds.width : 0);
  return rock.transformY((edge - strip.anchorX * strip.frameWidth) * strip.worldScale + x, top);
}

export function tankEightDirection(angle, count = 8) {
  const facing = Number.isFinite(angle) ? angle : 0;
  return ((Math.round((facing + Math.PI / 2) / (Math.PI * 2 / count)) % count) + count) % count;
}

export function tankEightTurretOffset(strip, entity, context = {}) {
  const count = strip.directional.directionCount;
  const body = tankEightDirection(entity.facing, count);
  const weapon = tankEightDirection(entity.weaponFacing ?? entity.facing, count);
  const ba = -Math.PI / 2 + body * Math.PI * 2 / count;
  const wa = -Math.PI / 2 + weapon * Math.PI * 2 / count;
  const pivot = strip.frameOrigins[count + weapon];
  const forward = strip.rotationPivot[0] * strip.worldPerMetre;
  const recoil = strip.unit === 'tank' ? (context.tankTurretRecoilProgress ?? cannonRecoil(context)) * TURRET_RECOIL_PX : 0;
  return {
    frame: count + weapon,
    x: (strip.frameWidth * strip.anchorX - pivot[0]) * strip.worldScale
      + forward * (Math.cos(ba) - Math.cos(wa)) - Math.cos(wa) * recoil,
    y: (strip.frameHeight * strip.anchorY - pivot[1]) * strip.worldScale
      + forward * (Math.sin(ba) - Math.sin(wa)) * GROUND_Y_PROJECTION
      - Math.sin(wa) * GROUND_Y_PROJECTION * recoil,
  };
}

export function updateTankEightParts(renderer, instance, entity, context) {
  const strip = instance.strip;
  const count = strip.directional.directionCount;
  const body = tankEightDirection(entity.facing, count);
  if (instance.groundShadow) {
    const hull = strip.unit==='scout_car' ? SCOUT_SHADOW_MODEL.contact : TANK_SHADOW_MODEL.parts[0];
    if (instance.tankContactScale !== strip.worldPerMetre) {
      instance.groundShadow.clear().ellipse(0, 0,
        hull.size[0] * strip.worldPerMetre / 2,
        hull.size[1] * strip.worldPerMetre / 2).fill({ color: 0, alpha: 0.2 });
      instance.groundShadow.position.set(hull.center[0] * strip.worldPerMetre,
        hull.center[1] * strip.worldPerMetre);
      instance.tankContactScale = strip.worldPerMetre;
    }
    instance.groundShadow.rotation = -Math.PI / 2 + body * Math.PI * 2 / count;
  }
  const offset = tankEightTurretOffset(strip, entity, context);
  const weaponAngle = -Math.PI / 2 + (offset.frame - count) * Math.PI * 2 / count;
  const rock = tankRecoilRock(strip, weaponAngle, context);
  const hullTop = spriteTop(strip, body, instance.sprite.x, instance.sprite.y, rock);
  const turretTop = spriteTop(strip, offset.frame, offset.x, offset.y, rock);
  instance.visualTopY = entity.y + Math.min(hullTop, turretTop) * rigContainerScale(context);
  updateRockingSprite(renderer, instance, rock);
  if (!instance.tankTurret) {
    const sprite = instance._pixiFactory.createSprite(instance.frameTextures[offset.frame]);
    sprite.anchor.set(strip.anchorX, strip.anchorY);
    instance.container.addChild(sprite);
    instance.tankTurret = { container: instance.container, sprite, strip, silhouetteShadow: false };
  }
  const turret = instance.tankTurret;
  turret.sprite.texture = instance.frameTextures[offset.frame];
  turret.sprite.scale.set(strip.worldScale);
  turret.sprite.position.set(offset.x, offset.y);
  turret.sprite.tint = instance.sprite.tint;
  turret.sprite.visible = true;
  updateRockingSprite(renderer, turret, rock);
}

export function destroyTankEightParts(instance) {
  if (!instance.tankTurret) return;
  instance.tankTurret.sprite.destroy({ texture: false, textureSource: false });
  instance.tankTurret.uprightMesh?.destroy({ children: true, texture: false, textureSource: false });
  instance.tankTurret = null;
}

export function tankEightMuzzle(strip, entity, weaponKind, visualScale = 1, context = {}) {
  const count = strip.directional.directionCount;
  const weapon = tankEightDirection(entity.weaponFacing ?? entity.facing, count);
  const offset = tankEightTurretOffset(strip, entity, context);
  const pivot = strip.frameOrigins[offset.frame];
  // Coax feedback stays near the mantlet; cannon feedback uses the tube tip.
  const factor = weaponKind === WEAPON_KIND.TANK_COAX ? 0.55 : 1;
  const muzzle = strip.muzzleOffsets[weapon];
  const x = muzzle[0] * factor + offset.x - (strip.frameWidth * strip.anchorX - pivot[0]) * strip.worldScale;
  const y = muzzle[1] * factor + offset.y - (strip.frameHeight * strip.anchorY - pivot[1]) * strip.worldScale;
  const rock = tankRecoilRock(strip, -Math.PI / 2 + weapon * Math.PI * 2 / count, context);
  return {
    x: entity.x + x * visualScale,
    y: entity.y + (rock ? rock.transformY(x, y) : y) * visualScale,
  };
}
