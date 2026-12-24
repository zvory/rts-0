import { assert, assertDeepEqual } from "./assertions.mjs";
import { KIND } from "../../client/src/protocol.js";
import { buildCommandCardDescriptors } from "../../client/src/hud_command_card.js";

export function checkRepairCommands(input, worker, rightClickCommands, publishSelectionTestScene) {
  const repairCard = (enabled) => buildCommandCardDescriptors({
    playerId: 1,
    selection: [{ ...worker, abilities: enabled ? [{ ability: "repair", autocastEnabled: true }] : [] }],
  });
  const manual = repairCard(false);
  const automatic = repairCard(true);
  const repair = manual.slots[9];
  assert(repair.hotkey === "R" && repair.intent.target === "repair" && repair.contextIntent.enabled
    && repair.contextIntent.ability === "repair" && repair.contextIntent.unitIds[0] === worker.id,
    "Worker Repair targets on R and toggles autocast on right-click");
  assert(manual.signature !== automatic.signature && automatic.slots[9].cls.includes("autocast-enabled")
    && !automatic.slots[9].contextIntent.enabled, "Worker card reflects authoritative auto-repair");
  for (const kind of [KIND.BARRACKS, KIND.HEALING_SEAL, KIND.RIFLEMAN, KIND.COMMAND_CAR, KIND.ARTILLERY, KIND.TANK, KIND.ROCKET_LAUNCHER, KIND.MORTAR_TEAM, KIND.ANTI_TANK_GUN, KIND.SCOUT_CAR]) for (const queued of [false, true]) {
    const building = { id: 44, owner: 1, kind, x: 240, y: 240, hp: 100, maxHp: 500 };
    input.state.entitiesInterpolated = () => [worker, building];
    publishSelectionTestScene(input);
    rightClickCommands.length = 0;
    input._onRightClick({ x: 240, y: 240 }, { shiftKey: queued });
    if ([KIND.HEALING_SEAL, KIND.RIFLEMAN].includes(kind)) assert(!rightClickCommands.some((command) => command.c === "repair"), "Workers must not repair healing capacity or infantry");
    else assertDeepEqual(rightClickCommands, [{ c: "repair", units: [worker.id], target: 44, ...(queued ? { queued: true } : {}) }],
      "Worker right-click on owned damaged repair targets preserves Shift queueing");
    input.clientIntent = { commandTarget: "repair" };
    rightClickCommands.length = 0;
    const valid = ![KIND.HEALING_SEAL, KIND.RIFLEMAN].includes(kind);
    assert(input._issueTargetedCommand({ x: 240, y: 240 }, { shiftKey: queued }) === valid,
      "Repair targeting rejects invalid targets");
    assertDeepEqual(rightClickCommands, valid ? [{ c: "repair", units: [worker.id], target: 44, ...(queued ? { queued: true } : {}) }] : [],
      "Repair targeting matches right-click and never falls back to moving");
    input.clientIntent = null;
  }
}
