// Big Gun replaces the retired point/blanket barrage controls.
import { assert } from "./assertions.mjs";
import { ABILITIES, ARTILLERY_MAX_RANGE_TILES, ARTILLERY_MIN_RANGE_TILES, ARTILLERY_FIELD_OF_FIRE_RAD, ANTI_TANK_GUN_FIELD_OF_FIRE_RAD, STATS } from "../../client/src/config.js";
import { ABILITY, KIND, SETUP } from "../../client/src/protocol.js";
import { _drawSelectedUnitRanges } from "../../client/src/renderer/unit_ranges.js";
import { RecordingGraphics } from "./pixi_fakes.mjs";

assert(STATS[KIND.ARTILLERY].label === "Big Gun", "unit is named Big Gun");
assert(ARTILLERY_MAX_RANGE_TILES === 35 && ARTILLERY_MIN_RANGE_TILES === 0, "direct fire reaches 35 tiles with no minimum");
assert(ARTILLERY_FIELD_OF_FIRE_RAD === ANTI_TANK_GUN_FIELD_OF_FIRE_RAD, "AT-style firing arc");
for (const ability of [ABILITY.POINT_FIRE, ABILITY.BLANKET_FIRE]) {
  assert(ABILITIES[ability].carriers.length === 0 && ABILITIES[ability].commandCard === false, "retired barrage has no carriers or card entry");
}
for (const setupState of [SETUP.PACKED, SETUP.DEPLOYED]) {
  const gfx = new RecordingGraphics();
  _drawSelectedUnitRanges.call({ _feedbackGfx: gfx, _map: { tileSize: 32 } }, {
    playerId: 1, showUnitRangesEnabled: true,
    selectedEntities: () => [{ id: 1, owner: 1, kind: KIND.ARTILLERY, x: 100, y: 100, setupState, setupFacing: 0 }],
  });
  assert((gfx.calls.length > 0) === (setupState === SETUP.DEPLOYED), "range wedge requires deployment");
}
