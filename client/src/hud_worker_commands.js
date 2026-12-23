import { KIND } from "./protocol.js";
import { STATS, UPGRADES, workerBuildCardSlotsForFaction, workerBuildablesForFaction } from "./config.js";
import { attackDescriptor, holdDescriptor, moveDescriptor, stopDescriptor } from "./hud_unit_commands.js";

export function workerCommandSlots(ctx, unitIds, factionId, autoRepair) {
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
    {
      id: "worker:repair",
      commandId: "worker.repair",
      kind: "button",
      action: "repair",
      intent: { type: "beginCommandTarget", target: "repair" },
      contextIntent: { type: "setAutocast", ability: "repair", unitIds, enabled: !autoRepair },
      contextHotkeyModifiers: ["alt"],
      icon: "REP",
      label: "Repair",
      title: "Repair an owned vehicle or building for resources. Right-click to toggle auto-repair within 6 tiles while idle.",
      enabled: unitIds.length > 0,
      cls: [ctx.commandTarget === "repair" && "active", autoRepair && "autocast-enabled"].filter(Boolean).join(" "),
    },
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

export function buildRequirementStatus(ctx, definition) {
  const upgrade = definition.upgradeRequires;
  if (upgrade && !(ctx.upgrades || []).includes(upgrade)) {
    return { missingLabel: UPGRADES[upgrade]?.label || upgrade, queued: false };
  }
  const missing = requirementsOf(definition).filter((kind) => !playerHasCompleteKind(ctx, kind));
  if (!missing.length) return { missingLabel: null, queued: false };
  const queued = (ctx.selection || []).some((worker) =>
    worker?.kind === KIND.WORKER && worker.owner === ctx.playerId
    && missing.every((kind) => (worker.orderPlan || []).some((stage) =>
      stage?.kind === "build" && stage.buildingKind === kind
    ))
  );
  return { missingLabel: queued ? null : STATS[missing[0]]?.label || missing[0], queued };
}
