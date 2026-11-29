import { validateMediaInput } from "./media_inputs.ts";
import { GAME_AI_PROFILE_IDS } from "./session_defaults.ts";
import { FIXED_CAPTURE_LIMITS } from "./fixed_capture.ts";
import { GAME_TIMELAPSE_LIMITS, timelapseFrameBound } from "./game_timelapse.ts";
import { RECORDING_LIMITS } from "./recording.ts";

export const INTERACT_LIMITS = Object.freeze({
  maxSessions: 1,
  maxSpawnBatch: 400,
  maxMutationBatch: 400,
  maxAliases: 400,
  maxCommandUnits: 100,
  maxInspectRefs: 400,
  maxInspectResults: 400,
  maxSelectionRefs: 400,
  maxFocusRefs: 400,
  maxScreenshotSubjects: 400,
  maxArtifactBytes: 8 * 1024 * 1024,
  maxAliasSidecarBytes: 64 * 1024,
  maxResponseDetails: 12,
  maxRecordingOperations: RECORDING_LIMITS.maxOperations,
  defaultRecordingDurationMs: RECORDING_LIMITS.defaultDurationMs,
  maxRecordingDurationMs: RECORDING_LIMITS.maxDurationMs,
  maxFixedCaptureFrames: FIXED_CAPTURE_LIMITS.maxFrames,
});

export const ALL_CATALOG_CATEGORIES = Object.freeze([
  "maps", "players", "factions", "units", "buildings", "upgrades", "commands", "abilities",
]);
export const ALIAS_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

const TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SESSION_RE = /^(?:lab|game|scenario|map_editor)_[a-f0-9]{32}$/;
const U32_MAX = 0xffff_ffff;
const COMMAND_FIELDS = Object.freeze({
  move: ["c", "units", "x", "y", "queued"],
  formationMove: ["c", "units", "points", "attackMove", "queued"],
  attackMove: ["c", "units", "x", "y", "queued"],
  attack: ["c", "units", "target", "tankTrapCluster", "queued"],
  repair: ["c", "units", "target", "queued"],
  deconstruct: ["c", "units", "target", "queued"],
  pointTanks: ["c", "units", "x", "y"],
  setupAntiTankGuns: ["c", "units", "x", "y", "queued"],
  tearDownAntiTankGuns: ["c", "units"],
  charge: ["c", "units"],
  vectorField: ["c", "units", "x", "y", "directionX", "directionY"],
  useAbility: ["c", "ability", "units", "x", "y", "targetId", "queued"],
  recastAbility: ["c", "ability", "units", "targetObjectId", "queued"],
  setAutocast: ["c", "ability", "units", "enabled"],
  gather: ["c", "units", "node", "queued"],
  build: ["c", "units", "building", "tileX", "tileY", "queued"],
  train: ["c", "building", "unit"],
  adjustProductionRepeat: ["c", "buildings", "unit", "delta"],
  research: ["c", "building", "upgrade"],
  cancel: ["c", "building"],
  stop: ["c", "units"],
  holdPosition: ["c", "units"],
  setRally: ["c", "building", "x", "y", "kind", "queued", "points"],
});

export type CommandInput = Record<string, unknown>;

export function validatorFor(command: string): (value: unknown) => CommandInput {
  return (value: unknown) => validateCommandInput(command, value);
}

export function validateCommandInput(command: string, value: unknown): CommandInput {
  if (command.startsWith("media-")) return validateMediaInput(command, value);
  record(value, "input");
  const session = () => sessionId(value.sessionId);
  if (command.startsWith("map-editor-")) return validateMapEditorNamespaceInput(command, value, session);
  if (command.startsWith("scenario-")) return validateScenarioNamespaceInput(command, value, session);
  if (command.startsWith("game-")) return validateGameNamespaceInput(command, value, session);
  if (command === "shutdown") return exact(value, [], "shutdown");
  if (command === "status") {
    exact(value, ["sessionId"], "status");
    if (value.sessionId != null) session();
    return value;
  }
  if (command === "open") {
    exact(value, ["workspaceRoot", "map", "seed", "scenario", "visualProfile", "viewport"], "open");
    if (value.workspaceRoot != null && (typeof value.workspaceRoot !== "string" || !value.workspaceRoot)) invalid("open.workspaceRoot", "must be a non-empty string");
    if (value.map != null) token(value.map, "open.map", 48);
    if (value.scenario != null) token(value.scenario, "open.scenario", 48);
    if (value.visualProfile != null) token(value.visualProfile, "open.visualProfile", 48);
    if (value.seed != null && !((typeof value.seed === "string" && value.seed.length <= 64) || isInteger(value.seed, 0, U32_MAX))) invalid("open.seed", "must be a bounded string or unsigned integer");
    if (value.viewport != null) viewport(value.viewport, 4096, "open.viewport");
    return value;
  }
  session();
  if (command === "close" || command === "reset") return exact(value, ["sessionId"], command);
  if (command === "catalog") {
    exact(value, ["sessionId", "categories"], command);
    if (value.categories != null) array(value.categories, "catalog.categories", 0, ALL_CATALOG_CATEGORIES.length, (entry) => {
      if (typeof entry !== "string" || !ALL_CATALOG_CATEGORIES.includes(entry)) invalid("catalog.categories", "contains an unknown category");
    });
  } else if (command === "spawn") {
    exact(value, ["sessionId", "spawns", "details"], command);
    optionalBoolean(value.details, "spawn.details");
    array(value.spawns, "spawn.spawns", 1, INTERACT_LIMITS.maxSpawnBatch, (spec, index) => {
      record(spec, `spawn.spawns[${index}]`);
      exact(spec, ["owner", "kind", "x", "y", "completed", "alias", "factionId", "dao", "daoMaster"], "spawn spec");
      u32(spec.owner, "spawn.owner");
      token(spec.kind, "spawn.kind");
      finite(spec.x, "spawn.x");
      finite(spec.y, "spawn.y");
      optionalBoolean(spec.completed, "spawn.completed");
      if (spec.factionId != null) token(spec.factionId, "spawn.factionId");
      optionalBoolean(spec.daoMaster, "spawn.daoMaster");
      if (spec.dao != null && !["wind", "war", "magic"].includes(String(spec.dao))) invalid("spawn.dao", "must be wind, war or magic");
      if (spec.alias != null) alias(spec.alias);
    });
  } else if (command === "update") {
    exact(value, ["sessionId", "update", "updates"], command);
    if ((value.update == null) === (value.updates == null)) invalid("update", "requires exactly one of update or updates");
    if (value.update != null) validateUpdate(value.update);
    if (value.updates != null) array(value.updates, "update.updates", 1, INTERACT_LIMITS.maxMutationBatch, validateUpdate);
  } else if (command === "remove") {
    exact(value, ["sessionId", "refs"], command);
    refs(value.refs, "remove.refs", 1, INTERACT_LIMITS.maxMutationBatch);
  } else if (command === "order") {
    exact(value, ["sessionId", "playerId", "command", "ignoreCommandLimits"], command);
    u32(value.playerId, "order.playerId");
    optionalBoolean(value.ignoreCommandLimits, "order.ignoreCommandLimits");
    validateGameCommand(value.command);
  } else if (command === "time") {
    exact(value, ["sessionId", "control"], command);
    validateTime(value.control);
  } else if (command === "vision") {
    exact(value, ["sessionId", "vision"], command);
    record(value.vision, "vision.vision");
    exact(value.vision, ["mode", "teamId"], "vision mode");
    if (value.vision.mode === "team") u32(value.vision.teamId, "vision.teamId");
    else if (value.vision.mode !== "all") invalid("vision.mode", "must be all or team");
    if (value.vision.mode === "all" && value.vision.teamId != null) invalid("vision.teamId", "is only valid for team vision");
  } else if (command === "inspect") {
    exact(value, ["sessionId", "refs", "kinds", "owners", "cameraViewport", "limit"], command);
    if (value.refs != null) refs(value.refs, "inspect.refs", 0, INTERACT_LIMITS.maxInspectRefs);
    if (value.kinds != null) array(value.kinds, "inspect.kinds", 0, 32, (entry: unknown) => token(entry, "inspect.kind"));
    if (value.owners != null) array(value.owners, "inspect.owners", 0, 16, (entry: unknown) => u32(entry, "inspect.owner"));
    optionalBoolean(value.cameraViewport, "inspect.cameraViewport");
    if (value.limit != null) integer(value.limit, "inspect.limit", 1, INTERACT_LIMITS.maxInspectResults);
  } else if (command === "select") {
    exact(value, ["sessionId", "refs"], command);
    refs(value.refs, "select.refs", 0, INTERACT_LIMITS.maxSelectionRefs);
  } else if (command === "drag") {
    exact(value, ["sessionId", "button", "from", "to", "steps", "durationMs", "holdKeys"], command);
    if (value.button != null && value.button !== "left" && value.button !== "right") invalid("drag.button", "must be left or right");
    dragPoint(value.from, "drag.from");
    dragPoint(value.to, "drag.to");
    if (value.steps != null) integer(value.steps, "drag.steps", 1, 240);
    if (value.durationMs != null) integer(value.durationMs, "drag.durationMs", 0, 10_000);
    if (value.holdKeys != null) {
      array(value.holdKeys, "drag.holdKeys", 0, 2, (entry) => {
        if (entry !== "attack" && entry !== "shift") invalid("drag.holdKeys", "contains an unsupported key");
      });
      if (new Set(value.holdKeys).size !== value.holdKeys.length) invalid("drag.holdKeys", "must not contain duplicate keys");
    }
  } else if (command === "camera") {
    exact(value, ["sessionId", "camera"], command);
    validateCamera(value.camera);
  } else if (command === "screenshot") {
    exact(value, ["sessionId", "name", "presentation", "viewport", "subjects"], command);
    if (value.name != null && (typeof value.name !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(value.name))) invalid("screenshot.name", "must be a safe artifact token");
    if (value.presentation != null && (typeof value.presentation !== "string" || !["clean", "normal"].includes(value.presentation))) invalid("screenshot.presentation", "must be clean or normal");
    if (value.viewport != null) viewport(value.viewport, 2048, "screenshot.viewport");
    if (value.subjects != null) refs(value.subjects, "screenshot.subjects", 0, INTERACT_LIMITS.maxScreenshotSubjects);
  } else if (command === "export") {
    exact(value, ["sessionId", "kind", "name", "reproduction"], command);
    artifactKind(value.kind, "export.kind");
    const maxNameBytes = value.kind === "setup" ? 80 : 120;
    if (value.name != null && (typeof value.name !== "string" || Buffer.byteLength(value.name) > maxNameBytes)) invalid("export.name", `must be at most ${maxNameBytes} UTF-8 bytes`);
    optionalBoolean(value.reproduction, "export.reproduction");
  } else if (command === "import") {
    exact(value, ["sessionId", "kind", "artifactId", "path", "details"], command);
    artifactKind(value.kind, "import.kind");
    artifactSelector(value, "import");
    optionalBoolean(value.details, "import.details");
  } else if (command === "artifact-inspect") {
    exact(value, ["sessionId", "kind", "artifactId", "path"], command);
    if (value.kind != null) artifactKind(value.kind, "artifact-inspect.kind");
    artifactSelector(value, "artifact-inspect");
  } else if (command === "record-start") {
    exact(value, ["sessionId", "name", "maxDurationMs", "viewport", "crop", "scale", "resumeSpeed", "presentation"], command);
    if (value.name != null && (typeof value.name !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(value.name))) invalid("record-start.name", "must be a safe artifact token");
    if (value.maxDurationMs != null) integer(value.maxDurationMs, "record-start.maxDurationMs", 1_000, INTERACT_LIMITS.maxRecordingDurationMs);
    if (value.viewport != null) viewport(value.viewport, 2048, "record-start.viewport");
    if (value.crop != null) recordingCrop(value.crop);
    if (value.scale != null) boundedNumber(value.scale, "record-start.scale", 0.25, 1);
    if (value.resumeSpeed != null) boundedNumber(value.resumeSpeed, "record-start.resumeSpeed", 0.01, 16);
    presentation(value.presentation, "record-start.presentation");
  } else if (command === "record-stop" || command === "record-wait") {
    exact(value, ["sessionId"], command);
  } else if (command === "capture-fixed") {
    exact(value, ["sessionId", "name", "fps", "frameCount", "viewport", "visualStartMs", "ordersAtFrames", "updatesAtFrames"], command);
    if (value.name != null && (typeof value.name !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(value.name))) invalid("capture-fixed.name", "must be a safe artifact token");
    if (value.fps != null) integer(value.fps, "capture-fixed.fps", FIXED_CAPTURE_LIMITS.minFps, FIXED_CAPTURE_LIMITS.maxFps);
    if (value.visualStartMs != null) boundedNumber(value.visualStartMs, "capture-fixed.visualStartMs", 0, 1_000_000_000);
    if (value.frameCount != null) integer(value.frameCount, "capture-fixed.frameCount", 1, FIXED_CAPTURE_LIMITS.maxFrames);
    if(value.ordersAtFrames!=null)array(value.ordersAtFrames,"capture-fixed.ordersAtFrames",1,32,event=>{record(event,"frame order");exact(event,["frame","playerId","command"],"frame order");integer(event.frame,"frame order.frame",0,Number(value.frameCount||30)-1);u32(event.playerId,"frame order.playerId");validateGameCommand(event.command);});
    if(value.updatesAtFrames!=null)array(value.updatesAtFrames,"capture-fixed.updatesAtFrames",1,16,event=>{record(event,"frame update");exact(event,["frame","updates"],"frame update");integer(event.frame,"frame update.frame",0,Number(value.frameCount||30)-1);array(event.updates,"frame update.updates",1,INTERACT_LIMITS.maxMutationBatch,validateUpdate);});
    if (value.viewport != null) viewport(value.viewport, 2048, "capture-fixed.viewport");
  } else if (command === "capture-cancel") {
    exact(value, ["sessionId"], command);
  } else {
    throw Object.assign(new Error(`Unknown command ${JSON.stringify(command)}.`), { code: "unknownCommand" });
  }
  return value;
}

function validateMapEditorNamespaceInput(command: string, value: CommandInput, session: () => void): CommandInput {
  if (command === "map-editor-open") {
    exact(value, ["workspaceRoot", "map", "viewport"], "map-editor open");
    if (value.workspaceRoot != null && (typeof value.workspaceRoot !== "string" || !value.workspaceRoot)) invalid("map-editor open.workspaceRoot", "must be a non-empty string");
    value.map = bundledMapFile(value.map ?? "1v1.json", "map-editor open.map");
    if (value.viewport != null) viewport(value.viewport, 4096, "map-editor open.viewport");
    return value;
  }
  session();
  if (command === "map-editor-inspect") {
    exact(value, ["sessionId"], "map-editor inspect");
  } else if (command === "map-editor-camera") {
    exact(value, ["sessionId", "camera"], "map-editor camera");
    validateMapEditorCamera(value.camera);
  } else if (command === "map-editor-screenshot") {
    exact(value, ["sessionId", "name", "presentation", "viewport"], "map-editor screenshot");
    artifactToken(value.name, "map-editor screenshot.name");
    presentation(value.presentation, "map-editor screenshot.presentation");
    if (value.viewport != null) viewport(value.viewport, 2048, "map-editor screenshot.viewport");
  } else {
    throw Object.assign(new Error(`Unknown command ${JSON.stringify(command)}.`), { code: "unknownCommand" });
  }
  return value;
}

function validateMapEditorCamera(value: unknown) {
  record(value, "map-editor camera.camera");
  if (value.action === "overview") {
    exact(value, ["action"], "map-editor camera");
    return;
  }
  if (value.action === "zoom") {
    exact(value, ["action", "zoom"], "map-editor camera");
    boundedNumber(value.zoom, "map-editor camera.zoom", 0.05, 4);
    return;
  }
  if (value.action !== "focus") invalid("map-editor camera.action", "must be overview, zoom, or focus");
  exact(value, ["action", "space", "x", "y", "width", "height", "zoom", "padding"], "map-editor camera");
  if (value.space !== "world" && value.space !== "tile") invalid("map-editor camera.space", "must be world or tile");
  const maximum = value.space === "tile" ? 4096 : 131072;
  boundedNumber(value.x, "map-editor camera.x", 0, maximum);
  boundedNumber(value.y, "map-editor camera.y", 0, maximum);
  const hasWidth = value.width != null;
  const hasHeight = value.height != null;
  if (hasWidth !== hasHeight) invalid("map-editor camera", "requires width and height together");
  if (hasWidth) {
    boundedNumber(value.width, "map-editor camera.width", Number.MIN_VALUE, maximum);
    boundedNumber(value.height, "map-editor camera.height", Number.MIN_VALUE, maximum);
    if (value.zoom != null) invalid("map-editor camera.zoom", "cannot be combined with an area");
  } else if (value.zoom != null) {
    boundedNumber(value.zoom, "map-editor camera.zoom", 0.05, 4);
  }
  if (value.padding != null) boundedNumber(value.padding, "map-editor camera.padding", 0, 1024);
}

function bundledMapFile(value: unknown, label: string) {
  if (typeof value !== "string" || !value || value.length > 128) invalid(label, "must be a bounded bundled map name or path");
  const normalized = value.replaceAll("\\", "/");
  const match = /^(?:server\/assets\/maps\/)?([A-Za-z0-9_-]{1,64})(?:\.json)?$/.exec(normalized);
  if (!match) invalid(label, "must name one JSON file under server/assets/maps");
  return `${match[1]}.json`;
}

function validateScenarioNamespaceInput(command: string, value: CommandInput, session: () => void): CommandInput {
  if (command === "scenario-open") {
    exact(value, ["workspaceRoot", "id", "unit", "count", "blocker", "case", "viewport"], "dev-scenario open");
    if (value.workspaceRoot != null && (typeof value.workspaceRoot !== "string" || !value.workspaceRoot)) invalid("dev-scenario open.workspaceRoot", "must be a non-empty string");
    scenarioToken(value.id, "dev-scenario open.id");
    scenarioToken(value.unit, "dev-scenario open.unit");
    integer(value.count, "dev-scenario open.count", 1, 400);
    if (value.blocker != null) scenarioToken(value.blocker, "dev-scenario open.blocker");
    if (value.case != null) scenarioToken(value.case, "dev-scenario open.case");
    if (value.viewport != null) viewport(value.viewport, 4096, "dev-scenario open.viewport");
    return value;
  }
  session();
  if (command === "scenario-inspect") {
    exact(value, ["sessionId", "ids", "kinds", "cameraViewport", "limit"], "dev-scenario inspect");
    if (value.ids != null) idArray(value.ids, "dev-scenario inspect.ids", 0, INTERACT_LIMITS.maxInspectRefs);
    if (value.kinds != null) array(value.kinds, "dev-scenario inspect.kinds", 0, 32, (entry: unknown) => token(entry, "dev-scenario inspect.kind"));
    optionalBoolean(value.cameraViewport, "dev-scenario inspect.cameraViewport");
    if (value.limit != null) integer(value.limit, "dev-scenario inspect.limit", 1, INTERACT_LIMITS.maxInspectResults);
  } else if (command === "scenario-select") {
    exact(value, ["sessionId", "ids"], "dev-scenario select");
    idArray(value.ids, "dev-scenario select.ids", 0, INTERACT_LIMITS.maxSelectionRefs);
  } else if (command === "scenario-camera") {
    exact(value, ["sessionId", "camera"], "dev-scenario camera");
    validateGameCamera(value.camera);
  } else if (command === "scenario-screenshot") {
    exact(value, ["sessionId", "name", "presentation", "viewport", "region", "subjects"], "dev-scenario screenshot");
    artifactToken(value.name, "dev-scenario screenshot.name");
    presentation(value.presentation, "dev-scenario screenshot.presentation");
    if (value.viewport != null) viewport(value.viewport, 2048, "dev-scenario screenshot.viewport");
    if (value.region != null) captureRegion(value.region, "dev-scenario screenshot.region");
    if (value.subjects != null) idArray(value.subjects, "dev-scenario screenshot.subjects", 0, INTERACT_LIMITS.maxScreenshotSubjects);
  } else if (command === "scenario-record-start") {
    exact(value, ["sessionId", "name", "maxDurationMs", "viewport", "crop", "region", "scale", "presentation"], "dev-scenario record-start");
    artifactToken(value.name, "dev-scenario record-start.name");
    if (value.maxDurationMs != null) integer(value.maxDurationMs, "dev-scenario record-start.maxDurationMs", 1_000, INTERACT_LIMITS.maxRecordingDurationMs);
    if (value.viewport != null) viewport(value.viewport, 2048, "dev-scenario record-start.viewport");
    if (value.crop != null) recordingCrop(value.crop);
    if (value.region != null) captureRegion(value.region, "dev-scenario record-start.region");
    if (value.crop != null && value.region != null) invalid("dev-scenario record-start", "cannot combine crop with region");
    if (value.scale != null) boundedNumber(value.scale, "dev-scenario record-start.scale", 0.25, 1);
    presentation(value.presentation, "dev-scenario record-start.presentation");
  } else if (command === "scenario-capture-timelapse") {
    exact(value, ["sessionId", "name", "maxDurationMs", "sampleEveryMs", "fps", "speed", "viewport", "region", "presentation"], "dev-scenario capture-timelapse");
    artifactToken(value.name, "dev-scenario capture-timelapse.name");
    const duration = value.maxDurationMs == null ? GAME_TIMELAPSE_LIMITS.defaultDurationMs : integer(value.maxDurationMs, "dev-scenario capture-timelapse.maxDurationMs", 1_000, GAME_TIMELAPSE_LIMITS.maxDurationMs);
    const sampleEvery = value.sampleEveryMs == null ? GAME_TIMELAPSE_LIMITS.defaultSampleEveryMs : integer(value.sampleEveryMs, "dev-scenario capture-timelapse.sampleEveryMs", GAME_TIMELAPSE_LIMITS.minSampleEveryMs, GAME_TIMELAPSE_LIMITS.maxSampleEveryMs);
    if (timelapseFrameBound(duration, sampleEvery) > GAME_TIMELAPSE_LIMITS.maxFrames) invalid("dev-scenario capture-timelapse", `may capture at most ${GAME_TIMELAPSE_LIMITS.maxFrames} sampled frames`);
    if (value.fps != null) integer(value.fps, "dev-scenario capture-timelapse.fps", GAME_TIMELAPSE_LIMITS.minFps, GAME_TIMELAPSE_LIMITS.maxFps);
    if (value.speed != null) boundedNumber(value.speed, "dev-scenario capture-timelapse.speed", GAME_TIMELAPSE_LIMITS.minSpeed, GAME_TIMELAPSE_LIMITS.maxSpeed);
    if (value.viewport != null) viewport(value.viewport, 2048, "dev-scenario capture-timelapse.viewport");
    if (value.region != null) captureRegion(value.region, "dev-scenario capture-timelapse.region");
    presentation(value.presentation, "dev-scenario capture-timelapse.presentation");
  } else {
    throw Object.assign(new Error(`Unknown command ${JSON.stringify(command)}.`), { code: "unknownCommand" });
  }
  return value;
}

function validateGameNamespaceInput(command: string, value: CommandInput, session: () => void): CommandInput {
  if (command === "game-open") {
    exact(value, ["workspaceRoot", "map", "opponent", "spectate", "autoSpectator", "viewport"], "game open");
    if (value.workspaceRoot != null && (typeof value.workspaceRoot !== "string" || !value.workspaceRoot)) invalid("game open.workspaceRoot", "must be a non-empty string");
    if (value.map != null) displayName(value.map, "game open.map", 64);
    if (value.opponent != null && !GAME_AI_PROFILE_IDS.includes(String(value.opponent))) invalid("game open.opponent", `must be one of ${GAME_AI_PROFILE_IDS.join(", ")}`);
    if (value.spectate != null) {
      array(value.spectate, "game open.spectate", 2, 2, (entry: unknown) => {
        if (!GAME_AI_PROFILE_IDS.includes(String(entry))) invalid("game open.spectate", `must contain profiles from ${GAME_AI_PROFILE_IDS.join(", ")}`);
      });
      if (value.opponent != null) invalid("game open", "cannot combine opponent with spectate");
    }
    if (value.autoSpectator != null && typeof value.autoSpectator !== "boolean") invalid("game open.autoSpectator", "must be a boolean");
    if (value.autoSpectator && value.spectate == null) invalid("game open.autoSpectator", "requires spectate:[ai,ai]");
    if (value.viewport != null) viewport(value.viewport, 4096, "game open.viewport");
    return value;
  }
  session();
  if (command === "game-inspect") {
    exact(value, ["sessionId", "ids", "kinds", "ownership", "cameraViewport", "limit"], "game inspect");
    if (value.ids != null) idArray(value.ids, "game inspect.ids", 0, INTERACT_LIMITS.maxInspectRefs);
    if (value.kinds != null) array(value.kinds, "game inspect.kinds", 0, 32, (entry: unknown) => token(entry, "game inspect.kind"));
    if (value.ownership != null && !["owned", "visible"].includes(String(value.ownership))) invalid("game inspect.ownership", "must be owned or visible");
    optionalBoolean(value.cameraViewport, "game inspect.cameraViewport");
    if (value.limit != null) integer(value.limit, "game inspect.limit", 1, INTERACT_LIMITS.maxInspectResults);
  } else if (command === "game-select") {
    exact(value, ["sessionId", "ids"], "game select");
    idArray(value.ids, "game select.ids", 0, INTERACT_LIMITS.maxSelectionRefs);
  } else if (command === "game-move") {
    exact(value, ["sessionId", "units", "x", "y", "queued"], "game move");
    idArray(value.units, "game move.units", 1, INTERACT_LIMITS.maxCommandUnits);
    finite(value.x, "game move.x");
    finite(value.y, "game move.y");
    optionalBoolean(value.queued, "game move.queued");
  } else if (command === "game-give-up") {
    exact(value, ["sessionId"], "game give-up");
  } else if (command === "game-tab-menu") {
    exact(value, ["sessionId", "action", "resource", "delta"], "game tab-menu");
    if (!["hold", "release", "toggle-pause", "adjust"].includes(String(value.action))) {
      invalid("game tab-menu.action", "must be hold, release, toggle-pause, or adjust");
    }
    if (value.action === "adjust") {
      if (!["steel", "oil"].includes(String(value.resource))) {
        invalid("game tab-menu.resource", "must be steel or oil for adjust");
      }
      if (value.delta !== -1 && value.delta !== 1) {
        invalid("game tab-menu.delta", "must be -1 or 1 for adjust");
      }
    } else if (value.resource != null || value.delta != null) {
      invalid("game tab-menu", "resource and delta are accepted only for adjust");
    }
  } else if (command === "game-camera") {
    exact(value, ["sessionId", "camera"], "game camera");
    validateGameCamera(value.camera);
  } else if (command === "game-screenshot") {
    exact(value, ["sessionId", "name", "presentation", "viewport", "region", "subjects"], "game screenshot");
    artifactToken(value.name, "game screenshot.name");
    presentation(value.presentation, "game screenshot.presentation");
    if (value.viewport != null) viewport(value.viewport, 2048, "game screenshot.viewport");
    if (value.region != null) captureRegion(value.region, "game screenshot.region", { tabMenu: true });
    if (value.subjects != null) idArray(value.subjects, "game screenshot.subjects", 0, INTERACT_LIMITS.maxScreenshotSubjects);
  } else if (command === "game-record-start") {
    exact(value, ["sessionId", "name", "maxDurationMs", "viewport", "crop", "region", "scale", "presentation"], "game record-start");
    artifactToken(value.name, "game record-start.name");
    if (value.maxDurationMs != null) integer(value.maxDurationMs, "game record-start.maxDurationMs", 1_000, INTERACT_LIMITS.maxRecordingDurationMs);
    if (value.viewport != null) viewport(value.viewport, 2048, "game record-start.viewport");
    if (value.crop != null) recordingCrop(value.crop);
    if (value.region != null) captureRegion(value.region, "game record-start.region", { tabMenu: true });
    if (value.crop != null && value.region != null) invalid("game record-start", "cannot combine crop with region");
    if (value.scale != null) boundedNumber(value.scale, "game record-start.scale", 0.25, 1);
    presentation(value.presentation, "game record-start.presentation");
  } else if (command === "game-capture-timelapse") {
    exact(value, ["sessionId", "name", "maxDurationMs", "sampleEveryMs", "fps", "speed", "viewport", "region", "presentation"], "game capture-timelapse");
    artifactToken(value.name, "game capture-timelapse.name");
    const duration = value.maxDurationMs == null ? GAME_TIMELAPSE_LIMITS.defaultDurationMs : integer(value.maxDurationMs, "game capture-timelapse.maxDurationMs", 1_000, GAME_TIMELAPSE_LIMITS.maxDurationMs);
    const sampleEvery = value.sampleEveryMs == null ? GAME_TIMELAPSE_LIMITS.defaultSampleEveryMs : integer(value.sampleEveryMs, "game capture-timelapse.sampleEveryMs", GAME_TIMELAPSE_LIMITS.minSampleEveryMs, GAME_TIMELAPSE_LIMITS.maxSampleEveryMs);
    if (timelapseFrameBound(duration, sampleEvery) > GAME_TIMELAPSE_LIMITS.maxFrames) invalid("game capture-timelapse", `may capture at most ${GAME_TIMELAPSE_LIMITS.maxFrames} sampled frames`);
    if (value.fps != null) integer(value.fps, "game capture-timelapse.fps", GAME_TIMELAPSE_LIMITS.minFps, GAME_TIMELAPSE_LIMITS.maxFps);
    if (value.speed != null) boundedNumber(value.speed, "game capture-timelapse.speed", GAME_TIMELAPSE_LIMITS.minSpeed, GAME_TIMELAPSE_LIMITS.maxSpeed);
    if (value.viewport != null) viewport(value.viewport, 2048, "game capture-timelapse.viewport");
    if (value.region != null) captureRegion(value.region, "game capture-timelapse.region");
    presentation(value.presentation, "game capture-timelapse.presentation");
  } else {
    throw Object.assign(new Error(`Unknown command ${JSON.stringify(command)}.`), { code: "unknownCommand" });
  }
  return value;
}

function validateGameCamera(value: unknown) {
  record(value, "game camera.camera");
  if (value.action === "focus") {
    exact(value, ["action", "entities", "padding"], "game camera");
    idArray(value.entities, "game camera.entities", 1, INTERACT_LIMITS.maxFocusRefs);
    if (value.padding != null) boundedNumber(value.padding, "game camera.padding", 0, 1024);
  } else if (value.action === "overview") {
    exact(value, ["action", "padding"], "game camera");
    if (value.padding != null) boundedNumber(value.padding, "game camera.padding", 0, 1024);
  } else if (value.action === "set") {
    validateCamera(value);
  } else invalid("game camera.action", "is unsupported");
}

function validateUpdate(value: unknown) {
  record(value, "update");
  const operation = value.operation;
  const fieldsByOperation: Record<string, readonly string[]> = {
    move: ["operation", "entity", "x", "y"], owner: ["operation", "entity", "owner"],
    resources: ["operation", "playerId", "steel", "oil"], research: ["operation", "playerId", "upgrade", "completed"],
    godMode: ["operation", "playerId", "enabled"],
  };
  const allowed = typeof operation === "string" ? fieldsByOperation[operation] : undefined;
  if (!allowed || typeof operation !== "string") invalid("update.operation", "is unsupported");
  exact(value, allowed, "update");
  if (["move", "owner"].includes(operation)) entityRef(value.entity, "update.entity");
  if (operation === "move") { finite(value.x, "update.x"); finite(value.y, "update.y"); }
  if (operation === "owner") u32(value.owner, "update.owner");
  if (["resources", "research", "godMode"].includes(operation)) u32(value.playerId, "update.playerId");
  if (operation === "resources") { integer(value.steel, "update.steel", 0, U32_MAX); integer(value.oil, "update.oil", 0, U32_MAX); }
  if (operation === "research") { token(value.upgrade, "update.upgrade"); optionalBoolean(value.completed, "update.completed"); }
  if (operation === "godMode") optionalBoolean(value.enabled, "update.enabled");
}

function validateTime(value: unknown) {
  record(value, "time.control");
  const fieldsByAction: Record<string, readonly string[]> = { pause: ["action"], resume: ["action", "speed"], speed: ["action", "speed"], step: ["action", "ticks"], seek: ["action", "tick"] };
  const allowed = typeof value.action === "string" ? fieldsByAction[value.action] : undefined;
  if (!allowed) invalid("time.action", "is unsupported");
  exact(value, allowed, "time.control");
  if (value.action === "resume" && value.speed != null) boundedNumber(value.speed, "time.speed", 0.01, 16);
  if (value.action === "speed") boundedNumber(value.speed, "time.speed", 0, 16);
  if (value.action === "step" && value.ticks != null) integer(value.ticks, "time.ticks", 1, 100);
  if (value.action === "seek") integer(value.tick, "time.tick", 0, 1_000_000);
}

function validateCamera(value: unknown) {
  record(value, "camera.camera");
  if (value.action === "focus") {
    exact(value, ["action", "refs", "padding"], "camera");
    refs(value.refs, "camera.refs", 1, INTERACT_LIMITS.maxFocusRefs);
    if (value.padding != null) boundedNumber(value.padding, "camera.padding", 0, 1024);
  } else if (value.action === "set") {
    exact(value, ["action", "snapshot"], "camera");
    record(value.snapshot, "camera.snapshot");
    exact(value.snapshot, ["version", "focus", "framingScale", "boundsPolicy"], "camera.snapshot");
    if (value.snapshot.version !== 1) invalid("camera.snapshot.version", "must be 1");
    record(value.snapshot.focus, "camera.snapshot.focus");
    exact(value.snapshot.focus, ["x", "y"], "camera.snapshot.focus");
    finite(value.snapshot.focus.x, "camera.snapshot.focus.x");
    finite(value.snapshot.focus.y, "camera.snapshot.focus.y");
    boundedNumber(value.snapshot.framingScale, "camera.snapshot.framingScale", Number.MIN_VALUE, 16);
    if (value.snapshot.boundsPolicy !== "mapOverscroll") invalid("camera.snapshot.boundsPolicy", "must be mapOverscroll");
  } else invalid("camera.action", "is unsupported");
}

function recordingCrop(value: unknown) {
  record(value, "record-start.crop");
  exact(value, ["x", "y", "width", "height"], "record-start.crop");
  boundedNumber(value.x, "record-start.crop.x", 0, 2048);
  boundedNumber(value.y, "record-start.crop.y", 0, 2048);
  boundedNumber(value.width, "record-start.crop.width", 2, 2048);
  boundedNumber(value.height, "record-start.crop.height", 2, 2048);
}

function dragPoint(value: unknown, label: string) {
  record(value, label);
  exact(value, ["x", "y"], label);
  boundedNumber(value.x, `${label}.x`, 0, 4096);
  boundedNumber(value.y, `${label}.y`, 0, 4096);
}

function captureRegion(value: unknown, label: string, { tabMenu = false } = {}) {
  if (value === "viewport" || value === "minimap" || (tabMenu && value === "tab-menu")) return;
  record(value, label);
  exact(value, ["x", "y", "width", "height"], label);
  boundedNumber(value.x, `${label}.x`, 0, 2048);
  boundedNumber(value.y, `${label}.y`, 0, 2048);
  boundedNumber(value.width, `${label}.width`, 2, 2048);
  boundedNumber(value.height, `${label}.height`, 2, 2048);
}

function idArray(value: unknown, label: string, minimum: number, maximum: number) {
  array(value, label, minimum, maximum, (entry) => u32(entry, label));
  if (new Set(value).size !== value.length) invalid(label, "must not contain duplicate ids");
}

function artifactToken(value: unknown, label: string) {
  if (value != null && (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(value))) invalid(label, "must be a safe artifact token");
}

function presentation(value: unknown, label: string) {
  if (value != null && !["clean", "normal"].includes(String(value))) invalid(label, "must be clean or normal");
}

function scenarioToken(value: unknown, label: string) {
  if (typeof value !== "string" || !/^[a-z0-9_]+$/.test(value) || value.length > 64) {
    invalid(label, "must be a lowercase scenario token");
  }
}

function displayName(value: unknown, label: string, maximumBytes: number) {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > maximumBytes || /[\u0000-\u001f\u007f]/.test(value)) {
    invalid(label, `must be a non-empty display name of at most ${maximumBytes} UTF-8 bytes without control characters`);
  }
}

function validateGameCommand(value: unknown) {
  record(value, "order.command");
  const allowed = typeof value.c === "string" ? COMMAND_FIELDS[value.c as keyof typeof COMMAND_FIELDS] : undefined;
  if (!allowed) invalid("order.command.c", "is unsupported");
  exact(value, allowed, "order.command");
  if (allowed.includes("units")) refs(value.units, "order.command.units", 1, INTERACT_LIMITS.maxCommandUnits);
  if (allowed.includes("buildings")) refs(value.buildings, "order.command.buildings", 1, INTERACT_LIMITS.maxCommandUnits);
  for (const field of ["x", "y", "directionX", "directionY"]) {
    if (allowed.includes(field) && (value.c !== "useAbility" || value[field] != null)) finite(value[field], `order.command.${field}`);
  }
  if (allowed.includes("points") && (value.c !== "setRally" || value.points != null)) {
    array(value.points, "order.command.points", 2, 128, (point, index) => {
      record(point, `order.command.points[${index}]`);
      exact(point, ["x", "y"], `order.command.points[${index}]`);
      finite(point.x, `order.command.points[${index}].x`);
      finite(point.y, `order.command.points[${index}].y`);
    });
  }
  for (const field of ["target", "node", "building"]) {
    if (allowed.includes(field) && !(field === "building" && value.c === "build")) entityRef(value[field], `order.command.${field}`);
  }
  for (const field of ["ability", "unit", "upgrade"]) if (allowed.includes(field)) token(value[field], `order.command.${field}`);
  if (value.c === "build") {
    token(value.building, "order.command.building");
    integer(value.tileX, "order.command.tileX", 0, U32_MAX);
    integer(value.tileY, "order.command.tileY", 0, U32_MAX);
  }
  if (value.targetId != null) entityRef(value.targetId, "order.command.targetId");
  if (value.targetObjectId != null) u32(value.targetObjectId, "order.command.targetObjectId");
  if (allowed.includes("delta") && value.delta !== -1 && value.delta !== 1) invalid("order.command.delta", "must be -1 or 1");
  if (value.kind != null && (typeof value.kind !== "string" || !["move", "attackMove", "attack", "gather", "build"].includes(value.kind))) invalid("order.command.kind", "is unsupported");
  optionalBoolean(value.queued, "order.command.queued");
  optionalBoolean(value.attackMove, "order.command.attackMove");
  optionalBoolean(value.tankTrapCluster, "order.command.tankTrapCluster");
  if (allowed.includes("enabled")) optionalBoolean(value.enabled, "order.command.enabled", false);
}

function artifactKind(value: unknown, label: string) { if (typeof value !== "string" || !["setup", "replay"].includes(value)) invalid(label, "must be setup or replay"); }
function artifactSelector(value: unknown, label: string) {
  record(value, label);
  const count = Number(value.artifactId != null) + Number(value.path != null);
  if (count !== 1) invalid(label, "must provide exactly one of artifactId or path");
  if (value.artifactId != null && (typeof value.artifactId !== "string" || !/^artifact_[a-f0-9]{32}$/.test(value.artifactId))) invalid(`${label}.artifactId`, "is invalid");
  if (value.path != null && (typeof value.path !== "string" || !value.path || value.path.length > 1024)) invalid(`${label}.path`, "must be a bounded path string");
}

function exact(value: CommandInput, allowed: readonly string[], label: string) { const extras = Object.keys(value).filter((key) => !allowed.includes(key)); if (extras.length) invalid(label, `contains unexpected field ${JSON.stringify(extras[0])}`); return value; }
function record(value: unknown, label: string): asserts value is CommandInput { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(label, "must be a JSON object"); }
function array(value: unknown, label: string, minimum: number, maximum: number, validate: (entry: unknown, index: number) => void): asserts value is unknown[] { if (!Array.isArray(value) || value.length < minimum || value.length > maximum) invalid(label, `must contain ${minimum}-${maximum} items`); value.forEach(validate); }
function refs(value: unknown, label: string, minimum: number, maximum: number) { array(value, label, minimum, maximum, (entry) => entityRef(entry, label)); }
function entityRef(value: unknown, label: string) { if (typeof value === "string") alias(value); else u32(value, label); }
function alias(value: unknown): asserts value is string { if (typeof value !== "string" || !ALIAS_RE.test(value)) invalid("alias", "must start with a letter and contain only letters, digits, _ or -"); }
function sessionId(value: unknown): asserts value is string { if (typeof value !== "string" || !SESSION_RE.test(value)) invalid("sessionId", "must be an Interact session id"); }
function token(value: unknown, label: string, maximum = 64): asserts value is string { if (typeof value !== "string" || !TOKEN_RE.test(value) || value.length > maximum) invalid(label, "must be a safe protocol token"); }
function finite(value: unknown, label: string): asserts value is number { if (typeof value !== "number" || !Number.isFinite(value)) invalid(label, "must be a finite number"); }
function boundedNumber(value: unknown, label: string, minimum: number, maximum: number): asserts value is number { finite(value, label); if (value < minimum || value > maximum) invalid(label, `must be from ${minimum} to ${maximum}`); }
function isInteger(value: unknown, minimum: number, maximum: number): value is number { return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum; }
function integer(value: unknown, label: string, minimum: number, maximum: number): number { if (!isInteger(value, minimum, maximum)) invalid(label, `must be an integer from ${minimum} to ${maximum}`); return value; }
function u32(value: unknown, label: string) { return integer(value, label, 1, U32_MAX); }
function optionalBoolean(value: unknown, label: string, optional = true) { if (value == null && optional) return; if (typeof value !== "boolean") invalid(label, "must be a boolean"); }
function viewport(value: unknown, maximum: number, label: string) { record(value, label); exact(value, ["width", "height", "deviceScaleFactor"], label); integer(value.width, `${label}.width`, 320, maximum); integer(value.height, `${label}.height`, 240, maximum); if (value.deviceScaleFactor != null) boundedNumber(value.deviceScaleFactor, `${label}.deviceScaleFactor`, Number.MIN_VALUE, 4); }
function invalid(label: string, message: string): never { throw Object.assign(new Error(`${label} ${message}.`), { code: "invalidInput" }); }
