import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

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

  const NativeTexture = PIXI.Texture;
  PIXI.Container = class extends PIXI.Container {
    constructor() { super(); this.scale.x = this.scale.y = 1; }
  };
  PIXI.Texture = class extends NativeTexture {
    constructor(options) { super(options); this.frame = options.frame; }
  };
  PIXI.RenderTexture = { create(options) { return new NativeTexture(options); } };
  PIXI.MeshSimple = class extends PIXI.Container {
    geometry = { destroy() { this.destroyed = true; } };
    constructor(options) { super(); Object.assign(this, options); }
  };
  PIXI.PerspectiveMesh = class extends PIXI.Container {
    geometry = { destroy() { this.destroyed = true; } };
    constructor({ texture }) { super(); this.texture = texture; }
    setCorners(...corners) { this.corners = corners; }
  };
  let draws = 0;
  const tiltedRenderer = {
    _mapTiltDegrees: 35,
    _map: { sun: { azimuthDegrees: 315, elevationDegrees: 35 } },
    app: { renderer: { screen: { width: 1000, height: 700 }, render({ target, container }) {
      assert.equal(target.resource.scaleMode, "nearest");
      assert(target.resource.width <= 2048 && target.resource.height <= 2048);
      assert(container.children.length > 0);
      draws++;
    } } },
    world: { x: 900, y: 600, scale: { x: 1.5 } },
  };
  layer.updateVisibility(nearCamera, tiltedRenderer);
  const tree = layer.instances.get(1);
  const sprite = tree.canopySprite;
  assert(sprite.visible && !tree.display.visible, "tilted trees use the rendered model");
  assert(layer.occludesUnit({ x: 50, y: 49 }), "tilted canopies participate in presentation queries");
  assert.equal(sprite.zIndex, tree.display.zIndex, "tilted art preserves world-Y sorting");
  assert.equal(layer.instances.get(2).canopySprite, undefined, "flowers remain on the ground plane");
  const meshes = layer.canopies.slots[0].children;
  assert.equal(meshes.length, 2, "one perspective trunk and one batched crown");
  const [trunkMesh, crown] = meshes;
  const first = crown.vertices.slice();
  assert.equal(first.length, 7 * 8);
  assert(first.every(Number.isFinite) && trunkMesh.corners.every(Number.isFinite));
  for (let i = 0; i < 7; i++) {
    const v = 4 * i;
    assert.deepEqual([...crown.indices.slice(i * 6, i * 6 + 6)], [v, v + 1, v + 2, v, v + 2, v + 3]);
    const u = ((i + 1) % 4) / 4, t = i < 3 ? 0 : .5;
    assert.deepEqual([...crown.uvs.slice(i * 8, i * 8 + 8)], [u, t, u + .25, t, u + .25, t + .5, u, t + .5]);
  }
  const caster = tree.shadow.texture;
  const model = layer.treeShadows.tiltedModel(tree.treeVariantKey);
  assert.deepEqual(model.model.cards.map(c => !!c.horizontal), [false, ...Array(7).fill(true)]);
  assert.equal(meshes[0].texture.resource.source, model.texture.source, "sun and visible cards share the atlas");
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert.equal(draws, 1, "stationary views reuse the completed page");
  tiltedRenderer.world.x += 200;
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert.equal(draws, 2);
  assert.equal(tree.shadow.texture, caster, "camera movement does not change the casting model");
  assert.notDeepEqual(crown.vertices, first, "the crown shifts with the camera");
  assert.deepEqual([sprite.x, sprite.y], [50, 50]);
  layer.updateVisibility({ containsProjected: () => false }, tiltedRenderer);
  assert.equal(sprite.visible, false, "culling hides the canopy even with an unchanged camera transform");
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert(sprite.visible, "a culled canopy returns when visibility changes without a pan");
  const trunk = meshes[0].corners;
  const stride = layer.canopies.page.stride;
  assert(Math.abs((trunk[4] + trunk[6]) / 2 + 1 - sprite.anchorX * stride) < 1e-8);
  assert(Math.abs((trunk[5] + trunk[7]) / 2 + 1 - sprite.anchorY * stride) < 1e-8,
    "the midpoint of the trunk base lands on the sprite anchor including page padding");
  tiltedRenderer.app.renderer.screen.height = 0;
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert(!sprite.visible, "a collapsed viewport skips projection during resize");
  tiltedRenderer.app.renderer.screen.height = 700;
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert(sprite.visible, "restoring the same viewport rebuilds the canopy");
  const target = layer.canopies.page.target;
  layer.patch({ upserts: [{ id: 1, typeId: "tree.oak", x: 70, y: 80 }] });
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert.deepEqual([sprite.x, sprite.y, sprite.zIndex], [70, 80, 80], "edits move the root and depth together");
  layer.patch({ upserts: [{ id: 1, typeId: "tree.oak", x: 80, y: 90 }] });
  layer.updateVisibility(nearCamera, { ...tiltedRenderer, _mapTiltDegrees: 0 });
  assert(tree.display.visible && sprite.destroyed && target.destroyed, "flat mode releases the canopy page");
  assert(trunkMesh.geometry.destroyed && crown.geometry.destroyed, "flat mode frees both mesh geometries");
  assert(caster.destroyed, "flat mode restores the painted art's casters");

  layer.patch({
    upserts: [{ id: 2, typeId: "wildflower.cluster", x: 1000, y: 1000, color: "#44AA66" }],
    removedIds: [1, 4],
  });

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

  layer.replace(Array.from({ length: 100 }, (_, i) => ({
    id: 10 + i, typeId: "tree.spruce", x: 20 + i, y: 30 + i,
  })));
  layer.updateVisibility(nearCamera, tiltedRenderer);
  const densePage = layer.canopies.page.target;
  assert.equal(layer.canopies.slots.length, 100, "dense view still renders every visible tree");
  assert(layer.canopies.page.stride < 256, "large batches reduce sample density to fit one bounded page");
  const removed = layer.instances.get(10).canopySprite;
  layer.patch({ removedIds: Array.from({ length: 90 }, (_, i) => i + 10) });
  layer.updateVisibility(nearCamera, tiltedRenderer);
  assert(removed.destroyed && densePage.destroyed, "shrinking a dense forest frees removed sprites and the old page");
  assert.equal(layer.canopies.page.stride, 256);
  // Crossroads diagonal edge. Test the rendered cutouts at infantry torso height,
  // including the same selection point near both sides of the screen.
  const map = JSON.parse(readFileSync(new URL("../../server/assets/maps/crossroads.json", import.meta.url)));
  const concealmentTiles = [];
  for (const [y, left, right] of map.forestSpans) {
    for (let x = left; x <= right; x++) concealmentTiles.push({ x, y });
  }
  const fitRenderer = {
    ...tiltedRenderer,
    _map: { ...map, tileSize: 32, concealmentTiles },
    world: { x: 1280 - 2 * 1744, y: 720 - 2 * 2112, scale: { x: 2 } },
  };
  fitRenderer.app.renderer.screen = { width: 1280, height: 720 };
  layer.replace(map.doodads);
  layer.updateVisibility(null, fitRenderer);
  const fitted = [...layer.instances.values()].filter(t => t.forestRoot);
  assert.equal(fitted.length, map.doodads.length);
  const moved = fitted.find(t => t.forestRoot.x !== t.record.x && t.canopySprite?.visible);
  assert(moved, "generated forest roots fit the model instead of using flat sprite offsets");
  const root = moved.forestRoot;
  const roots = new Map(fitted.map(t => [t.record.id, t.forestRoot]));
  for (const offset of [-530, 0, 530]) {
    for (const [x, y, expected] of [[1680, 2160, false], [1648, 2128, false], [1808, 2064, true]]) {
      fitRenderer.world.x = 1280 - x * 2 + offset;
      fitRenderer.world.y = 720 - y * 2;
      layer.updateVisibility(null, fitRenderer);
      const covered = fitted.filter(t => t.canopySprite?.visible).some((tree, i) => {
        const slot = layer.canopies.slots[i];
        if (!tree || tree.forestRoot.y <= y) return false;
        const sprite = tree.canopySprite;
        const { cards } = layer.treeShadows.tiltedModel(tree.treeVariantKey).model;
        const size = layer.canopies.page.stride;
        const px = (x - sprite.x) / sprite.scaleX + size * sprite.anchorX - 1;
        const py = (y - 14 - sprite.y) / sprite.scaleY + size * sprite.anchorY - 1;
        return cards.some(({ index, leaves }) => {
          if (!leaves) return false;
          const [ax, ay, bx, by, , , dx, dy] = slot.children[1].vertices.subarray((index - 1) * 8, index * 8);
          const det = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
          const u = Math.floor(64 * ((px - ax) * (dy - ay) - (py - ay) * (dx - ax)) / det);
          const v = Math.floor(64 * ((py - ay) * (bx - ax) - (px - ax) * (by - ay)) / det);
          return u >= 0 && u < 64 && v >= 0 && v < 64 && leaves[v * 64 + u];
        });
      });
      assert.equal(covered, expected, `Crossroads foliage at ${x},${y} with screen offset ${offset}`);
      assert.equal(moved.forestRoot, root, "panning must not refit roots");
    }
  }
  assert.deepEqual([moved.shadow.x, moved.shadow.y], [root.x, root.y]);
  assert.equal(moved.canopySprite.zIndex, root.y);
  layer.replace([...map.doodads].reverse());
  layer.updateVisibility(null, fitRenderer);
  for (const tree of layer.instances.values()) assert.deepEqual(tree.forestRoot, roots.get(tree.record.id));
  layer.updateVisibility(null, { ...fitRenderer, _mapTiltDegrees: 0 });
  assert.equal(moved.forestRoot, null);
  assert.deepEqual([moved.shadow.x, moved.shadow.y], [moved.record.x, moved.record.y]);
  layer.patch({ upserts: [{ ...moved.record, x: moved.record.x + 1 }] });
  layer.updateVisibility(null, fitRenderer);
  assert.equal(moved.forestRoot, null, "a manual override of a generated id stays put");

  layer.destroy();
  assert(model.texture.destroyed, "tilted atlas released with renderer");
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
