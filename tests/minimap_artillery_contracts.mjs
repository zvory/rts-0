import assert from "node:assert/strict";
import { MODEL_FRAMES } from "../client/src/minimap_model_frames.js";
import { Minimap } from "../client/src/minimap.js";
import { KIND, TERRAIN } from "../client/src/protocol.js";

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
  const minimap = new Minimap(canvas, state, { x: 0, y: 0, zoom: 1, viewW: 4, viewH: 4 }, fog, { issueCommand() {} }, null, {
    artilleryIconImage: { label: "artillery-icon" },
    staticCanvasFactory: staticCanvasFactory(layers),
  });
  minimap.markArtilleryFiring({ owner: 2, x: 2, y: 2, facing: 0.5 });
  minimap.render();
  const fogDrawIndex = canvas.context.calls.findIndex((call) =>
    call.op === "drawImage" && call.source === "static-1",
  );
  const iconDrawIndex = canvas.context.calls.findIndex((call) =>
    call.op === "drawImage" && call.source === "artillery-icon",
  );
  assert(fogDrawIndex >= 0, "minimap draws cached fog before artillery markers");
  assert(iconDrawIndex > fogDrawIndex, "artillery firing icon draws over fog for every player");
  assert(
    canvas.context.calls[iconDrawIndex].args[2] === 30 &&
      canvas.context.calls[iconDrawIndex].args[3] === 24,
    "artillery firing icon uses the doubled minimap dimensions",
  );
  assert(
    !canvas.context.calls.some((call) => call.op === "arc"),
    "artillery firing icon image does not draw an extra surrounding circle",
  );
  assert(
    canvas.context.calls.some((call) => call.op === "rotate" && Math.abs(call.args[0] - 0.5) < 0.001),
    "artillery firing icon uses the event facing",
  );
  minimap.destroy();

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
  const [x, y, side] = MODEL_FRAMES["artillery-idle"];
  const draw = canvas.context.calls.findLast(call => call.op === "drawImage" && call.source === "model-sheet");
  assert(draw?.args.join() === [x, y, side, side, -15, -12, 30, 24].join(),
    "live artillery marker draws the artillery frame at the established marker size");
  live.destroy();
}
