import assert from "node:assert/strict";
import { MODEL_FRAMES } from "../client/src/minimap_model_frames.js";
import { Minimap } from "../client/src/minimap.js";
import { createRegularMinimap } from "../scripts/minimap-webm/regular-minimap.mjs";
import { EVENT, KIND, TERRAIN } from "../client/src/protocol.js";

export async function runMinimapArtilleryContracts({ installWindowStub, fakeRenderableCanvas, staticCanvasFactory }) {
  installWindowStub();
  const layers = [];
  const canvas = fakeRenderableCanvas({ width: 16, height: 16 });
  const state = {
    playerId: 1,
    map: {
      width: 4,
      height: 4,
      tileSize: 1,
      terrain: new Array(16).fill(TERRAIN.GRASS),
      resources: [],
    },
    selectedEntities() {
      return [];
    },
    entitiesInterpolated() {
      return [];
    },
    players: [{ id: 2, color: "#d55e00" }],
  };
  const fog = {
    width: 4,
    height: 4,
    visibleGrid: new Uint8Array(16),
    exploredGrid: new Uint8Array(16),
    revision: 1,
    visibleRevision: 1,
    exploredRevision: 1,
    revealAll: false,
    isVisible() {
      return false;
    },
    isExplored() {
      return false;
    },
  };
  const [x, y, side] = MODEL_FRAMES["artillery-idle"];
  const markerArgs = [x, y, side, side, -15, -12, 30, 24];
  let canvasId = 0;
  const view = await createRegularMinimap({ sampleSchema: 2, start: state, tickRate: 30 }, {
    createCanvas: (width, height) => ({ ...fakeRenderableCanvas({ width, height }), label: `canvas-${canvasId++}` }),
    loadImage: async () => ({ label: "artillery-icon", width: 1024, height: 1024 }),
  });
  try {
    const event = { e: EVENT.ARTILLERY_FIRING, owner: 2, x: 2, y: 2, facing: 0.5 };
    const row = {
      tick: 1, snapshot: { tick: 1, entities: [], events: [event] },
      timedEvents: [{ tick: 1, event }], visibleBits: "AAA=", exploredBits: "AAA=",
    };
    await view.prepare(row);
    view.render(row);
    const fogDrawIndex = view.canvas.context.calls.findIndex((call) =>
      call.op === "drawImage" && call.source === view.minimap._fogLayer.label,
    );
    const iconDrawIndex = view.canvas.context.calls.findIndex((call) =>
      call.op === "drawImage" && call.source === "artillery-icon",
    );
    assert(fogDrawIndex >= 0, "minimap draws cached fog before artillery markers");
    assert(iconDrawIndex > fogDrawIndex, "artillery firing icon draws over fog for every player");
    assert.deepEqual(view.canvas.context.calls[iconDrawIndex].args, markerArgs,
      "export draws the artillery frame at the established size on first sight");
    assert(
      !view.canvas.context.calls.some((call) => call.op === "arc"),
      "artillery firing icon image does not draw an extra surrounding circle",
    );
    assert(
      view.canvas.context.calls.some((call) => call.op === "rotate" && Math.abs(call.args[0] - 0.5) < 0.001),
      "artillery firing icon uses the event facing",
    );
  } finally {
    view.destroy();
  }

  const paths = [];
  const live = new Minimap(canvas, state, null, fog, null, null, {
    staticCanvasFactory: staticCanvasFactory(layers),
    loadModelSheet: async path => {
      paths.push(path);
      return { label: "model-sheet", width: 1024, height: 768 };
    },
  });
  assert(live.unitIconReadiness().ready && paths.length === 0, "no eager artillery texture request at minimap startup");
  live.markArtilleryFiring({ owner: 2, x: 2, y: 2, facing: 0.5 });
  live._drawArtilleryFiringMarkers(performance.now());
  assert(!live.unitIconReadiness().ready, "a firing marker requests the sheet before any units are visible");
  await live.prepareUnitIcons([{ kind: KIND.TANK, owner: 2 }]);
  live._drawArtilleryFiringMarkers(performance.now());
  assert(paths.length === 1 && paths[0] === "/assets/minimap-models-d55e00.webp",
    "artillery through fog shares the firing owner's unit sheet");
  const draw = canvas.context.calls.findLast(call => call.op === "drawImage" && call.source === "model-sheet");
  assert.deepEqual(draw?.args, markerArgs,
    "live artillery marker draws the artillery frame at the established marker size");
  live.destroy();
}
