// Structural calibration shared by bodies and their independent soil patches.
// The original body/yard registration used four source pixels per world pixel.
export const MILITARY_BUILDING_PIXELS_PER_UNIT = Object.freeze({
  barracks: 178 / 32,
  training_centre: 209 / 32,
  engineering_complex: 351 / 48,
  factory: 347 / 48,
  steelworks: 366 / 48,
});

export function militaryBuildingVisualScale(kind) {
  return 4 / (MILITARY_BUILDING_PIXELS_PER_UNIT[kind] ?? 4);
}
