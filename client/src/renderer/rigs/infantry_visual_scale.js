// User-approved directional infantry calibration; simulation sizes remain authoritative.
export const DIRECTIONAL_INFANTRY_VISUAL_SCALE = 0.7;
export function scaleDirectionalInfantryStrip(strip) {
  const scale = DIRECTIONAL_INFANTRY_VISUAL_SCALE;
  const volumes = parts => parts.map(part => ({ ...part,
    center: part.center.map(v => v * scale), size: part.size.map(v => v * scale),
  }));
  return { ...strip, worldScale: strip.worldScale * scale, infantryVisualScale: scale,
    poseGeometry: { ...strip.poseGeometry,
      muzzleByFrame: strip.poseGeometry.muzzleByFrame.map(p => ({ x: p.x * scale, y: p.y * scale })),
    },
    ...(strip.shadowVolumesByFrame ? { shadowVolumesByFrame: strip.shadowVolumesByFrame.map(volumes) } : {}),
  };
}
