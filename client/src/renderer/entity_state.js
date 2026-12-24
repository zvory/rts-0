import { isBuilding, KIND } from "../protocol.js";

export function isExtractorKind(kind) {
  return kind === KIND.STEEL_MINE || kind === KIND.PUMP_JACK;
}

export function isConstructionScaffold(entity) {
  return typeof entity?.buildProgress === "number" &&
    entity.buildProgress < 1 && isBuilding(entity.kind);
}

export function buildingProgressStatus(entity) {
  if (isConstructionScaffold(entity)) {
    return { kind: "construction", fraction: entity.buildProgress };
  }
  if (typeof entity?.deconstructProgress === "number" && isBuilding(entity.kind)) {
    return { kind: "deconstruction", fraction: entity.deconstructProgress };
  }
  return null;
}
