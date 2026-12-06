// Fit the structural alpha silhouette (top at source y=8, ground anchor y=192)
// into the legacy 128px footprint without moving its ground anchor. Shadows and
// support contacts inherit the same model scale; the soil yard follows the same relative resize.
export const RESOURCE_DEPOT_VISUAL_SCALE = 384 / (2 * (192 - 8));
export const RESOURCE_DEPOT_MODEL_SCALE = RESOURCE_DEPOT_VISUAL_SCALE / 1.1;

// The baked yard was authored for the previous 1.32 body registration.
export const RESOURCE_DEPOT_SOIL_SCALE = RESOURCE_DEPOT_VISUAL_SCALE / 1.32;
