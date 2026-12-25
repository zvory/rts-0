import { canFocusBinoculars } from "../config.js";
import { KIND } from "../protocol.js";

export const SETUP_CONVERGENCE_END_TILES = 14;
export const SETUP_PARALLEL_DISTANCE_TILES = 20;
export const SETUP_FULL_FAN_DISTANCE_TILES = 25;
export const SETUP_FULL_FAN_HALF_ANGLE_RAD = Math.PI / 4;
const SETUP_RAY_LENGTH_TILES = 1000;

export function supportWeaponSetupTargets(weapons, rawTarget, tileSize = 32) {
  const list = Array.isArray(weapons) ? weapons : [];
  if (!finitePoint(rawTarget) || !(tileSize > 0)) return literalTargets(list, rawTarget);
  const observers = list.filter((e) => finitePoint(e) && canFocusBinoculars(e));
  if (observers.length && !list.some(e => e?.kind === KIND.ANTI_TANK_GUN)) {
    const cx = observers.reduce((sum,e) => sum + e.x, 0) / observers.length;
    const cy = observers.reduce((sum,e) => sum + e.y, 0) / observers.length;
    const dx = rawTarget.x - cx, dy = rawTarget.y - cy;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.001) return [];
    const forward = Math.atan2(dy, dx);
    const ray = SETUP_RAY_LENGTH_TILES * tileSize;
    return observers.map(({id,x,y}) => {
      const lateral = (y-cy)*Math.cos(forward) - (x-cx)*Math.sin(forward);
      const facing = forward + Math.max(-Math.PI/3, Math.min(Math.PI/3, Math.atan2(lateral, distance)));
      return { id, facing, x: x + ray*Math.cos(facing), y: y + ray*Math.sin(facing) };
    });
  }
  const guns = list.filter((weapon) =>
    weapon?.kind === KIND.ANTI_TANK_GUN &&
    Number.isFinite(weapon.id) &&
    finitePoint(weapon));
  if (guns.length === 0) return literalTargets(list, rawTarget);

  const centroid = guns.reduce((sum, gun) => ({
    x: sum.x + gun.x,
    y: sum.y + gun.y,
  }), { x: 0, y: 0 });
  centroid.x /= guns.length;
  centroid.y /= guns.length;

  const dx = rawTarget.x - centroid.x;
  const dy = rawTarget.y - centroid.y;
  const distance = Math.hypot(dx, dy);
  const convergeEnd = SETUP_CONVERGENCE_END_TILES * tileSize;
  if (distance <= convergeEnd && !observers.length) return literalTargets(list, rawTarget);

  const forwardFacing = Math.atan2(dy, dx);
  const convergence = smoothstep(remap01(
    distance,
    convergeEnd,
    SETUP_PARALLEL_DISTANCE_TILES * tileSize,
  ));
  const fan = smoothstep(remap01(
    distance,
    SETUP_PARALLEL_DISTANCE_TILES * tileSize,
    SETUP_FULL_FAN_DISTANCE_TILES * tileSize,
  ));
  const fanAngleById = rankedFanAngles(guns, forwardFacing);
  const rayLength = SETUP_RAY_LENGTH_TILES * tileSize;

  const targets = list.map((weapon) => {
    if (distance <= convergeEnd || weapon?.kind !== KIND.ANTI_TANK_GUN || !finitePoint(weapon)) {
      return { id: weapon?.id, x: rawTarget.x, y: rawTarget.y };
    }
    const literalFacing = Math.atan2(rawTarget.y - weapon.y, rawTarget.x - weapon.x);
    const parallelFacing = lerpAngle(literalFacing, forwardFacing, convergence);
    const facing = parallelFacing + (fanAngleById.get(weapon.id) || 0) * fan;
    return {
      id: weapon.id,
      x: weapon.x + Math.cos(facing) * rayLength,
      y: weapon.y + Math.sin(facing) * rayLength,
      facing,
    };
  });
  if (observers.length) {
    const ranked = lateralOrder(guns, forwardFacing);
    const byId = new Map(targets.map(target => [target.id, target]));
    lateralOrder(observers, forwardFacing).forEach((observer, index) => {
      const rank = observers.length === 1 ? Math.floor((guns.length - 1) / 2)
        : Math.round(index * (guns.length - 1) / (observers.length - 1));
      const gun = ranked[rank];
      const target = byId.get(gun.id);
      const facing = target.facing ?? Math.atan2(target.y - gun.y, target.x - gun.x);
      Object.assign(byId.get(observer.id), {
        facing, x: observer.x + (target.x - gun.x), y: observer.y + (target.y - gun.y),
      });
    });
  }
  return targets;
}

export function supportWeaponsWithSetupTargets(weapons, rawTarget, tileSize = 32) {
  const targets = supportWeaponSetupTargets(weapons, rawTarget, tileSize);
  const byId = new Map(targets.map((target) => [target.id, target]));
  return (Array.isArray(weapons) ? weapons : []).filter((e) => byId.has(e?.id)).map((weapon) => {
    const target = byId.get(weapon?.id);
    return target ? { ...weapon, setupAimX: target.x, setupAimY: target.y } : weapon;
  });
}

function lateralOrder(guns, forwardFacing) {
  const rightX = -Math.sin(forwardFacing);
  const rightY = Math.cos(forwardFacing);
  return guns.slice().sort((left, right) => {
    const leftProjection = left.x * rightX + left.y * rightY;
    const rightProjection = right.x * rightX + right.y * rightY;
    return leftProjection - rightProjection || left.id - right.id;
  });
}

function rankedFanAngles(guns, forwardFacing) {
  const ranked = lateralOrder(guns, forwardFacing);
  const angles = new Map();
  for (let index = 0; index < ranked.length; index += 1) {
    const normalized = ranked.length === 1 ? 0 : (index / (ranked.length - 1)) * 2 - 1;
    angles.set(ranked[index].id, normalized * SETUP_FULL_FAN_HALF_ANGLE_RAD);
  }
  return angles;
}

function literalTargets(weapons, rawTarget) {
  return weapons.map((weapon) => ({ id: weapon?.id, x: rawTarget?.x, y: rawTarget?.y }));
}

function remap01(value, start, end) {
  if (!(end > start)) return value >= end ? 1 : 0;
  return Math.max(0, Math.min(1, (value - start) / (end - start)));
}

function smoothstep(value) {
  return value * value * (3 - 2 * value);
}

function lerpAngle(from, to, amount) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * amount;
}

function finitePoint(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y);
}
