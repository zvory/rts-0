import { KIND } from "./protocol.js";

const TWO_PI = Math.PI * 2;

function normalizeAngle(a) {
  let out = (a + Math.PI) % TWO_PI;
  if (out < 0) out += TWO_PI;
  return out - Math.PI;
}

function shortestAngleDelta(from, to) {
  return normalizeAngle(to - from);
}

function lerpAngle(from, to, t) {
  return normalizeAngle(from + shortestAngleDelta(from, to) * t);
}

export function interpolateEntity(entity, prior, alpha) {
  if (!prior || entity.kind === KIND.SHOP_DELIVERY) return { ...entity };
  const next = {
    ...entity,
    x: prior.x + (entity.x - prior.x) * alpha,
    y: prior.y + (entity.y - prior.y) * alpha,
  };
  if (typeof prior.facing === "number" && typeof entity.facing === "number") {
    next.facing = lerpAngle(prior.facing, entity.facing, alpha);
  }
  if (typeof prior.weaponFacing === "number" && typeof entity.weaponFacing === "number") {
    next.weaponFacing = lerpAngle(prior.weaponFacing, entity.weaponFacing, alpha);
  }
  if (typeof prior.commanderFacing === "number" && typeof entity.commanderFacing === "number") {
    next.commanderFacing = lerpAngle(prior.commanderFacing, entity.commanderFacing, alpha);
  }
  return next;
}
