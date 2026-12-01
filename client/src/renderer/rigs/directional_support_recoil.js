// Presentation-only kick. The simulation anchor and orders remain unchanged.
export function supportRecoilDistance(strip, context = {}) {
  if (!strip.wholeUnitRecoilPx || !strip.firingWeaponKinds?.includes(context.recoilWeaponKind)) return 0;
  return strip.wholeUnitRecoilPx * Math.max(0, Math.min(1, Number(context.recoilProgress) || 0));
}

export function supportRecoilGroundOffset(strip, frame, context = {}) {
  const kick = supportRecoilDistance(strip, context);
  const direction = strip.frameDirections?.[frame];
  if (!kick || !Number.isFinite(direction)) return {x:0,y:0};
  const angle = strip.directional.firstFacing + direction * Math.PI * 2 / strip.directional.directionCount;
  return {x:-Math.cos(angle)*kick,y:-Math.sin(angle)*kick};
}

export function supportRecoilOffset(strip, frame, context = {}) {
  const point=supportRecoilGroundOffset(strip,frame,context);
  return {x:point.x,y:point.y*Math.sin(55*Math.PI/180)};
}
