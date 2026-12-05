import {
  MAX_PRESENTED_DOODADS,
  PRESENTATION_FRAME_VERSION,
  STATIC_MAP_PRESENTATION_VERSION,
} from "../presentation/frame.js";
import { MAP_EDITOR_PRESENTATION_VERSION } from "../map_editor_presentation.js";

export const RENDER_WORKER_MESSAGE_VERSION = 1;
export const RENDER_WORKER_MESSAGE = Object.freeze({
  INITIALIZE: "initialize",
  MAP_GENERATION: "mapGeneration",
  DURABLE_DECALS: "durableDecals",
  REVISIONED_GRIDS: "revisionedGrids",
  FRAME: "frame",
  RESIZE: "resize",
  CAPTURE: "capture",
  PRESENTATION_PREFERENCES: "presentationPreferences",
  RESET_GROUND_DECALS: "resetGroundDecals",
  COMPLETE_GROUND_DECAL_TRANSITION: "completeGroundDecalTransition",
  RESET_DIAGNOSTICS: "resetDiagnostics",
  RESET_GENERATION: "resetGeneration",
  DESTROY: "destroy",
});
export const RENDER_WORKER_RESPONSE = Object.freeze({
  CORE_READY: "coreReady",
  READY: "ready",
  RETAINED: "retained",
  PRESENTED: "presented",
  SUPERSEDED: "superseded",
  FAILED: "failed",
  DESTROYED: "destroyed",
});

const REQUEST_TYPES = new Set(Object.values(RENDER_WORKER_MESSAGE));
const RESPONSE_TYPES = new Set(Object.values(RENDER_WORKER_RESPONSE));

export function createRenderWorkerWireState() {
  return { generation: 0, visibleRevision: -1, exploredRevision: -1 };
}

export function createInitializeMessage({ canvas, widthCssPx, heightCssPx, dpr, configuration = {} }) {
  return request(RENDER_WORKER_MESSAGE.INITIALIZE, 1, {
    presentationVersion: PRESENTATION_FRAME_VERSION,
    staticMapVersion: STATIC_MAP_PRESENTATION_VERSION,
    canvas,
    widthCssPx: positiveFinite(widthCssPx, "widthCssPx"),
    heightCssPx: positiveFinite(heightCssPx, "heightCssPx"),
    dpr: boundedDpr(dpr),
    configuration: clonePlain(configuration),
  }, [canvas]);
}

export function createMapGenerationMessage(staticMap) {
  requireGeneration(staticMap?.generation);
  const terrain = cloneGridValues(staticMap?.terrain, "terrain");
  const elevation = cloneGridValues(staticMap?.elevation, "elevation");
  return request(RENDER_WORKER_MESSAGE.MAP_GENERATION, staticMap.generation, {
    map: {
      version: staticMap.version,
      revision: requireId(staticMap.revision, "map revision", { allowZero: false }),
      widthPx: positiveFinite(staticMap.widthPx, "map widthPx"),
      heightPx: positiveFinite(staticMap.heightPx, "map heightPx"),
      tileSizePx: positiveFinite(staticMap.tileSizePx, "map tileSizePx"),
      terrain: gridRecord(staticMap.terrain, terrain),
      elevation: gridRecord(staticMap.elevation, elevation),
      sun: clonePlain(staticMap.sun),
      resourceSites: clonePlain(staticMap.resourceSites || []),
      doodads: clonePlain(staticMap.doodads || []),
      concealmentTiles: clonePlain(staticMap.concealmentTiles || []),
    },
  }, [terrain.buffer, elevation.buffer]);
}

export function createFrameMessages(frame, state = createRenderWorkerWireState()) {
  validatePresentationFrame(frame);
  if (state.generation !== frame.generation) {
    state.generation = frame.generation;
    state.visibleRevision = -1;
    state.exploredRevision = -1;
  }
  const messages = [];
  const gridPayload = {};
  const transfer = [];
  if (frame.visible.revision !== state.visibleRevision) {
    const values = cloneGridValues(frame.visible, "visible");
    gridPayload.visible = gridRecord(frame.visible, values);
    transfer.push(values.buffer);
    state.visibleRevision = frame.visible.revision;
  }
  if (frame.explored.revision !== state.exploredRevision) {
    const values = cloneGridValues(frame.explored, "explored");
    gridPayload.explored = gridRecord(frame.explored, values);
    transfer.push(values.buffer);
    state.exploredRevision = frame.explored.revision;
  }
  if (transfer.length) {
    messages.push(request(RENDER_WORKER_MESSAGE.REVISIONED_GRIDS, frame.generation, {
      revisions: gridPayload,
    }, transfer));
  }

  const decals = (frame.layers?.persistentGroundMark || [])
    .filter((record) => record?.type === "groundDecal")
    .map((record) => clonePlain(record));
  if (frame.groundDecalRevision > 0 && decals.length) {
    messages.push(request(RENDER_WORKER_MESSAGE.DURABLE_DECALS, frame.generation, {
      revision: requireId(frame.groundDecalRevision, "ground decal revision"),
      decals,
    }));
  }
  messages.push(request(RENDER_WORKER_MESSAGE.FRAME, frame.generation, {
    frame: frameWithoutGridValues(frame),
  }));
  return messages;
}

export function createDurableDecalMessage(frame, decalEpoch = 0) {
  validatePresentationFrame(frame);
  const decals = (frame.layers?.persistentGroundMark || [])
    .filter((record) => record?.type === "groundDecal")
    .map((record) => clonePlain(record));
  if (frame.groundDecalRevision <= 0 || decals.length === 0) return null;
  return request(RENDER_WORKER_MESSAGE.DURABLE_DECALS, frame.generation, {
    revision: requireId(frame.groundDecalRevision, "ground decal revision"),
    decalEpoch: requireId(decalEpoch, "ground decal epoch"),
    decals,
  });
}

export function createResetGroundDecalsMessage(generation, decalEpoch) {
  return request(RENDER_WORKER_MESSAGE.RESET_GROUND_DECALS, generation, {
    decalEpoch: requireId(decalEpoch, "ground decal epoch"),
  });
}

export function createCompleteGroundDecalTransitionMessage(generation, decalEpoch) {
  return request(RENDER_WORKER_MESSAGE.COMPLETE_GROUND_DECAL_TRANSITION, generation, {
    decalEpoch: requireId(decalEpoch, "ground decal epoch"),
  });
}

export function createResetDiagnosticsMessage(generation) {
  return request(RENDER_WORKER_MESSAGE.RESET_DIAGNOSTICS, generation, {});
}

export function createEditorFrameMessage(record, generation = 1) {
  if (record?.version !== MAP_EDITOR_PRESENTATION_VERSION
    || !Number.isSafeInteger(record?.frameId) || record.frameId <= 0) {
    throw new TypeError(
      `Map Editor worker frame requires a version-${MAP_EDITOR_PRESENTATION_VERSION} record and positive frame id.`,
    );
  }
  return request(RENDER_WORKER_MESSAGE.FRAME, generation, { editor: clonePlain(record) });
}

export function createResizeMessage({ generation, frameId = 0, widthCssPx, heightCssPx, dpr }) {
  return request(RENDER_WORKER_MESSAGE.RESIZE, generation, {
    frameId: requireId(frameId, "resize frame id"),
    widthCssPx: positiveFinite(widthCssPx, "widthCssPx"),
    heightCssPx: positiveFinite(heightCssPx, "heightCssPx"),
    dpr: boundedDpr(dpr),
  });
}

export function createCaptureMessage({ generation, frameId, captureId, readPixels = false }) {
  return request(RENDER_WORKER_MESSAGE.CAPTURE, generation, {
    frameId: requireId(frameId, "frame id", { allowZero: false }),
    captureId: requireId(captureId, "capture id", { allowZero: false }),
    readPixels: !!readPixels,
  });
}

export function createPresentationPreferencesMessage(generation, {
  projectedUnitShadowsEnabled = false,
  experimentalGraphicsEnabled = false,
} = {}) {
  return request(RENDER_WORKER_MESSAGE.PRESENTATION_PREFERENCES, generation, {
    projectedUnitShadowsEnabled: !!projectedUnitShadowsEnabled,
    experimentalGraphicsEnabled: !!experimentalGraphicsEnabled,
  });
}

export function createResetGenerationMessage(generation) {
  return request(RENDER_WORKER_MESSAGE.RESET_GENERATION, generation, {});
}

export function createDestroyMessage(generation) {
  return request(RENDER_WORKER_MESSAGE.DESTROY, generation, {});
}

export function validateRenderWorkerRequest(message, { requireCanvas = false } = {}) {
  message = validateEnvelope(message, REQUEST_TYPES);
  const payload = message.payload;
  switch (message.type) {
    case RENDER_WORKER_MESSAGE.INITIALIZE:
      requireVersion(payload?.presentationVersion, PRESENTATION_FRAME_VERSION, "presentation version");
      requireVersion(payload?.staticMapVersion, STATIC_MAP_PRESENTATION_VERSION, "static map version");
      positiveFinite(payload?.widthCssPx, "widthCssPx");
      positiveFinite(payload?.heightCssPx, "heightCssPx");
      boundedDpr(payload?.dpr);
      if (!["match", "mapEditor"].includes(payload?.configuration?.surface || "match")) {
        throw new TypeError("initialize surface must be match or mapEditor");
      }
      if (payload?.configuration?.gpuShadowTiming != null
        && typeof payload.configuration.gpuShadowTiming !== "boolean") {
        throw new TypeError("initialize gpuShadowTiming must be boolean");
      }
      if (payload?.configuration?.gpuCompletePresentations != null
        && typeof payload.configuration.gpuCompletePresentations !== "boolean") {
        throw new TypeError("initialize gpuCompletePresentations must be boolean");
      }
      if (payload?.configuration?.castShadowsEnabled != null
        && typeof payload.configuration.castShadowsEnabled !== "boolean") {
        throw new TypeError("initialize castShadowsEnabled must be boolean");
      }
      if (payload?.configuration?.experimentalGraphicsEnabled != null
        && typeof payload.configuration.experimentalGraphicsEnabled !== "boolean") {
        throw new TypeError("initialize experimentalGraphicsEnabled must be boolean");
      }
      if (payload?.configuration?.allowFrozenPreparation != null
        && typeof payload.configuration.allowFrozenPreparation !== "boolean") {
        throw new TypeError("initialize allowFrozenPreparation must be boolean");
      }
      if (requireCanvas && !payload?.canvas) throw new TypeError("initialize requires a transferred canvas");
      break;
    case RENDER_WORKER_MESSAGE.MAP_GENERATION:
      validateGrid(payload?.map?.terrain, "terrain");
      validateGrid(payload?.map?.elevation, "elevation");
      validateMapSun(payload?.map?.sun);
      requireId(payload?.map?.revision, "map revision", { allowZero: false });
      validateDoodads(payload?.map?.doodads);
      break;
    case RENDER_WORKER_MESSAGE.REVISIONED_GRIDS:
      if (!payload?.revisions?.visible && !payload?.revisions?.explored) {
        throw new TypeError("revisionedGrids requires at least one grid");
      }
      if (payload.revisions.visible) validateGrid(payload.revisions.visible, "visible");
      if (payload.revisions.explored) validateGrid(payload.revisions.explored, "explored");
      break;
    case RENDER_WORKER_MESSAGE.DURABLE_DECALS:
      requireId(payload?.revision, "ground decal revision");
      requireId(payload?.decalEpoch ?? 0, "ground decal epoch");
      if (!Array.isArray(payload?.decals)) throw new TypeError("durableDecals requires records");
      break;
    case RENDER_WORKER_MESSAGE.RESET_GROUND_DECALS:
    case RENDER_WORKER_MESSAGE.COMPLETE_GROUND_DECAL_TRANSITION:
      requireId(payload?.decalEpoch, "ground decal epoch");
      break;
    case RENDER_WORKER_MESSAGE.FRAME:
      if (payload?.editor) {
        if (payload.editor.version !== MAP_EDITOR_PRESENTATION_VERSION
          || !Number.isSafeInteger(payload.editor.frameId) || payload.editor.frameId <= 0) {
          throw new TypeError("invalid Map Editor worker frame");
        }
      } else {
        validatePresentationFrame(payload?.frame, { valuesOptional: true });
      }
      if (payload?.submittedAtMs != null) nonNegativeFinite(payload.submittedAtMs, "submittedAtMs");
      if (payload?.capturePixels != null && typeof payload.capturePixels !== "boolean") {
        throw new TypeError("capturePixels must be boolean");
      }
      break;
    case RENDER_WORKER_MESSAGE.RESIZE:
      positiveFinite(payload?.widthCssPx, "widthCssPx");
      positiveFinite(payload?.heightCssPx, "heightCssPx");
      boundedDpr(payload?.dpr);
      requireId(payload?.frameId ?? 0, "resize frame id");
      break;
    case RENDER_WORKER_MESSAGE.CAPTURE:
      requireId(payload?.frameId, "frame id", { allowZero: false });
      requireId(payload?.captureId, "capture id", { allowZero: false });
      if (payload?.readPixels != null && typeof payload.readPixels !== "boolean") {
        throw new TypeError("readPixels must be boolean");
      }
      break;
    case RENDER_WORKER_MESSAGE.PRESENTATION_PREFERENCES:
      if (typeof payload?.projectedUnitShadowsEnabled !== "boolean") {
        throw new TypeError("projectedUnitShadowsEnabled must be boolean");
      }
      if (payload?.experimentalGraphicsEnabled != null && typeof payload.experimentalGraphicsEnabled !== "boolean") {
        throw new TypeError("experimentalGraphicsEnabled must be boolean");
      }
      break;
    default:
      break;
  }
  return message;
}

function validateMapSun(value) {
  if (value == null) return;
  if (typeof value !== "object" || Array.isArray(value)) throw new TypeError("sun must be an object");
  if (!Number.isInteger(value.azimuthDegrees) || value.azimuthDegrees < 0 || value.azimuthDegrees > 359) {
    throw new TypeError("sun azimuthDegrees must be between 0 and 359");
  }
  if (!Number.isInteger(value.elevationDegrees) || value.elevationDegrees < 1 || value.elevationDegrees > 89) {
    throw new TypeError("sun elevationDegrees must be between 1 and 89");
  }
  if (!Number.isInteger(value.warmth) || value.warmth < 0 || value.warmth > 100) {
    throw new TypeError("sun warmth must be between 0 and 100");
  }
}

export function validateRenderWorkerResponse(message) {
  message = validateEnvelope(message, RESPONSE_TYPES);
  const payload = message.payload;
  if ([RENDER_WORKER_RESPONSE.PRESENTED, RENDER_WORKER_RESPONSE.SUPERSEDED].includes(message.type)) {
    requireId(payload?.frameId, "frame id", { allowZero: false });
  }
  if (message.type === RENDER_WORKER_RESPONSE.PRESENTED) {
    nonNegativeFinite(payload?.workerUpdateMs, "workerUpdateMs");
    nonNegativeFinite(payload?.workerPresentMs, "workerPresentMs");
    nonNegativeFinite(payload?.queueAgeMs ?? 0, "queueAgeMs");
    nonNegativeFinite(payload?.displayAgeMs ?? 0, "displayAgeMs");
    if (payload?.rgba != null && !(payload.rgba instanceof ArrayBuffer)) {
      throw new TypeError("presented capture rgba must be an ArrayBuffer");
    }
    if (payload?.rgba instanceof ArrayBuffer) {
      requireId(payload?.width, "capture width", { allowZero: false });
      requireId(payload?.height, "capture height", { allowZero: false });
      if (payload.rgba.byteLength !== payload.width * payload.height * 4) {
        throw new TypeError("presented capture rgba must match its dimensions");
      }
    }
    validateGpuTimingSummary(payload?.gpuShadowTiming);
  }
  if (message.type === RENDER_WORKER_RESPONSE.RETAINED) {
    requireId(payload?.decalEpoch ?? 0, "ground decal epoch");
    requireId(payload?.revision, "ground decal revision");
  }
  if (message.type === RENDER_WORKER_RESPONSE.FAILED) {
    if (typeof payload?.code !== "string" || !payload.code || payload.code.length > 80) {
      throw new TypeError("failed response requires a bounded code");
    }
    if (typeof payload?.message !== "string" || payload.message.length > 500) {
      throw new TypeError("failed response message exceeds its bound");
    }
    if (payload?.stack != null && (typeof payload.stack !== "string" || payload.stack.length > 1_000)) {
      throw new TypeError("failed response stack exceeds its bound");
    }
    if (payload?.source != null && (typeof payload.source !== "string" || payload.source.length > 200)) {
      throw new TypeError("failed response source exceeds its bound");
    }
    requireOptionalLocation(payload?.line, "failed response line");
    requireOptionalLocation(payload?.column, "failed response column");
  }
  return message;
}

function validateGpuTimingSummary(summary) {
  if (summary == null) return;
  if (typeof summary !== "object" || Array.isArray(summary)) throw new TypeError("gpu timing summary must be an object");
  for (const key of ["pending", "dropped", "disjoint"]) requireId(summary[key] ?? 0, `gpu timing ${key}`);
  if (typeof summary.supported !== "boolean") throw new TypeError("gpu timing supported must be boolean");
  if (!Array.isArray(summary.groups) || summary.groups.length > 8) throw new TypeError("gpu timing groups must be bounded");
  for (const group of summary.groups) {
    if (typeof group?.label !== "string" || !group.label || group.label.length > 64) {
      throw new TypeError("gpu timing label must be bounded");
    }
    requireId(group.samples ?? 0, "gpu timing samples");
    for (const key of ["avgMs", "p50Ms", "p95Ms", "maxMs"]) nonNegativeFinite(group[key] ?? 0, `gpu timing ${key}`);
  }
  if (summary.staticTerrain != null) {
    const terrain = summary.staticTerrain;
    if (typeof terrain !== "object" || Array.isArray(terrain)) throw new TypeError("static terrain timing must be an object");
    for (const key of ["buildCount", "lifetimeBuildCount", "width", "height", "samplesPerTile"]) {
      requireId(terrain[key] ?? 0, `static terrain ${key}`);
    }
    nonNegativeFinite(terrain.buildMs ?? 0, "static terrain buildMs");
  }
}

function request(type, generation, payload, transfer = []) {
  const message = { version: RENDER_WORKER_MESSAGE_VERSION, type, generation: requireGeneration(generation), payload };
  validateRenderWorkerRequest(message);
  return Object.freeze({ message: Object.freeze(message), transfer: Object.freeze(transfer) });
}

function validateEnvelope(candidate, types) {
  const message = candidate?.message || candidate;
  requireVersion(message?.version, RENDER_WORKER_MESSAGE_VERSION, "worker message version");
  if (!types.has(message?.type)) throw new TypeError(`unknown render-worker message type ${String(message?.type)}`);
  requireGeneration(message?.generation);
  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    throw new TypeError("render-worker message requires a payload object");
  }
  return message;
}

function validatePresentationFrame(frame, { valuesOptional = false } = {}) {
  requireVersion(frame?.version, PRESENTATION_FRAME_VERSION, "presentation frame version");
  requireGeneration(frame?.generation);
  requireId(frame?.frameId, "frame id", { allowZero: false });
  requireId(frame?.groundDecalRevision, "ground decal revision");
  nonNegativeFinite(frame?.visualTimeMs, "visualTimeMs");
  requireVersion(frame?.projection?.version, 2, "renderer projection version");
  requireId(frame?.staticMapRevision, "static map revision", { allowZero: false });
  validateGrid(frame?.visible, "visible", valuesOptional);
  validateGrid(frame?.explored, "explored", valuesOptional);
  if (!frame?.layers || typeof frame.layers !== "object") throw new TypeError("presentation frame requires layers");
  return frame;
}

function validateGrid(grid, label, valuesOptional = false) {
  requireVersion(grid?.version, 2, `${label} grid version`);
  requireId(grid?.revision, `${label} revision`);
  requireId(grid?.width, `${label} width`);
  requireId(grid?.height, `${label} height`);
  if (!valuesOptional || grid.values != null) {
    if (!(grid?.values instanceof Uint8Array) || grid.values.length !== grid.width * grid.height) {
      throw new TypeError(`${label} grid requires a shape-matched Uint8Array`);
    }
  }
}

function validateDoodads(records) {
  if (!Array.isArray(records) || records.length > MAX_PRESENTED_DOODADS) {
    throw new TypeError("static map doodads must be a bounded array");
  }
  const ids = new Set();
  for (const record of records) {
    requireId(record?.id, "doodad id", { allowZero: false });
    if (ids.has(record.id)) throw new TypeError("static map doodad ids must be unique");
    ids.add(record.id);
    if (typeof record?.typeId !== "string" || !record.typeId || record.typeId.length > 80) {
      throw new TypeError("static map doodad typeId must be bounded text");
    }
    nonNegativeFinite(record?.x, "doodad x");
    nonNegativeFinite(record?.y, "doodad y");
    if (record.color != null && (typeof record.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(record.color))) {
      throw new TypeError("static map doodad color must be #RRGGBB");
    }
  }
}

function frameWithoutGridValues(frame) {
  // The assembler already owns detached, immutable presentation records. Borrow those
  // records until the host's synchronous postMessage clones them into the worker; only
  // replace the wrappers we sanitize or decorate. A local deep clone would serialize the
  // same entity graph twice, including grid values that are immediately discarded.
  return {
    ...frame,
    visible: { ...frame.visible, values: null },
    explored: { ...frame.explored, values: null },
    layers: {
      ...frame.layers,
      persistentGroundMark: frame.layers.persistentGroundMark
        .filter((record) => record?.type !== "groundDecal"),
    },
  };
}

function gridRecord(grid, values) {
  return { version: grid.version, revision: grid.revision, width: grid.width, height: grid.height, values };
}

function cloneGridValues(grid, label) {
  validateGrid(grid, label);
  return new Uint8Array(grid.values);
}

function clonePlain(value) {
  const clone = structuredClone(value);
  assertPlainGraph(clone, new Set());
  return clone;
}

function assertPlainGraph(value, seen) {
  if (value == null || ["string", "boolean", "number"].includes(typeof value)) return;
  if (typeof value !== "object" || seen.has(value)) throw new TypeError("worker payload must be finite acyclic data");
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("worker payload contains a class instance");
  }
  seen.add(value);
  for (const entry of Object.values(value)) assertPlainGraph(entry, seen);
  seen.delete(value);
}

function requireVersion(actual, expected, label) {
  if (actual !== expected) throw new RangeError(`${label} must equal ${expected}`);
  return actual;
}

function requireGeneration(value) {
  return requireId(value, "generation", { allowZero: false });
}

function requireId(value, label, { allowZero = true } = {}) {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    throw new RangeError(`${label} must be a bounded non-negative integer`);
  }
  return value;
}

function nonNegativeFinite(value, label) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be finite and non-negative`);
  return value;
}

function positiveFinite(value, label) {
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    throw new RangeError(`${label} must be finite, positive, and bounded`);
  }
  return value;
}

function boundedDpr(value) {
  if (!Number.isFinite(value) || value <= 0 || value > 8) throw new RangeError("dpr must be in (0, 8]");
  return value;
}

function requireOptionalLocation(value, label) {
  if (value == null) return;
  if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000) {
    throw new RangeError(`${label} must be a bounded non-negative integer`);
  }
}
