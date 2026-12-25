import { drawMortarDust, mortarFlight } from "../../client/src/renderer/mortar_flight.js";
// tests/client_contracts/renderer_feedback_contracts.mjs
// Domain contract assertions imported by ../client_contracts.mjs.

import { assert, assertApprox, assertDeepEqual } from "./assertions.mjs";
import { ANTI_TANK_GUN_FIELD_OF_FIRE_RAD, COLORS } from "../../client/src/config.js";
import {
  ABILITY,
  ABILITY_OBJECT_KIND,
  KIND,
  LAB_ROLE,
  ORDER_STAGE,
  SETUP,
  STATE,
  WEAPON_KIND,
} from "../../client/src/protocol.js";
import {
  createDefaultControlPolicy,
  createLabControlPolicy,
} from "../../client/src/lab_control_policy.js";
import { createControlPolicyProjection } from "../../client/src/control_policy_projection.js";
import { attackFeedbackOriginForWeapon } from "../../client/src/renderer/attack_feedback_origin.js";
import { buildRendererFeedbackView } from "../../client/src/renderer/feedback_view_model.js";
import { createLiveRigDefinitions } from "../../client/src/renderer/rigs/live_routing.js";
import { _drawSelectionAndHp } from "../../client/src/renderer/entities.js";
import {
  _drawAbilityObjects,
  _drawAbilityTargetPreview,
  _drawAntiTankGunSetupPreview,
  _drawAttackTargetPreview,
  _drawBreakthroughAuras,
  _drawCommandFeedback,
  _drawDebugPathOverlay,
  _drawMortarImpacts,
  _drawMortarShells,
  _drawMuzzleFlashes,
  _drawOrderPlan,
  _drawPlacement,
  _drawRallyPoints,
  _drawResourceMiningPreview,
} from "../../client/src/renderer/feedback.js";
import { drawLabToolPreview } from "../../client/src/renderer/lab_tool_preview.js";
import { LabRulerOverlay } from "../../client/src/renderer/lab_ruler_overlay.js";
import { _drawMissToasts } from "../../client/src/renderer/miss_toasts.js";
import {
  _drawPanzerfaustImpacts,
  _drawPanzerfaustShots,
} from "../../client/src/renderer/panzerfaust_feedback.js";
import { _drawSelectedUnitRanges } from "../../client/src/renderer/unit_ranges.js";
import { muzzleFeedbackStyle } from "../../client/src/renderer/weapon_feedback_style.js";

import { RecordingGraphics, installFakePixi } from "./pixi_fakes.mjs";

{
  const artillery = {
    id: 89,
    owner: 1,
    kind: KIND.ARTILLERY,
    x: 100,
    y: 100,
    facing: 0,
    weaponFacing: 0,
    setup: SETUP.DEPLOYED,
  };
  const origin = attackFeedbackOriginForWeapon({
    definitionsByKind: createLiveRigDefinitions(),
    attacker: artillery,
    weaponKind: WEAPON_KIND.ARTILLERY_GUN,
    targetPos: { x: 500, y: 100 },
    state: {},
    now: 0,
    map: { tileSize: 32 },
    stat: {},
  });
  assertApprox(origin.x, artillery.x + 45.864 * 0.75, 0.001,
    "artillery feedback uses the scaled authored muzzle anchor");
  assertApprox(origin.y, artillery.y, 0.001,
    "artillery feedback keeps the scaled authored muzzle on the weapon axis");
}

{
  const selected = [
    {
      id: 900,
      owner: 2,
      kind: KIND.RIFLEMAN,
      x: 64,
      y: 64,
      orderPlan: [{ kind: "move", x: 120, y: 120 }],
    },
    {
      id: 901,
      owner: 2,
      kind: KIND.RESOURCE_DEPOT,
      x: 96,
      y: 96,
      rallyPlan: [{ kind: "move", x: 180, y: 160 }],
    },
  ];
  const spectatorState = {
    playerId: 99,
    spectator: true,
    selectedEntities() { return selected; },
    isOwnOwner() { return false; },
  };
  const feedbackView = buildRendererFeedbackView(spectatorState, {
    controlPolicy: createControlPolicyProjection(createDefaultControlPolicy()),
    selectedEntities: selected,
  });
  const rallyGfx = new RecordingGraphics();

  _drawRallyPoints.call({ _groundFeedbackGfx: rallyGfx }, feedbackView);

  assert(
    rallyGfx.calls.some((call) => call[0] === "drawPolygon"),
    "passive omniscient spectators draw server-projected rally plans",
  );
  const orderGfx = new RecordingGraphics();
  _drawOrderPlan.call({ _groundFeedbackGfx: orderGfx }, feedbackView);
  assert(
    orderGfx.calls.some((call) => call[0] === "drawPolygon")
      && !orderGfx.calls.some((call) => call[0] === "lineTo"),
    "passive omniscient spectators see a single move's destination marker without a connector",
  );
}

function nearPoint(call, point, epsilon = 0.001) {
  return Math.abs(call[1] - point.x) <= epsilon && Math.abs(call[2] - point.y) <= epsilon;
}

{
  const visibleEntities = [
    {
      id: 301,
      owner: 2,
      kind: KIND.ANTI_TANK_GUN,
      x: 320,
      y: 256,
      facing: Math.PI / 2,
      weaponFacing: Math.PI / 2,
      setupFacing: 0,
      setupState: SETUP.DEPLOYED,
    },
    {
      id: 302,
      owner: 2,
      kind: KIND.ANTI_TANK_GUN,
      x: 384,
      y: 256,
      facing: 0,
      setupState: SETUP.PACKED,
    },
    {
      id: 303,
      owner: 3,
      kind: KIND.ANTI_TANK_GUN,
      x: 448,
      y: 256,
      facing: 0,
      setupState: SETUP.DEPLOYED,
    },
    {
      id: 304,
      owner: 1,
      kind: KIND.ANTI_TANK_GUN,
      x: 512,
      y: 256,
      facing: 0,
      setupState: SETUP.DEPLOYED,
    },
    {
      id: 305,
      owner: 2,
      kind: KIND.ARTILLERY,
      x: 576,
      y: 256,
      facing: 0,
      setupState: SETUP.DEPLOYED,
    },
  ];
  const state = {
    playerId: 1,
    players: [
      { id: 1, teamId: 1 },
      { id: 2, teamId: 2 },
      { id: 3, teamId: 1 },
    ],
    selectedEntities() { return []; },
  };
  const feedbackView = buildRendererFeedbackView(state, { entities: visibleEntities });
  assertDeepEqual(
    feedbackView.enemyAntiTankGunThreats().map((entity) => entity.id),
    [301],
    "only fog-filtered, deployed enemy anti-tank guns become persistent threat previews",
  );

  const threatGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: threatGfx, _map: { tileSize: 32 } },
    feedbackView,
  );
  assert(
    threatGfx.calls.some((call) =>
      call[0] === "lineStyle" && Math.abs(call[1] - 1.95) < 1e-10 && call[2] === 0xffb000 && call[3] === 0.78),
    "live enemy anti-tank threat cone uses a colorblind-legible amber hatch stroke",
  );
  assert(
    threatGfx.calls.some((call) =>
      call[0] === "lineStyle" && Math.abs(call[1] - 2.925) < 1e-10 && call[2] === 0xffb000 && call[3] === 0.68),
    "live enemy anti-tank threat cone boundary is 1.5x thicker",
  );
  const liveHatchMoves = threatGfx.calls.filter((call) => call[0] === "moveTo").length;
  assert(
    liveHatchMoves > 6 && liveHatchMoves < 60,
    "enemy anti-tank threat cone contains the reduced-density clipped hatching plus its boundary",
  );
  assert(
    !threatGfx.calls.some((call) => call[0] === "beginFill"),
    "enemy anti-tank threat cone never blankets the terrain with a tint",
  );
  assert(
    threatGfx.calls.some((call) => call[0] === "arc" &&
      Math.abs(call[4] + ANTI_TANK_GUN_FIELD_OF_FIRE_RAD / 2) <= 0.001),
    "live enemy anti-tank threat cone stays on setup facing instead of tracked body/weapon facing",
  );

  const staleFeedbackView = buildRendererFeedbackView(state, {
    entities: [],
    rememberedEnemyAntiTankGunThreats: [{
      id: 306, owner: 2,
      x: 320, y: 256,
      facing: 0, weaponFacing: Math.PI / 2,
    }],
  });
  const staleGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: staleGfx, _map: { tileSize: 32 } },
    staleFeedbackView,
  );
  assert(
    staleGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 0.65 && call[2] === 0xfff1f5 && call[3] === 0.18),
    "remembered anti-tank cones use light, translucent pale-pink hatching",
  );
  assert(
    staleGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 1.25 && call[2] === 0xfff1f5 && call[3] === 0.58),
    "remembered anti-tank cones carry a small pale question-mark cue",
  );
  assert(
    !staleGfx.calls.some((call) => call[0] === "beginFill"),
    "remembered anti-tank cones remain unfilled",
  );

  const spectatorFeedbackView = buildRendererFeedbackView({
    ...state,
    spectator: true,
    players: [
      { id: 1, teamId: 1, color: "#4f8cff" },
      { id: 2, teamId: 2, color: "#ed5a5a" },
      { id: 3, teamId: 1, color: "#65c97a" },
    ],
  }, { entities: visibleEntities });
  assertDeepEqual(
    spectatorFeedbackView.enemyAntiTankGunThreats().map((entity) => entity.id),
    [301, 303, 304],
    "omniscient spectators receive every deployed anti-tank field of fire regardless of team",
  );
  assertDeepEqual(
    spectatorFeedbackView.enemyAntiTankGunThreats().map((entity) => entity.threatTeamColor),
    ["#ed5a5a", "#65c97a", "#4f8cff"],
    "spectator anti-tank fields of fire retain their owners' team tints",
  );

  const spectatorGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: spectatorGfx, _map: { tileSize: 32 } },
    spectatorFeedbackView,
  );
  assert(
    spectatorGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 2 && call[2] === 0xed5a5a && call[3] === 0.42),
    "spectator anti-tank cones use a clearly readable light owning-team hatch",
  );
  assert(
    spectatorGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 3.9 && call[2] === 0xed5a5a && call[3] === 0.38),
    "spectator anti-tank cones keep a legible team-tinted boundary",
  );
  assert(
    !spectatorGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 1.25 && call[3] === 0.58),
    "live spectator cones do not use the stale-intel question-mark cue",
  );

  const friendlyGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: friendlyGfx, _map: { tileSize: 32 } },
    {
      playerId: 1,
      showUnitRangesEnabled: false,
      showSelectedFieldOfFireEnabled: true,
      enemyAntiTankGunThreats: () => [],
      selectedEntities: () => [{
        id: 307,
        owner: 1,
        kind: KIND.ANTI_TANK_GUN,
        x: 320,
        y: 256,
        facing: 0,
        setupFacing: 0,
        setupState: SETUP.DEPLOYED,
      }],
    },
  );
  assert(
    friendlyGfx.calls.some((call) =>
      call[0] === "lineStyle" && call[1] === 1.5 && call[2] === 0x8eb7ff && call[3] === 0.36),
    "friendly selected anti-tank guns retain the blue field-of-fire outline",
  );
  assert(
    friendlyGfx.calls.filter((call) => call[0] === "moveTo").length === 1
      && !friendlyGfx.calls.some((call) =>
        call[0] === "lineStyle" && (call[2] === 0xffb000 || call[2] === 0xc3cbd0)),
    "friendly anti-tank field-of-fire wedges never receive enemy cross-hatching",
  );
}

{
  const restorePixi = installFakePixi();
  const priorNow = performance.now;
  const fixedNow = 5000;
  performance.now = () => fixedNow;
  try {
    const target = { id: 81, owner: 2, kind: KIND.RIFLEMAN, x: 160, y: 120 };
    const context = {
      _missToastPool: new Map(),
      layers: { feedback: new PIXI.Container() },
      _ringRadius() {
        return { rx: 12, ry: 8, cy: 3 };
      },
      _recordRenderDiagnostic() {},
    };
    _drawMissToasts.call(context, {
      entityById(id) {
        return id === target.id ? target : null;
      },
      liveMissToasts(now) {
        assertApprox(now, fixedNow, 0.001, "miss toast renderer samples current frame time");
        return [{ id: 1, to: target.id, createdAt: fixedNow }];
      },
    });
    const label = context.layers.feedback.children[0];
    assert(label?.text === "Miss!", "miss toast renders the Miss! label");
    assertApprox(label.style.fontSize, 6.75, 0.001, "miss toast text is 1.5x larger than the prior tiny size");
    assertApprox(label.style.stroke.width, 1.5, 0.001, "miss toast stroke scales with the text");
    assertApprox(label.x, target.x + 14, 0.001, "miss toast sits close to the receiving unit's right edge");
    assertApprox(label.y, target.y - 8, 0.001, "miss toast sits close to the receiving unit's top edge");
    assert(label.x > target.x, "miss toast appears to the right of the receiving unit");
    assert(label.y < target.y, "miss toast appears above the receiving unit");

    _drawMissToasts.call(context, {
      entityById() {
        return null;
      },
      liveMissToasts() {
        return [];
      },
    });
    assert(context._missToastPool.size === 0, "expired miss toast labels are destroyed");
    assert(
      context.layers.feedback.children.length === 0,
      "expired miss toast labels are detached from the feedback layer",
    );
    assert(label.destroyed === true, "expired miss toast label display objects are destroyed");
  } finally {
    performance.now = priorNow;
    restorePixi();
  }
}

{
  const auraGfx = new RecordingGraphics();
  const selectedCommandCar = {
    id: 2,
    owner: 1,
    kind: KIND.COMMAND_CAR,
    x: 256,
    y: 192,
    abilities: [],
  };
  _drawBreakthroughAuras.call(
    { _groundFeedbackGfx: auraGfx, _map: { tileSize: 32 } },
    { playerId: 1, selectedEntities: () => [selectedCommandCar] },
  );

  const rings = auraGfx.calls.filter((call) => call[0] === "drawCircle");
  assert(rings.length === 1, "only selected Command Cars draw their speed aura");
  assert(
    rings[0][1] === 256 && rings[0][2] === 192 && rings[0][3] === 288,
    "the selected Command Car draws its nine-tile speed aura",
  );
  assert(
    auraGfx.calls.some((call) => call[0] === "lineStyle" && call[1] === 2.5 && call[3] === 0.32),
    "a selected Command Car draws its faint speed aura",
  );
  const activeAuraGfx = new RecordingGraphics();
  const activeAuraOverlay = new RecordingGraphics();
  _drawBreakthroughAuras.call(
    {
      _groundFeedbackGfx: activeAuraGfx,
      _feedbackGfx: activeAuraOverlay,
      _map: { tileSize: 32 },
    },
    {
      playerId: 1,
      selectedEntities: () => [{
        ...selectedCommandCar,
        breakthroughAuraTicks: 12,
      }],
    },
  );
  assert(
    activeAuraGfx.calls.some(
      (call) => call[0] === "lineStyle" && call[1] === 2.5 && call[3] === 0.78,
    ),
    "an active selected Command Car draws its bright aura below fog",
  );
  assert(
    !activeAuraOverlay.calls.some((call) => call[0] === "drawCircle"),
    "an active selected Command Car does not duplicate its aura above fog",
  );

  const unselectedAuraGfx = new RecordingGraphics();
  const unselectedAuraOverlay = new RecordingGraphics();
  _drawBreakthroughAuras.call(
    {
      _groundFeedbackGfx: unselectedAuraGfx,
      _feedbackGfx: unselectedAuraOverlay,
      _map: { tileSize: 32 },
    },
    { playerId: 1, selectedEntities: () => [] },
    [selectedCommandCar],
  );
  assert(
    !unselectedAuraGfx.calls.some((call) => call[0] === "drawCircle") &&
      !unselectedAuraOverlay.calls.some((call) => call[0] === "drawCircle"),
    "unselected inactive Command Cars do not draw their speed aura",
  );

  const unselectedActiveAuraGfx = new RecordingGraphics();
  const unselectedActiveAuraOverlay = new RecordingGraphics();
  _drawBreakthroughAuras.call(
    {
      _groundFeedbackGfx: unselectedActiveAuraGfx,
      _feedbackGfx: unselectedActiveAuraOverlay,
      _map: { tileSize: 32 },
    },
    { playerId: 1, selectedEntities: () => [] },
    [{
      ...selectedCommandCar,
      breakthroughAuraTicks: 12,
      visionOnly: true,
    }],
  );
  assert(
    unselectedActiveAuraGfx.calls.some(
      (call) => call[0] === "lineStyle" && call[1] === 2.5 && call[3] === 0.78,
    ),
    "a vision-only Command Car with active Breakthrough draws its bright aura below fog",
  );
  assert(
    !unselectedActiveAuraOverlay.calls.some((call) => call[0] === "drawCircle"),
    "an unselected active aura does not bypass fog on the tactical-feedback layer",
  );

  const buffedNonCasterAuraGfx = new RecordingGraphics();
  const buffedNonCasterAuraOverlay = new RecordingGraphics();
  _drawBreakthroughAuras.call(
    {
      _groundFeedbackGfx: buffedNonCasterAuraGfx,
      _feedbackGfx: buffedNonCasterAuraOverlay,
      _map: { tileSize: 32 },
    },
    { playerId: 1, selectedEntities: () => [] },
    [{
      ...selectedCommandCar,
      breakthroughTicks: 12,
      breakthroughAuraTicks: 0,
    }],
  );
  assert(
    !buffedNonCasterAuraGfx.calls.some((call) => call[0] === "drawCircle") &&
      !buffedNonCasterAuraOverlay.calls.some((call) => call[0] === "drawCircle"),
    "an unselected buffed Command Car that did not cast Breakthrough does not draw an aura",
  );

  const interpolatedCommandCar = {
    ...selectedCommandCar,
    x: 248,
    breakthroughAuraTicks: 8,
  };
  const interpolatedView = buildRendererFeedbackView(
    { playerId: 1 },
    { entities: [interpolatedCommandCar], selectedEntities: [selectedCommandCar] },
  );
  assert(
    interpolatedView.selectedEntities()[0] === interpolatedCommandCar,
    "selected renderer overlays use the frame-interpolated entity record",
  );
  const interpolatedAuraGfx = new RecordingGraphics();
  _drawBreakthroughAuras.call(
    {
      _groundFeedbackGfx: interpolatedAuraGfx,
      _map: { tileSize: 32 },
    },
    interpolatedView,
    [interpolatedCommandCar],
  );
  assert(
    interpolatedAuraGfx.calls.some(
      (call) => call[0] === "drawCircle" && call[1] === interpolatedCommandCar.x,
    ),
    "the selected Command Car aura stays centered on its interpolated render position",
  );
  assert(
    interpolatedAuraGfx.calls.filter((call) => call[0] === "drawCircle").length === 1,
    "an active selected Command Car draws only one aura",
  );
}

{
  const rifle = muzzleFeedbackStyle(KIND.RIFLEMAN, WEAPON_KIND.RIFLEMAN_RIFLE);
  assertApprox(rifle.tracerWidth, 0, 0.0001, "rifles have no full-length tracer");

  const mg = muzzleFeedbackStyle(KIND.MACHINE_GUNNER, WEAPON_KIND.MACHINE_GUNNER_MG);
  assertApprox(mg.tracerWidth, 0.75, 0.0001, "machine gunner tracer width is 50% of the old infantry line");

  const scoutCar = muzzleFeedbackStyle(KIND.SCOUT_CAR, WEAPON_KIND.SCOUT_CAR_MG);
  assertApprox(scoutCar.tracerWidth, 0.75, 0.0001, "scout car MG tracer width matches machine gun tracers");

  const coax = muzzleFeedbackStyle(KIND.MACHINE_GUNNER, WEAPON_KIND.TANK_COAX);
  assertApprox(coax.tracerWidth, 0.9, 0.0001, "tank coax tracer width is 50% of the old coax line");
  assertApprox(coax.tracerCoreWidth, 0.375, 0.0001, "tank coax tracer core width is 50% of the old coax core");

  const antiTankGun = muzzleFeedbackStyle(KIND.ANTI_TANK_GUN, WEAPON_KIND.ANTI_TANK_GUN);
  assertApprox(antiTankGun.tracerWidth, 0, 0.0001, "anti-tank gun has no full-length tracer");
}

{
  let selectedReads = 0;
  let commandFeedbackNow = 0;
  const selected = [{
    id: 7,
    owner: 1,
    kind: KIND.ANTI_TANK_GUN,
    x: 128,
    y: 128,
    facing: 0,
    setupState: SETUP.DEPLOYED,
  }];
  const mortarImpact = {
    x: 192,
    y: 208,
    radiusTiles: 3,
    seed: 91,
    createdAt: performance.now(),
  };
  const feedbackState = {
    playerId: 1,
    map: {
      tileSize: 32,
      resources: [{ id: 200, kind: KIND.STEEL, x: 80, y: 112, remaining: 900 }],
    },
    abilityObjects: [{
      id: 9,
      owner: 1,
      kind: ABILITY_OBJECT_KIND.RETURN_MARKER,
      ability: ABILITY.EKAT_TELEPORT,
      x: 220,
      y: 240,
    }],
    smokes: [{ id: 1, x: 64, y: 80, radiusTiles: 2 }],
    selectedEntities() {
      selectedReads += 1;
      return selected;
    },
    liveSmokeCanisters() { return []; },
    liveMortarLaunches() { return []; },
    liveMortarShells() { return []; },
    liveMortarTargets() { return []; },
    liveMortarImpacts() { return [mortarImpact]; },
    liveArtilleryTargets() { return []; },
    liveArtilleryLaunches() { return []; },
    liveArtilleryImpacts() { return []; },
    livePanzerfaustShots() {
      return [{ fromX: 128, fromY: 128, toX: 176, toY: 128, durationMs: 500, seed: 123, createdAt: performance.now() - 120 }];
    },
    livePanzerfaustImpacts() {
      return [{ x: 176, y: 128, seed: 124, createdAt: performance.now() - 100 }];
    },
    liveMuzzleFlashes() { return []; },
    isOwnOwner(owner) {
      return owner === 1;
    },
    isAllyOwner() {
      return false;
    },
  };
  const feedbackIntent = {
    placement: { building: KIND.RESOURCE_DEPOT, tileX: 2, tileY: 3, valid: true },
    labToolPreview: { toolId: "tool-1", kind: "unitSpawn", x: 120, y: 120 },
    labRuler: {
      start: { x: 64, y: 96 },
      end: { x: 160, y: 224 },
      cursor: { x: 192, y: 256 },
    },
    antiTankGunSetupPreview: {
      source: "viewport",
      mouseX: 180,
      mouseY: 128,
      guns: [{ kind: KIND.ANTI_TANK_GUN, x: 128, y: 128 }],
    },
    abilityTargetPreview: {
      ability: ABILITY.SMOKE,
      mouseX: 180,
      mouseY: 128,
      carriers: [{ kind: KIND.SCOUT_CAR, x: 128, y: 128 }],
      rangePx: 96,
      radiusPx: 24,
      hoverInRange: true,
    },
    attackTargetPreview: {
      targetId: 88,
      kind: KIND.TANK_TRAP,
      x: 144,
      y: 160,
      radiusTiles: 4,
      targets: [
        { targetId: 88, kind: KIND.TANK_TRAP, x: 144, y: 160 },
        { targetId: 89, kind: KIND.TANK_TRAP, x: 208, y: 160 },
      ],
    },
    resourceMiningPreview: {
      resourceId: 200,
      resourceX: 80,
      resourceY: 112,
      anchorId: 3,
      anchorX: 220,
      anchorY: 220,
      inRange: false,
    },
    liveCommandFeedback(now) {
      commandFeedbackNow = now;
      return [{ kind: "move", x: 96, y: 128, append: true, createdAt: now - 100 }];
    },
  };
  const feedbackView = buildRendererFeedbackView(feedbackState, {
    clientIntent: feedbackIntent,
    entities: selected,
    now: 1500,
  });

  assert(feedbackView.playerId === 1, "feedback view exposes player id");
  assert(feedbackView.placement?.building === KIND.RESOURCE_DEPOT, "feedback view exposes placement shape");
  assert(feedbackView.commandFeedback.length === 1, "feedback view exposes live command feedback");
  assert(commandFeedbackNow === 1500, "feedback view samples live feedback at the requested frame time");
  assert(feedbackView.liveCommandFeedback(999) === feedbackView.commandFeedback, "feedback view returns stable command feedback for the frame");
  assert(feedbackView.selectedEntities() === selected, "feedback view exposes stable selected entities for the frame");
  assert(feedbackView.unitRangeEntities() === selected, "feedback view exposes stable visible entities for spectator ranges");
  assert(feedbackView.showUnitRangesEnabled, "feedback view exposes unit range preference as on by default");
  assert(!feedbackView.showAllUnitRangesEnabled, "feedback view keeps all-player spectator ranges off by default");
  assert(!feedbackView.showSelectedFieldOfFireEnabled, "feedback view leaves selected field-of-fire inspection off outside lab");
  assert(selectedReads === 1, "feedback view snapshots selected entities once per frame");
  assert(feedbackView.entityById(7) === selected[0], "feedback view exposes renderer entity lookup");
  assert(feedbackView.abilityTargetPreview?.ability === ABILITY.SMOKE, "feedback view exposes ability target preview");
  assert(feedbackView.attackTargetPreview?.targetId === 88, "feedback view exposes attack target hover preview");
  assert(feedbackView.resourceMiningPreview?.resourceId === 200, "feedback view exposes resource mining preview");
  assert(feedbackView.labRuler?.end?.x === 160, "feedback view carries the persistent Lab ruler");
  assert(feedbackView.abilityObjects.length === 1, "feedback view exposes ability objects");
  assert(feedbackView.panzerfaustShots.length === 1, "feedback view exposes Panzerfaust launch/travel effects");
  assert(feedbackView.panzerfaustImpacts.length === 1, "feedback view exposes Panzerfaust impact effects");

  const minimapView = buildRendererFeedbackView(feedbackState, {
    clientIntent: feedbackIntent,
    previewSurface: "minimap",
    entities: selected,
    now: 1500,
  });
  assert(minimapView.placement === null && minimapView.labToolPreview === null,
    "minimap hover hides placement and Lab ghosts projected through the covered battlefield");
  assert(
    minimapView.labRuler?.end?.x === 160 && minimapView.labRuler?.cursor === null,
    "covered UI preserves a fixed ruler segment while hiding its cursor coordinate",
  );
  assert(
    minimapView.attackTargetPreview === null &&
      minimapView.resourceMiningPreview === null &&
      minimapView.abilityTargetPreview === null,
    "minimap hover hides attack, resource, and support previews projected through the covered battlefield",
  );
  assert(minimapView.antiTankGunSetupPreview === null,
    "minimap hover rejects a stale viewport-authored support-weapon preview");
  assert(minimapView.commandFeedback.length === 1,
    "minimap hover preserves feedback for commands already issued at their real target");

  const minimapSetupView = buildRendererFeedbackView(feedbackState, {
    clientIntent: {
      ...feedbackIntent,
      antiTankGunSetupPreview: { ...feedbackIntent.antiTankGunSetupPreview, source: "minimap" },
    },
    previewSurface: "minimap",
    entities: selected,
    now: 1500,
  });
  assert(minimapSetupView.antiTankGunSetupPreview?.source === "minimap",
    "minimap hover keeps the setup cone authored from the minimap world point");

  const placementGfx = new RecordingGraphics();
  const feedbackGfx = new RecordingGraphics();
  const groundGfx = new RecordingGraphics();
  const abilityObjectGfx = new RecordingGraphics();
  const renderer = {
    _placementGfx: placementGfx,
    _feedbackGfx: feedbackGfx,
    _groundFeedbackGfx: groundGfx,
    _abilityObjectGfx: abilityObjectGfx,
    _lineProjectileTrails: new Map(),
    _map: { tileSize: 32 },
    _ringRadius: () => ({ rx: 18, ry: 12, cy: 5 }),
  };
  _drawPlacement.call(renderer, feedbackView, null);
  _drawCommandFeedback.call(renderer, feedbackView);
  _drawAttackTargetPreview.call(renderer, feedbackView);
  _drawAntiTankGunSetupPreview.call(renderer, feedbackView);
  _drawAbilityTargetPreview.call(renderer, feedbackView);
  _drawAbilityObjects.call(renderer, feedbackView);
  _drawResourceMiningPreview.call(renderer, feedbackView);
  _drawMortarImpacts.call(renderer, feedbackView);
  _drawPanzerfaustShots.call(renderer, feedbackView);
  _drawPanzerfaustImpacts.call(renderer, feedbackView);

  assert(placementGfx.calls.some((call) => call[0] === "drawRoundedRect"), "renderer feedback reads placement through the feedback view");
  assert(groundGfx.calls.some((call) => call[0] === "drawCircle"), "renderer feedback reads command/preview state through the feedback view");
  assert(
    groundGfx.calls.some((call) => call[0] === "drawEllipse" && call[1] === 144 && call[2] === 165 && call[3] === 18),
    "renderer feedback draws attack target hover rings through the feedback view",
  );
  assert(
    groundGfx.calls.some((call) => call[0] === "drawEllipse" && call[1] === 208 && call[2] === 165) &&
      groundGfx.calls.some((call) => call[0] === "moveTo" && call[1] === 272 && call[2] === 160),
    "Tank Trap cluster preview rings every captured trap and draws its four-tile boundary",
  );
  assert(groundGfx.calls.some((call) => call[0] === "lineTo"), "renderer feedback reads resource mining preview through the feedback view");
  assert(feedbackGfx.calls.some((call) => call[0] === "drawPolygon"), "renderer feedback draws live mortar impacts without missing helper references");
  assert(feedbackGfx.calls.some((call) => call[0] === "drawRect" || call[0] === "drawPolygon"), "renderer feedback draws Panzerfaust shot and impact cues");
  assert(abilityObjectGfx.calls.some((call) => call[0] === "drawCircle"), "renderer feedback reads ability objects through the feedback view");
}

{
  const now = performance.now();
  const selected = [
    {
      id: 71,
      owner: 2,
      kind: KIND.MORTAR_TEAM,
      x: 96,
      y: 96,
      hp: 70,
      maxHp: 70,
      state: STATE.MOVE,
      orderPlan: [
        { kind: ORDER_STAGE.MOVE, x: 140, y: 128 },
        { kind: ORDER_STAGE.ATTACK_MOVE, x: 176, y: 150 },
      ],
      debugPath: {
        waypoints: [{ x: 110, y: 100 }, { x: 128, y: 116 }],
        goal: { x: 140, y: 128 },
      },
    },
    {
      id: 72,
      owner: 2,
      kind: KIND.ARTILLERY,
      x: 160,
      y: 96,
      hp: 200,
      maxHp: 200,
      setupState: SETUP.DEPLOYED,
      setupFacing: 0,
    },
    {
      id: 73,
      owner: 2,
      kind: KIND.BARRACKS,
      x: 128,
      y: 160,
      hp: 500,
      maxHp: 500,
      rallyPlan: [{ kind: "move", x: 190, y: 180 }],
    },
    {
      id: 74,
      owner: 2,
      kind: KIND.TANK,
      x: 224,
      y: 96,
      hp: 300,
      maxHp: 300,
      weaponRangeTiles: 7,
    },
  ];
  const controlPolicy = createControlPolicyProjection(
    createLabControlPolicy({ metadata: { role: LAB_ROLE.OPERATOR } }),
  );
  const feedbackState = {
    playerId: 1,
    spectator: true,
    players: [
      { id: 1, teamId: 1 },
      { id: 2, teamId: 2 },
    ],
    showUnitRangesEnabled: true,
    debugPathOverlaysEnabled: true,
    showAllDebugPathOverlays: false,
    selectedEntities() {
      return selected;
    },
    liveSmokeCanisters() { return []; },
    liveMortarLaunches() { return []; },
    liveMortarShells() { return []; },
    liveMortarTargets() { return []; },
    liveMortarImpacts() { return []; },
    liveArtilleryTargets() { return []; },
    liveArtilleryLaunches() { return []; },
    liveArtilleryImpacts() { return []; },
    liveMuzzleFlashes() { return []; },
    isOwnOwner(owner) {
      return owner === 1;
    },
    isAllyOwner() {
      return false;
    },
  };
  const feedbackView = buildRendererFeedbackView(feedbackState, {
    controlPolicy,
    selectedEntities: selected,
    clientIntent: {
      liveCommandFeedback() {
        return [
          { kind: "move", x: 210, y: 220, append: false, createdAt: now - 10, ownerId: 2 },
          { kind: "move", x: 240, y: 220, append: false, createdAt: now - 10, ownerId: 1 },
        ];
      },
    },
    now,
  });
  assert(feedbackView.issueAsOwnerId === 2, "lab renderer feedback resolves the selected issue-as owner");
  assert(feedbackView.feedbackOwnerId === 2, "lab renderer feedback resolves the current feedback owner");
  assert(feedbackView.isFeedbackOwner(2), "lab renderer feedback treats selected P2 as feedback owner");
  assert(!feedbackView.isFeedbackOwner(1), "lab renderer feedback does not treat raw playerId as feedback owner");
  assert(feedbackView.showSelectedFieldOfFireEnabled, "lab renderer feedback enables selected support-weapon field-of-fire inspection");

  const commandGfx = new RecordingGraphics();
  _drawCommandFeedback.call({ _groundFeedbackGfx: commandGfx }, feedbackView);
  assert(
    commandGfx.calls.filter((call) => call[0] === "drawCircle").length === 1,
    "lab command feedback filters markers to the controlled owner",
  );

  const rangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call({ _groundFeedbackGfx: rangeGfx, _map: { tileSize: 32 } }, feedbackView);
  assert(rangeGfx.calls.some((call) => call[0] === "lineTo"), "lab P2 selected units draw range rings");
  assert(
    !rangeGfx.calls.some((call) => call[0] === "arc"),
    "selected artillery use a regular maximum-range circle instead of a field-of-fire wedge",
  );
  assert(
    rangeGfx.calls.some((call) => call[0] === "lineStyle" && call[1] === 1 && call[3] === 0.68),
    "selected unit range rings draw at doubled opacity",
  );
  assert(
    rangeGfx.calls.filter((call) => call[0] === "beginFill").length === 1,
    "only the mortar annulus is tinted; the regular artillery range indicator remains unfilled",
  );
  assert(
    rangeGfx.calls.some((call) => call[0] === "lineTo" && call[1] > 446 && Math.abs(call[2] - 96) < 8),
    "unit range overlay can read per-entity dynamic range fields",
  );

  const minRangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: minRangeGfx, _map: { tileSize: 32 } },
    {
      playerId: 2,
      showUnitRangesEnabled: true,
      selectedEntities: () => [{
        id: 75,
        owner: 2,
        kind: KIND.TANK,
        x: 224,
        y: 96,
        weaponRangePx: 240,
        weaponMinRangePx: 96,
      }],
    },
  );
  assert(
    minRangeGfx.calls.some((call) => call[0] === "lineStyle" && call[1] === 1 && call[3] === 0.56),
    "selected unit minimum-range rings draw at doubled opacity",
  );

  const mortarRangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: mortarRangeGfx, _map: { tileSize: 32 } },
    {
      playerId: 2,
      showUnitRangesEnabled: true,
      selectedEntities: () => [{
        id: 78,
        owner: 2,
        kind: KIND.MORTAR_TEAM,
        x: 224,
        y: 96,
      }],
    },
  );
  const mortarCircles = mortarRangeGfx.calls.filter((call) => call[0] === "drawCircle");
  assert(
    mortarCircles.some((call) => call[3] === 544) && mortarCircles.some((call) => call[3] === 160),
    "selected mortar draws its 17-tile outer circle and five-tile dead zone without setup state",
  );
  assert(
    mortarRangeGfx.calls.some((call) => call[0] === "cut") &&
      !mortarRangeGfx.calls.some((call) => call[0] === "lineTo"),
    "selected mortar draws a seamless full-circle range band without setup or facing metadata",
  );
  assert(
    mortarRangeGfx.calls.findIndex((call) => call[0] === "beginFill") <
      mortarRangeGfx.calls.findIndex((call) => call[0] === "cut") &&
      mortarRangeGfx.calls.filter((call) => call[0] === "lineStyle").length === 2,
    "the v8 hole cut attaches to a completed fill and both annulus boundaries are stroked",
  );

  const workerRangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: workerRangeGfx, _map: { tileSize: 32 } },
    {
      playerId: 2,
      showUnitRangesEnabled: true,
      selectedEntities: () => [
        { id: 76, owner: 2, kind: KIND.WORKER, x: 256, y: 96 },
        {
          id: 77,
          owner: 2,
          kind: KIND.WORKER,
          x: 288,
          y: 96,
          weaponRangePx: 192,
          weaponMinRangePx: 64,
          weaponArcRad: Math.PI / 3,
          weaponFacing: 0,
        },
      ],
    },
  );
  assert(workerRangeGfx.calls.length === 0, "selected workers never draw unit range indicators");

  const spectatorRangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: spectatorRangeGfx, _map: { tileSize: 32 } },
    {
      playerId: 99,
      showUnitRangesEnabled: false,
      showAllUnitRangesEnabled: true,
      selectedEntities: () => [],
      unitRangeEntities: () => [
        { id: 101, owner: 1, kind: KIND.TANK, x: 128, y: 96, weaponRangePx: 224 },
        { id: 102, owner: 2, kind: KIND.TANK, x: 512, y: 96, weaponRangePx: 224 },
      ],
    },
  );
  assert(
    spectatorRangeGfx.calls.filter((call) =>
      call[0] === "lineStyle" && call[1] === 1 && call[2] === 0x8eb7ff && call[3] === 0.68
    ).length === 2,
    "spectator all-range mode draws visible units for every player without requiring selection or ownership",
  );

  const disabledRangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call(
    { _groundFeedbackGfx: disabledRangeGfx, _map: { tileSize: 32 } },
    { ...feedbackView, showUnitRangesEnabled: false },
  );
  assert(
    disabledRangeGfx.calls.filter((call) => call[0] === "lineStyle" && call[3] === 0.68).length === 1 &&
      !disabledRangeGfx.calls.some((call) => call[0] === "arc"),
    "only the selected tank keeps its regular range visible when unit ranges are disabled",
  );

  const setupGfx = new RecordingGraphics();
  _drawAntiTankGunSetupPreview.call(
    { _groundFeedbackGfx: setupGfx, _map: { tileSize: 32 } },
    {
      ...feedbackView,
      antiTankGunSetupPreview: {
        mouseX: 200,
        mouseY: 96,
        guns: [{ kind: KIND.ANTI_TANK_GUN, x: 160, y: 96 }],
      },
    },
  );
  assert(setupGfx.calls.some((call) => call[0] === "arc"), "lab P2 support weapons still draw setup-preview wedges");
  const setupArc = setupGfx.calls.find((call) => call[0] === "arc");
  assert(
    Math.abs((setupArc[4] + setupArc[5]) / 2) < 0.0001,
    "support setup wedge bisects the cursor direction",
  );

  const orderGfx = new RecordingGraphics();
  _drawOrderPlan.call({ _groundFeedbackGfx: orderGfx }, feedbackView);
  const connectorEnds = orderGfx.calls.filter((call, index, calls) =>
    call[0] === "lineTo" && calls[index + 1]?.[0] === "lineStyle" && calls[index + 1][1] === 1.5);
  assertDeepEqual(connectorEnds, [["lineTo", 140, 128], ["lineTo", 176, 150]],
    "lab P2 queued move and attack-move orders draw one thin, solid connector each");

  const debugGfx = new RecordingGraphics();
  _drawDebugPathOverlay.call({ _groundFeedbackGfx: debugGfx }, feedbackView);
  assert(debugGfx.calls.some((call) => call[0] === "drawCircle"), "lab P2 selected units draw debug path overlays");

  const rallyGfx = new RecordingGraphics();
  _drawRallyPoints.call({ _groundFeedbackGfx: rallyGfx }, feedbackView);
  assert(rallyGfx.calls.some((call) => call[0] === "drawPolygon"), "lab P2 selected producers draw rally lines");

  const ringGfx = new RecordingGraphics();
  _drawSelectionAndHp.call(
    {
      _staticSlot() {
        ringGfx.rtsStaticRedraw = true;
        return ringGfx;
      },
      _ringRadius() {
        return { rx: 12, ry: 8, cy: 0 };
      },
      _hpBarSlot() {
        return {};
      },
      _hpBar() {},
    },
    selected[0],
    new Set([selected[0].id]),
    feedbackView,
  );
  assert(
    ringGfx.calls.some((call) => call[0] === "lineStyle" && call[2] === COLORS.selectOwn),
    "lab P2 selected entities use own selection-ring color",
  );
}

{
  const selected = [
    {
      id: 81,
      owner: 1,
      kind: KIND.BARRACKS,
      x: 100,
      y: 100,
      hp: 500,
      maxHp: 500,
      rallyPlan: [{ kind: "move", x: 140, y: 110 }],
    },
    {
      id: 82,
      owner: 2,
      kind: KIND.BARRACKS,
      x: 260,
      y: 100,
      hp: 500,
      maxHp: 500,
      rallyPlan: [{ kind: "move", x: 300, y: 110 }],
    },
    {
      id: 83,
      owner: 1,
      kind: KIND.ANTI_TANK_GUN,
      x: 100,
      y: 180,
      hp: 120,
      maxHp: 120,
      setupState: SETUP.DEPLOYED,
      setupFacing: 0,
    },
    {
      id: 84,
      owner: 2,
      kind: KIND.ANTI_TANK_GUN,
      x: 260,
      y: 180,
      hp: 120,
      maxHp: 120,
      setupState: SETUP.DEPLOYED,
      setupFacing: Math.PI,
    },
  ];
  const controlPolicy = createControlPolicyProjection(
    createLabControlPolicy({ metadata: { role: LAB_ROLE.OPERATOR } }),
  );
  const feedbackState = {
    playerId: 1,
    spectator: true,
    players: [
      { id: 1, teamId: 1 },
      { id: 2, teamId: 2 },
    ],
    showUnitRangesEnabled: false,
    selectedEntities() {
      return selected;
    },
  };
  const feedbackView = buildRendererFeedbackView(feedbackState, { controlPolicy, selectedEntities: selected });
  assert(feedbackView.issueAsOwnerId === null, "mixed-owner lab selection has no issue-as owner");
  assert(feedbackView.feedbackOwnerId === null, "mixed-owner lab selection has no single feedback owner");
  assert(
    JSON.stringify(feedbackView.feedbackOwnerIds) === JSON.stringify([1, 2]),
    "mixed-owner lab feedback keeps selected owners inspectable",
  );
  assert(feedbackView.isFeedbackOwner(1), "mixed-owner lab feedback treats selected P1 as inspectable");
  assert(feedbackView.isFeedbackOwner(2), "mixed-owner lab feedback treats selected P2 as inspectable");
  assert(feedbackView.showSelectedFieldOfFireEnabled, "mixed-owner lab support weapons keep inspection cones enabled");

  const rallyGfx = new RecordingGraphics();
  _drawRallyPoints.call({ _groundFeedbackGfx: rallyGfx }, feedbackView);
  assert(
    rallyGfx.calls.filter((call) => call[0] === "drawPolygon").length === 2,
    "mixed-owner lab selections draw rally flags for every selected owner",
  );

  const rangeGfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call({ _groundFeedbackGfx: rangeGfx, _map: { tileSize: 32 } }, feedbackView);
  assert(
    rangeGfx.calls.filter((call) => call[0] === "arc").length >= 2,
    "mixed-owner lab selections draw field-of-fire wedges for every selected owner",
  );

  for (const entity of selected.slice(0, 2)) {
    const ringGfx = new RecordingGraphics();
    _drawSelectionAndHp.call(
      {
        _staticSlot() {
          ringGfx.rtsStaticRedraw = true;
          return ringGfx;
        },
        _ringRadius() {
          return { rx: 12, ry: 8, cy: 0 };
        },
        _hpBarSlot() {
          return {};
        },
        _hpBar() {},
      },
      entity,
      new Set([entity.id]),
      feedbackView,
    );
    assert(
      ringGfx.calls.some((call) => call[0] === "lineStyle" && call[2] === COLORS.selectOwn),
      "mixed-owner lab selected entities use controllable selection-ring color",
    );
  }
}

{
  const priorNow = performance.now;
  const fixedNow = 8200;
  const feedbackGfx = new RecordingGraphics();
  const tank = {
    id: 91,
    owner: 1,
    kind: KIND.TANK,
    x: 100,
    y: 100,
    weaponFacing: 0,
    facing: 0,
  };
  const target = {
    id: 92,
    owner: 2,
    kind: KIND.WORKER,
    x: 184,
    y: 100,
  };
  const mainMuzzle = { x: tank.x + 26.34592167915065, y: tank.y };
  const coaxMuzzle = { x: tank.x + 5.31346256527036, y: tank.y + 5 };

  performance.now = () => fixedNow - 100;
  try {
    _drawMuzzleFlashes.call({
      visualNow: () => fixedNow,
      _feedbackGfx: feedbackGfx,
      _map: { tileSize: 32 },
      _liveRigDefinitionsByKind: createLiveRigDefinitions(),
    }, {
      entityById(id) {
        return id === tank.id ? tank : id === target.id ? target : null;
      },
      weaponRecoil(id, kind, now) {
        assertApprox(now, fixedNow, 0.001, "muzzle origin samples recoil at the current frame time");
        return id === tank.id && kind === KIND.TANK ? 0.5 : 0;
      },
      liveMuzzleFlashes(now) {
        assertApprox(now, fixedNow, 0.001, "muzzle renderer samples current frame time");
        return [{
          from: tank.id,
          to: target.id,
          targetPos: { x: target.x, y: target.y },
          weaponKind: WEAPON_KIND.TANK_CANNON,
          createdAt: fixedNow,
        }, {
          from: tank.id,
          to: target.id,
          targetPos: { x: target.x, y: target.y },
          weaponKind: WEAPON_KIND.TANK_COAX,
          createdAt: fixedNow,
        }];
      },
    });
  } finally {
    performance.now = priorNow;
  }

  const tracerEnds = feedbackGfx.calls.filter(call => call[0] === "lineTo" && nearPoint(call, target));
  assert(tracerEnds.length === 2, "only the two coax strokes reach the target");
  const facets = feedbackGfx.calls.filter(call => call[0] === "drawPolygon");
  assert(facets.some(([, points]) => nearPoint(["origin", ...points], mainMuzzle)),
    "tank flare starts at the animated main muzzle");
  const circles = feedbackGfx.calls.filter((call) => call[0] === "drawCircle");
  assert(circles.length >= 2, "same-tick tank coax still draws visible muzzle flashes");
  const cannonCircles = circles.filter((call) => nearPoint(call, mainMuzzle));
  const coaxCircles = circles.filter((call) => nearPoint(call, coaxMuzzle));
  assert(cannonCircles.length === 0, "tank cannon circular muzzle flash is suppressed for the directional flare");
  assert(coaxCircles.length >= 2, "tank coax muzzle flash uses the animated coax muzzle anchor");
  assert(
    coaxCircles.every((call) => call[3] <= 7),
    "tank coax muzzle flash uses machine-gun scale rather than Tank cannon scale",
  );
  assert(
    feedbackGfx.calls.some((call) => call[0] === "moveTo" && nearPoint(call, coaxMuzzle)),
    "tank coax tracer starts at the coax muzzle anchor",
  );
  assert(
    feedbackGfx.calls.some((call) => (
      call[0] === "lineStyle" &&
      Math.abs(call[1] - 0.9) <= 0.0001 &&
      call[2] === 0xfff0a6
    )),
    "tank coax tracer uses a thinner bright MG tracer line",
  );
  assert(
    feedbackGfx.calls.some((call) => (
      call[0] === "lineStyle" &&
      Math.abs(call[1] - 0.375) <= 0.0001 &&
      call[2] === 0xffffff
    )),
    "tank coax tracer includes a thinner hot core line for readability",
  );
}

{
  const priorNow = performance.now;
  const fixedNow = 8400;
  const feedbackGfx = new RecordingGraphics();
  const tankReveal = {
    id: 93,
    owner: 2,
    kind: KIND.TANK,
    x: 200,
    y: 200,
    weaponFacing: Math.PI / 2,
    facing: 0,
    shotReveal: true,
  };
  const target = {
    id: 94,
    owner: 1,
    kind: KIND.WORKER,
    x: 200,
    y: 280,
  };
  const expectedCoaxMuzzle = { x: 195, y: 211.1384 };

  performance.now = () => fixedNow;
  try {
    _drawMuzzleFlashes.call({
      _feedbackGfx: feedbackGfx,
      _map: { tileSize: 32 },
      _liveRigDefinitionsByKind: createLiveRigDefinitions(),
    }, {
      entityById(id) {
        return id === tankReveal.id ? tankReveal : id === target.id ? target : null;
      },
      liveMuzzleFlashes() {
        return [{
          from: tankReveal.id,
          to: target.id,
          targetPos: { x: target.x, y: target.y },
          weaponKind: WEAPON_KIND.TANK_COAX,
          createdAt: fixedNow,
        }];
      },
    });
  } finally {
    performance.now = priorNow;
  }

  assert(
    feedbackGfx.calls.some((call) => call[0] === "moveTo" && nearPoint(call, expectedCoaxMuzzle)),
    "shot-reveal tank coax tracer uses the transformed coax muzzle when rig data is available",
  );
}

{
  const priorNow = performance.now;
  const fixedNow = 2000;
  const shell = {
    fromX: 100, fromY: 50,
    toX: 300, toY: 250,
    durationMs: 2000, createdAt: 1500,
  };
  const feedbackGfx = new RecordingGraphics();
  const groundGfx = new RecordingGraphics();

  performance.now = () => fixedNow;
  try {
    _drawMortarShells.call({ _groundFeedbackGfx: groundGfx, _feedbackGfx: feedbackGfx }, {
      liveMortarShells(now) {
        assertApprox(now, fixedNow, 0.001, "mortar shell renderer samples current frame time");
        return [shell];
      },
    });
  } finally {
    performance.now = priorNow;
  }

  const { sample, speed } = mortarFlight({}, shell);
  const start = sample(0), current = sample(0.25), end = sample(1);
  assert(start.z > 20 && start.x > shell.fromX, "shot starts above and ahead of the wheels");
  assert(start.slope > 0 && end.slope < 0, "nose turns down over the crest");
  assert(end.z === 0 && nearPoint([null, end.x, end.y], { x: shell.toX, y: shell.toY }),
    "shot reaches the target on the ground");
  const shadow = groundGfx.calls.find((call) => call[0] === "drawEllipse");
  assert(shadow && nearPoint(shadow, current.ground), "shadow follows the ground track");
  const rows = feedbackGfx.calls.filter(call => call[0] === "drawRect");
  const texel = 1;
  const onGrid = value => Math.abs(value / texel - Math.round(value / texel)) < 1e-6;
  assert(rows.length > 8 && rows.every(([, x, y, w, h]) =>
    onGrid(x - current.x) && onGrid(y - current.y) && onGrid(w) && h === texel &&
    Math.hypot(x + w / 2 - current.x, y + h / 2 - current.y) < 8 && y < shadow[2]),
    "shell pixels match the mortar model resolution around the elevated flight point");
  assert(!groundGfx.calls.some(call => call[0] === "drawCircle"), "no duplicate trajectory on the ground");
  const dots = feedbackGfx.calls.filter(call => call[0] === "drawCircle");
  const count = Math.ceil(speed / 10), first = Math.floor(count * 0.25) + 1;
  assert(dots.length === count - first && dots.every((dot, i) => nearPoint(dot, sample((i + first) / count))),
    "only fixed arc dots ahead of the shell remain");
  for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, undefined]) {
    const dust = new RecordingGraphics(), shadows = new RecordingGraphics();
    const launch = { x: 101, y: 53, toX: 101, toY: 253, facing, seed: 42 };
    drawMortarDust({ _feedbackGfx: dust, _groundFeedbackGfx: shadows }, launch, 0.3);
    const heading = facing ?? Math.PI / 2;
    const isShadow = ([op, color]) => op === "beginFill" && color === 0x624c33;
    assert(shadows.calls.some(isShadow) && !dust.calls.some(isShadow) && dust.calls.length > 0,
      "launch shadows stay on the ground beneath airborne dust");
    const pixels = [...dust.calls, ...shadows.calls].filter(call => call[0] === "drawRect");
    assert(pixels.length > 10 && pixels.every(([, x, y, w, h]) =>
      onGrid(x - launch.x) && onGrid(y - launch.y) && onGrid(w) && h === texel &&
      (x + w / 2 - launch.x) * Math.cos(heading) + (y + h / 2 - launch.y) * Math.sin(heading) < 0),
      "launch dust and shadow share the shell grid behind the frozen heading or target fallback");
  }
}

{
  const placementGfx = new RecordingGraphics();
  _drawPlacement.call({
    _placementGfx: placementGfx,
    _map: { tileSize: 32 },
  }, {
    placement: {
      building: KIND.TANK_TRAP,
      tileX: 0,
      tileY: 0,
      valid: true,
      lineSites: [
        { tileX: 0, tileY: 0, valid: true },
        { tileX: 2, tileY: 0, valid: false },
        { tileX: 4, tileY: 0, valid: true },
      ],
    },
  }, null);
  const rects = placementGfx.calls.filter((call) => call[0] === "drawRoundedRect");
  const fills = placementGfx.calls.filter((call) => call[0] === "beginFill");
  assert(rects.length === 3, "Tank Trap line placement preview draws each candidate site");
  assert(
    fills.some((call) => call[1] === COLORS.placeOk) && fills.some((call) => call[1] === COLORS.placeBad),
    "Tank Trap line placement preview distinguishes valid and invalid sites",
  );
}

{
  const unitPreview = new RecordingGraphics();
  drawLabToolPreview(unitPreview, {
    kind: "spawnEntity",
    payload: { kind: KIND.RIFLEMAN, owner: 2 },
    x: 96,
    y: 128,
  }, 32);
  assert(
    unitPreview.calls.some((call) => call[0] === "drawCircle" && call[1] === 96 && call[2] === 128),
    "armed Lab unit tools draw a unit ghost directly beneath the cursor",
  );

  const buildingPreview = new RecordingGraphics();
  drawLabToolPreview(buildingPreview, {
    kind: "spawnEntity",
    payload: { kind: KIND.RESOURCE_DEPOT, owner: 1 },
    x: 160,
    y: 160,
  }, 32);
  assert(
    buildingPreview.calls.some((call) => call[0] === "drawRoundedRect"),
    "armed Lab building tools draw their snapped footprint ghost",
  );

  const removePreview = new RecordingGraphics();
  drawLabToolPreview(removePreview, {
    kind: "removeSelectableUnits",
    x: 224,
    y: 192,
  }, 32);
  assert(
    removePreview.calls.filter((call) => call[0] === "lineTo").length === 2,
    "armed Lab remove tools draw a clear X beneath the cursor",
  );

  const feedbackView = buildRendererFeedbackView(
    { map: { width: 8, height: 8, tileSize: 32 } },
    {
      clientIntent: {
        labToolPreview: { toolId: "lab-tool-1", kind: "removeSelectableUnits", x: 224, y: 192 },
      },
    },
  );
  assert(
    feedbackView.labToolPreview?.kind === "removeSelectableUnits",
    "renderer feedback view carries the active Lab tool preview across the intent boundary",
  );
}

{
  const emptyRulerView = buildRendererFeedbackView({}, {
    clientIntent: { labRuler: { start: null, end: null, cursor: null } },
  });
  assert(
    emptyRulerView.labRuler === null,
    "feedback view omits empty Lab ruler state from ordinary presentation frames",
  );

  const restorePixi = installFakePixi();
  try {
    const layer = new PIXI.Container();
    const overlay = new LabRulerOverlay({ layer, pixi: PIXI });
    overlay.render({
      start: { x: 64, y: 96 },
      end: null,
      cursor: { x: 160, y: 224 },
    }, { tileSize: 32, zoom: 2 });
    assert(
      overlay.graphics.calls.some((call) => call[0] === "lineTo" && call[1] === 160 && call[2] === 224),
      "Lab ruler draws the live segment from its first point to the cursor",
    );
    assert(
      overlay.labels.some((label) => label.visible && label.text === "5 tiles"),
      "Lab ruler labels Euclidean segment length in tiles",
    );
    assert(
      overlay.labels.some((label) => label.visible && label.text === "X 2  Y 3") &&
        overlay.labels.some((label) => label.visible && label.text === "X 5  Y 7"),
      "Lab ruler labels both endpoint tile coordinates",
    );
    assert(
      overlay.labels.filter((label) => label.visible).every((label) => label.scaleX === 0.5),
      "Lab ruler labels compensate for camera zoom",
    );
    overlay.render({
      start: { x: 64, y: 96 },
      end: { x: 160, y: 224 },
      cursor: null,
    }, { tileSize: 32, zoom: 1 });
    assert(
      overlay.labels.some((label) => label.visible && label.text === "5 tiles"),
      "Lab ruler keeps the fixed segment label after its cursor leaves",
    );
    overlay.destroy();
    assert(
      overlay.graphics.destroyed && overlay.labels.every((label) => label.destroyed),
      "Lab ruler tears down every Pixi resource",
    );
  } finally {
    restorePixi();
  }
}
