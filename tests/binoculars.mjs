import assert from "node:assert/strict";
import { Fog } from "../client/src/fog.js";
import { KIND, SETUP, UPGRADE } from "../client/src/protocol.js";
import { supportWeaponSetupTargets } from "../client/src/input/support_weapon_setup_targeting.js";
import { setupSupportWeaponDescriptor } from "../client/src/hud_unit_commands.js";
import { createLiveRigDefinitions } from "../client/src/renderer/rigs/live_routing.js";
import { buildCommandCardDescriptors } from "../client/src/hud_command_card.js";
import { gridHotkeyForSlot } from "../client/src/hud_command_layout.js";
import { Input } from "../client/src/input/index.js";
import { ClientIntent } from "../client/src/client_intent.js";
import { ORDER_STAGE } from "../client/src/protocol.js";

const observers = [-100, 0, 100].map((offset, i) => ({
  id: i + 1, kind: KIND.BINOCULARS, x: 1040, y: 1040 + offset,
}));
const near = supportWeaponSetupTargets(observers, { x: 1140, y: 1040 });
const far = supportWeaponSetupTargets(observers, { x: 1640, y: 1040 });
assert.deepEqual(near.map(({ facing }) => facing), [-Math.PI/4, 0, Math.PI/4]);
assert.ok(far[0].facing > near[0].facing && far[2].facing < near[2].facing);
assert.equal(setupSupportWeaponDescriptor({}, observers).label, "Binoculars");
assert.ok(createLiveRigDefinitions().has(KIND.BINOCULARS));
const fog = new Fog(72, 72);
const visible = (dx, dy) => fog.visibleGrid[(32+dy)*72+32+dx];
for (const [setupState, setupFacing, front, back, side] of [
  [SETUP.PACKED, 0, 0, 0, 1],
  [SETUP.SETTING_UP, 0, 0, 0, 1],
  [SETUP.DEPLOYED, 0, 1, 0, 0],
  [SETUP.DEPLOYED, Math.PI, 0, 1, 0],
  [SETUP.TEARING_DOWN, Math.PI, 0, 1, 0],
  [SETUP.PACKED, 0, 0, 0, 1],
]) {
  for (let i=0; i<3; i++) {
    fog.update([{...observers[1], setupState, setupFacing}], 32);
    assert.equal(visible(28,0), front);
    assert.equal(visible(-28,0), back);
    assert.equal(visible(0,14), side);
    assert.equal(visible(0,3), 1);
  }
}

for (let tick = 0; tick < 30; tick++) {
  const reach = 14 + Math.floor(14 * tick / 30);
  fog.update([{...observers[1], setupState: SETUP.SETTING_UP, setupFacing: 0, binocularRangeTiles: reach}], 32);
  assert.equal(visible(reach, 0), 1);
  assert.equal(visible(reach + 1, 0), 0);
  assert.equal(visible(0, 4), 0);
  assert.equal(visible(0, 3), 1);
}

const barracks = { id: 8, owner: 1, kind: KIND.BARRACKS };
const centre = { id: 9, owner: 1, kind: KIND.TRAINING_CENTRE };
const rifle = { ...observers[1], owner: 1, kind: KIND.RIFLEMAN };
const equipped = { ...rifle, setupState: SETUP.PACKED };
fog.update([rifle], 32);
assert.equal(visible(0, 14), 0);
fog.update([equipped], 32);
assert.equal(visible(0, 14), 1);
fog.update([{ ...equipped, setupState: SETUP.DEPLOYED, setupFacing: 0 }], 32);
assert.equal(visible(0, 14), 0);
assert.equal(visible(28, 0), 1);
function card(entity, hasCentre) {
  return buildCommandCardDescriptors({
    playerId: 1, selection: [entity], entities: [entity],
    resources: { steel: 50, oil: 50, supply: 0, supplyCap: 10 }, upgrades: [],
    playerHasCompleteKind: (kind) => hasCentre && kind === KIND.TRAINING_CENTRE,
  }).slots;
}
const focus = card({ ...observers[0], owner: 1 }, true);
assert.equal(focus[6].label, "Binoculars");
assert.equal(gridHotkeyForSlot(6), "Z");
assert.equal(card(barracks, true).some(slot => slot?.label === "Binoculars"), false);
const research = card(centre, true).find(slot => slot?.id === `research:${UPGRADE.BINOCULARS}`);
assert.ok(research.enabled);
assert.deepEqual(research.researchDefinition.cost, { steel: 75, oil: 75 });
assert.equal(research.researchDefinition.researchTicks, 600);
assert.equal(card(rifle, true)[6], null);
assert.equal(card(equipped, true)[6].label, "Binoculars");

const input = Object.create(Input.prototype);
const selected = observers.map(e => ({
  ...e, kind: KIND.RIFLEMAN, setupState: SETUP.PACKED, owner: 1, orderPlan: [{ kind: ORDER_STAGE.MOVE, x: 1200, y: e.y }],
}));
selected.push({ id: 8, kind: KIND.RIFLEMAN, owner: 1 });
input.mouse = { x: 1600, y: 1040 };
input.state = { playerId: 1, map: { tileSize: 32 }, selectedEntities: () => selected };
input.clientIntent = new ClientIntent();
input.clientIntent.beginCommandTarget("setupAntiTankGuns", { shiftKey: true });
input._groundAtScreen = (x, y) => ({ x, y });
input._refreshAntiTankGunSetupPreview();
const guns = input.clientIntent.antiTankGunSetupPreview.guns;
assert.deepEqual(guns.map(e => e.x), [1200, 1200, 1200]);
assert.ok(guns[0].setupAimY < guns[0].y && guns[2].setupAimY > guns[2].y);
const commands = [];
input.commandInteraction = { issueCommand: c => commands.push(c) };
input._selectedOwnUnitIds = () => selected.map(e => e.id);
input._resourceAtScreen = () => null;
input._addCommandFeedback = () => {};
input._issueTargetedCommand(input.mouse);
assert.deepEqual(commands, [{ c: "setupAntiTankGuns", units: [1,2,3], x: 1600, y: 1040, queued: true }]);

const battery = Array.from({length: 5}, (_, i) => ({
  id: 10+i, kind: KIND.ANTI_TANK_GUN, x: 800 + 96*i, y: 1100,
}));
const spotters = battery.map(e => ({ ...e, id: e.id+5, kind: KIND.BINOCULARS, y: e.y+64 })).reverse();
const mixed = [...battery, ...spotters];
assert.equal(setupSupportWeaponDescriptor({}, mixed).label, "Set Up");
const aim = {x: 992, y: 300};
const paired = supportWeaponSetupTargets(mixed, aim);
assert.deepEqual(paired.slice(0,5), supportWeaponSetupTargets(battery, aim));
assert.deepEqual(paired.slice(5).reverse().map(t => t.facing), paired.slice(0,5).map(t => t.facing));
const closeAim = { x: 992, y: 900 };
const closeTargets = supportWeaponSetupTargets(mixed, closeAim);
assert.deepEqual(closeTargets.slice(0,5), supportWeaponSetupTargets(battery, closeAim));
for (const target of closeTargets.slice(5)) {
  assert.equal(target.x, closeAim.x);
  assert.equal(target.y, closeAim.y + 64);
}
