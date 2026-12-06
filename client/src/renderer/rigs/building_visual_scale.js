import { RESOURCE_DEPOT_VISUAL_SCALE } from './resource_depot_visual_scale.js';

// Structural calibration shared by bodies and their independent soil patches.
// The original body/yard registration used four source pixels per world pixel.
export const MILITARY_BUILDING_PIXELS_PER_UNIT = Object.freeze({
  barracks: 178 / 32,
  training_centre: 209 / 32,
  engineering_complex: 351 / 48,
  factory: 347 / 48,
  steelworks: 366 / 48,
});

function militaryBuildingVisualScale(kind) {
  return 4 / (MILITARY_BUILDING_PIXELS_PER_UNIT[kind] ?? 4);
}

// Original yard dimensions resized with their corresponding structural sprites.
// Every kind uses the same procedural material, registration and clipping path.
export const BUILDING_SOIL_SPANS = Object.freeze({
  barracks: 160 * militaryBuildingVisualScale('barracks'),
  training_centre: 176 * militaryBuildingVisualScale('training_centre'),
  factory: 256 * militaryBuildingVisualScale('factory'),
  steelworks: 208 * militaryBuildingVisualScale('steelworks'),
  engineering_complex: 224 * militaryBuildingVisualScale('engineering_complex'),
  resource_depot: 224 * RESOURCE_DEPOT_VISUAL_SCALE / 1.32,
});
