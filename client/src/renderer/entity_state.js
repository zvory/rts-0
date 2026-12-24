import { isBuilding, KIND } from "../protocol.js";

export function isExtractorKind(kind) {
  return kind === KIND.STEEL_MINE || kind === KIND.PUMP_JACK;
}

export function isConstructionScaffold(entity) {
  return isBuilding(entity?.kind) &&
    typeof entity?.buildProgress === "number" &&
    entity.buildProgress < 1;
}

export function buildingProgressStatus(entity) {
  if (isConstructionScaffold(entity)) {
    return { kind: "construction", fraction: entity.buildProgress };
  }
  if (isBuilding(entity?.kind) && typeof entity?.deconstructProgress === "number") {
    return { kind: "deconstruction", fraction: entity.deconstructProgress };
  }
  return null;
}
