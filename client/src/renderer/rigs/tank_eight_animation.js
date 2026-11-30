import { WEAPON_KIND } from '../../protocol.js';
import { updateUprightUnitSprite } from '../upright_unit_sprite.js';
import { rigContainerScale } from './animation.js';
import { SCOUT_SHADOW_MODEL } from './scout_shadow_metadata.js';
import { TANK_SHADOW_MODEL } from './tank_shadow_metadata.js';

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
  const recoil = context.recoilWeaponKind === WEAPON_KIND.TANK_CANNON
    ? Math.max(0, Number(context.recoilProgress) || 0) * 1.5 : 0;
  return {
    frame: count + weapon,
    x: (strip.frameWidth * strip.anchorX - pivot[0]) * strip.worldScale
      + forward * (Math.cos(ba) - Math.cos(wa)) - Math.cos(wa) * recoil,
    y: (strip.frameHeight * strip.anchorY - pivot[1]) * strip.worldScale
      + forward * (Math.sin(ba) - Math.sin(wa)) * Math.sin(55 * Math.PI / 180)
      - Math.sin(wa) * Math.sin(55 * Math.PI / 180) * recoil,
  };
}

export function updateTankEightParts(renderer, instance, entity, context) {
  if (!instance.strip.tankDirectionalParts || instance.silhouetteShadow) return;
  const strip = instance.strip;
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
    instance.groundShadow.rotation = -Math.PI / 2 + tankEightDirection(entity.facing, strip.directional.directionCount) * Math.PI * 2 / strip.directional.directionCount;
  }
  const offset = tankEightTurretOffset(strip, entity, context);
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
  updateUprightUnitSprite(renderer, turret);
  const hullTop = strip.poseGeometry.frameBounds[tankEightDirection(entity.facing, strip.directional.directionCount)].y;
  const turretTop = strip.poseGeometry.frameBounds[offset.frame].y;
  instance.visualTopY = entity.y + Math.min(
    (hullTop - strip.anchorY * strip.frameHeight) * strip.worldScale + instance.sprite.y,
    (turretTop - strip.anchorY * strip.frameHeight) * strip.worldScale + offset.y,
  ) * rigContainerScale(context);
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
  return {
    x: entity.x + (muzzle[0] * factor + offset.x
      - (strip.frameWidth * strip.anchorX - pivot[0]) * strip.worldScale) * visualScale,
    y: entity.y + (muzzle[1] * factor + offset.y
      - (strip.frameHeight * strip.anchorY - pivot[1]) * strip.worldScale) * visualScale,
  };
}
