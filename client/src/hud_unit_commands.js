import { canFocusBinoculars } from "./config.js";
import { KIND } from "./protocol.js";

export function moveDescriptor(ctx, unitIds) {
  return {
    id: "unit:move",
    commandId: "unit.move",
    kind: "button",
    action: "move",
    intent: { type: "beginCommandTarget", target: "move" },
    icon: "MV",
    label: "Move",
    title: "Move to a target point",
    enabled: unitIds.length > 0,
    cls: ctx.commandTarget === "move" ? "active" : "",
  };
}

export function attackDescriptor(ctx, unitIds) {
  return {
    id: "unit:attack",
    commandId: "unit.attack",
    kind: "button",
    action: "attack",
    intent: { type: "beginCommandTarget", target: "attack" },
    icon: "ATG",
    label: "Attack",
    title: "Attack a target or attack-move to a point",
    enabled: unitIds.length > 0,
    cls: ctx.commandTarget === "attack" ? "active" : "",
  };
}

export function holdDescriptor(unitIds) {
  return {
    id: "unit:hold",
    commandId: "unit.holdPosition",
    kind: "button",
    action: "holdPosition",
    intent: { type: "holdPosition", unitIds },
    icon: "HLD",
    label: "Hold",
    title: "Hold position",
    enabled: unitIds.length > 0,
  };
}

export function stopDescriptor(unitIds) {
  return {
    id: "unit:stop",
    commandId: "unit.stop",
    kind: "button",
    action: "stop",
    intent: { type: "stop", unitIds },
    icon: "STP",
    label: "Stop",
    title: "Stop current orders",
    enabled: unitIds.length > 0,
  };
}

export function pointTanksDescriptor(ctx) {
  return {
    id: "unit:point", commandId: "unit.pointTanks", kind: "button",
    action: "pointTanks", intent: { type: "beginCommandTarget", target: "pointTanks" },
    icon: "PNT", label: "Point", enabled: true,
    title: "Stop and turn tank hulls to one shared heading toward the cursor",
    cls: ctx.commandTarget === "pointTanks" ? "active" : "",
  };
}

export function setupSupportWeaponDescriptor(ctx, setupWeapons) {
  const observers = setupWeapons.some(canFocusBinoculars);
  const paired = observers && setupWeapons.some((e) => e.kind === KIND.ANTI_TANK_GUN);
  const focus = observers && !paired;
  return {
    id: "unit:setup",
    commandId: "unit.setupSupportWeapon",
    kind: "button",
    action: "setupAntiTankGuns",
    intent: { type: "beginCommandTarget", target: "setupAntiTankGuns" },
    icon: focus ? "BI" : "SET",
    label: focus ? "Binoculars" : "Set Up",
    title: paired ? "Aim guns and binoculars together. Aim farther to widen the fan. Shift queues." : focus ? "Aim a 28-tile, 30° cone. Nearer spreads the fan. Shift queues. Stop lowers. Allow 1s each way." : "Set up selected support weapons toward a target point",
    enabled: true,
    cls: ctx.commandTarget === "setupAntiTankGuns" ? "active" : "",
  };
}
