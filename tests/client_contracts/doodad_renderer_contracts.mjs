import assert from "node:assert/strict";

import { tiltScreen } from "../../client/src/camera_tilt.js";
import { DoodadLayer } from "../../client/src/renderer/doodad_layer.js";
import {
  DOODAD_MANIFEST,
  DOODAD_TYPE_IDS,
  MAX_DOODADS,
} from "../../client/src/renderer/doodad_manifest.js";
import { LAYERS } from "../../client/src/renderer/layers.js";
import { MapEditorWorkerRenderer } from "../../client/src/renderer/map_editor_worker_renderer.js";
import {
  defaultMapAuthoringLayerVisibility,
  MAP_AUTHORING_LAYER,
} from "../../client/src/map_authoring/layers.js";
import { installFakePixi } from "./pixi_fakes.mjs";

const restorePixi = installFakePixi();
try {
  const understory = new PIXI.Container();
  const canopies = new PIXI.Container();
  const readiness = new Map();
  const textures = [];
  const layer = new DoodadLayer({
    pixi: PIXI,
    understoryLayer: understory,
    canopyLayer: canopies,
    trackAsset(id, promise) {
      const tracked = Promise.resolve(promise).then(
        (value) => {
          readiness.set(id, value ? "ready" : "failed");
          return value;
        },
        () => {
          readiness.set(id, "failed");
          return null;
        },
      );
      return tracked;
    },
    async loadTexture(_pixi, image) {
      const texture = PIXI.Texture.from(image);
      textures.push(texture);
      return texture;
    },
  });
  await layer.ready();
  for (const species of ["oak", "pine", "spruce", "alder", "birch"]) {
    assert.equal(DOODAD_MANIFEST[`tree.${species}`]?.image, `/assets/doodads/tree-${species}.png`,
      `${species} uses its exact worker-safe raster asset path`);
  }
  assert.equal(DOODAD_TYPE_IDS.filter((typeId) => typeId.startsWith("tree.")).length, 5,
    "renderer catalog exposes the five accepted tree species");
  assert.equal(readiness.size, DOODAD_TYPE_IDS.length + 25, "every allowlisted doodad asset is readiness-tracked");
  assert([...readiness.values()].every((status) => status === "ready"), "doodad readiness requires every texture");

  layer.replace([
    { id: 1, typeId: "tree.oak", x: 50, y: 50 },
    { id: 2, typeId: "wildflower.single", x: 70, y: 80, color: "#D95F8D" },
    { id: 4, typeId: "tree.alder", x: 90, y: 90 },
    { id: 3, typeId: "not-a-doodad", x: 10, y: 10 },
    { id: 1, typeId: "tree.pine", x: 90, y: 90 },
  ]);
  assert.equal(layer.instances.size, 3, "replace reconciles only unique allowlisted doodads");
  assert.equal(canopies.children.length, 2, "tree art shares the world-Y-sorted unit/canopy layer");
  assert.equal(understory.children.length, 3, "flowers and tree shadows share the private below-unit layer");
  assert.equal(layer.instances.get(2).display.tint, 0xd95f8d, "wildflower colors tint the authored white-petal asset");

  const nearCamera = {
    projectedExtent: (_point, width, height) => ({ width: width * 2, height: height * 2 }),
    containsProjected: ({ x, y, heightPx }) => {
      assert.equal(heightPx, 0, "doodad culling projects static vegetation on the finite ground plane");
      return x < 300 && y < 300;
    },
  };
  layer.instances.get(1).display.rotation = 0.37;
  const visible = layer.updateVisibility(nearCamera);
  assert.equal(
    layer.instances.get(1).display.rotation,
    0.37,
    "static vegetation visibility updates do not write sprite rotations",
  );
  assert.equal(visible, 3, "viewport culling retains nearby doodads");
  let tallTreeMargin = 0;
  layer.updateVisibility({
    projectedExtent: (_point, width, height) => ({ width: width * 2, height: height * 2 }),
    containsProjected: (_point, margin) => {
      tallTreeMargin = Math.max(tallTreeMargin, margin);
      return true;
    },
  });
  assert(
    tallTreeMargin >= layer.instances.get(1).display.height * 2,
    "culling keeps a tall tree until its full zoomed canopy leaves the viewport",
  );

  // The prewarped tree projects to an upright rectangle at the same ground anchor.
  PIXI.PerspectiveMesh = class extends PIXI.Container {
    constructor({ texture }) { super(); this.texture = texture; }
    setCorners(...corners) { this.corners = corners; }
    destroy(options) { super.destroy(options); this.destroyed = true; }
  };
  const tiltedRenderer = {
    _experimentalGraphicsEnabled: true, _mapTiltDegrees: 35,
    app: { renderer: { screen: { width: 1000, height: 700 } } },
    world: { x: 200, y: 100, scale: { x: 1.5 } },
  };
  layer.updateVisibility(nearCamera, tiltedRenderer);
  const tree = layer.instances.get(1);
  const mesh = tree.uprightMesh;
  assert(mesh.visible && !tree.display.visible, "experimental trees use upright art");
  assert(layer.occludesUnit({ x: 50, y: 49 }), "upright canopies still participate in unit occlusion");
  assert.equal(mesh.zIndex, tree.display.zIndex, "upright art preserves world-Y sorting");
  assert.equal(layer.instances.get(2).uprightMesh, undefined, "flowers remain on the ground plane");
  const view = { viewW: 1000, viewH: 700, mapTilt: 35 };
  const anchor = { x: 50 * 1.5 + 200 - 500, y: 50 * 1.5 + 100 - 350 };
  const projected = [];
  for (let i = 0; i < 8; i += 2) {
    projected.push(tiltScreen(view, { x: anchor.x + mesh.corners[i] * 1.5,
      y: anchor.y + mesh.corners[i + 1] * 1.5 }));
  }
  assert(Math.abs(projected[0].x - projected[3].x) < 1e-8, "left edge stays vertical");
  assert(Math.abs(projected[0].y - projected[1].y) < 1e-8, "top edge stays horizontal");
  const foot = tiltScreen(view, anchor);
  const anchorY = projected[0].y + (projected[3].y - projected[0].y) * tree.manifest.anchorY;
  assert(Math.abs(anchorY - foot.y) < 1e-8, "tree root remains attached to its projected ground point");
  layer.updateVisibility({ containsProjected: () => false }, tiltedRenderer);
  assert.equal(mesh.visible, false, "culling hides the upright mesh");
  layer.updateVisibility(nearCamera, { ...tiltedRenderer, _experimentalGraphicsEnabled: false });
  assert(tree.display.visible && !mesh.visible, "disabling experimental graphics restores original art");

  layer.patch({
    upserts: [{ id: 2, typeId: "wildflower.cluster", x: 1000, y: 1000, color: "#44AA66" }],
    removedIds: [1, 4],
  });
  assert(mesh.destroyed, "removing a tree releases its upright mesh");
  assert.equal(layer.instances.size, 1, "patch removes and upserts without a full static reconciliation");
  assert.equal(
    layer.updateVisibility(nearCamera),
    0,
    "off-viewport doodads are excluded from the visible count",
  );
  assert.equal(layer.instances.get(2).display.visible, false, "culled doodad sprites are hidden");
  assert.equal(MAX_DOODADS, 4096, "renderer enforces the shared authored doodad bound");

  const unitIndex = LAYERS.indexOf("units");
  assert(
    LAYERS.indexOf("doodadUnderstory") < unitIndex
      && !LAYERS.includes("doodadCanopies")
      && LAYERS.indexOf("selectionRings") < unitIndex
      && LAYERS.indexOf("forestUnitOutlines") > unitIndex
      && LAYERS.indexOf("forestUnitOutlines") < LAYERS.indexOf("hpBars")
      && LAYERS.indexOf("forestUnitOutlines") < LAYERS.indexOf("fog")
      && LAYERS.indexOf("concealmentUnitOutlines") > LAYERS.indexOf("fog")
      && LAYERS.indexOf("concealmentUnitOutlines") < LAYERS.indexOf("aboveFogHpBars"),
    "tree outlines stay below HP/fog while concealment reveal outlines and HP remain above fog",
  );

  layer.destroy();
  assert.equal(layer.instances.size, 0, "doodad teardown releases every static instance");
  assert(textures.every((texture) => texture.destroyed), "doodad teardown releases renderer-owned textures");

  const failedLayer = new DoodadLayer({
    pixi: PIXI,
    understoryLayer: new PIXI.Container(),
    canopyLayer: new PIXI.Container(),
    trackAsset(_id, promise) { return Promise.resolve(promise).catch(() => null); },
    loadTexture(_pixi, image) {
      return image.endsWith("tree-oak.png")
        ? Promise.reject(new Error("oak asset missing"))
        : Promise.resolve(PIXI.Texture.from(image));
    },
  });
  await assert.rejects(failedLayer.ready(), /tree\.oak/, "a missing allowlisted raster blocks renderer readiness");
  failedLayer.destroy();

  const editorCalls = [];
  const editorRenderer = {
    layers: { terrain: new PIXI.Container(), feedback: new PIXI.Container(), buildings: new PIXI.Container() },
    world: {
      position: { set() {} },
      scale: { set() {} },
    },
    replaceStaticDoodads: (doodads) => editorCalls.push(["replace", doodads]),
    patchStaticDoodads: (update) => editorCalls.push(["patch", update]),
    updateStaticDoodadVisibility: (camera) => editorCalls.push(["visibility", camera]),
    present: () => editorCalls.push(["present"]),
    destroy: () => editorCalls.push(["destroy"]),
  };
  const editor = new MapEditorWorkerRenderer(editorRenderer);
  editor.present({
    version: 3,
    generation: 1,
    frameId: 1,
    visualTimeMs: 2400,
    camera: { x: 0, y: 0, zoom: 1 },
    terrainUpdate: null,
    doodadUpdate: { kind: "replace", revision: 1, doodads: [
      { id: 8, typeId: "tree.pine", x: 4, y: 5 },
      { id: 7, typeId: "wildflower.single", x: 10, y: 12, color: "#ffffff" },
      { id: 9, typeId: "unit.tank_trap", x: 80, y: 80 },
    ] },
    layerVisibility: defaultMapAuthoringLayerVisibility(),
    overlay: {
      revision: 1,
      gridPaths: [],
      guides: [],
      guideCentre: null,
      sites: [{ x: 16, y: 16, color: 0x4ec9ff, radius: 7, label: "S1", selected: false }],
      concealmentTiles: [{ x: 1, y: 1 }],
      noVehicleTiles: [{ x: 1, y: 1 }],
      noBuildingTiles: [{ x: 1, y: 1 }],
      damageReductionTiles: [{ x: 1, y: 1 }],
      slowMovementTiles: [{ x: 1, y: 1 }],
      forestTiles: [{ x: 2, y: 2 }],
      paintPreview: null,
      doodadBrushPreview: { x: 20, y: 20, radius: 12, mode: "spray", typeId: "wildflower.single", color: "#ffffff" },
    },
  });
  assert.equal(editor.tankTraps.size, 1, "the editor draws authored Tank Traps with the live entity geometry");
  assert.equal(editorRenderer.layers.buildings.children.length, 1, "Tank Trap previews use the building layer");
  assert.deepEqual(latestDrawRectWidths(editor.overlay), Array(10).fill(9),
    "the independent effects and composite Forest tile each expose all five semantics");
  editor._applyLayerVisibility({
    ...defaultMapAuthoringLayerVisibility(),
    [MAP_AUTHORING_LAYER.FOREST]: false,
  });
  assert.deepEqual(latestDrawRectWidths(editor.overlay), Array(5).fill(9),
    "hiding Forest leaves all five independently authored gameplay layers visible");
  editor._applyLayerVisibility({
    ...defaultMapAuthoringLayerVisibility(),
    [MAP_AUTHORING_LAYER.CONCEALMENT]: false,
  });
  assert.deepEqual(latestDrawRectWidths(editor.overlay), [...Array(5).fill(9), ...Array(4).fill(14)],
    "hiding independent concealment does not remove concealment composed by Forest");
  editor._applyLayerVisibility(defaultMapAuthoringLayerVisibility());
  editor._applyLayerVisibility({
    ...defaultMapAuthoringLayerVisibility(),
    [MAP_AUTHORING_LAYER.TREES]: false,
  });
  assert.deepEqual(editorCalls.filter(([kind]) => kind === "replace").at(-1)[1].map(({ id }) => id), [7],
    "the tree switch hides trees without hiding decorative doodads");
  editor._applyLayerVisibility({
    ...defaultMapAuthoringLayerVisibility(),
    [MAP_AUTHORING_LAYER.TREES]: false,
    [MAP_AUTHORING_LAYER.DECORATIVE_DOODADS]: false,
    [MAP_AUTHORING_LAYER.GAMEPLAY_DOODADS]: false,
  });
  assert.equal(editor.tankTraps.size, 0, "gameplay doodads have an independent visibility switch");
  editor._applyLayerVisibility(defaultMapAuthoringLayerVisibility());
  assert.equal(editor.tankTraps.size, 1, "reenabling layers restores records without mutating the authored map");
  editor._applyLayerVisibility({
    ...defaultMapAuthoringLayerVisibility(),
    [MAP_AUTHORING_LAYER.BASE]: false,
  });
  assert.equal(editorRenderer.layers.terrain.visible, false,
    "the base-layer switch hides the shared terrain surface");
  assert.equal(editor.labels.length, 0, "hiding the base layer also hides start/base markers");
  editor._applyLayerVisibility(defaultMapAuthoringLayerVisibility());
  editor._applyDoodads({ kind: "patch", revision: 2, upserts: [], removedIds: [8] });
  editor._applyDoodads({
    kind: "patch",
    revision: 3,
    upserts: [{ id: 10, typeId: "unit.tank_trap", x: 112, y: 80 }],
    removedIds: [],
  });
  const replaceCountBeforeStaleRevision = editorCalls.filter(([kind]) => kind === "replace").length;
  editor._applyDoodads({ kind: "replace", revision: 1, doodads: [] });
  assert.equal(editorCalls.filter(([kind]) => kind === "replace").length, replaceCountBeforeStaleRevision,
    "editor ignores stale doodad revisions even after visibility-only reconciliations");
  assert.equal(editorCalls.filter(([kind]) => kind === "patch").length, 2, "editor forwards compact doodad patches");
  assert.deepEqual(
    editorCalls.filter(([kind]) => kind === "patch").at(-1)[1].removedIds,
    [10],
    "entity-backed upserts remove any stale static doodad that reused the same authored id",
  );
  assert(editorCalls.some(([kind]) => kind === "visibility"), "editor refreshes static doodad visibility");
  editor.destroy();
  editor.destroy();
  assert.equal(editorCalls.filter(([kind]) => kind === "destroy").length, 1, "editor renderer teardown remains idempotent");
} finally {
  restorePixi();
}

function latestDrawRectWidths(graphics) {
  const lastClear = graphics.calls.findLastIndex(([kind]) => kind === "clear");
  return graphics.calls.slice(lastClear + 1)
    .filter(([kind]) => kind === "drawRect")
    .map(([, , , width]) => width)
    .filter((width) => width === 28 || width === 14 || width === 9);
}

console.log("✅ doodad_renderer_contracts.mjs: static assets, layering, visibility, editor updates, and teardown passed");
