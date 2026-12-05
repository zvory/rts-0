import { assert } from "./assertions.mjs";
import { Camera } from "../../client/src/camera.js";
import { PresentationFrameAssembler } from "../../client/src/presentation/frame.js";
import {
  createCaptureMessage,
  createCompleteGroundDecalTransitionMessage,
  createDurableDecalMessage,
  createDestroyMessage,
  createEditorFrameMessage,
  createFrameMessages,
  createInitializeMessage,
  createMapGenerationMessage,
  createPresentationPreferencesMessage,
  createRenderWorkerWireState,
  createResetGroundDecalsMessage,
  createResetDiagnosticsMessage,
  createResetGenerationMessage,
  createResizeMessage,
  RENDER_WORKER_MESSAGE,
  RENDER_WORKER_MESSAGE_VERSION,
  RENDER_WORKER_RESPONSE,
  validateRenderWorkerRequest,
  validateRenderWorkerResponse,
} from "../../client/src/renderer/worker_messages.js";

const map = {
  width: 2,
  height: 2,
  tileSize: 32,
  terrain: [0, 1, 2, 3],
  elevation: [0, 2, 4, 1],
  sun: { azimuthDegrees: 315, elevationDegrees: 12, warmth: 75 },
  resources: [],
  concealmentTiles: [{ x: 1, y: 1 }],
};
const camera = new Camera(640, 480);
camera.setBounds(64, 64, 640, 480);
const assembler = new PresentationFrameAssembler({ map });
const representative = assembler.assemble({
  map,
  frameContext: { alpha: 0.5, interpolatedEntities: [
    { id: 1, kind: "rifleman", owner: 1, x: 16, y: 16 },
    { id: 2, kind: "barracks", owner: 2, x: 48, y: 48, visionOnly: true },
    { id: 3, kind: "rifleman", owner: 2, x: 32, y: 32, shotReveal: true },
  ] },
  projection: camera.projectionSnapshot(),
  fog: {
    visibleGrid: new Uint8Array([1, 0, 0, 0]),
    exploredGrid: new Uint8Array([1, 1, 0, 0]),
    visibleRevision: 4,
    exploredRevision: 7,
  },
  rememberedBuildings: [{ id: 4, kind: "barracks", owner: 2, x: 48, y: 16 }],
  trenches: [{ id: 5, x: 24, y: 24, radius: 12 }],
  groundDecals: [{ id: 6, kind: "rifleman", x: 16, y: 16, seed: 8 }],
  groundDecalRevision: 9,
  visualSamples: [{ id: "lab", kind: "trench", x: 20, y: 20 }],
  feedback: { mortarImpacts: [{ x: 24, y: 24 }], commandFeedback: [{ kind: "move", x: 30, y: 30 }] },
  mode: "fixedCapture",
  sourceTick: 12,
  visualTimeMs: 500,
});

assert(representative.version === 2, "representative live/replay/Lab/observer/effect frame uses PresentationFrameV2");
assert(structuredClone(representative).layers.aboveFogReveal.length === 1,
  "representative presentation frame is structurally cloneable without losing visibility layers");

const canvas = { transferMarker: true };
const init = createInitializeMessage({
  canvas,
  widthCssPx: 640,
  heightCssPx: 480,
  dpr: 2,
  configuration: {
    nearest: true,
    gpuShadowTiming: true,
    gpuCompletePresentations: true,
    castShadowsEnabled: false,
    experimentalGraphicsEnabled: true,
  },
});
assert(init.message.version === RENDER_WORKER_MESSAGE_VERSION && init.message.type === RENDER_WORKER_MESSAGE.INITIALIZE,
  "initialization carries message and presentation versions");
assert(init.transfer.length === 1 && init.transfer[0] === canvas,
  "initialization transfers the sole visible canvas instead of cloning or constructing a hidden renderer");
validateRenderWorkerRequest(init, { requireCanvas: true });
assert(init.message.payload.configuration.gpuCompletePresentations === true
    && init.message.payload.configuration.castShadowsEnabled === false,
  "uncapped GPU completion and exact no-cast-shadow controls cross the worker initialization boundary");

assert(init.message.payload.configuration.experimentalGraphicsEnabled === true,
  "initial graphics preference reaches worker asset preparation");
assertThrows(() => validateRenderWorkerRequest({...init.message,payload:{...init.message.payload,
  configuration:{experimentalGraphicsEnabled:"true"}}}), "initial graphics preference must be boolean");

const mapMessage = createMapGenerationMessage(assembler.staticMap);
assert(mapMessage.transfer.length === 2 && mapMessage.message.payload.map.terrain.values !== assembler.staticMap.terrain.values,
  "map-generation terrain and elevation own detached transferable copies");
const mapClone = structuredClone(mapMessage.message, { transfer: [...mapMessage.transfer] });
assert(mapMessage.transfer.every((buffer) => buffer.byteLength === 0)
  && mapClone.payload.map.terrain.values.length === 4
  && mapClone.payload.map.elevation.values.length === 4,
  "map-generation transferable moves without detaching the assembler static map");
assert(assembler.staticMap.terrain.values.length === 4, "map serialization never mutates its source snapshot");
assert(mapClone.payload.map.sun.warmth === 75, "map generation preserves authored sun conditions");
assert(mapClone.payload.map.concealmentTiles[0].x === 1 && mapClone.payload.map.concealmentTiles[0].y === 1,
  "map generation preserves authored concealment tiles across the worker boundary");

const state = createRenderWorkerWireState();
const firstMessages = createFrameMessages(representative, state);
assert(firstMessages.map((entry) => entry.message.type).join(",") === "revisionedGrids,durableDecals,frame",
  "first frame separates revisioned grids, durable decals, and dynamic frame lifetimes");
const gridMessage = firstMessages[0];
assert(gridMessage.transfer.length === 2, "changed visible and explored grids use transferable buffer copies");
const frameMessage = firstMessages.at(-1).message;
assert(frameMessage.payload.frame.visible.values === null && frameMessage.payload.frame.explored.values === null,
  "dynamic frame references grid revisions without cloning large grid values again");
assert(!frameMessage.payload.frame.layers.persistentGroundMark.some((record) => record.type === "groundDecal"),
  "dynamic frame excludes decals carried by the durable-update lifetime");
for (const entry of firstMessages) validateRenderWorkerRequest(entry);

const sourceJson = JSON.stringify(representative);
const outgoingFrame = frameMessage.payload.frame;
assert(Object.isFrozen(representative) && Object.isFrozen(representative.layers)
  && Object.isFrozen(representative.layers.fogGatedWorld[0].visualBounds),
  "the wire borrows detached immutable assembler records, including nested entity data");
assert(outgoingFrame !== representative && outgoingFrame.layers !== representative.layers
  && outgoingFrame.visible !== representative.visible && outgoingFrame.explored !== representative.explored,
  "wire sanitization owns its frame, layer and grid wrappers without mutating frozen assembler snapshots");
assert(outgoingFrame.layers.fogGatedWorld === representative.layers.fogGatedWorld
  && outgoingFrame.layers.fogGatedWorld[0] === representative.layers.fogGatedWorld[0],
  "immutable entity records avoid a redundant local clone before postMessage isolation");
outgoingFrame.pixiCompatibility = { oil: 10, poses: [] };
assert(!Object.hasOwn(representative, "pixiCompatibility")
  && JSON.stringify(representative) === sourceJson,
  "host compatibility decoration and lifetime filtering leave the retained source frame unchanged");
// Simulate the actual synchronous postMessage boundary, including grid transfer detachment.
const receivedMessages = firstMessages.map(({ message, transfer }) =>
  structuredClone(message, { transfer: [...transfer] }));
const receivedFrame = receivedMessages.at(-1).payload.frame;
assert(gridMessage.transfer.every((buffer) => buffer.byteLength === 0)
  && representative.visible.values.byteLength === 4 && representative.explored.values.byteLength === 4,
  "posting transfers only wire-owned grid copies and retains source buffers for queued frames and capture");
assert(receivedFrame.layers.fogGatedWorld !== representative.layers.fogGatedWorld
  && receivedFrame.layers.fogGatedWorld[0].visualBounds !== representative.layers.fogGatedWorld[0].visualBounds,
  "postMessage supplies the worker's independent entity graph even though local assembly borrows records");
receivedFrame.layers.fogGatedWorld[0].visualBounds.widthPx = 999;
receivedFrame.projection.camera.focus.x = 999;
receivedFrame.pixiCompatibility.oil = 999;
receivedMessages[0].payload.revisions.visible.values.fill(0);
assert(JSON.stringify(representative) === sourceJson && outgoingFrame.pixiCompatibility.oil === 10,
  "worker-side mutation cannot reach retained frame records, transferred source grids or host decoration");
assert(receivedFrame.visible.values === null && receivedFrame.explored.values === null
  && !receivedFrame.layers.persistentGroundMark.some((record) => record.type === "groundDecal")
  && receivedMessages.find((message) => message.type === "durableDecals").payload.decals.length === 1,
  "actual posting preserves separate dynamic, revisioned-grid and durable-decal lifetimes");

const repeat = createFrameMessages(representative, state);
assert(repeat.map((entry) => entry.message.type).join(",") === "durableDecals,frame",
  "unchanged large grids are omitted while an unacknowledged durable revision remains explicit");
assert(createDurableDecalMessage(representative).message.payload.revision === 9,
  "durable decal retention can be sent independently of a supersedable dynamic frame");
assert(createDurableDecalMessage(representative, 3).message.payload.decalEpoch === 3,
  "durable decal retention is correlated to the current decal-only reset epoch");
const editor = createEditorFrameMessage({ version: 3, frameId: 3, terrainUpdate: null, overlay: {} }, 2);
assert(editor.message.type === RENDER_WORKER_MESSAGE.FRAME && editor.message.payload.editor.frameId === 3,
  "Map Editor records use the same worker frame route and remain detached cloneable data");

for (const control of [
  createResizeMessage({ generation: 1, frameId: 1, widthCssPx: 800, heightCssPx: 600, dpr: 2 }),
  createCaptureMessage({ generation: 1, frameId: 1, captureId: 4, readPixels: true }),
  createPresentationPreferencesMessage(1, { projectedUnitShadowsEnabled: true }),
  createResetGroundDecalsMessage(1, 3),
  createCompleteGroundDecalTransitionMessage(1, 3),
  createResetDiagnosticsMessage(1),
  createResetGenerationMessage(2),
  createDestroyMessage(2),
]) validateRenderWorkerRequest(control);

const preferences = createPresentationPreferencesMessage(1, {
  projectedUnitShadowsEnabled: true,
});
assert(preferences.message.type === RENDER_WORKER_MESSAGE.PRESENTATION_PREFERENCES
  && preferences.message.payload.projectedUnitShadowsEnabled === true,
"worker presentation preferences carry the projected-shadow toggle as a bounded boolean");

for (const response of [
  { version: 1, type: RENDER_WORKER_RESPONSE.READY, generation: 1, payload: { assets: { ready: true } } },
  { version: 1, type: RENDER_WORKER_RESPONSE.RETAINED, generation: 1, payload: { revision: 9 } },
  { version: 1, type: RENDER_WORKER_RESPONSE.PRESENTED, generation: 1, payload: { frameId: 1, workerUpdateMs: 2, workerPresentMs: 1 } },
  { version: 1, type: RENDER_WORKER_RESPONSE.PRESENTED, generation: 1, payload: {
    frameId: 1, workerUpdateMs: 2, workerPresentMs: 1,
    gpuShadowTiming: { supported: true, pending: 1, dropped: 0, disjoint: 0, groups: [
      { label: "renderer.unitShadows.mask", samples: 3, avgMs: 0.2, p50Ms: 0.2, p95Ms: 0.3, maxMs: 0.3 },
    ], staticTerrain: { buildCount: 1, lifetimeBuildCount: 1, buildMs: 4.2, width: 504, height: 504, samplesPerTile: 4 } },
  } },
  { version: 1, type: RENDER_WORKER_RESPONSE.PRESENTED, generation: 1, payload: {
    frameId: 1, captureId: 4, workerUpdateMs: 0, workerPresentMs: 0, rgba: new ArrayBuffer(4), width: 1, height: 1,
  } },
  { version: 1, type: RENDER_WORKER_RESPONSE.SUPERSEDED, generation: 1, payload: { frameId: 1 } },
  { version: 1, type: RENDER_WORKER_RESPONSE.FAILED, generation: 1, payload: { code: "asset", message: "atlas failed" } },
  { version: 1, type: RENDER_WORKER_RESPONSE.DESTROYED, generation: 1, payload: {} },
]) validateRenderWorkerResponse(response);

assertThrows(() => validateRenderWorkerRequest({ version: 99, type: "frame", generation: 1, payload: {} }),
  "wire rejects the wrong message version");
assertThrows(() => createResizeMessage({ generation: 1, widthCssPx: Number.NaN, heightCssPx: 2, dpr: 1 }),
  "wire rejects non-finite control values");
assertThrows(() => createCaptureMessage({ generation: 1, frameId: 0, captureId: 1 }),
  "wire rejects malformed frame ids");
assertThrows(() => validateRenderWorkerResponse({
  version: 1, type: "failed", generation: 1, payload: { code: "x".repeat(81), message: "bad" },
}), "wire bounds worker failures");
assertThrows(() => validateRenderWorkerResponse({
  version: 1, type: "presented", generation: 1, payload: {
    frameId: 1, workerUpdateMs: 0, workerPresentMs: 0, rgba: new ArrayBuffer(3), width: 1, height: 1,
  },
}), "wire rejects framebuffer captures whose decoded RGBA length does not match their dimensions");
assertThrows(() => validateRenderWorkerResponse({
  version: 1, type: "presented", generation: 1, payload: {
    frameId: 1, workerUpdateMs: 0, workerPresentMs: 0,
    gpuShadowTiming: { supported: true, pending: 0, dropped: 0, disjoint: 0, groups: new Array(9).fill({}) },
  },
}), "wire bounds worker GPU timing groups");

function assertThrows(fn, message) {
  let threw = false;
  try { fn(); } catch { threw = true; }
  assert(threw, message);
}

assertThrows(() => validateRenderWorkerRequest({...init.message,payload:{...init.message.payload,
  configuration:{allowFrozenPreparation:'yes'}}}), 'frozen preparation capability must be boolean');
validateRenderWorkerResponse({version:1,type:RENDER_WORKER_RESPONSE.CORE_READY,generation:1,payload:{backend:'webgl'}});
