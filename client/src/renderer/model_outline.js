import { KIND } from "../protocol.js";

// World pixels relative to the rendered foot, before visual scale. Keep the
// direct target on the body and let the input layer add a forgiving margin.
const standing = [14, 39, 6];
const trench = [18, 26, 12];
const mounted = [24, 35, 16];
const bodies = {
  [KIND.WORKER]: [18, 36, 8],
  [KIND.PANZERFAUST]: [16, 41, 6],
  [KIND.MACHINE_GUNNER]: [16, 41, 6],
  [KIND.WARRIOR]: [16, 41, 7],
  [KIND.BOW_NOVICE]: [17, 44, 7],
  [KIND.WIND_ADEPT]: [20, 48, 8],
  [KIND.MAGIC_ADEPT]: [21, 51, 8],
  [KIND.WAR_ADEPT]: [24, 57, 10],
  [KIND.MORTAR_TEAM]: [21, 20, 17],
  [KIND.SCOUT_PLANE]: [38, 49, 18],
};

// Half length, half width and height above the chassis. Enclose the turned
// hull, ignoring small attachments and independently rotating turrets.
const hulls = {
  [KIND.TANK]: [39, 22, 12],
  [KIND.ROCKET_LAUNCHER]: [35, 16, 18],
  [KIND.SCOUT_CAR]: [27, 14, 12],
  [KIND.COMMAND_CAR]: [23, 13, 11],
  [KIND.ANTI_TANK_GUN]: [43, 24, 14],
  [KIND.ARTILLERY]: [47, 25, 18],
};

export function recordModelOutline(renderer, entity, instance, facing, entrenched = false, deployed = false) {
  if (!renderer._modelOutlines || entity.shotReveal || entity.visionOnly) return;
  const { x, y, scale } = instance.container;
  const s = scale.x;
  const hull = hulls[entity.kind];
  let halfWidth, above, below;
  if (hull) {
    const [length, width, height] = hull;
    const c = Math.abs(Math.cos(facing)), t = Math.abs(Math.sin(facing));
    halfWidth = length * c + width * t;
    // The model camera foreshortens ground distances along the vertical axis.
    below = (length * t + width * c) * 0.72;
    above = below + height;
  } else {
    [halfWidth, above, below] = entrenched ? trench : deployed ? mounted : bodies[entity.kind] ?? standing;
  }
  renderer._modelOutlines.set(entity.id, [x, y, halfWidth * s, above * s, below * s]);
}
