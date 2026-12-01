import { directionalInfantryGroundOffset } from '../../config.js';

export function isDirectionalInfantryStrip(strip) {
  return Boolean(strip?.riflemanEightAnimation || strip?.mgHumanAnimation
    || strip?.panzerfaustCardinalAnimation || strip?.infantryAnimation);
}

// Align the visible lower edge, not the transparent texture rectangle. Authored
// X registration and physical scale remain intact. Trench sinking stays separate.
export function infantryFrameAlignmentY(strip, frame, context = {}) {
  if (!isDirectionalInfantryStrip(strip) || context.occupiedTrench) return 0;
  if (strip.mgHumanAnimation) {
    const spec = strip.directional;
    if (frame >= spec.firingStart && frame < spec.setupStart) return 0;
    if (frame >= spec.setupStart && (frame - spec.setupStart) % spec.setupFrames >= 2) return 0;
  }
  const bounds = strip.poseGeometry?.frameBounds?.[frame];
  if (!bounds) return 0;
  const pivot = strip.frameOrigins?.[frame]?.[1] ?? strip.frameHeight * strip.anchorY;
  return (pivot - bounds.y - bounds.height) * strip.worldScale;
}

export function infantryGroundAnchor(entity, context = {}) {
  return { x: entity.x, y: entity.y + directionalInfantryGroundOffset(entity, context.occupiedTrench, context) };
}
