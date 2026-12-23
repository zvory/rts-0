import { createPixiBackendBundle } from "../../client/src/renderer/backend_bundle.js";
import { HUD } from "../../client/src/hud.js";
import { FACTION_CATALOGS, CULTIVATORS_FACTION_ID, PLAYER_PALETTE } from "../../client/src/config.js";
import { DEFAULT_FACTION_ID } from "../../client/src/protocol.js";
import { liveUnitIconMarkupFor } from "../../client/src/renderer/rigs/unit_icon_sources.js";
import { HudSelectionPanel } from "../../client/src/hud_selection_panel.js";
import { KIND } from "../../client/src/protocol.js";
import { assert } from "./assertions.mjs";
import { withFakeHudDocument } from "./fakes.mjs";

const { unitIconMarkupForKind } = createPixiBackendBundle();

withFakeHudDocument(({ FakeElement }) => {
  const panel = new FakeElement("section");
  const tanks = Array.from({ length: 3 }, (_, index) => ({
    id: 1100 + index,
    owner: 1,
    kind: KIND.TANK,
  }));
  const iconMarkup = unitIconMarkupForKind(KIND.TANK, { teamColor: "#0072b2" });
  assert(iconMarkup.includes("command-portrait"), "Tank selection uses the shared model portrait");
  const iconOptions = [];
  let teamColor = "#0072b2";
  const selectionPanel = new HudSelectionPanel(
    panel,
    {
      selectedEntities: () => tanks,
      playerById: (id) => id === 1 ? { id: 1, color: teamColor } : null,
    },
    null,
    (kind, options) => {
      iconOptions.push(options);
      return unitIconMarkupForKind(kind, options);
    },
  );

  selectionPanel.render();
  const blocks = panel.querySelectorAll(".sel-budget-block");
  assert(
    blocks.length === tanks.length &&
      blocks.every((block) =>
        block.className.includes("has-unit-render-icon") && block.innerHTML === iconMarkup),
    "HUD multi-selection blocks render injected renderer-authored unit icons",
  );
  assert(
    iconOptions.every((options) => options?.teamColor === "#0072b2"),
    "HUD multi-selection icons receive their owning player's team color",
  );

  teamColor = "#d55e00";
  selectionPanel.render();
  assert(
    iconOptions.at(-1)?.teamColor === "#d55e00",
    "HUD multi-selection icons refresh when player color metadata changes",
  );
});

const portraits = new Set();
const trainable = new Set();
for (const faction of [DEFAULT_FACTION_ID, CULTIVATORS_FACTION_ID]) {
  const { units, trainables } = FACTION_CATALOGS[faction];
  for (const kind of Object.values(trainables).flat()) {
    if (units.includes(kind)) trainable.add(kind);
  }
}
function trainIcon(kind, color) {
  return HUD.prototype._descriptorButtonOptions.call({
    unitIconMarkupForKind,
    _selectedOwnerColor: () => color,
  }, { unitIconKind: kind }).unitIconMarkup;
}
for (const kind of trainable) {
  for (const color of PLAYER_PALETTE) {
    const icon = trainIcon(kind, color);
    assert(icon.includes("command-portrait"), `Training portrait for ${kind} ${color}`);
    assert(icon === unitIconMarkupForKind(kind, { teamColor: color }) && !icon.includes("<image"),
      `Selection, Tab and training share one compact portrait for ${kind} ${color}`);
    assert(!portraits.has(icon), `Distinct portrait cell for ${kind} ${color}`);
    portraits.add(icon);
  }
  assert(!liveUnitIconMarkupFor(kind).includes("command-portrait"), "Shared icon route remains independent");
}
for (const [kind, teamColor] of [[KIND.GOLEM, "#0072b2"], [KIND.STEEL_MINE, "#0072b2"], [KIND.TANK, "#123456"]]) {
  assert(trainIcon(kind, teamColor) === liveUnitIconMarkupFor(kind, { teamColor }), "Unmapped training icons use rig fallback");
}
for (const kind of [KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT]) {
  const options = { teamColor: "#d55e00", daoMaster: true };
  assert(unitIconMarkupForKind(kind, options) === liveUnitIconMarkupFor(kind, options),
    `Master ${kind} keeps its distinct artwork`);
}
