import { KIND } from "./protocol.js";
import { STATS, workerBuildCardSlotsForFaction, workerBuildablesForFaction } from "./config.js";
import { attackDescriptor, holdDescriptor, moveDescriptor, stopDescriptor } from "./hud_unit_commands.js";

export function workerCommandSlots(ctx, unitIds, factionId) {
  return [
    moveDescriptor(ctx, unitIds),
    holdDescriptor(unitIds),
    null,
    attackDescriptor(ctx, unitIds),
    stopDescriptor(unitIds),
    null,
    {
      id: "worker:build-menu",
      commandId: "worker.buildMenu",
      kind: "button",
      action: "openWorkerBuildMenu",
      intent: { type: "openWorkerBuildMenu" },
      icon: "BLD",
      label: "Build",
      title: "Open worker build menu",
      enabled: unitIds.length > 0,
    },
    workerBuildCardSlotsForFaction(factionId, true).some((kind) =>
      workerBuildablesForFaction(factionId).includes(kind)) ? {
      id: "worker:advanced-build-menu",
      commandId: "worker.advancedBuildMenu",
      kind: "button",
      action: "openWorkerBuildMenu",
      intent: { type: "openWorkerBuildMenu", advanced: true },
      icon: "ADV",
      label: "Advanced Build",
      title: "Open advanced worker build menu",
      enabled: unitIds.length > 0,
    } : null,
    null,
  ];
}

export function requirementsOf(definition) {
  const requirement = definition?.requires ?? definition?.techRequirement;
  if (!requirement) return [];
  return Array.isArray(requirement) ? requirement : [requirement];
}

export function playerHasCompleteKind(ctx, kind) {
  return typeof ctx.playerHasCompleteKind === "function" && ctx.playerHasCompleteKind(kind);
}

export function buildRequirementsAvailable(ctx, kind) {
  if (STATS[kind]?.upgradeRequires && !(ctx.upgrades || []).includes(STATS[kind].upgradeRequires)) return false;
  const required = requirementsOf(STATS[kind]);
  if (required.every((req) => playerHasCompleteKind(ctx, req))) return true;
  return (ctx.selection || []).some((worker) => {
    if (worker?.kind !== KIND.WORKER || worker.owner !== ctx.playerId) return false;
    const available = new Set(required.filter((req) => playerHasCompleteKind(ctx, req)));
    for (const stage of worker.orderPlan || []) {
      if (stage?.kind === "build" && STATS[stage.buildingKind]) {
        available.add(stage.buildingKind);
      }
    }
    return required.every((req) => available.has(req));
  });
}
