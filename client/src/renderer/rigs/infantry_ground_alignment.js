import { KIND } from '../../protocol.js';
import { entityBodyRadius, unitSelectionPadding, INFANTRY_SELECTION_OVAL_FLATTENING, directionalInfantryGroundOffset } from '../../config.js';

export function isDirectionalInfantryStrip(strip) {
  return Boolean(strip?.riflemanEightAnimation || strip?.mgHumanAnimation
    || strip?.panzerfaustCardinalAnimation || strip?.infantryAnimation
    || usesSwordDiscipleGroundAlignment(strip) || usesBowDiscipleGroundAlignment(strip));
}

// Align the source sole when annotated, otherwise the visible lower edge. Authored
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
  const sole = strip.bowFull16Candidate ? strip.poseGeometry?.soleByFrame?.[frame]?.[1] : null;
  return (pivot - (sole ?? (bounds.y + bounds.height))) * strip.worldScale;
}

export function infantryGroundAnchor(entity, context = {}, strip = null) {
  let offset = directionalInfantryGroundOffset(entity, context.occupiedTrench, context);
  if (entity.kind === KIND.BOW_NOVICE && usesBowDiscipleGroundAlignment(strip)
      && !context.occupiedTrench && !(Number(entity.occupiedTrenchId) > 0)) {
    const radius = (entityBodyRadius(entity) || 9) + unitSelectionPadding(entity);
    offset = radius * (0.36 + INFANTRY_SELECTION_OVAL_FLATTENING);
  }
  return { x: entity.x, y: entity.y + offset };
}

function usesBowDiscipleGroundAlignment(strip) {
  return strip?.unit === KIND.BOW_NOVICE && strip.bowDiscipleGroundAlignment === true
    && strip.uprightBillboard === true && Boolean(strip.directional);
}

// Sword Disciple sheets use the same visible-lower-edge convention as Riflemen.
export function usesSwordDiscipleGroundAlignment(strip) {
  return strip?.unit === KIND.WARRIOR && strip.uprightBillboard === true && Boolean(strip.directional);
}

// The body is upright but contact ellipses remain on the tilted ground plane.
// Convert the per-frame body translation back to ground Y so feet and contacts move together.
export function infantryGroundShadowAlignmentY(strip, frame, context = {}, mapTiltDegrees = 0) {
  if (!usesSwordDiscipleGroundAlignment(strip)) return 0;
  const yScale = Math.cos((Number.isFinite(mapTiltDegrees) ? mapTiltDegrees : 0) * Math.PI / 180);
  return infantryFrameAlignmentY(strip, frame, context) / Math.max(.01, yScale);
}
