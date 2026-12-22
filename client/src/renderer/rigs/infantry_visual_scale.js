import { DIRECTIONAL_INFANTRY_SIZE_MULTIPLIER, infantrySpriteTuning } from "../../config.js";

// User-approved directional infantry calibration; simulation sizes remain authoritative.
export const DIRECTIONAL_INFANTRY_VISUAL_SCALE = 0.7 * DIRECTIONAL_INFANTRY_SIZE_MULTIPLIER;
// The Lab GLB was calibrated at the enlarged rifleman scale (23.5 world px/m).
// Apply each uniform's own sprite tuning, including after its launcher is spent.
export function infantryModelWorldScale(kind) {
  return (23.5 / 1.15) * infantrySpriteTuning(kind).size;
}

export function scaleDirectionalInfantryStrip(strip, occupiedTrench = false) {
  const tuning = infantrySpriteTuning(strip.unit, occupiedTrench);
  const scale = DIRECTIONAL_INFANTRY_VISUAL_SCALE * tuning.size;
  const volumes = parts => parts.map(part => ({ ...part,
    center: part.center.map(v => v * scale), size: part.size.map(v => v * scale),
  }));
  const brightness = strip.unit === 'machine_gunner' ? 85 : strip.unit === 'panzerfaust' ? 115 : 100;
  const paintBrightness = strip.unit === 'machine_gunner' ? 50 : strip.unit === 'panzerfaust' ? 150 : brightness;
  // The whole-strip adjustment still applies after the fixed and painted layers are composed.
  const teamPaint = strip.teamPaint && paintBrightness !== brightness
    ? { ...strip.teamPaint, brightnessMultiplier: paintBrightness / brightness }
    : strip.teamPaint;
  return { ...strip,
    teamPaint,
    targetColorAdjustment: { ...(strip.targetColorAdjustment || { saturation: 100, hue: 100 }), brightness },
    worldScale: strip.worldScale * scale, infantryVisualScale: scale,
    extraTrenchSink: tuning.sink,
    poseGeometry: { ...strip.poseGeometry,
      muzzleByFrame: strip.poseGeometry.muzzleByFrame.map(p => ({ x: p.x * scale, y: p.y * scale })),
    },
    ...(strip.shadowVolumesByFrame ? { shadowVolumesByFrame: strip.shadowVolumesByFrame.map(volumes) } : {}),
  };
}
