// tests/client_contracts/spectator_at_cone_contracts.mjs
// Spectator-perspective anti-tank cone projection contracts.

import { assert } from "./assertions.mjs";
import { ANTI_TANK_GUN_FIELD_OF_FIRE_RAD } from "../../client/src/config.js";
import { KIND, LAB_ROLE, SETUP } from "../../client/src/protocol.js";
import { createLabControlPolicy } from "../../client/src/lab_control_policy.js";
import { createControlPolicyProjection } from "../../client/src/control_policy_projection.js";
import { buildRendererFeedbackView } from "../../client/src/renderer/feedback_view_model.js";
import { _drawSelectedUnitRanges } from "../../client/src/renderer/unit_ranges.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";

const visibleEntities = [
  {
    id: 301,
    owner: 2,
    kind: KIND.ANTI_TANK_GUN,
    x: 320,
    y: 256,
    facing: 0,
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
    setupFacing: 0,
    setupState: SETUP.DEPLOYED,
  },
  {
    id: 304,
    owner: 1,
    kind: KIND.ANTI_TANK_GUN,
    x: 512,
    y: 256,
    facing: 0,
    setupFacing: 0,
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

const spectatorView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    observerView: { mode: "player", playerId: 1 },
  },
  { entities: visibleEntities },
);
assert(
  spectatorView.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301,303,304",
  "live and replay spectators render every deployed anti-tank cone in the current projection",
);

const playerOneSpectatorView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 1 }],
    observerView: { mode: "player", playerId: 1 },
  },
  { entities: visibleEntities },
);
assert(
  playerOneSpectatorView.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301,303,304",
  "a player-vision spectator projection still renders every deployed anti-tank gun it receives",
);

const playerOneSnapshotDuringSwitch = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 1 }],
    observerView: { mode: "player", playerId: 2 },
  },
  { entities: visibleEntities },
);
assert(
  playerOneSnapshotDuringSwitch.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301,303,304",
  "a pending vision switch does not change the observer cone treatment before the new snapshot arrives",
);

const playerTwoSpectatorView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 2 }],
    observerView: { mode: "player", playerId: 1 },
  },
  { entities: visibleEntities },
);
assert(
  playerTwoSpectatorView.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301,303,304",
  "switching authoritative snapshots keeps observer cones independent of enemy relationships",
);

const rememberedDuringPlayerOneView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 1 }],
  },
  {
    entities: [],
    rememberedEnemyAntiTankGunThreats: [{
      id: 306,
      owner: 2,
      x: 320,
      y: 256,
      facing: 0,
    }],
  },
);
assert(
  rememberedDuringPlayerOneView.enemyAntiTankGunThreats()[0]?.threatMemory === true,
  "a single-player spectator projection renders that player's server-authored stale threat memory",
);

const sameMemoryDuringPlayerTwoView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 2 }],
  },
  {
    entities: [],
    rememberedEnemyAntiTankGunThreats: [{
      id: 306,
      owner: 2,
      x: 320,
      y: 256,
      facing: 0,
    }],
  },
);
assert(
  sameMemoryDuringPlayerTwoView.enemyAntiTankGunThreats()[0]?.threatMemory === true,
  "spectators retain any server-projected anti-tank memory independently of team relationship",
);

const unionSpectatorView = buildRendererFeedbackView(
  {
    ...state,
    spectator: true,
    playerResources: [{ id: 1 }, { id: 2 }],
  },
  { entities: visibleEntities },
);
assert(
  unionSpectatorView.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301,303,304",
  "multi-player union and omniscient projections show every deployed anti-tank cone",
);

const labSpectatorView = buildRendererFeedbackView(
  {
    ...state,
    playerId: 2,
    spectator: true,
    playerResources: [{ id: 1 }],
  },
  {
    entities: visibleEntities,
    controlPolicy: createControlPolicyProjection(createLabControlPolicy({
      metadata: { role: LAB_ROLE.OPERATOR },
    })),
  },
);
assert(
  labSpectatorView.enemyAntiTankGunThreats().map((entity) => entity.id).join(",") === "301",
  "Lab operators use the authoritative player-view projection rather than their viewer id",
);

const spectatorFallbackGfx = new RecordingGraphics();
_drawSelectedUnitRanges.call(
  { _groundFeedbackGfx: spectatorFallbackGfx, _map: { tileSize: 32 } },
  spectatorView,
);
assert(
  spectatorFallbackGfx.calls.some((call) =>
    call[0] === "lineStyle" && call[1] === 2 && call[2] === 0xffb000 && call[3] === 0.42),
  "spectator cones without a valid owner color retain the established threat-color fallback",
);

const spectatorMemoryView = buildRendererFeedbackView({
  ...state,
  spectator: true,
  players: [{ id: 1, teamId: 1, color: "#4f8cff" }, { id: 2, teamId: 2, color: "#ed5a5a" }],
}, {
  entities: [],
  rememberedEnemyAntiTankGunThreats: [{
    id: 306,
    owner: 2,
    kind: KIND.ANTI_TANK_GUN,
    x: 320,
    y: 256,
    facing: 0,
    weaponFacing: Math.PI / 2,
    setupState: SETUP.DEPLOYED,
  }],
});
const spectatorMemoryGfx = new RecordingGraphics();
_drawSelectedUnitRanges.call(
  { _groundFeedbackGfx: spectatorMemoryGfx, _map: { tileSize: 32 } },
  spectatorMemoryView,
);
assert(
  spectatorMemoryGfx.calls.some((call) =>
    call[0] === "lineStyle" && call[1] === 1.3 && call[2] === 0xed5a5a && call[3] === 0.18),
  "spectator stale-intel cones retain their owning-team tint with remembered opacity",
);
assert(
  spectatorMemoryGfx.calls.some((call) =>
    call[0] === "lineStyle" && call[1] === 1.25 && call[2] === 0xfff1f5 && call[3] === 0.58),
  "spectator stale-intel cones retain the remembered question-mark cue",
);
assert(
  spectatorMemoryGfx.calls.some((call) => call[0] === "arc" &&
    Math.abs(call[4] + ANTI_TANK_GUN_FIELD_OF_FIRE_RAD / 2) <= 0.001),
  "spectator stale-intel cones stay on frozen memory facing instead of weapon facing",
);

const renderOnlyView = buildRendererFeedbackView(state, {
  entities: [{
    id: 307, owner: 2, kind: KIND.ANTI_TANK_GUN,
    x: 320, y: 256, setupFacing: 0, setupState: SETUP.DEPLOYED,
    visionOnly: true,
  }],
});
assert(
  renderOnlyView.enemyAntiTankGunThreats().length === 0,
  "render-only enemy intel never expands into an actionable threat cone",
);

const dynamicFriendlyGfx = new RecordingGraphics();
_drawSelectedUnitRanges.call(
  { _groundFeedbackGfx: dynamicFriendlyGfx, _map: { tileSize: 32 } },
  {
    playerId: 1,
    showUnitRangesEnabled: true,
    enemyAntiTankGunThreats: () => [],
    selectedEntities: () => [{
      id: 308, owner: 1, kind: KIND.ANTI_TANK_GUN,
      x: 320, y: 256, setupFacing: 0, weaponFacing: Math.PI / 2,
      setupState: SETUP.DEPLOYED,
      weaponRangeProfile: {
        maxPx: 240,
        arcRad: ANTI_TANK_GUN_FIELD_OF_FIRE_RAD,
        facing: Math.PI / 2,
      },
    }],
  },
);
assert(
  dynamicFriendlyGfx.calls.some((call) => call[0] === "arc" &&
    Math.abs(call[3] - 240) <= 0.001 &&
    Math.abs(call[4] + ANTI_TANK_GUN_FIELD_OF_FIRE_RAD / 2) <= 0.001),
  "dynamic range metadata refines AT radius without rotating its fixed setup field",
);
