import assert from "node:assert/strict";
import { KIND } from "../../client/src/protocol.js";
import { ClientIntent } from "../../client/src/client_intent.js";
import { createOrthographicProjectionSnapshot } from "../../client/src/camera_projection.js";
import { withModelOutlines } from "../../client/src/input/model_click.js";
import { hoverUnitId } from "../../client/src/input/selection.js";
import { buildSelectionScene } from "../../client/src/input/selection_projection.js";
import { UnitHover } from "../../client/src/renderer/unit_outline_filter.js";
import { HealthIcons } from "../../client/src/renderer/health_icons.js";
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
const previousPixi = globalThis.PIXI;
globalThis.PIXI = {
  Filter: class {
    constructor(options) { this.clipToViewport = options.clipToViewport ?? true; }
    destroy() { this.destroyed = true; }
  },
  GlProgram: { from: options => options },
};
const old = {};
const units = [
  unit, { ...unit, id: 2 }, { ...unit, id: 3, owner: 1 }, { ...unit, id: 4, kind: "tank" },
  { ...unit, id: 5, visionOnly: true }, { ...unit, id: 6, hp: 0 }, { ...unit, id: 7, shotReveal: true },
];
const rigs = new Map(units.map(e => [e.id, { container: { visible: true, filters: [old] } }]));
const filters = id => rigs.get(id).container.filters;
hover.update(units, rigs, 1);
globalThis.PIXI = previousPixi;
assert.equal(hover.filter.clipToViewport, false);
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

// Exercise the retained per-bar clip without a browser or GL context.
const clip = { frame: { x: 0, width: 0 }, count: 0, update() { this.count++; } };
const roleIcon = {
  fill: { texture: clip }, empty: {},
  position: { set(x) { this.x = x; } },
  scale: { set(x) { this.x = x; } },
};
const slot = { roleIcon, renderable: false };
const icons = Object.create(HealthIcons.prototype);
const rifleView = { x: 10, y: 0, edge: 10.1, silhouetteLeft: 4, texture: {} };
const launcherView = { ...rifleView, x: 192, y: 192, edge: 8, texture: {} };
const workerView = { ...rifleView, x: 0, texture: {} };
const serfView = { ...workerView, y: 192, texture: {} };
icons.views = new Map([
  [KIND.RIFLEMAN, rifleView], [KIND.PANZERFAUST, launcherView],
  [KIND.WORKER, workerView], ["serf", serfView],
]);
const draw = (fraction, show = true) => icons.draw(slot, unit, 15, 3, fraction, 0x445566, show);
draw(1);
const fullWidth = clip.frame.width;
assert(slot.renderable && roleIcon.visible && !roleIcon.empty.visible);
assert.equal(roleIcon.fill.tint, 0x445566);
assert.equal(fullWidth, 192);
assert(Math.abs(roleIcon.position.x + rifleView.edge - (-16)) < 0.001,
  "the silhouette covers the outer left border");
for (const fraction of [0.27, 0.05]) {
  draw(fraction);
  assert(roleIcon.empty.visible && roleIcon.fill.visible);
  const overhang = (roleIcon.position.x + rifleView.silhouetteLeft) - (-15);
  const expectedEdge = 30 * fraction - 15 + overhang * Math.max(0, 1 - fraction * 3);
  assert(Math.abs(roleIcon.position.x + clip.frame.width * roleIcon.scale.x - expectedEdge) < 0.001,
    "the tinted icon follows the fill and drains the overhang with the leftmost cell");
}
draw(0.05);
assert.equal(clip.count, 3, "repeated frames reuse the color clip");
draw(0);
assert(roleIcon.empty.visible && !roleIcon.fill.visible, "the overhang has no tint at zero HP");
draw(0.05, false);
assert.equal(roleIcon.visible, false);

const launcher = { kind: KIND.PANZERFAUST, panzerfaustLoaded: true };
for (const [entity, view] of [
  [launcher, launcherView],
  [{ ...launcher, panzerfaustWindupProgress: 0.9 }, launcherView],
  [{ ...launcher, panzerfaustLoaded: false }, rifleView],
  [launcher, launcherView],
]) {
  icons.draw(slot, entity, 15, 3, 0.05, 1, true);
  assert.equal(roleIcon.empty.texture, view.texture);
  assert.equal(clip.frame.x, view.x);
  assert.equal(clip.frame.y, view.y);
}
for (const [faction, view] of [["cultivators", serfView], ["kriegsia", workerView]]) {
  icons.draw(slot, { kind: KIND.WORKER }, 15, 3, 0.5, 1, true, faction);
  assert.equal(roleIcon.empty.texture, view.texture);
  assert.equal(clip.frame.y, view.y);
}
console.log("role_health_hover: ok");
