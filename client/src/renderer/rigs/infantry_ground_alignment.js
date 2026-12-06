import { directionalInfantryGroundOffset } from '../../config.js';

export function isDirectionalInfantryStrip(strip) {
  return Boolean(strip?.riflemanEightAnimation || strip?.mgHumanAnimation
    || strip?.panzerfaustCardinalAnimation || strip?.infantryAnimation
    || usesSwordDiscipleGroundAlignment(strip));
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

// Sword Disciple sheets use the same visible-lower-edge convention as Riflemen.
// The Bow Disciple Lab hold explicitly opts in; classic warrior/bow art stays unchanged.
export function usesSwordDiscipleGroundAlignment(strip) {
  return (strip?.unit === 'warrior' || strip?.bowDiscipleGroundAlignment === true)
    && strip.uprightBillboard === true && Boolean(strip.directional);
}

// The body is upright but contact ellipses remain on the tilted ground plane.
// Convert the per-frame body translation back to ground Y so feet and contacts move together.
export function infantryGroundShadowAlignmentY(strip, frame, context = {}, mapTiltDegrees = 0) {
  if (!usesSwordDiscipleGroundAlignment(strip)) return 0;
  const yScale = Math.cos((Number.isFinite(mapTiltDegrees) ? mapTiltDegrees : 0) * Math.PI / 180);
  return infantryFrameAlignmentY(strip, frame, context) / Math.max(.01, yScale);
}
