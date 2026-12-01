// User requested 25 percent smaller generated AT guns. Keep source pixels and
// texture-space pivots/bounds intact; scale every world-space attachment together.
export const AT_GUN_VISUAL_SCALE = 0.75;

export function scaleAntiTankStrip(strip, factor = AT_GUN_VISUAL_SCALE) {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid AT visual scale');
  const contact = point => ({...point, x: point.x * factor, y: point.y * factor,
    rx: point.rx * factor, ry: point.ry * factor});
  return {...strip,
    worldScale: strip.worldScale * factor,
    wholeUnitRecoilPx: strip.wholeUnitRecoilPx * factor,
    poseGeometry: {...strip.poseGeometry,
      muzzleByFrame: strip.poseGeometry.muzzleByFrame.map(point => ({...point,
        x: point.x * factor, y: point.y * factor})),
    },
    shadowVolumesByFrame: strip.shadowVolumesByFrame.map(parts => parts.map(part => ({...part,
      center: part.center.map(value => value * factor),
      size: part.size.map(value => value * factor),
    }))),
    ...(strip.groundContactPoints ? {groundContactPoints: strip.groundContactPoints.map(contact)} : {}),
    ...(strip.groundContactPointsByFrame ? {groundContactPointsByFrame: strip.groundContactPointsByFrame.map(points => points.map(contact))} : {}),
  };
}
