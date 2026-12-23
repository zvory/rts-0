import { CULTIVATORS_FACTION_ID } from "../config.js";
import { KIND } from "../protocol.js";

// Projected roof heights at the model camera elevation, rounded up in world pixels.
// Reserve a second row below health for production or research on producers.
const buildings = Object.freeze({
  [KIND.RESOURCE_DEPOT]: { key: "nexus", roof: 74 },
  [KIND.PORTAL]: { key: KIND.PORTAL, roof: 82 },
  [KIND.TECHNIQUE_LIBRARY]: { key: KIND.TECHNIQUE_LIBRARY, roof: 69 },
  [KIND.SHOP]: { key: KIND.SHOP, roof: 62 },
});

export function cultivatorBuilding(entity) {
  if (entity.kind === KIND.RESOURCE_DEPOT && entity.factionId !== CULTIVATORS_FACTION_ID) return null;
  return Object.hasOwn(buildings, entity.kind) ? buildings[entity.kind] : null;
}
