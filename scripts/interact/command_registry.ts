import { validatorFor } from "./command_inputs.ts";
import type { CommandInput } from "./command_inputs.ts";
import {
  MEDIA_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS, STARTUP_REQUEST_TIMEOUT_MS,
} from "./runtime.ts";
import { DEFAULT_LAB_MAP, DEFAULT_GAME_AI_PROFILE_ID, GAME_AI_PROFILE_IDS } from "./session_defaults.ts";

export type CommandScope = "daemon" | "session" | "local";
export type CommandLane = "serialized" | "observation" | "cancellation" | "lifecycle";
export type TimeoutClass = "ordinary" | "startup" | "lifecycle-media";

type HelpExample = Readonly<Record<string, unknown>>;
interface DescriptorOptions {
  scope?: CommandScope;
  lane?: CommandLane;
  timeoutClass?: TimeoutClass;
  sceneMutation?: boolean;
  recordable?: boolean;
  variants?: string[];
  defaults?: string[];
  bounds?: string[];
  example?: HelpExample;
}
interface NamespaceRecord {
  summary: string;
  commands: Readonly<Record<string, string>>;
}

export interface CommandDefinition {
  name: string;
  scope: CommandScope;
  lane: CommandLane;
  timeoutClass: TimeoutClass;
  validator: (value: unknown) => CommandInput;
  handlerKey: string;
  sceneMutation: boolean;
  recordable: boolean;
  help: Readonly<{
    summary: string;
    acceptedShape: string;
    variants: string[];
    defaults: string[];
    bounds: string[];
    example?: HelpExample;
  }>;
}

function descriptor(summary: string, acceptedShape: string, {
  scope = "session", lane = "serialized", timeoutClass = "ordinary",
  sceneMutation = false, recordable = true,
  variants = [], defaults = [], bounds = [], example,
}: DescriptorOptions = {}) {
  return Object.freeze({
    scope, lane, timeoutClass, sceneMutation, recordable,
    help: Object.freeze({ summary, acceptedShape, variants, defaults, bounds, example }),
  });
}

function namespace(summary: string, commands: Record<string, string>): NamespaceRecord {
  return Object.freeze({ summary, commands: Object.freeze(commands) });
}

const COMMAND_RECORDS = Object.freeze({
  "media-export": descriptor("Export a captured artifact as WebM or MP4; no daemon or browser required.", "{artifactId:string,format?:webm|mp4,preset?:compact|balanced|quality,speed?:number,name?:token}", {
    scope: "local", recordable: false, defaults: ["format=webm", "preset=balanced", "speed=1"],
    bounds: ["speed 0.25-8", "64 MiB output", "ten-minute output", "180-second encode deadline"],
    example: {artifactId:"media_<32-hex>",format:"webm",preset:"balanced"},
  }),
  "media-compare": descriptor("Make a labeled grid, concatenation, before/after, or synchronized lossless-source difference video.", "{artifacts:string[],labels?:string[],layout?:grid|concat|before-after|difference,format?:webm|mp4,preset?:compact|balanced|quality,speed?:number,name?:token}", {
    scope: "local", recordable: false, defaults: ["layout=grid", "format=webm", "preset=balanced", "speed=1", "labels=Case 1,Case 2,...; before-after=Before,After"],
    bounds: ["2-4 artifacts; before-after/difference require two", "labels 1-64 ASCII characters", "grid cells fit within 960x720, concat within 2560x1440, plus a 48px heading", "grid ends with shortest source", "difference rejects compressed-only or unsynchronized captures"],
    example: {artifacts:["media_<before>","media_<after>"],layout:"before-after"},
  }),
  "media-inspect": descriptor("Inspect one machine-local media artifact and verify its source is still readable.", "{artifactId:string}", {
    scope: "local", recordable: false, bounds: ["one media_<32-hex> artifact ID"], example: {artifactId:"media_<32-hex>"},
  }),
  "media-publish": descriptor("Publish or republish an existing artifact without recapture or encoding.", "{artifactId:string}", {
    scope: "local", recordable: false, bounds: ["24-hour Tailnet publication or local delivery fallback", "64 MiB"], example: {artifactId:"media_<32-hex>"},
  }),
  open: descriptor(
    "Open or recover the one authoritative Interact session for this worktree.",
    "{exclusive?:boolean,workspaceRoot?:string,map?:token,seed?:string|u32,scenario?:token,visualProfile?:token,viewport?:{width:int,height:int,deviceScaleFactor?:number}}",
    {
      scope: "daemon", lane: "lifecycle", timeoutClass: "startup", recordable: false,
      defaults: ["workspaceRoot=current worktree", `map=${DEFAULT_LAB_MAP}`, "scenario=blank", "visualProfile=none", "seed=empty", "viewport=1440x900 at DPR 1"],
      bounds: ["one session, exclusive=true rejects an active or opening session", "map/scenario/visualProfile <=48 safe-token characters", "viewport 320-4096 x 240-4096", "DPR >0 and <=4"],
      example: { viewport: { width: 1000, height: 700, deviceScaleFactor: 1 } },
    },
  ),
  close: descriptor("Close the active browser/server session without stopping the daemon.", "{sessionId:string}", {
    lane: "lifecycle", timeoutClass: "lifecycle-media", recordable: false,
    bounds: ["sessionId must be the current Interact session id"], example: { sessionId: "<lab-session-id>" },
  }),
  reset: descriptor("Reset the ephemeral Lab scene and reconcile aliases that still match.", "{sessionId:string}", {
    sceneMutation: true,
    bounds: ["sessionId must be current", "at most 400 aliases are reconciled"], example: { sessionId: "<lab-session-id>" },
  }),
  catalog: descriptor("List bounded maps, players, factions, kinds, upgrades, commands, or abilities.", "{sessionId:string,categories?:category[]}", {
    variants: ["category=maps|players|factions|units|buildings|upgrades|commands|abilities"],
    defaults: ["categories=all categories"], bounds: ["0-8 unique requested categories"],
    example: { sessionId: "<lab-session-id>", categories: ["players", "units", "commands"] },
  }),
  spawn: descriptor("Atomically spawn one bounded batch and optionally assign aliases.", "{sessionId:string,spawns:[{owner:u32,kind:token,x:number,y:number,completed?:boolean,factionId?:token,dao?:wind|war|magic,daoMaster?:boolean,alias?:alias}],details?:boolean}", {
    variants: ["details=false returns counts and at most 12 alias/id rows", "details=true returns every decorated entity and raw authoritative outcome"],
    sceneMutation: true,
    defaults: ["completed=true", "alias=none", "details=false"], bounds: ["1-400 spawns", "400 aliases per session", "alias [A-Za-z][A-Za-z0-9_-]{0,31}", "12 default response details"],
    example: { sessionId: "<lab-session-id>", spawns: [{ owner: 1, kind: "rifleman", x: 960, y: 960, alias: "subject" }] },
  }),
  update: descriptor("Atomically apply a bounded batch of Lab scene updates.", "{sessionId:string,updates:update[]} or {sessionId:string,update:update}", {
    variants: ["move {operation,entity,x,y}", "owner {operation,entity,owner}", "resources {operation,playerId,steel,oil}", "research {operation,playerId,upgrade,completed?}", "godMode {operation,playerId,enabled?}"],
    sceneMutation: true,
    defaults: ["research.completed=true", "godMode.enabled=true"], bounds: ["1-400 updates", "legacy singular update accepts exactly one update"],
    example: { sessionId: "<lab-session-id>", updates: [{ operation: "move", entity: "subject", x: 1100, y: 960 }] },
  }),
  remove: descriptor("Atomically remove a bounded set of referenced entities.", "{sessionId:string,refs:(alias|u32)[]}", {
    sceneMutation: true,
    bounds: ["1-400 unique resolved references"], example: { sessionId: "<lab-session-id>", refs: ["subject"] },
  }),
  order: descriptor("Issue one normal authoritative game command as a selected player.", "{sessionId:string,playerId:u32,command:game-command,ignoreCommandLimits?:boolean}", {
    sceneMutation: true,
    variants: ["move|formationMove|attackMove|attack|repair|deconstruct|pointTanks|setupAntiTankGuns|tearDownAntiTankGuns|charge|useAbility|recastAbility|setAutocast|gather|build|train|adjustProductionRepeat|research|cancel|stop|holdPosition|setRally", "attack {c,units,target,tankTrapCluster?:boolean,queued?} may capture one visible Tank Trap cluster", "formationMove {c,units,points:[{x,y}],attackMove?,queued?} accepts 2-128 finite world-space points", "adjustProductionRepeat {c,buildings,unit,delta:-1|1} changes auto-build on one of 1-100 producers", "success reports authoritative enqueue admission and queuedAtTick, not effect completion"],
    defaults: ["ignoreCommandLimits=false", "queued omitted unless supplied by the command variant"], bounds: ["1-100 entity references", "command bridge JSON <=16 KiB"],
    example: { sessionId: "<lab-session-id>", playerId: 1, command: { c: "move", units: ["subject"], x: 1100, y: 960 } },
  }),
  time: descriptor("Pause, resume, speed, step, or seek authoritative room time.", "{sessionId:string,control:time-control}", {
    sceneMutation: true,
    variants: ["pause {action}", "resume {action,speed?}", "speed {action,speed}", "step {action,ticks?}", "seek {action,tick}"],
    defaults: ["resume.speed=1", "step.ticks=1"], bounds: ["speed 0-16 (resume >0)", "step 1-100 ticks", "seek tick 0-1000000"],
    example: { sessionId: "<lab-session-id>", control: { action: "step", ticks: 3 } },
  }),
  vision: descriptor("Switch the Lab recipient between full-map and one team's fog-filtered view.", "{sessionId:string,vision:{mode:\"all\"}|{mode:\"team\",teamId:u32}}", {
    sceneMutation: true,
    variants: ["all shows the full authoritative world", "team shows only that team's normal fog-filtered snapshot"],
    bounds: ["teamId must identify a team in the current Lab scene"],
    example: { sessionId: "<lab-session-id>", vision: { mode: "team", teamId: 1 } },
  }),
  inspect: descriptor("Inspect bounded authoritative entity, player, room, and semantic camera/viewport/bounds facts.", "{sessionId:string,refs?:(alias|u32)[],kinds?:token[],owners?:u32[],cameraViewport?:boolean,limit?:int}", {
    defaults: ["refs/kinds/owners=unfiltered", "cameraViewport=false", "limit=25"], bounds: ["0-400 refs", "0-32 kinds", "0-16 owners", "limit 1-400"],
    example: { sessionId: "<lab-session-id>", refs: ["subject"], limit: 1 },
  }),
  select: descriptor("Replace the browser-local selection used by the HUD and renderer.", "{sessionId:string,refs:(alias|u32)[]}", {
    variants: ["refs=[] clears selection", "selection is local presentation state and sends no gameplay command"],
    bounds: ["0-400 unique resolved references", "entities must exist in the current authoritative snapshot"],
    example: { sessionId: "<lab-session-id>", refs: ["subject"] },
  }),
  drag: descriptor("Perform one bounded mouse drag inside the rendered game viewport.", "{sessionId:string,button?:\"left\"|\"right\",from:{x,y},to:{x,y},steps?:int,durationMs?:int,holdKeys?:(\"attack\"|\"shift\")[]}", {
    sceneMutation: true,
    variants: ["coordinates are viewport-local CSS pixels", "holdKeys=attack holds the resolved Attack hotkey for the gesture", "holdKeys=shift preserves queued-order semantics"],
    defaults: ["button=left", "steps=24", "durationMs=750", "holdKeys=[]"],
    bounds: ["points must lie inside the current game viewport", "1-240 interpolation steps", "duration 0-10000 ms", "only attack and shift keys are accepted"],
    example: { sessionId: "<lab-session-id>", button: "left", from: { x: 420, y: 360 }, to: { x: 760, y: 520 }, steps: 90, durationMs: 3000, holdKeys: ["attack"] },
  }),
  camera: descriptor("Set the camera or focus a bounded referenced subject set; returns semantic camera/viewport/bounds facts.", "{sessionId:string,camera:camera-command}", {
    variants: ["focus {action,refs,padding?}", "set {action,snapshot:CameraSnapshotV1}"], defaults: ["focus.padding=32 for one unit, otherwise 48"],
    bounds: ["focus 1-400 refs", "padding 0-1024", "snapshot framingScale >0 and <=16"],
    example: { sessionId: "<lab-session-id>", camera: { action: "focus", refs: ["subject"] } },
  }),
  screenshot: descriptor("Capture a readiness-checked selected-renderer PNG and return its shareable Tailnet Preview URL.", "{sessionId:string,name?:token,presentation?:\"clean\"|\"normal\",viewport?:viewport,subjects?:(alias|u32)[]}", {
    variants: ["presentation=clean hides UI chrome", "presentation=normal retains visible Lab panels and game UI", "response.preview.url is the user-delivery URL; local capture paths are withheld"],
    defaults: ["name=scene", "presentation=clean", "viewport=current dimensions at DPR 4", "subjects=[]"], bounds: ["0-400 subjects", "name 1-48 safe-token characters", "capture viewport 320-2048 x 240-2048", "DPR >0 and <=4", "24 detailed subject summaries"],
    example: { sessionId: "<lab-session-id>", name: "subject", presentation: "clean", subjects: ["subject"] },
  }),
  status: descriptor("Inspect daemon/session state; remains available across checkout mismatch.", "{sessionId?:string}", {
    scope: "daemon", lane: "observation", recordable: false,
    variants: ["without sessionId returns daemon service state", "with sessionId returns authoritative session, recorder, capture, and aliases"],
    defaults: ["sessionId omitted"], bounds: ["at most 400 returned aliases"], example: {},
  }),
  shutdown: descriptor("Stop the daemon and discard any active ephemeral session.", "{}", {
    scope: "daemon", lane: "lifecycle", timeoutClass: "lifecycle-media", recordable: false,
    bounds: ["no input fields"], example: {},
  }),
  export: descriptor("Export the current setup or replay to a confined portable artifact.", "{sessionId:string,kind:\"setup\"|\"replay\",name?:string,reproduction?:boolean}", {
    defaults: ["name=empty", "reproduction=false"], bounds: ["setup name <=80 UTF-8 bytes", "replay name <=120 UTF-8 bytes", "artifact <=8 MiB", "alias sidecar <=64 KiB and 400 aliases"],
    example: { sessionId: "<lab-session-id>", kind: "setup", name: "two-unit-scene", reproduction: true },
  }),
  import: descriptor("Destructively replace the ephemeral session from one confined artifact.", "{sessionId:string,kind:\"setup\"|\"replay\",artifactId?:string,path?:string,details?:boolean}", {
    variants: ["provide exactly one of artifactId or path", "details=false summarizes restored/stale aliases", "details=true returns every alias row and the raw import result"], defaults: ["details=false"], bounds: ["path <=1024 characters and beneath target/interact/lab", "artifact <=8 MiB", "at most 400 sidecar aliases", "12 default details per alias category"],
    example: { sessionId: "<lab-session-id>", kind: "setup", artifactId: "artifact_<32-hex>" },
  }),
  "artifact-inspect": descriptor("Inspect bounded metadata for one confined setup or replay artifact.", "{sessionId:string,kind?:\"setup\"|\"replay\",artifactId?:string,path?:string}", {
    variants: ["provide exactly one of artifactId or path", "kind may be omitted when artifactId/path identifies it"], bounds: ["artifact <=8 MiB", "at most 400 sidecar aliases"],
    example: { sessionId: "<lab-session-id>", artifactId: "artifact_<32-hex>" },
  }),
  "record-start": descriptor("Start one real-time H.264 recording; normal presentation retains placement UI.", "{sessionId:string,name?:token,maxDurationMs?:int,viewport?:viewport,crop?:{x,y,width,height},scale?:number,resumeSpeed?:number,presentation?:\"clean\"|\"normal\"}", {
    recordable: false,
    variants: ["resumeSpeed atomically resumes authoritative time after the recorder has its initial frame"],
    defaults: ["name=recording", "maxDurationMs=10000", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px", "crop=game viewport", "scale=1", "resumeSpeed=omitted"], bounds: ["duration 1000-60000 ms", "viewport/crop <=2048", "DPR >0 and <=4", "scale 0.25-1", "resumeSpeed 0.01-16", "one active recorder", "64 MiB output"],
    example: { sessionId: "<lab-session-id>", name: "motion", maxDurationMs: 10000, resumeSpeed: 1 },
  }),
  "record-stop": descriptor("Finalize the active real-time recording and return shareable Tailnet video/contact-sheet previews.", "{sessionId:string}", {
    timeoutClass: "lifecycle-media", recordable: false,
    bounds: ["one active recorder", "six retained representative frames", "local artifact paths are withheld", "40 detailed aliases in the manifest"], example: { sessionId: "<lab-session-id>" },
  }),
  "record-wait": descriptor("Wait for the current recording to finalize without blocking other session commands.", "{sessionId:string}", {
    lane: "observation", timeoutClass: "lifecycle-media", recordable: false,
    variants: ["active and finalizing recordings share one completion", "a completed current recording returns its last result", "completion includes the same Tailnet preview URLs as record-stop"],
    bounds: ["a recording must have been started in the current session", "media IPC timeout is capped at 540 seconds"],
    example: { sessionId: "<lab-session-id>" },
  }),
  "capture-fixed": descriptor("Capture a deterministic-environment fixed-step H.264 sequence and return a Tailnet video preview.", "{sessionId:string,name?:token,fps?:int,frameCount?:int,viewport?:viewport,visualStartMs?:number}", {
    timeoutClass: "lifecycle-media",
    defaults: ["name=fixed", "fps=30", "frameCount=30", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px"], bounds: ["paused room required", "fps 10-60", "1-1800 frames", "DPR >0 and <=4", "six retained representative PNGs", "512 MiB lossless source for comparisons", "visualStartMs must not precede current render time", "Tailnet video/contact-sheet preview", "per-frame details in the manifest", "40 detailed aliases in the manifest"],
    example: { sessionId: "<lab-session-id>", name: "motion-fixed", fps: 30, frameCount: 60 },
  }),
  "capture-cancel": descriptor("Request cancellation of the active fixed-step or time-lapse capture.", "{sessionId:string}", {
    lane: "cancellation", recordable: false,
    bounds: ["an active fixed or time-lapse capture is required"], example: { sessionId: "<session-id>" },
  }),
  "game-open": descriptor("Open or recover one isolated human-vs-AI match or AI-vs-AI spectator match.", "{workspaceRoot?:string,map?:string,opponent?:ai-profile,spectate?:[ai-profile,ai-profile],autoSpectator?:boolean,viewport?:viewport}", {
    scope: "daemon", lane: "lifecycle", timeoutClass: "startup", recordable: false,
    variants: ["opponent opens one local player versus one AI", "spectate opens a spectator with two AI seats", "autoSpectator=true enables Follow active fights before the first match frame"],
    defaults: ["workspaceRoot=current worktree", "map=Chokes", `opponent=${DEFAULT_GAME_AI_PROFILE_ID}`, "viewport=1440x900 at DPR 1"],
    bounds: ["one session across Lab, game, and dev-scenario", "autoSpectator=true requires spectate", `AI profiles are ${GAME_AI_PROFILE_IDS.join(", ")}`, "map <=64 UTF-8 bytes", "viewport 320-4096 x 240-4096"],
    example: { spectate: ["rush_ai", "jeffs_ai"], autoSpectator: true, viewport: { width: 1200, height: 800, deviceScaleFactor: 1 } },
  }),
  "game-inspect": descriptor("Inspect the isolated match's bounded fog-filtered entities, player state, camera, and semantic UI.", "{sessionId:string,ids?:u32[],kinds?:token[],ownership?:\"owned\"|\"visible\",cameraViewport?:boolean,limit?:int}", {
    lane: "observation",
    defaults: ["ids/kinds=unfiltered", "ownership=owned for players and visible for spectators", "cameraViewport=false", "limit=25"],
    bounds: ["0-400 unique ids", "0-32 kinds", "limit 1-400", "only the normal recipient's fog-filtered snapshot is inspectable"],
    example: { sessionId: "<game-session-id>", ownership: "owned", limit: 25 },
  }),
  "game-select": descriptor("Replace the browser-local selection used by the match HUD and renderer.", "{sessionId:string,ids:u32[]}", {
    variants: ["ids=[] clears selection", "players and spectators may select entities visible in their normal fog-filtered snapshot"],
    bounds: ["0-400 unique visible entity ids", "selection sends no gameplay command"],
    example: { sessionId: "<game-session-id>", ids: [42] },
  }),
  "game-move": descriptor("Issue one normal move order for bounded locally owned units.", "{sessionId:string,units:u32[],x:number,y:number,queued?:boolean}", {
    sceneMutation: true,
    defaults: ["queued=false"],
    bounds: ["1-100 unique unit ids", "owned units only", "destination must be inside the map", "no attack, build, economy, ability, or arbitrary protocol commands"],
    example: { sessionId: "<game-session-id>", units: [42], x: 1100, y: 960 },
  }),
  "game-give-up": descriptor("Surrender the isolated match through the normal player give-up flow.", "{sessionId:string}", {
    sceneMutation: true,
    bounds: ["active isolated match only", "waits for the authoritative score screen"],
    example: { sessionId: "<game-session-id>" },
  }),
  "game-tab-menu": descriptor("Hold, release, or change the authoritative Auto-Build tab-menu settings.", "{sessionId:string,action:\"hold\"|\"release\"|\"toggle-pause\"|\"adjust\",resource?:\"steel\"|\"oil\",delta?:-1|1}", {
    sceneMutation: true,
    variants: ["hold keeps the sidebar visible for inspection and capture", "release emulates Tab keyup", "toggle-pause changes the prototype Working/Paused state", "adjust changes one prototype reservation step"],
    defaults: ["prototype starts Working with steel=200 and oil=100", "one reservation step=50"],
    bounds: ["isolated player session only", "browser-local UI state only; sends no gameplay command", "adjust requires resource and delta"],
    example: { sessionId: "<game-session-id>", action: "adjust", resource: "steel", delta: 1 },
  }),
  "game-camera": descriptor("Set the camera or focus bounded visible entity ids.", "{sessionId:string,camera:game-camera-command}", {
    variants: ["focus {action,entities,padding?}", "overview {action,padding?} fits the whole map and disables auto-spectator camera movement", "set {action,snapshot:CameraSnapshotV1}"],
    defaults: ["focus.padding=32 for one unit, otherwise 48"],
    bounds: ["focus 1-400 unique ids", "padding 0-1024", "snapshot framingScale >0 and <=16"],
    example: { sessionId: "<game-session-id>", camera: { action: "focus", entities: [42] } },
  }),
  "game-screenshot": descriptor("Capture a readiness-checked match PNG with UI visible by default.", "{sessionId:string,name?:token,presentation?:\"normal\"|\"clean\",viewport?:viewport,region?:\"viewport\"|\"minimap\"|\"tab-menu\"|crop,subjects?:u32[]}", {
    variants: ["region=viewport captures the whole game screen", "region=minimap captures the minimap", "region=tab-menu captures the visible hold-Tab sidebar", "a crop is relative to the game viewport", "presentation=clean captures only the rendered battlefield", "response.preview.url is the user-delivery URL"],
    defaults: ["name=game", "presentation=normal", "viewport=current dimensions at DPR 4", "region=viewport", "subjects=[]"],
    bounds: ["0-400 unique subject ids", "capture viewport 320-2048 x 240-2048", "DPR >0 and <=4", "24 detailed subject summaries"],
    example: { sessionId: "<game-session-id>", name: "opening-ui", presentation: "normal" },
  }),
  "game-record-start": descriptor("Start one real-time H.264 recording with match UI visible by default.", "{sessionId:string,name?:token,maxDurationMs?:int,viewport?:viewport,crop?:crop,region?:\"viewport\"|\"minimap\"|crop,scale?:number,presentation?:\"normal\"|\"clean\"}", {
    recordable: false,
    variants: ["presentation=normal retains the HUD and overlays", "presentation=clean records only the battlefield"],
    defaults: ["name=game", "maxDurationMs=10000", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px", "region=viewport", "scale=1", "presentation=normal"],
    bounds: ["duration 1000-60000 ms", "viewport/crop <=2048", "DPR >0 and <=4", "scale 0.25-1", "one active recorder", "64 MiB output"],
    example: { sessionId: "<game-session-id>", name: "opening-move", maxDurationMs: 10000, presentation: "normal" },
  }),
  "game-capture-timelapse": descriptor("Capture sampled AI-vs-AI spectator frames as a compact H.264 time-lapse.", "{sessionId:string,name?:token,maxDurationMs?:int,sampleEveryMs?:int,fps?:int,speed?:number,viewport?:viewport,region?:\"viewport\"|\"minimap\"|crop,presentation?:\"normal\"|\"clean\"}", {
    timeoutClass: "lifecycle-media", recordable: false,
    variants: ["stops when the match concludes or maxDurationMs expires", "region=viewport|minimap|custom crop", "use game camera overview first for a whole-map battlefield time-lapse"],
    defaults: ["name=timelapse", "maxDurationMs=60000", "sampleEveryMs=1000", "fps=30", "speed=8", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px", "region=viewport", "presentation=normal"],
    bounds: ["AI-vs-AI spectator session only", "duration 1-300 seconds", "sample interval 250-60000 ms", "10-60 output FPS", "0.125-8x simulation speed", "DPR >0 and <=4", "at most 1800 frames", "64 MiB output"],
    example: { sessionId: "<game-session-id>", name: "whole-map", maxDurationMs: 120000, sampleEveryMs: 1000, speed: 8, region: "viewport" },
  }),
  "scenario-open": descriptor("Open or recover one authored server-backed dev scenario for observation and media capture.", "{workspaceRoot?:string,id:token,unit:token,count:int,blocker?:token,case?:token,viewport?:viewport}", {
    scope: "daemon", lane: "lifecycle", timeoutClass: "startup", recordable: false,
    variants: ["id/unit/count/blocker/case use the same bounded launch fields as /dev/scenarios", "the scenario remains server-authored and observation-only"],
    defaults: ["blocker/case=omitted", "viewport=1440x900 at DPR 1"],
    bounds: ["one session across Lab, game, and dev-scenario", "safe lowercase scenario tokens", "count 1-400", "viewport 320-4096 x 240-4096"],
    example: { id: "direct_reverse_order", unit: "tank", count: 1, viewport: { width: 1000, height: 700, deviceScaleFactor: 1 } },
  }),
  "scenario-inspect": descriptor("Inspect bounded visible scenario entities, player state, camera, and semantic UI.", "{sessionId:string,ids?:u32[],kinds?:token[],cameraViewport?:boolean,limit?:int}", {
    lane: "observation",
    defaults: ["ids/kinds=unfiltered", "cameraViewport=false", "limit=25"],
    bounds: ["0-400 unique ids", "0-32 kinds", "limit 1-400", "only the no-fog watcher snapshot is inspectable"],
    example: { sessionId: "<scenario-session-id>", limit: 100 },
  }),
  "scenario-select": descriptor("Replace the browser-local selection used by the scenario renderer.", "{sessionId:string,ids:u32[]}", {
    variants: ["ids=[] clears selection", "selection remains observation-only and sends no gameplay command"],
    bounds: ["0-400 unique visible entity ids"],
    example: { sessionId: "<scenario-session-id>", ids: [42] },
  }),
  "scenario-camera": descriptor("Set the camera, focus bounded visible entity ids, or frame the whole scenario map.", "{sessionId:string,camera:game-camera-command}", {
    variants: ["focus {action,entities,padding?}", "overview {action,padding?} fits the whole map", "set {action,snapshot:CameraSnapshotV1}"],
    defaults: ["focus.padding=32 for one unit, otherwise 48"],
    bounds: ["focus 1-400 unique ids", "padding 0-1024", "snapshot framingScale >0 and <=16"],
    example: { sessionId: "<scenario-session-id>", camera: { action: "overview" } },
  }),
  "scenario-screenshot": descriptor("Capture a readiness-checked dev-scenario PNG with a clean battlefield by default.", "{sessionId:string,name?:token,presentation?:\"clean\"|\"normal\",viewport?:viewport,region?:\"viewport\"|\"minimap\"|crop,subjects?:u32[]}", {
    variants: ["region=viewport|minimap|custom crop", "presentation=normal retains the HUD", "response.preview.url is the user-delivery URL"],
    defaults: ["name=scenario", "presentation=clean", "viewport=current dimensions at DPR 4", "region=viewport", "subjects=[]"],
    bounds: ["0-400 unique subject ids", "capture viewport 320-2048 x 240-2048", "DPR >0 and <=4", "24 detailed subject summaries"],
    example: { sessionId: "<scenario-session-id>", name: "before", presentation: "clean" },
  }),
  "scenario-record-start": descriptor("Start one real-time H.264 dev-scenario recording with a clean battlefield by default.", "{sessionId:string,name?:token,maxDurationMs?:int,viewport?:viewport,crop?:crop,region?:\"viewport\"|\"minimap\"|crop,scale?:number,presentation?:\"clean\"|\"normal\"}", {
    recordable: false,
    variants: ["presentation=clean records only the battlefield", "presentation=normal retains the HUD and overlays"],
    defaults: ["name=scenario", "maxDurationMs=10000", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px", "region=viewport", "scale=1", "presentation=clean"],
    bounds: ["duration 1000-60000 ms", "viewport/crop <=2048", "DPR >0 and <=4", "scale 0.25-1", "one active recorder", "64 MiB output"],
    example: { sessionId: "<scenario-session-id>", name: "full-run", maxDurationMs: 10000 },
  }),
  "scenario-capture-timelapse": descriptor("Capture sampled dev-scenario frames as a compact H.264 time-lapse and contact sheet.", "{sessionId:string,name?:token,maxDurationMs?:int,sampleEveryMs?:int,fps?:int,speed?:number,viewport?:viewport,region?:\"viewport\"|\"minimap\"|crop,presentation?:\"clean\"|\"normal\"}", {
    timeoutClass: "lifecycle-media", recordable: false,
    variants: ["stops when the scenario concludes or maxDurationMs expires", "region=viewport|minimap|custom crop", "use dev-scenario camera overview first for a whole-map time-lapse"],
    defaults: ["name=timelapse", "maxDurationMs=60000", "sampleEveryMs=1000", "fps=30", "speed=8", "viewport=current dimensions at DPR 2–4, targeting a long edge of at least 1440 px", "region=viewport", "presentation=clean"],
    bounds: ["duration 1-300 seconds", "sample interval 250-60000 ms", "10-60 output FPS", "0.125-8x simulation speed", "DPR >0 and <=4", "at most 1800 frames", "64 MiB output"],
    example: { sessionId: "<scenario-session-id>", name: "pathing", maxDurationMs: 30000, sampleEveryMs: 500, speed: 4 },
  }),
  "map-editor-open": descriptor("Open or recover the Map Editor with one bundled map loaded.", "{workspaceRoot?:string,map?:bundled-map-selector,viewport?:viewport}", {
    scope: "daemon", lane: "lifecycle", timeoutClass: "startup", recordable: false,
    variants: ["map accepts 1v1, 1v1.json, or server/assets/maps/1v1.json and resolves only beneath the bundled maps directory"],
    defaults: ["workspaceRoot=current worktree", "map=1v1.json", "viewport=1440x900 at DPR 1"],
    bounds: ["one session across all Interact namespaces", "safe bundled JSON basename only", "viewport 320-4096 x 240-4096"],
    example: { map: "server/assets/maps/1v1.json", viewport: { width: 1200, height: 800, deviceScaleFactor: 1 } },
  }),
  "map-editor-inspect": descriptor("Inspect Map Editor readiness, loaded-map facts, and semantic camera bounds.", "{sessionId:string}", {
    lane: "observation",
    bounds: ["returns detached map and camera facts only"],
    example: { sessionId: "<map-editor-session-id>" },
  }),
  "map-editor-camera": descriptor("Frame the full map, set zoom, or focus a world/tile point or rectangle.", "{sessionId:string,camera:map-editor-camera-command}", {
    variants: ["overview {action}", "zoom {action,zoom}", "focus {action,space:\"world\"|\"tile\",x,y,zoom?}", "focus area {action,space,x,y,width,height,padding?}"],
    defaults: ["point focus preserves current zoom", "area padding=0"],
    bounds: ["zoom 0.05-4", "tile coordinates <=4096", "world coordinates <=131072", "padding 0-1024"],
    example: { sessionId: "<map-editor-session-id>", camera: { action: "focus", space: "tile", x: 24, y: 24, width: 32, height: 32, padding: 48 } },
  }),
  "map-editor-screenshot": descriptor("Capture a readiness-checked Map Editor PNG and return its Tailnet Preview URL.", "{sessionId:string,name?:token,presentation?:\"normal\"|\"clean\",viewport?:viewport}", {
    variants: ["presentation=normal retains Map Editor controls", "presentation=clean captures only the editor canvas", "response.preview.url is the user-delivery URL"],
    defaults: ["name=map-editor", "presentation=normal", "viewport=current dimensions at DPR 4"],
    bounds: ["name 1-48 safe-token characters", "capture viewport 320-2048 x 240-2048", "DPR >0 and <=4"],
    example: { sessionId: "<map-editor-session-id>", name: "1v1-resources", presentation: "normal" },
  }),
});

export const INTERACT_COMMAND_REGISTRY: Readonly<Record<string, CommandDefinition>> = Object.freeze(Object.fromEntries(
  Object.entries(COMMAND_RECORDS).map(([name, record]) => [name, Object.freeze({
    name,
    scope: record.scope,
    lane: record.lane,
    timeoutClass: record.timeoutClass,
    validator: validatorFor(name),
    handlerKey: name,
    sceneMutation: record.sceneMutation,
    recordable: record.recordable,
    help: record.help,
  })]),
));

export const INTERACT_COMMAND_KEYS = Object.freeze(Object.keys(INTERACT_COMMAND_REGISTRY));

const NAMESPACE_RECORDS = Object.freeze({
  lab: namespace(
    "Arrange and inspect authoritative Lab scenes.",
    Object.fromEntries(INTERACT_COMMAND_KEYS.filter(
      (name) => !name.startsWith("game-")
        && !name.startsWith("scenario-")
        && !name.startsWith("map-editor-")
        && !name.startsWith("media-"),
    ).map((name) => [name, name])),
  ),
  game: namespace(
    "Observe and minimally control one isolated human-vs-AI match.",
    {
      open: "game-open",
      close: "close",
      status: "status",
      inspect: "game-inspect",
      select: "game-select",
      move: "game-move",
      camera: "game-camera",
      "tab-menu": "game-tab-menu",
      screenshot: "game-screenshot",
      "record-start": "game-record-start",
      "record-stop": "record-stop",
      "record-wait": "record-wait",
      "capture-timelapse": "game-capture-timelapse",
      "capture-cancel": "capture-cancel",
      "give-up": "game-give-up",
      shutdown: "shutdown",
    },
  ),
  "dev-scenario": namespace(
    "Observe and capture one authored server-backed dev scenario.",
    {
      open: "scenario-open",
      close: "close",
      status: "status",
      inspect: "scenario-inspect",
      select: "scenario-select",
      camera: "scenario-camera",
      screenshot: "scenario-screenshot",
      "record-start": "scenario-record-start",
      "record-stop": "record-stop",
      "record-wait": "record-wait",
      "capture-timelapse": "scenario-capture-timelapse",
      "capture-cancel": "capture-cancel",
      shutdown: "shutdown",
    },
  ),
  "map-editor": namespace(
    "Load, inspect, frame, and capture one bundled map in the Map Editor.",
    {
      open: "map-editor-open",
      close: "close",
      status: "status",
      inspect: "map-editor-inspect",
      camera: "map-editor-camera",
      screenshot: "map-editor-screenshot",
      shutdown: "shutdown",
    },
  ),
  media: namespace("Finish, inspect, and republish captured media without starting a daemon.", {
    export: "media-export", compare: "media-compare", inspect: "media-inspect", publish: "media-publish",
  }),
});

export const INTERACT_NAMESPACE_NAMES = Object.freeze(Object.keys(NAMESPACE_RECORDS));
export const INTERACT_NAMESPACES = Object.freeze(Object.fromEntries(
  Object.entries(NAMESPACE_RECORDS).map(([namespace, record]) => [namespace, Object.freeze(Object.keys(record.commands))]),
));
export const INTERACT_NAMESPACE_SUMMARIES = Object.freeze(Object.fromEntries(
  Object.entries(NAMESPACE_RECORDS).map(([namespace, record]) => [namespace, record.summary]),
));

// Backward-compatible name for the original public Lab command catalog.
export const INTERACT_COMMANDS = INTERACT_NAMESPACES.lab;

export function namespaceCommandKey(namespace: string, command: string): string | null {
  if (!Object.hasOwn(NAMESPACE_RECORDS, namespace)) return null;
  const commands = (NAMESPACE_RECORDS as Record<string, NamespaceRecord>)[namespace].commands;
  return Object.hasOwn(commands, command) ? commands[command] : null;
}

export function namespaceCommandDefinition(namespace: string, command: string): CommandDefinition | null {
  const key = namespaceCommandKey(namespace, command);
  return key ? commandDefinition(key) : null;
}

export function commandDefinition(command: string): CommandDefinition | null {
  return Object.hasOwn(INTERACT_COMMAND_REGISTRY, command) ? INTERACT_COMMAND_REGISTRY[command] : null;
}

export function validateCommandInput(command: string, input: unknown) {
  const definition = commandDefinition(command);
  if (!definition) throw Object.assign(new Error(`Unknown command ${JSON.stringify(command)}.`), { code: "unknownCommand" });
  return definition.validator(input);
}

export function requestTimeoutMs(command: string) {
  const definition = commandDefinition(command);
  if (definition?.timeoutClass === "startup") return STARTUP_REQUEST_TIMEOUT_MS;
  return definition?.timeoutClass === "lifecycle-media" ? MEDIA_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}
