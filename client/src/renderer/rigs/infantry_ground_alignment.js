import { KIND } from '../../protocol.js';
import { entityBodyRadius, unitSelectionPadding, INFANTRY_SELECTION_OVAL_FLATTENING, directionalInfantryGroundOffset, infantryTrenchPoseTuning } from '../../config.js';
import { panzerfaustFrameHeading } from './panzerfaust_cardinal_animation.js';

export function isDirectionalInfantryStrip(strip) {
  return Boolean(strip?.riflemanEightAnimation || strip?.mgHumanAnimation
    || strip?.panzerfaustCardinalAnimation || strip?.infantryAnimation
    || usesSwordDiscipleGroundAlignment(strip) || usesBowDiscipleGroundAlignment(strip));
}

// Use the heading of the actual pose, including the Panzerfaust's paged atlas.
export function infantryTrenchFrameTuning(strip, frame, context) {
  if (!context?.occupiedTrench || !strip?.trenchOccupant || !strip.infantryVisualScale) return;
  return infantryTrenchPoseTuning(strip.unit, trenchFrameHeading(strip, frame));
}

function trenchFrameHeading(strip, frame) {
  if (strip.riflemanEightAnimation) {
    const { firingStart, firingFrames } = strip.directional;
    return Math.floor((frame - firingStart) / firingFrames);
  }
  if (strip.infantryAnimation === "machine_gunner") return Math.floor(frame / 16);
  if (strip.panzerfaustCardinalAnimation) return panzerfaustFrameHeading(strip, frame);
}

// Align the source sole when annotated, otherwise the visible lower edge. Authored
// X registration and physical scale remain intact. The common trench sink is
// applied separately from the pose's correction to exposed helmet height.
export function infantryFrameAlignmentY(strip, frame, context = {}) {
  if (!isDirectionalInfantryStrip(strip)) return 0;
  if (context.occupiedTrench) return trenchHelmetAlignmentY(strip, frame);
  if (strip.mgHumanAnimation) {
    const spec = strip.directional;
    if (frame >= spec.firingStart && frame < spec.setupStart) return 0;
    if (frame >= spec.setupStart && (frame - spec.setupStart) % spec.setupFrames >= 2) return 0;
  }
  const bounds = strip.poseGeometry?.frameBounds?.[frame];
  if (!bounds) return 0;
  const pivot = strip.frameOrigins?.[frame]?.[1] ?? strip.frameHeight * strip.anchorY;
  const sole = strip.bowFull16 ? strip.poseGeometry?.soleByFrame?.[frame]?.[1] : null;
  return (pivot - (sole ?? (bounds.y + bounds.height))) * strip.worldScale;
}

// Helmet crown differences at the authored sprite scale, measured against
// the loaded Panzerfaust's occupied aiming pose. Order is S, SSW, SW, …, SSE.
// Use one correction per ready pose so recoil still moves the sprite naturally.
const RIFLE_AIM_LIFT = [9.5, 20, 9, 18, 11, 17.5, 3.5, 17.5, 12, 22, 11.5, 14, 17.5, 12.5, 2, 13.5];
const MG_AIM_LIFT = [1, 7, 4.5, 9, 13, 3.5, 6, 16, 14.5, 15, 2, 12, 19, -2.5, -1, 4];
const MG_PACKED_LIFT = [8.5, 10, 5, 8, 9.5, 15, 8, 19, 18, 18, 10, 11.5, 15, 4.5, -4.5, 3];
const MG_TRENCH_DEPLOYMENT = [1 / 3, 2 / 3, 1, 1];

function trenchHelmetAlignmentY(strip, frame) {
  if (!strip.trenchOccupant || strip.directional?.directionCount !== 16) return 0;
  const visualScale = strip.infantryVisualScale ?? 1;
  const heading = trenchFrameHeading(strip, frame);
  if (strip.riflemanEightAnimation) {
    return (strip.extraTrenchSink ?? 0) - (RIFLE_AIM_LIFT[heading] ?? 0) * visualScale;
  }
  if (strip.infantryAnimation === "machine_gunner") {
    const deployment = MG_TRENCH_DEPLOYMENT[frame % 16 - 12] ?? 0;
    const packed = MG_PACKED_LIFT[heading] ?? 0;
    const aimed = MG_AIM_LIFT[heading] ?? packed;
    return (strip.extraTrenchSink ?? 0) - (packed + (aimed - packed) * deployment) * visualScale;
  }
  return 0;
}

// Helmet heights in projected world pixels at the nominal model scale.
export function infantryModelHelmetHeight(gunner, entrenched, deployment, yaw) {
  if (entrenched) return gunner ? 20 : 12;
  if (!gunner) return 27;
  // The deployed gunner leans forward. Allow for that lean as he turns
  // using his heading, independent of the recoil and leg animations.
  const deployedHeight = 31 + 12 * Math.cos(yaw + 0.18);
  const t = Math.max(0, Math.min(1, deployment));
  return 37 + (deployedHeight - 37) * t * t * (3 - 2 * t);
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
