import assert from "node:assert/strict";
import { KIND } from "../../client/src/protocol.js";
import { ClientIntent } from "../../client/src/client_intent.js";
import { createOrthographicProjectionSnapshot } from "../../client/src/camera_projection.js";
import { withModelOutlines } from "../../client/src/input/model_click.js";
import { hoverUnitId } from "../../client/src/input/selection.js";
import { buildSelectionScene } from "../../client/src/input/selection_projection.js";
import { UnitHover } from "../../client/src/renderer/unit_outline_filter.js";
import { HealthIcons, roleFillEnd } from "../../client/src/renderer/health_icons.js";
import { buildRendererFeedbackView } from "../../client/src/renderer/feedback_view_model.js";

const unit = { id: 1, owner: 2, kind: "rifleman", x: 100, y: 100, hp: 25, maxHp: 45 };
const projection = createOrthographicProjectionSnapshot({
  x: 0, y: 0, zoom: 1, worldW: 1024, worldH: 1024, viewW: 800, viewH: 800,
}, 800);
const scene = e => withModelOutlines(buildSelectionScene({ entities: [e], projection }),
  new Map([[1, [e.x, e.y, 12, 37, 4]]]));
const intent = new ClientIntent();
const input = {
  mouse: { x: 102, y: 72 }, dom: { matches: () => true },
  clientIntent: intent, selectionScene: scene(unit), inputRouter: {},
};
assert.equal(hoverUnitId(input), 1);
for (const delta of [
  { mouse: null }, { _drag: {} }, { _panDrag: {} }, { _formationGesture: {} },
  { dom: { matches: () => false } }, { pointerLocked: true, inputRouter: { hoverZone: {} } },
  { inputRouter: { activePreviewSurface: () => "minimap" } }, { inputRouter: { captureZone: {} } },
  { clientIntent: { commandTarget: "attack" } }, { clientIntent: { placement: {} } },
  { clientIntent: { activeLabTool: {} } },
]) assert.equal(hoverUnitId({ ...input, ...delta }), null);
for (const delta of [
  { x: 300 }, { hp: 0 }, { aboveFogReveal: true }, { visionOnly: true }, { shotReveal: true },
]) assert.equal(hoverUnitId({ ...input, selectionScene: scene({ ...unit, ...delta }) }), null);
assert.equal(hoverUnitId({ ...input, dom: { matches: () => false }, pointerLocked: true }), 1);
intent.updateHoverUnit(1);
assert.equal(buildRendererFeedbackView({}, { clientIntent: intent }).hoverUnitId, 1);
assert.equal(buildRendererFeedbackView({}, { clientIntent: intent, previewSurface: "minimap" }).hoverUnitId, null);
assert.deepEqual(intent.commandFeedback, []);

const hover = new UnitHover();
hover.filter = { destroy() { this.destroyed = true; } };
const old = {};
const units = [
  unit, { ...unit, id: 2 }, { ...unit, id: 3, owner: 1 }, { ...unit, id: 4, kind: "tank" },
  { ...unit, id: 5, visionOnly: true }, { ...unit, id: 6, hp: 0 }, { ...unit, id: 7, shotReveal: true },
];
const rigs = new Map(units.map(e => [e.id, { container: { visible: true, filters: [old] } }]));
const filters = id => rigs.get(id).container.filters;
hover.update(units, rigs, 1);
assert.deepEqual(filters(1), [old, hover.filter]);
assert.deepEqual(filters(2), [old, hover.filter]);
for (const { id } of units.slice(2)) assert.deepEqual(filters(id), [old]);
const retained = filters(1);
hover.update(units, rigs, 1);
assert.equal(filters(1), retained);
hover.update(units.slice(1), rigs, 1);
assert.deepEqual(filters(1), [old]);
assert.deepEqual(filters(2), [old]);
hover.update(units, rigs, 3);
assert.deepEqual(filters(3), [old, hover.filter]);
hover.destroy();
assert.deepEqual(filters(3), [old]);
assert(hover.filter.destroyed);

assert.equal(roleFillEnd(30, 3, 1, 8), 30);
assert.equal(roleFillEnd(30, 3, 0.5, 8), 15);
assert.equal(roleFillEnd(30, 3, 1 / 3, 8), 10);
assert.equal(roleFillEnd(30, 3, 1 / 6, 8), 1);
assert.equal(roleFillEnd(30, 3, 0, 8), -8);
// Exercise the retained per-bar clip without a browser or GL context.
const clip = { frame: { x: 0, width: 0 }, count: 0, update() { this.count++; } };
const roleIcon = {
  fill: { texture: clip }, empty: {}, position: { set() {} }, scale: { set() {} },
};
const slot = { roleIcon, renderable: false };
const icons = Object.create(HealthIcons.prototype);
icons.views = new Map([[unit.kind, { x: 10, y: 0, offset: 3, texture: {} }]]);
const draw = (fraction, show = true) => icons.draw(slot, unit.kind, 1, 15, 3, fraction, 0x445566, show);
assert.equal(draw(1), 1);
const fullWidth = clip.frame.width;
assert(slot.renderable && roleIcon.visible && !roleIcon.empty.visible);
assert.equal(roleIcon.fill.tint, 0x445566);
assert.equal(draw(0.5), 0.5);
assert.equal(clip.count, 1);
assert.equal(draw(0.05), 0);
assert(roleIcon.empty.visible && clip.frame.width > 0 && clip.frame.width < fullWidth);
draw(0.05);
assert.equal(clip.count, 2);
assert.equal(draw(0.05, false), 0.05);
assert.equal(roleIcon.visible, false);
assert.equal(draw(1), 1);
assert.equal(clip.frame.width, fullWidth);
const workerView = { x: 0, y: 0, offset: 3.5, texture: {} };
const serfView = { ...workerView, y: 192, texture: {} };
icons.views.set(KIND.WORKER, workerView);
icons.views.set("serf", serfView);
for (const [faction, view] of [["cultivators", serfView], ["kriegsia", workerView]]) {
  assert.equal(icons.draw(slot, KIND.WORKER, 1, 15, 3, 0.5, 1, true, faction), 0.5);
  assert.equal(roleIcon.empty.texture, view.texture);
  assert.equal(clip.frame.y, view.y);
}
console.log("role_health_hover: ok");
