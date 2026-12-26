// tests/client_contracts/protocol_contracts.mjs
// Domain contract assertions imported by ../client_contracts.mjs.

import { MAX_COMPACT_ORDER_PLAN } from "../../client/src/protocol_constants.js";
import {
  assert,
  assertApprox,
  assertDeepEqual,
  assertThrows,
} from "./assertions.mjs";
import {
  assertMalformedBinaryRejected,
  fixtureSnapshotFrames,
  runSnapshotCodecBakeoff,
} from "../../scripts/snapshot-codec-bakeoff.mjs";
import {
  ANTI_TANK_GUN_DEPLOYED_RANGE_TILES,
  ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
  ARTILLERY_SHELL_DELAY_TICKS,
} from "../../client/src/config.js";
import {
  COMPACT_SNAPSHOT_VERSION,
  SNAPSHOT_CODEC,
  SNAPSHOT_CODEC_VERSION,
  SNAPSHOT_FRAME_KIND,
  PREDICTION_PROTOCOL_VERSION,
  ABILITY,
  ABILITY_CODE,
  ABILITY_OBJECT_KIND,
  ABILITY_OBJECT_KIND_CODE,
  EVENT,
  EVENT_CODE,
  KIND,
  KIND_CODE,
  NOTICE_SEVERITY,
  ORDER_STAGE,
  ORDER_STAGE_CODE,
  SETUP,
  SETUP_CODE,
  STATE,
  STATE_CODE,
  UPGRADE,
  UPGRADE_CODE,
  WEAPON_KIND,
  WEAPON_KIND_CODE,
  cmd,
  decodeServerMessage,
  liveResumeCountdownFromWire,
  parseServerFrame,
  msg,
} from "../../client/src/protocol.js";

import { messagePackSnapshotFrame } from "./snapshot_frame_helpers.mjs";

assert(
  liveResumeCountdownFromWire({
    durationMs: undefined,
    remainingMs: Infinity,
    words: ["Drei!"],
  }) === null,
  "live resume countdown rejects non-finite timing fields",
);

assert(
  liveResumeCountdownFromWire({ durationMs: 13000, remainingMs: 12500, setupDurationMs: 10000, words: ["Drei!", "Zwei!", "Eins!"] })?.setupDurationMs === 10000,
  "live resume countdown preserves authoritative setup duration",
);
assert(
  liveResumeCountdownFromWire({ durationMs: 13000, remainingMs: 12500, setupDurationMs: 13000, words: ["Drei!"] }) === null,
  "live resume setup must leave time for the final countdown",
);

// ---------------------------------------------------------------------------
// Protocol
// ---------------------------------------------------------------------------
{
  const decoded = decodeServerMessage({
    t: "snapshot",
    v: COMPACT_SNAPSHOT_VERSION,
    s: [42, 100, 25, 3, 10],
    ab: [true, 250, 150],
    gr: 17,
    gd: [12, [[
      901,
      "infantry",
      KIND_CODE[KIND.RIFLEMAN],
      256,
      288,
      2,
      77,
      0.2,
      null,
      null,
    ]], [[44, [[1024, 1152, 0], [1088, 1152, 4096]]],
      [45, [[64, 64, 0], [128, 64, 0]], KIND.ROCKET_LAUNCHER]]],
    n: [0, 0, 0, 0, 0, PREDICTION_PROTOCOL_VERSION, 7, 42],
    e: [
      [
        1,
        1,
        KIND_CODE[KIND.WORKER],
        10,
        20,
        40,
        40,
        STATE_CODE[STATE.GATHER],
        1.5,
        1.75,
        null,
        null,
        null,
        null,
        200,
        9,
        null,
        null,
        null,
        null,
        null,
        [
          [ORDER_STAGE_CODE[ORDER_STAGE.MOVE], 96, 112],
          [ORDER_STAGE_CODE[ORDER_STAGE.SETUP_ANTI_TANK_GUNS], 128, 160],
          [ORDER_STAGE_CODE[ORDER_STAGE.CHARGE], 176, 208],
          [ORDER_STAGE_CODE[ORDER_STAGE.SMOKE], 192, 224],
          [ORDER_STAGE_CODE[ORDER_STAGE.POINT_FIRE], 320, 352],
          [ORDER_STAGE_CODE[ORDER_STAGE.BUILD], 384, 352, KIND_CODE[KIND.TRAINING_CENTRE]],
        ],
        87,
        [[ABILITY_CODE[ABILITY.CHARGE], 87, 2, null, 77, 45, null, 90, 45]],
        66,
        true,
        [[[112, 128], [144, 160]], [192, 224], 12, 2, 1, 2],
      ],
      [
        2,
        1,
        KIND_CODE[KIND.MACHINE_GUNNER],
        30,
        40,
        55,
        55,
        STATE_CODE[STATE.ATTACK],
        null,
        0.3,
        null,
        null,
        null,
        null,
        null,
        7,
        SETUP_CODE[SETUP.DEPLOYED],
      ],
      [
        3,
        1,
        KIND_CODE[KIND.RESOURCE_DEPOT],
        100,
        120,
        450,
        500,
        STATE_CODE[STATE.TRAIN],
        null,
        null,
        KIND_CODE[KIND.WORKER],
        0.25,
        2,
        0.75,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        true,
        null,
        null,
        null,
        null,
        true,
        null,
        [KIND_CODE[KIND.WORKER], KIND_CODE[KIND.SCOUT_CAR]],
        true,
        null,
        null,
        [UPGRADE_CODE[UPGRADE.ANTI_TANK_GUN_UNLOCK], UPGRADE_CODE[UPGRADE.ARTILLERY_UNLOCK]],
      ],
      [
        4,
        2,
        KIND_CODE[KIND.TANK_TRAP],
        140,
        150,
        150,
        150,
        STATE_CODE[STATE.IDLE],
        ...Array(21).fill(null),
        false,
        0.4,
        9.5,
        80,
      ],
      [
        5,
        1,
        KIND_CODE[KIND.SCOUT_PLANE],
        160,
        170,
        40,
        40,
        STATE_CODE[STATE.IDLE],
        ...Array(25).fill(null),
        [[512, 544], 74],
      ],
      [
        6,
        1,
        KIND_CODE[KIND.RIFLEMAN],
        180,
        190,
        45,
        45,
        STATE_CODE[STATE.IDLE],
        ...Array(27).fill(null),
        true,
        ...Array(5).fill(null),
        0.6,
        3,
      ],
      [
        7,
        1,
        KIND_CODE[KIND.COMMAND_CAR],
        220,
        230,
        150,
        150,
        STATE_CODE[STATE.IDLE],
        ...Array(30).fill(null),
        120,
      ],
      [
        8,
        1,
        KIND_CODE[KIND.PUMP_JACK],
        260,
        270,
        50,
        50,
        STATE_CODE[STATE.IDLE],
        ...Array(31).fill(null),
        false,
      ],
    ],
    r: [[200, 1498]],
    sm: [[50, 320, 352, 2, 120]],
    ao: [
      [
        60,
        1,
        ABILITY_CODE[ABILITY.EKAT_TELEPORT],
        ABILITY_OBJECT_KIND_CODE[ABILITY_OBJECT_KIND.RETURN_MARKER],
        384,
        416,
        90,
        7,
        [45, null, 14, null, null, null, null, null],
      ],
    ],
    tr: [[80, 448, 480, 0.375]],
    wc: [1024, 2048],
    u: [1, UPGRADE_CODE[UPGRADE.ARTILLERY_UNLOCK], UPGRADE_CODE[UPGRADE.PANZERFAUSTS]],
    fg: [1, 2, 3, 1],
    eg: [1, 3, 2, 1],
    ev: [
      [EVENT_CODE[EVENT.ATTACK], 1, 7],
      [EVENT_CODE[EVENT.MISS], 22],
      [EVENT_CODE[EVENT.MISS], 7],
      [EVENT_CODE[EVENT.DEATH], 200, 64, 96, KIND_CODE[KIND.STEEL]],
      [EVENT_CODE[EVENT.BUILD], 3, KIND_CODE[KIND.RESOURCE_DEPOT]],
      [EVENT_CODE[EVENT.NOTICE], "Not enough steel"],
      [EVENT_CODE[EVENT.NOTICE], "alert:under_attack", 3, 512, 768],
      [EVENT_CODE[EVENT.MORTAR_LAUNCH], 9, [256, 272], [320, 352], 1.5, 68],
      [EVENT_CODE[EVENT.MORTAR_LAUNCH], 10, [256, 300], [448, 480], 2, 36, true],
      [EVENT_CODE[EVENT.ARTILLERY_TARGET], 10, [320, 352], 3, ARTILLERY_SHELL_DELAY_TICKS],
      [EVENT_CODE[EVENT.ARTILLERY_INCOMING], 324, 356, ARTILLERY_SHELL_DELAY_TICKS],
      [EVENT_CODE[EVENT.ARTILLERY_FIRING], 1, 288, 304, 0.25],
      [EVENT_CODE[EVENT.ARTILLERY_IMPACT], 336, 368, 3],
      [EVENT_CODE[EVENT.PANZERFAUST_LAUNCH], 11, [360, 384], [416, 384], 15],
      [EVENT_CODE[EVENT.PANZERFAUST_IMPACT], 416, 384],
      [EVENT_CODE[EVENT.MORTAR_IMPACT], 448, 480, 2, true],
      [EVENT_CODE[EVENT.MORTAR_IMPACT], 512, 544, 2, null, null, true],
    ],
  });

  assert(decoded.t === "snapshot", "compact snapshot keeps the semantic tag");
  assert(decoded.upgrades[0] === UPGRADE.METHAMPHETAMINES, "compact upgrades decode");
  assert(decoded.upgrades[1] === UPGRADE.ARTILLERY_UNLOCK, "compact artillery upgrade decodes");
  assert(decoded.upgrades[2] === UPGRADE.PANZERFAUSTS, "compact Panzerfausts upgrade decodes");
  assert(decoded.tick === 42 && decoded.steel === 100 && decoded.supplyCap === 10, "compact scalars decode");
  assert(
    decoded.autoBuild?.paused === true &&
      decoded.autoBuild.reserveSteel === 250 &&
      decoded.autoBuild.reserveOil === 150,
    "compact Auto-Build settings decode",
  );
  assert(
    decoded.worldCombatPosition.join(",") === "1024,2048",
    "compact world combat position decodes",
  );
  assert(decoded.netStatus.predictionVersion === PREDICTION_PROTOCOL_VERSION, "compact prediction version decodes");
  assert(decoded.netStatus.lastSimConsumedClientSeq === 7, "compact consumed client sequence decodes");
  assert(decoded.netStatus.lastSimConsumedClientTick === 42, "compact consumed client tick decodes");
  assert(decoded.entities.length === 8, "compact entities decode");
  assert(decoded.entities[0].kind === KIND.WORKER, "entity kind code decodes");
  assert(decoded.entities[0].state === STATE.GATHER, "entity state code decodes");
  assert(decoded.entities[0].weaponFacing === 1.75, "entity optional weaponFacing decodes");
  assert(decoded.entities[0].latchedNode === 200, "entity optional latchedNode decodes");
  assert(decoded.entities[0].orderPlan.length === 6, "entity order plan decodes");
  assert(decoded.entities[0].orderPlan[5].buildingKind === KIND.TRAINING_CENTRE,
    "compact queued build stage preserves its building kind");
  assert(decoded.entities[0].chargeCooldownLeft === 87, "legacy charge cooldown decodes");
  assert(
    decoded.entities[0].abilities[0].ability === ABILITY.CHARGE &&
      decoded.entities[0].abilities[0].cooldownLeft === 87 &&
      decoded.entities[0].abilities[0].remainingUses === 2 &&
      decoded.entities[0].abilities[0].activeObjectId === 77 &&
      decoded.entities[0].abilities[0].availableTick === 45 &&
      decoded.entities[0].abilities[0].expiresIn === 90 &&
      decoded.entities[0].abilities[0].chargeRechargeLeft === 45,
    "entity ability cooldowns decode",
  );
  assert(
    decoded.entities[0].orderPlan[0].kind === ORDER_STAGE.MOVE &&
      decoded.entities[0].orderPlan[0].x === 96 &&
      decoded.entities[0].orderPlan[0].y === 112,
    "entity active order stage decodes",
  );
  assert(decoded.entities[0].breakthroughTicks === 66, "entity breakthrough status decodes");
  assert(decoded.entities[0].visionOnly === true, "entity visionOnly flag decodes");
  assert(
    decoded.entities[0].debugPath.waypoints[0].x === 112 &&
      decoded.entities[0].debugPath.waypoints[1].y === 160 &&
      decoded.entities[0].debugPath.goal.x === 192 &&
      decoded.entities[0].debugPath.lastRepathTick === 12 &&
      decoded.entities[0].debugPath.stuckTicks === 2 &&
      decoded.entities[0].debugPath.staticBlockedTicks === 1 &&
      decoded.entities[0].debugPath.totalWaypoints === 2,
    "entity debug path decodes",
  );
  assert(
      decoded.entities[0].orderPlan[1].kind === ORDER_STAGE.SETUP_ANTI_TANK_GUNS &&
      decoded.entities[0].orderPlan[2].kind === ORDER_STAGE.CHARGE &&
      decoded.entities[0].orderPlan[3].kind === ORDER_STAGE.SMOKE &&
      decoded.entities[0].orderPlan[4].kind === ORDER_STAGE.POINT_FIRE,
    "order plan stage flavor decodes",
  );
  assert(
    decoded.entities[0].orderPlan[1].kind === ORDER_STAGE.SETUP_ANTI_TANK_GUNS &&
      decoded.entities[0].orderPlan[1].x === 128 &&
      decoded.entities[0].orderPlan[1].y === 160,
    "queued anti-tank gun setup order stage decodes",
  );
  assert(
    decoded.entities[0].orderPlan[2].kind === ORDER_STAGE.CHARGE &&
      decoded.entities[0].orderPlan[2].x === 176 &&
      decoded.entities[0].orderPlan[2].y === 208,
    "queued Charge order stage decodes",
  );
  assert(decoded.entities[1].setupState === SETUP.DEPLOYED, "entity setupState code decodes");
  assert(decoded.entities[2].prodKind === KIND.WORKER, "entity prodKind code decodes");
  assert(decoded.entities[2].prodProgress === 0.25, "entity prodProgress decodes");
  assert(decoded.entities[2].prodScoutPlaneQueued === true, "entity Scout Plane queue flag decodes");
  assert(decoded.entities[2].prodWaiting === true, "entity unpaid production state decodes");
  assert(
    decoded.entities[2].prodUpgradeQueue.join(",") ===
      `${UPGRADE.ANTI_TANK_GUN_UNLOCK},${UPGRADE.ARTILLERY_UNLOCK}`,
    "entity research queue decodes",
  );
  assert(
    decoded.entities[2].prodRepeatKinds.join(",") === `${KIND.WORKER},${KIND.SCOUT_CAR}`,
    "entity repeat production kinds decode",
  );
  assert(decoded.entities[2].buildActive === true, "entity construction activity flag decodes");
  assert(
    decoded.entities[2].orderPlan === undefined,
    "compact snapshot tolerates missing order plan fields",
  );
  assert(decoded.entities[3].deconstructProgress === 0.4, "entity deconstructProgress decodes");
  assert(decoded.entities[3].weaponRangeTiles === 9.5, "entity weaponRangeTiles decodes");
  assert(decoded.entities[3].occupiedTrenchId === 80, "entity occupiedTrenchId decodes");
  assert(decoded.entities[4].kind === KIND.SCOUT_PLANE, "Scout Plane kind code decodes");
  assert(decoded.entities[6].breakthroughAuraTicks === 120, "caster aura status decodes");
  assert(decoded.entities[7].extractorActive === false, "Pump Jack extraction status decodes");
  assert(
    decoded.entities[4].scoutPlane.orbitCenter[0] === 512 &&
      decoded.entities[4].scoutPlane.orbitCenter[1] === 544 &&
      decoded.entities[4].scoutPlane.sourceCommandCar === 74,
    "Scout Plane compact owner state decodes",
  );
  assert(decoded.entities[5].panzerfaustLoaded === true, "entity Panzerfaust loaded flag decodes");
  assert(
    decoded.entities[5].panzerfaustWindupProgress === 0.6,
    "entity Panzerfaust wind-up progress decodes",
  );
  assert(decoded.entities[5].unitsKilled === 3, "entity unit-kill count decodes");
  for (const legacyVersion of [51, 52]) {
    const legacy = decodeServerMessage({
      t: "snapshot",
      v: legacyVersion,
      s: [1, 0, 0, 0, 0],
      n: [0, 0, 0, 0, 0, PREDICTION_PROTOCOL_VERSION, 0, null],
      e: [[1, 1, KIND_CODE[KIND.WORKER], 0, 0, 40, 40, STATE_CODE[STATE.IDLE]]],
    });
    assert(
      legacy.entities[0].unitsKilled === undefined,
      `compact snapshot v${legacyVersion} decodes without the appended unit-kill slot`,
    );
  }
  assert(decoded.resourceDeltas[0].remaining === 1498, "resource deltas decode");
  assert(
    decoded.smokes[0].id === 50 &&
      decoded.smokes[0].radiusTiles === 2 &&
      decoded.smokes[0].expiresIn === 120,
    "smoke clouds decode",
  );
  assert(
    decoded.abilityObjects[0].id === 60 &&
      decoded.abilityObjects[0].kind === ABILITY_OBJECT_KIND.RETURN_MARKER &&
      decoded.abilityObjects[0].ownerState.earliestReturnTick === 45 &&
      decoded.abilityObjects[0].ownerState.radius === 14,
    "ability objects decode",
  );
  assert(
      decoded.trenches[0].id === 80 &&
      decoded.trenches[0].x === 448 &&
      decoded.trenches[0].y === 480 &&
      decoded.trenches[0].radiusTiles === 0.375,
    "trenches decode",
  );
  assert(decoded.groundDecalRevision === 17, "ground decal revision decodes from the compact snapshot");
  assert(
    decoded.groundDecalDelta.afterRevision === 12 &&
      decoded.groundDecalDelta.decals[0].id === 901 &&
      decoded.groundDecalDelta.decals[0].sourceKind === KIND.RIFLEMAN &&
      decoded.groundDecalDelta.decals[0].facing === 0.2 &&
      decoded.groundDecalDelta.tankTrails[0].id === 44 &&
      decoded.groundDecalDelta.tankTrails[0].sourceKind === KIND.TANK &&
      decoded.groundDecalDelta.tankTrails[1].sourceKind === KIND.ROCKET_LAUNCHER &&
      decoded.groundDecalDelta.tankTrails[0].poses[1][2] === 4096,
    "bounded ground-mark delta decodes decals and packed tank trails with its covered-after cursor",
  );
  assert(
    decoded.visibleTiles.join(",") === "1,1,0,0,0,1",
    "compact snapshot decodes server visibility grid",
  );
  assert(
    decoded.exploredTiles.join(",") === "1,1,1,0,0,1",
    "compact snapshot decodes server exploration grid",
  );
  assert(decoded.events[0].e === EVENT.ATTACK && decoded.events[0].to === 7, "attack event decodes");
  const weaponEventDecoded = decodeServerMessage({
    t: "snapshot",
    v: COMPACT_SNAPSHOT_VERSION,
    s: [43, 0, 0, 0, 0],
    e: [],
    ev: [
      [EVENT_CODE[EVENT.ATTACK], 1, 7, null, null, WEAPON_KIND_CODE[WEAPON_KIND.TANK_CANNON]],
      [EVENT_CODE[EVENT.ATTACK], 1, 7, null, [48, 96], WEAPON_KIND_CODE[WEAPON_KIND.ANTI_TANK_GUN]],
      [EVENT_CODE[EVENT.ATTACK], 1, 7, null, null, 255],
    ],
    n: [0, 0, 0, 0, 0],
  });
  assert(
    weaponEventDecoded.worldCombatPosition === null,
    "missing compact world combat position defaults to null",
  );
  assert(weaponEventDecoded.groundDecalRevision === 0,
    "missing compact ground decal revision defaults to zero");
  assert(weaponEventDecoded.groundDecalDelta === null,
    "missing compact ground decal delta defaults to null");
  assert(
    weaponEventDecoded.events[0].weaponKind === WEAPON_KIND.TANK_CANNON,
    "six-slot compact attack event decodes weaponKind",
  );
  assert(
    weaponEventDecoded.events[1].toPos[1] === 96 &&
      weaponEventDecoded.events[1].weaponKind === WEAPON_KIND.ANTI_TANK_GUN,
    "six-slot compact attack event preserves explicit null placeholders before weaponKind",
  );
  assert(
    !("weaponKind" in weaponEventDecoded.events[2]),
    "unknown compact weaponKind falls back to a missing weapon hint",
  );
  assert(
    decoded.events[1].e === EVENT.MISS && decoded.events[1].to === 22,
    "miss event decodes for a second target",
  );
  assert(decoded.events[2].e === EVENT.MISS && decoded.events[2].to === 7, "miss event decodes");
  assert(decoded.events[3].kind === KIND.STEEL, "death event kind decodes");
  assert(decoded.events[5].msg === "Not enough steel", "notice event decodes");
  assert(decoded.events[5].severity === NOTICE_SEVERITY.INFO, "legacy notice defaults to info");
  assert(decoded.events[6].severity === NOTICE_SEVERITY.ALERT, "notice severity decodes");
  assert(decoded.events[6].x === 512 && decoded.events[6].y === 768, "notice position decodes");
  assert(
    decoded.events[7].e === EVENT.MORTAR_LAUNCH &&
      decoded.events[7].from === 9 &&
      decoded.events[7].fromX === 256 &&
      decoded.events[7].toY === 352 &&
      decoded.events[7].delayTicks === 68,
    "mortar launch event decodes",
  );
  assert(
    decoded.events[8].e === EVENT.MORTAR_LAUNCH &&
      decoded.events[8].from === 10 &&
      decoded.events[8].rocket === true &&
      decoded.events[8].delayTicks === 36,
    "seven-slot rocket launch events decode without rejecting the snapshot",
  );
  assert(
    decoded.events[9].e === EVENT.ARTILLERY_TARGET &&
      decoded.events[9].from === 10 &&
      decoded.events[9].delayTicks === ARTILLERY_SHELL_DELAY_TICKS &&
      decoded.events[9].radiusTiles === 3,
    "artillery target event decodes",
  );
  assert(
    decoded.events[10].e === EVENT.ARTILLERY_INCOMING &&
      decoded.events[10].x === 324 &&
      decoded.events[10].y === 356 &&
      decoded.events[10].delayTicks === ARTILLERY_SHELL_DELAY_TICKS,
    "sanitized artillery incoming event decodes",
  );
  assert(
    decoded.events[11].e === EVENT.ARTILLERY_FIRING &&
      decoded.events[11].owner === 1 &&
      decoded.events[11].x === 288 &&
      decoded.events[11].facing === 0.25,
    "artillery firing minimap event decodes",
  );
  assert(
    decoded.events[15].e === EVENT.MORTAR_IMPACT &&
      decoded.events[15].rocket === true &&
      decoded.events[15].from === undefined,
    "placeholder-free version-54 rocket impacts do not decode the style bit as an attacker id",
  );
  assert(
    decoded.events[16].e === EVENT.MORTAR_IMPACT &&
      decoded.events[16].rocket === true &&
      decoded.events[16].from === undefined,
    "canonical rocket impacts decode through explicit attacker and reveal placeholders",
  );
  assert(
    decoded.events[12].e === EVENT.ARTILLERY_IMPACT &&
      decoded.events[12].x === 336 &&
      decoded.events[12].y === 368,
    "artillery impact event decodes",
  );
  assert(
    decoded.events[13].e === EVENT.PANZERFAUST_LAUNCH &&
      decoded.events[13].from === 11 &&
      decoded.events[13].fromX === 360 &&
      decoded.events[13].toX === 416 &&
      decoded.events[13].delayTicks === 15,
    "panzerfaust launch event decodes without target id",
  );
  assert(
    decoded.events[14].e === EVENT.PANZERFAUST_IMPACT &&
      decoded.events[14].x === 416 &&
      decoded.events[14].y === 384,
    "panzerfaust impact event decodes",
  );
  const abilityCommand = cmd.useAbility(ABILITY.SMOKE, [7, 8], 320, 384, true);
  assert(
    abilityCommand.c === "useAbility" &&
      abilityCommand.ability === ABILITY.SMOKE &&
      abilityCommand.units.length === 2 &&
      abilityCommand.x === 320 &&
      abilityCommand.y === 384 &&
      abilityCommand.queued === true,
    "useAbility command builder emits targeted ability wire shape",
  );
  const recastCommand = cmd.recastAbility(ABILITY.EKAT_TELEPORT, [9], 77, true);
  assert(
    recastCommand.c === "recastAbility" &&
      recastCommand.ability === ABILITY.EKAT_TELEPORT &&
      recastCommand.units.length === 1 &&
      recastCommand.targetObjectId === 77 &&
      recastCommand.queued === true,
    "recastAbility command builder emits explicit recast wire shape",
  );
  const buildCommand = cmd.build([7, 8], KIND.DEPOT, 12, 14, true);
  assert(
    buildCommand.c === "build" &&
      buildCommand.units.join(",") === "7,8" &&
      buildCommand.building === KIND.DEPOT &&
      buildCommand.tileX === 12 &&
      buildCommand.tileY === 14 &&
      buildCommand.queued === true,
    "build command builder emits selected-worker wire shape",
  );
  assert(
    JSON.stringify(cmd.cancelConstruction(91)) ===
      JSON.stringify({ c: "cancel", building: 91, construction: true }),
    "construction cancel builder emits an explicit scope distinct from production cancel",
  );
  assertDeepEqual(cmd.repair([7, 8], 55, true), { c: "repair", units: [7, 8], target: 55, queued: true },
    "repair command builder emits worker target wire shape");
  const deconstructCommand = cmd.deconstruct([7, 8], 55, true);
  assert(
    deconstructCommand.c === "deconstruct" &&
      deconstructCommand.units.join(",") === "7,8" &&
      deconstructCommand.target === 55 &&
      deconstructCommand.queued === true,
    "deconstruct command builder emits selected-worker target wire shape",
  );
  assert(
    JSON.stringify(msg.command(cmd.stop([7]), 3)) ===
      JSON.stringify({ t: "command", clientSeq: 3, cmd: { c: "stop", units: [7] } }),
    "command message builder wraps gameplay commands with clientSeq",
  );
  assert(
    JSON.stringify(msg.command(cmd.holdPosition([7]), 4)) ===
      JSON.stringify({ t: "command", clientSeq: 4, cmd: { c: "holdPosition", units: [7] } }),
    "holdPosition command builder emits the hold-position wire shape",
  );
  assert(
    JSON.stringify(msg.command(cmd.holdPosition([7], true), 5)) ===
      JSON.stringify({ t: "command", clientSeq: 5, cmd: { c: "holdPosition", units: [7], queued: true } }),
    "queued holdPosition command builder preserves the queue flag",
  );
  const pointFireCommand = cmd.pointFire([11, 12], 512, 640, true);
  assert(
    pointFireCommand.c === "useAbility" &&
      pointFireCommand.ability === ABILITY.POINT_FIRE &&
      pointFireCommand.units.join(",") === "11,12" &&
      pointFireCommand.x === 512 &&
      pointFireCommand.y === 640 &&
      pointFireCommand.queued === true,
    "pointFire command builder emits targeted ability wire shape",
  );
  const blanketFireCommand = cmd.blanketFire([11, 12], 704, 768, 6, true);
  assert(
    blanketFireCommand.c === "artilleryFire" &&
      blanketFireCommand.units.join(",") === "11,12" &&
      blanketFireCommand.x === 704 &&
      blanketFireCommand.y === 768 &&
      blanketFireCommand.radiusTiles === 6 &&
      blanketFireCommand.queued === true,
    "blanketFire command builder emits unified artillery fire wire shape",
  );
  assertThrows(
    () => decodeServerMessage({ t: "snapshot", v: COMPACT_SNAPSHOT_VERSION, s: [1], e: [] }),
    "compact snapshot rejects malformed scalar count",
  );
  assertThrows(
    () =>
      decodeServerMessage({
        t: "snapshot",
        v: COMPACT_SNAPSHOT_VERSION,
        s: [1, 0, 0, 0, 0],
        e: [[1, 1, 255, 0, 0, 1, 1, STATE_CODE[STATE.IDLE]]],
      }),
    "compact snapshot rejects unknown enum codes",
  );
  assertThrows(
    () =>
      decodeServerMessage({
        t: "snapshot",
        v: COMPACT_SNAPSHOT_VERSION,
        s: [1, 0, 0, 0, 0],
        e: new Array(20001),
      }),
    "compact snapshot enforces entity count bounds",
  );
  assertThrows(
    () => decodeServerMessage({
      t: "snapshot",
      v: COMPACT_SNAPSHOT_VERSION,
      s: [1, 0, 0, 0, 0],
      e: [],
      gr: 4,
      gd: [5, []],
    }),
    "compact snapshot rejects a decal delta base beyond its advertised revision",
  );
  assertThrows(
    () => decodeServerMessage({
      t: "snapshot",
      v: COMPACT_SNAPSHOT_VERSION,
      s: [1, 0, 0, 0, 0],
      e: [],
      gr: 65,
      gd: [0, new Array(65)],
    }),
    "compact snapshot enforces the ground decal delta bound",
  );
  const fullPlanEntity = [1, 1, KIND_CODE[KIND.WORKER], 0, 0, 1, 1, STATE_CODE[STATE.IDLE]];
  while (fullPlanEntity.length < 21) fullPlanEntity.push(null);
  const fullPlanMarkers = Array.from({ length: 33 }, (_, index) => [ORDER_STAGE_CODE[ORDER_STAGE.MOVE], index * 32, 64]);
  fullPlanEntity.push(fullPlanMarkers);
  const fullPlanSnapshot = { t: "snapshot", v: COMPACT_SNAPSHOT_VERSION, s: [1, 0, 0, 0, 0], n: [0, 0, 0, 0, 0], e: [fullPlanEntity] };
  const fullPlan = decodeServerMessage(fullPlanSnapshot);
  assert(fullPlan.entities[0].orderPlan.length === 33, "compact snapshot accepts active stage plus all 32 queued orders");
  assert(MAX_COMPACT_ORDER_PLAN === fullPlanMarkers.length, "order plan fixture reaches the decoder limit");
  fullPlanMarkers.push([ORDER_STAGE_CODE[ORDER_STAGE.MOVE], 32, 64]);
  assertThrows(
    () => decodeServerMessage(fullPlanSnapshot),
    "compact snapshot enforces order plan bounds on an otherwise valid snapshot",
  );
  assert(SNAPSHOT_CODEC.COMPACT_JSON === "compact-json", "client keeps compact JSON baseline codec name");
  assert(
    SNAPSHOT_CODEC.MESSAGEPACK_COMPACT === "messagepack-compact",
    "client mirrors MessagePack snapshot codec name",
  );
  assert(SNAPSHOT_CODEC_VERSION === 1, "client mirrors snapshot codec version");
  assert(SNAPSHOT_FRAME_KIND.BINARY === "binary", "client mirrors binary snapshot frame kind");
  assert(
    parseServerFrame(JSON.stringify({ t: "snapshot", tick: 1 })).t === "snapshot",
    "protocol frame parser accepts JSON text frames",
  );
  const binarySnapshot = messagePackSnapshotFrame({
    t: "snapshot",
    v: COMPACT_SNAPSHOT_VERSION,
    s: [77, 10, 20, 1, 5],
    e: [],
    n: [0, 0, 0, 0, 0, PREDICTION_PROTOCOL_VERSION, 0, null],
  });
  assert(
    decodeServerMessage(parseServerFrame(binarySnapshot)).tick === 77,
    "protocol frame parser decodes MessagePack snapshot frames",
  );
  assertThrows(
    () => parseServerFrame(new Uint8Array([1, 2, 3])),
    "protocol frame parser rejects malformed binary frames",
  );
  assertThrows(
    () => parseServerFrame(new Uint8Array([0x52, 0x54, 0x53, 0x4d, 0xff])),
    "protocol frame parser rejects unsupported MessagePack frame versions",
  );
  const bakeoff = runSnapshotCodecBakeoff({ frames: fixtureSnapshotFrames(), iterations: 1 });
  assert(
    bakeoff.candidates.some((candidate) => candidate.id === "compact-json") &&
      bakeoff.candidates.some((candidate) => candidate.id === "custom-positional-binary"),
    "snapshot codec bake-off compares baseline and custom binary candidates",
  );
  assertMalformedBinaryRejected();
}

{
  const repeatCommand = cmd.adjustProductionRepeat([20, 21, 22], KIND.RIFLEMAN, -1);
  assert(
    JSON.stringify(repeatCommand) === JSON.stringify({
      c: "adjustProductionRepeat",
      buildings: [20, 21, 22],
      unit: KIND.RIFLEMAN,
      delta: -1,
    }),
    "production repeat adjustment command carries the selected producers and signed delta",
  );
  assert(
    JSON.stringify(cmd.setAutoBuildSettings(true, 250, 150)) ===
      JSON.stringify({
        c: "setAutoBuildSettings",
        paused: true,
        reserveSteel: 250,
        reserveOil: 150,
      }),
    "Auto-Build settings command carries pause and both resource floors",
  );
}

{
  assert(
    JSON.stringify(cmd.setupAntiTankGuns([1, 2], 100, 200)) ===
      JSON.stringify({ c: "setupAntiTankGuns", units: [1, 2], x: 100, y: 200 }),
    "setupAntiTankGuns command builder emits the wire shape",
  );
  assert(
    JSON.stringify(cmd.tearDownAntiTankGuns([3, 4])) ===
      JSON.stringify({ c: "tearDownAntiTankGuns", units: [3, 4] }),
    "tearDownAntiTankGuns command builder emits the wire shape",
  );
  assert(
    JSON.stringify(cmd.move([1], 100, 200, true)) ===
      JSON.stringify({ c: "move", units: [1], x: 100, y: 200, queued: true }),
    "queued move command builder emits the queued flag only when requested",
  );
  assert(ANTI_TANK_GUN_DEPLOYED_RANGE_TILES === 22, "client mirrors deployed anti-tank gun range");
  assertApprox(
    ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
    40 * Math.PI / 180,
    0.000001,
    "client mirrors anti-tank gun field of fire",
  );
}

// ---------------------------------------------------------------------------

// First-hit MG rays survive decoding and enter the visual queue with fixed endpoints.
{
  const { decodeCompactEvent } = await import("../../client/src/protocol_snapshot_events.js");
  const { VisualEffectBuffers } = await import("../../client/src/state_visual_effects.js");
  const ray = decodeCompactEvent([EVENT_CODE[EVENT.ATTACK], 10, 0, null, [300, 105], WEAPON_KIND_CODE[WEAPON_KIND.MACHINE_GUNNER_MG], [100, 100]], 0);
  assert(ray.shotOrigin[0] === 100 && ray.to === 0, "MG miss ray origin and sentinel survive decoding");
  const buffers = new VisualEffectBuffers();
  buffers.applySnapshotEvents([ray, ray], 1000, () => null);
  assert(buffers.muzzleFlashes.length === 2, "MG miss rays render without target entities");
  assert(buffers.muzzleFlashes[1].createdAt === 1020, "burst tracers launch separately");
  assert(buffers.muzzleFlashes[0].targetPos.x === 300, "ray endpoint remains fixed");
  assertThrows(() => decodeCompactEvent([EVENT_CODE[EVENT.ATTACK], 10, 0, null, [300, 105], WEAPON_KIND_CODE[WEAPON_KIND.MACHINE_GUNNER_MG], [Infinity, 100]], 0), "nonfinite MG ray origin rejected");
}

// AT guns share the mortar dust animation at the position and aim of the shot.
{
  const { VisualEffectBuffers } = await import("../../client/src/state_visual_effects.js");
  const buffers = new VisualEffectBuffers();
  const gun = { x: 100, y: 200, facing: 0, weaponFacing: 0.5 };
  const shot = { e: EVENT.ATTACK, from: 7, to: 8, weaponKind: WEAPON_KIND.ANTI_TANK_GUN };
  buffers.applySnapshotEvents([shot], 1000, id => id === shot.from ? gun : null);
  gun.x = 150;
  gun.weaponFacing = 0;
  const [dust] = buffers.liveMortarLaunches(1100);
  assert(dust?.x === 100 && dust.y === 200 && dust.facing === 0.5, "AT dust stays behind the original shot");
  assert(buffers.muzzleFlashes.length === 1 && !buffers.mortarShells.length && !buffers.mortarTargets.length,
    "AT dust preserves direct fire without mortar flight effects");
  assert(!buffers.liveMortarLaunches(1361).length, "AT dust fades with mortar dust");
  buffers.applySnapshotEvents([shot], 1400, () => null);
  assert(!buffers.mortarLaunches.length, "no AT dust without a known shooter position");
  buffers.applySnapshotEvents([{ ...shot, reveal: gun }], 1500, () => null);
  assert(buffers.mortarLaunches[0]?.facing === 0, "AT shot reveal supplies the firing direction");
}

// Enemy mortar warnings draw only the landing circle for the shell's flight time.
{
  const { decodeCompactEvent } = await import("../../client/src/protocol_snapshot_events.js");
  const { VisualEffectBuffers } = await import("../../client/src/state_visual_effects.js");
  const warning = decodeCompactEvent([EVENT_CODE[EVENT.MORTAR_WARNING], 320, 240, 2, 90, false], 0);
  const buffers = new VisualEffectBuffers();
  buffers.applySnapshotEvents([warning], 1000, () => { throw new Error("warning queried shooter"); });
  const [target] = buffers.liveMortarTargets(1000);
  assert(target.x === 320 && target.y === 240 && target.radiusTiles === 2, "warning preserves landing circle");
  assert(target.durationMs === 3000, "warning lasts until impact");
  assert(target.fromX === undefined && target.fromY === undefined, "warning has no shooter origin or targeting line");
  assert(buffers.mortarShells.length === 0 && buffers.mortarLaunches.length === 0 && buffers.weaponRecoilById.size === 0,
    "warning does not create a shell, launch dust, or recoil");
  assert(buffers.liveMortarTargets(4200).length === 0, "expired warning is removed");
  assertThrows(() => decodeCompactEvent([EVENT_CODE[EVENT.MORTAR_WARNING], Infinity, 240, 2, 90, false], 0), "nonfinite warning point rejected");
}

// Tentative aim refreshes never create a projectile and expire promptly on cancellation.
{
  const { VisualEffectBuffers } = await import("../../client/src/state_visual_effects.js");
  const buffers = new VisualEffectBuffers();
  const aim = { e: EVENT.MORTAR_WARNING, x: 320, y: 240, radiusTiles: 2, delayTicks: 3, tentative: true };
  buffers.applySnapshotEvents([aim], 1000);
  buffers.applySnapshotEvents([aim], 1050);
  assert(buffers.liveMortarTargets(1050).length === 1, "aim refresh replaces its prior marker");
  assert(buffers.mortarShells.length === 0, "tentative aim has no flying shell");
  assert(buffers.liveMortarTargets(1151).length === 0, "canceled aim expires without normal impact grace");
  buffers.applySnapshotEvents([aim], 1200);
  const shooter = { facing: Math.PI / 4 };
  const launch = { e: EVENT.MORTAR_LAUNCH, from: 7, fromX: 0, fromY: 240,
    toX: 320, toY: 240, radiusTiles: 2, delayTicks: 47 };
  buffers.applySnapshotEvents([launch], 1250, id => id === launch.from ? shooter : null);
  shooter.facing = Math.PI;
  assert(buffers.mortarTargets.length === 1 && !buffers.mortarTargets[0].tentative,
    "launch replaces tentative marker with committed impact marker");
  assert(buffers.mortarShells.length === 1, "shell appears only at launch");
  assert(buffers.liveMortarLaunches(1350)[0]?.facing === Math.PI / 4 &&
    buffers.mortarShells[0].facing === Math.PI / 4,
    "dust and shell retain the firing direction when the mortar turns");
}
