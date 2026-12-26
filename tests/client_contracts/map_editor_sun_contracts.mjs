import assert from "node:assert/strict";
import { withFakeDocument } from "./fakes.mjs";

import { createMapEditorPresentation } from "../../client/src/map_editor_presentation.js";
import {
  createMapEditorSunSettings,
  commitMapEditorStalingradTime,
  commitMapEditorSunField,
  previewMapEditorStalingradTime,
  previewMapEditorSunDirectionField,
  previewMapEditorSunField,
  restoreMapEditorSunPreview,
} from "../../client/src/map_editor_sun_controls.js";
import {
  boundedStalingradTime,
  formatStalingradTime,
  STALINGRAD_SUN_PRESET,
  stalingradSunAtTime,
  stalingradTimeFromSun,
} from "../../client/src/map_editor_stalingrad_sun.js";
import {
  mapEditorSunDirectionPreview,
  MapEditorViewport,
} from "../../client/src/map_editor_viewport.js";
import { MapEditorWorkerRenderer } from "../../client/src/renderer/map_editor_worker_renderer.js";
import { TERRAIN } from "../../client/src/protocol.js";
import {
  authoredMapFromMaterialized,
  materializedMapsEqual,
  MapEditorSession,
  MAP_EDITOR_DEFAULT_SUN,
} from "../../client/src/map_editor_session.js";

const elevation = Array.from({ length: 16 * 16 }, (_, index) => index < 16 * 8 ? 1 : 4);
const authored = authoredMapFromMaterialized({
  name: "Relief", description: "", size: 16,
  terrain: Array(16 * 16).fill(TERRAIN.GRASS), elevation,
  sun: { azimuthDegrees: 315, elevationDegrees: 20, warmth: 70 },
  starts: [], baseSites: [], doodads: [],
});
const session = new MapEditorSession({ storage: null });
session.loadAuthoredMap(authored);
const viewport = {
  session,
  terrainRevision: 0,
  pendingTerrainUpdate: null,
  camera: { worldW: 1, setBounds() {} },
  root: { clientWidth: 800, clientHeight: 600 },
};
MapEditorViewport.prototype.rebuildTerrain.call(viewport);
assert.deepEqual(viewport.pendingTerrainUpdate.sun, authored.sun,
  "editor terrain replacement carries authored sun conditions");
assert.deepEqual(viewport.pendingTerrainUpdate.elevation, elevation,
  "editor terrain replacement carries materialized elevation");
assert.equal(MapEditorViewport.prototype.previewSunConditions.call(viewport, {
  azimuthDegrees: 90, elevationDegrees: 8, warmth: 95,
}), true);
assert.deepEqual(viewport.pendingTerrainUpdate.sun, {
  azimuthDegrees: 90, elevationDegrees: 8, warmth: 95,
}, "sun preview replaces the latest pending worker update without mutating the draft");
assert.deepEqual(session.draft.sun, authored.sun);

const previews = [];
const previewViewport = { previewSunConditions: (sun) => { previews.push(sun); return true; } };
assert.equal(previewMapEditorSunField(session, previewViewport, "elevationDegrees", 7), true);
assert.deepEqual(previews, [{ azimuthDegrees: 315, elevationDegrees: 7, warmth: 70 }]);
const directionPreviews = [];
const directionViewport = {
  previewSunDirection: (degrees) => directionPreviews.push(degrees),
  previewSunConditions: (sun) => { previews.push(sun); return true; },
};
assert.equal(previewMapEditorSunDirectionField(session, directionViewport, 90), true);
assert.deepEqual(directionPreviews, [90], "direction input publishes the temporary map guide");
assert.equal(previews.at(-1).azimuthDegrees, 90, "the guide and live lighting use the same azimuth");
assert.deepEqual(mapEditorSunDirectionPreview({ width: 100, height: 80 }, 0), {
  fromX: 1600, fromY: 1280, toX: 1600, toY: 819.2,
  azimuthDegrees: 0, label: "Sun source · 0° N",
}, "zero degrees points from map centre toward north");
const eastGuide = mapEditorSunDirectionPreview({ width: 100, height: 80 }, 90);
assert.equal(eastGuide.toX, 2060.8);
assert(Math.abs(eastGuide.toY - 1280) < 1e-9, "90 degrees points east without vertical drift");
assert.equal(STALINGRAD_SUN_PRESET.dateLabel, "23 Aug 1942");
assert.equal(STALINGRAD_SUN_PRESET.latitudeDegrees, 48.7);
assert.equal(boundedStalingradTime(3), 5.25);
assert.equal(boundedStalingradTime(22), 18.75);
assert.equal(formatStalingradTime(16.25), "16:15");
const stalingradMorning = stalingradSunAtTime(6);
const stalingradNoon = stalingradSunAtTime(12);
const stalingradEvening = stalingradSunAtTime(18);
assert(stalingradMorning.azimuthDegrees < 90, "late-August Stalingrad sunrise is north of east");
assert.equal(stalingradNoon.azimuthDegrees, 180, "local solar noon places the sun due south");
assert(stalingradEvening.azimuthDegrees > 270, "late-August Stalingrad sunset is north of west");
assert(stalingradNoon.elevationDegrees > stalingradMorning.elevationDegrees);
assert(stalingradNoon.warmth < stalingradMorning.warmth, "low sunlight is warmer than the noon sun");
assert.equal(stalingradTimeFromSun(stalingradSunAtTime(16.5)), 16.5,
  "the authored conditions recover their historical slider time");
const historicalPreviews = [];
const historicalDirections = [];
const historicalViewport = {
  previewSunDirection: (degrees) => historicalDirections.push(degrees),
  previewSunConditions: (sun) => { historicalPreviews.push(sun); return true; },
};
assert.equal(previewMapEditorStalingradTime(session, historicalViewport, 16), true);
assert.deepEqual(historicalPreviews, [stalingradSunAtTime(16)]);
assert.deepEqual(historicalDirections, [stalingradSunAtTime(16).azimuthDegrees]);
const restoredHistoricalPreviews = [];
const clearedHistoricalDirections = [];
assert.equal(restoreMapEditorSunPreview(session, {
  clearSunDirectionPreview: () => clearedHistoricalDirections.push(true),
  previewSunConditions: (sun) => { restoredHistoricalPreviews.push(sun); return true; },
}), true);
assert.deepEqual(restoredHistoricalPreviews, [authored.sun],
  "cancelling a historical-time preview restores the committed sun conditions");
assert.deepEqual(clearedHistoricalDirections, [true]);
assert.equal(commitMapEditorStalingradTime(session, 16), true);
assert.deepEqual(session.draft.sun, stalingradSunAtTime(16),
  "one historical-time commit authors direction, height, and warmth atomically");
session.undo();
assert.deepEqual(session.draft.sun, authored.sun);
assert.equal(commitMapEditorSunField(session, "azimuthDegrees", 400), true);
assert.equal(session.draft.sun.azimuthDegrees, 359,
  "committing a sun control records one bounded authored-map mutation");
session.undo();
assert.equal(session.draft.sun.azimuthDegrees, 315, "sun settings participate in undo history");

const flatSession = new MapEditorSession({ storage: null });
flatSession.initializeBlank({ size: 16, playerCount: 2 });
assert.deepEqual(flatSession.draft.sun, stalingradSunAtTime(14),
  "blank maps always start with the shared 2 p.m. Stalingrad sun");
assert.deepEqual(MAP_EDITOR_DEFAULT_SUN, stalingradSunAtTime(14));
assert.equal(flatSession.exportMap().elevation, undefined, "flat sunlight does not force elevation");
assert.deepEqual(flatSession.exportMap().sun, flatSession.draft.sun);
const legacyMap = flatSession.exportMap();
delete legacyMap.sun;
flatSession.loadAuthoredMap(legacyMap);
assert.deepEqual(flatSession.draft.sun, MAP_EDITOR_DEFAULT_SUN, "legacy maps acquire the default sun");
flatSession.mutate("Attempt to remove sunlight", (draft) => { draft.sun = null; });
assert.deepEqual(flatSession.draft.sun, MAP_EDITOR_DEFAULT_SUN, "null cannot disable map sunlight");

flatSession.beginElevationStroke("Raised ridge");
assert.deepEqual(flatSession.paintElevationTiles([{ x: NaN, y: 3 }, { x: 2, y: Infinity }], 4), [],
  "malformed elevation coordinates are ignored without disturbing the active stroke");
assert.deepEqual(flatSession.paintElevationTiles([{ x: 2, y: 3 }], 4), [{ x: 2, y: 3, level: 4 }]);
assert.equal(flatSession.commitElevationStroke(), true);
assert.equal(flatSession.materialized().elevation[3 * 16 + 2], 4,
  "elevation painting materializes the selected height level");
assert.deepEqual(flatSession.draft.sun, MAP_EDITOR_DEFAULT_SUN, "relief retains sunlight");
flatSession.undo();
assert.equal(flatSession.draft.elevation.length, 0, "elevation strokes participate in undo history");
assert.deepEqual(flatSession.draft.sun, MAP_EDITOR_DEFAULT_SUN, "undo retains sunlight");

let builtMap = null;
const worker = { terrainRevision: 0, renderer: {
  previewStaticTerrain(map) { builtMap = map; },
  updateStaticTerrainTiles() {},
} };
MapEditorWorkerRenderer.prototype._applyTerrain.call(worker, viewport.pendingTerrainUpdate);
assert.deepEqual(builtMap.sun, { azimuthDegrees: 90, elevationDegrees: 8, warmth: 95 });
assert.deepEqual(builtMap.elevation, elevation,
  "worker forwards live sun and elevation through the layer-preserving terrain preview path");

assert.throws(() => createMapEditorPresentation({
  frameId: 2,
  camera: { x: 0, y: 0, zoom: 1 },
  terrainUpdate: {
    kind: "replace", revision: 1, width: 2, height: 2, tileSize: 32,
    terrain: [0, 0, 0, 0], elevation: [0, 1], sun: null,
  },
}), /elevation shape/, "editor presentation rejects malformed relief data");

withFakeDocument((elements) => {
  const cycleSession = new MapEditorSession();
  const weatherCycle = { daySeconds: 540, nightSeconds: 60, rainChancePercent: 100 };
  cycleSession.loadAuthoredMap({ ...authored, weatherCycle: { ...weatherCycle, rainSeed: 54 } });
  assert.deepEqual(cycleSession.exportMap().weatherCycle, weatherCycle);
  assert.deepEqual(cycleSession.materialized().weatherCycle, weatherCycle);
  assert.throws(() => cycleSession.loadAuthoredMap({
    ...authored, weatherCycle: { ...weatherCycle, daySeconds: -1 },
  }), /weatherCycle/);
  const nightSession = new MapEditorSession();
  nightSession.loadAuthoredMap(authored);
  const view = Object.assign(Object.create(MapEditorViewport.prototype), {
    ...viewport, session: nightSession, drawOverlay() {},
  });
  const day = nightSession.materialized();
  assert.equal(day.night, undefined);
  assert.equal(day.moonDirection, undefined);
  assert(materializedMapsEqual(day, { ...day, night: false, moonDirection: 315 }));
  createMapEditorSunSettings(nightSession, view);
  const mode = elements.find((el) => el.tagName === "SELECT");
  assert.equal(mode.value, "Day");
  mode.value = "Night";
  mode.listeners.change();
  assert.equal(nightSession.exportMap().night, true);
  assert.equal(nightSession.exportMap().moonDirection, undefined);
  assert(!materializedMapsEqual(day, nightSession.materialized()));
  elements.length = 0;
  createMapEditorSunSettings(nightSession, view);
  const weather = elements.filter((el) => el.tagName === "SELECT")[1];
  assert.equal(weather.value, "clear");
  for (const preset of ["rain", "storm"]) {
    weather.value = preset;
    weather.listeners.change();
    assert.equal(nightSession.exportMap().weather, preset);
    assert.equal(nightSession.materialized().weather, preset);
    assert.equal(nightSession.exportMap().night, true);
    const imported = new MapEditorSession();
    imported.loadAuthoredMap(nightSession.exportMap());
    assert(materializedMapsEqual(imported.materialized(), nightSession.materialized()));
    assert(!materializedMapsEqual({ ...day, night: true }, imported.materialized()));
    nightSession.undo();
    assert.equal(nightSession.exportMap().weather, undefined);
  }
  assert.throws(() => new MapEditorSession().loadAuthoredMap({ ...authored, weather: "snow" }), /weather/);
  const slider = elements.find((el) => el["aria-label"] === "Moon direction");
  assert.equal(slider.value, "315");
  assert(!elements.some((el) => el["aria-label"] === "Stalingrad daylight time"));
  slider.value = "90";
  slider.listeners.input();
  assert.equal(view.pendingTerrainUpdate.moonDirection, 90);
  assert.equal(view.pendingTerrainUpdate.night, true);
  MapEditorWorkerRenderer.prototype._applyTerrain.call(worker, view.pendingTerrainUpdate);
  assert.equal(builtMap.night, true);
  assert.equal(builtMap.moonDirection, 90);
  assert.equal(view.sunDirectionPreviewDegrees, 90);
  assert.equal(mapEditorSunDirectionPreview(authored, 90, true).label, "Moon source · 90° E");
  assert.equal(nightSession.undoStack.length, 1);
  assert.equal(nightSession.draft.moonDirection, undefined);
  slider.listeners.pointercancel();
  assert.equal(view.pendingTerrainUpdate.moonDirection, undefined);
  assert.equal(view.sunDirectionPreviewDegrees, null);
  assert.equal(slider.value, "315");
  slider.value = "0";
  slider.listeners.input();
  slider.listeners.change();
  assert.equal(nightSession.undoStack.length, 2);
  assert.equal(nightSession.exportMap().moonDirection, 0);
  assert.equal(nightSession.materialized().moonDirection, 0);
  assert(!materializedMapsEqual(nightSession.materialized(), { ...day, night: true }));
  const restored = new MapEditorSession();
  restored.initializeFromScenario({ map: { name: day.name, data: nightSession.materialized() } });
  assert(materializedMapsEqual(restored.materialized(), nightSession.materialized()));
  nightSession.undo();
  assert.equal(nightSession.draft.moonDirection, undefined);
  nightSession.undo();
  assert.equal(nightSession.hasUnsavedChanges, false);
  nightSession.redo();
  nightSession.redo();
  const toggle = elements.find((el) => el.tagName === "SELECT");
  toggle.value = "Day";
  toggle.listeners.change();
  assert.equal(nightSession.exportMap().night, undefined);
  view.rebuildTerrain();
  MapEditorWorkerRenderer.prototype._applyTerrain.call(worker, view.pendingTerrainUpdate);
  assert.equal(builtMap.night, undefined, "daylight clears the worker's night mode");
  assert.equal(builtMap.moonDirection, 0);
  assert.equal(nightSession.exportMap().moonDirection, 0);
  assert.deepEqual(nightSession.exportMap().sun, authored.sun);
  for (const invalid of [{ night: 1 }, { night: null }, { moonDirection: 360 },
    { moonDirection: -1 }, { moonDirection: 1.1 }, { moonDirection: "90" }, { moonDirection: null }]) {
    assert.throws(() => nightSession.loadAuthoredMap({ ...authored, ...invalid }), /night|moonDirection/);
    assert.throws(() => createMapEditorPresentation({
      frameId: 1, camera: { x: 0, y: 0, zoom: 1 }, terrainUpdate: { ...view.pendingTerrainUpdate, ...invalid },
    }), /night|moonDirection/);
  }
});

console.log("✅ map_editor_sun_contracts.mjs: authored controls and live worker lighting passed");
