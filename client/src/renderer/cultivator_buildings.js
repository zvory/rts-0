import { CULTIVATORS_FACTION_ID } from "../config.js";
import { KIND } from "../protocol.js";
import { isConstructionScaffold } from "./entity_state.js";
import { build as nexus } from "./nexus_model.js";
import { build as shop } from "./shop_model.js";
import { build as portal } from "./portal_model.js";
import { build as library } from "./library_model.js";

export const cultivatorBuildings = Object.freeze({
  nexus: withConstruction(nexus),
  [KIND.SHOP]: withConstruction(shop),
  [KIND.PORTAL]: withConstruction(portal),
  [KIND.TECHNIQUE_LIBRARY]: withConstruction(library),
});

export function cultivatorBuildingKey(entity) {
  if (entity.kind === KIND.RESOURCE_DEPOT) {
    return entity.factionId === CULTIVATORS_FACTION_ID ? "nexus" : null;
  }
  return Object.hasOwn(cultivatorBuildings, entity.kind) ? entity.kind : null;
}

// One shared model per kind. Set the complete pose on every submission so
// construction and finished buildings can use the same batch in one frame.
function withConstruction(build) {
  return (T) => {
    const model = build(T);
    const update = model.update;
    model.update = (time, color, entity) => {
      const constructing = isConstructionScaffold(entity);
      model.root.scale.y = constructing ? 0.15 + 0.85 * Math.max(0, entity.buildProgress) : 1;
      update(time, color, entity, constructing);
    };
    return model;
  };
}
