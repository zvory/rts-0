import { DEFAULT_FACTION_ID, KIND } from "../protocol.js";
import { STATS } from "../config.js";
import { isConstructionScaffold } from "./entity_state.js";

// Coordinates are fractions of the footprint's half-width and half-height.
// Keep the beams pointed out into yards and approaches.
const layouts = {
  [KIND.RESOURCE_DEPOT]: [
    [-0.88, 0.76, 130], [0.88, 0.76, 50],
    [-0.94, -0.52, 198], [0.94, -0.52, -18],
  ],
  [KIND.BARRACKS]: [[-0.65, 0.88, 110], [0.66, 0.88, 70]],
  [KIND.TRAINING_CENTRE]: [[-1.02, 0.42, 158], [0.66, 0.82, 75]],
  [KIND.ENGINEERING_COMPLEX]: [[-0.9, 0.64, 145], [0.9, 0.64, 35], [0.88, -0.76, -54]],
  [KIND.FACTORY]: [[-0.76, 0.94, 82], [0.76, 0.94, 98], [0.98, -0.35, -12]],
  [KIND.STEELWORKS]: [[-0.97, -0.46, 194], [-0.97, 0.5, 156], [0.7, 0.95, 65]],
};

export function collectBuildingFloodlights(scene, entity, tileSize) {
  const layout = layouts[entity.kind];
  if (!layout || (entity.factionId ?? DEFAULT_FACTION_ID) !== DEFAULT_FACTION_ID
    || entity.dead || isConstructionScaffold(entity)) return;

  const { footW, footH } = STATS[entity.kind];
  const halfWidth = footW * tileSize / 2;
  const halfHeight = footH * tileSize / 2;
  for (const [offsetX, offsetY, bearing] of layout) {
    scene.lamps.push({
      x: entity.x + offsetX * halfWidth,
      y: entity.y + offsetY * halfHeight,
      facing: bearing * Math.PI / 180,
      id: entity.id,
      floodlight: true,
    });
  }
}
