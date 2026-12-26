# Interact CLI

Interact is a project-local, namespaced command-line tool. The `lab` namespace arranges and
inspects small authoritative Lab scenes. The `game` namespace opens either one isolated normal
human-vs-AI match or a spectator-only AI-vs-AI match for bounded inspection, screenshots, real-time
video, and sampled time-lapse video. The observation-only `dev-scenario` namespace opens the existing
server-authored dev scenarios for screenshots, before/after stills, real-time video, and sampled
time lapses. The `map-editor` namespace loads one bounded bundled map for editor inspection,
camera framing, and screenshots. All four start this worktree's normal Rust server and a headless client using the
production Pixi renderer. The `media` namespace exports, compares, inspects, and republishes
captured videos locally, without starting a browser, server, or daemon. Interact never edits source files.

Interact requires Node 22.18 or newer and runs its TypeScript source directly through Node's
built-in type stripping; there is no compile or generated-output step. Install the repository-owned
tooling with `npm ci`, and run the strict no-emit check with `npm run check:interact-types`.
The stable `cli.mjs` entry point only checks the Node version and imports `cli.ts`; the browser
bridge remains native JavaScript because the client is buildless.

For scripted Lab stills and videos start with the [batch recipe](#batch-recipe-capture-finish-verify-deliver).

## Battle Showcase

Open **Battle Showcase - Day** or **Battle Showcase - Night** in the Lab catalog.
Both start on Classic with green and orange armies, 20 entrenched infantry per side,
an advancing Panzerfaust wave, armor and guns. Green scout cars sweep around the north
flank and orange scout cars around the south. Both pairs fire on the move as they circle
behind the guns and rocket trucks. The rocket trucks and mortars fire automatically.
Reopen the bundled scenario to reset the battle.

Run `node scripts/battle-showcase.mjs` from the repository root to record both 14-second
WebMs. Add `day` or `night` for a single recording. The recipe uses the same opening
tick, camera, 992 × 592 output (DPR 2) and 30 FPS for either light setting.
Use `battle-showcase-day` or `battle-showcase-night` as the `scenario` in other Lab recipes.

## Commands

Run commands from the worktree root. `lab` is required before every Lab command, and the optional
final argument must be one JSON object:

```bash
node scripts/interact/cli.mjs lab open '{"viewport":{"width":1000,"height":700,"deviceScaleFactor":1}}'
node scripts/interact/cli.mjs lab catalog '{"sessionId":"<id>","categories":["players","units","commands"]}'
node scripts/interact/cli.mjs lab spawn '{"sessionId":"<id>","spawns":[{"owner":1,"kind":"rifleman","x":1088,"y":960,"alias":"subject"}]}'
node scripts/interact/cli.mjs lab update '{"sessionId":"<id>","updates":[{"operation":"move","entity":"subject","x":1100,"y":960}]}'
node scripts/interact/cli.mjs lab remove '{"sessionId":"<id>","refs":["subject"]}'
node scripts/interact/cli.mjs lab vision '{"sessionId":"<id>","vision":{"mode":"team","teamId":1}}'
node scripts/interact/cli.mjs lab inspect '{"sessionId":"<id>","refs":["subject"]}'
node scripts/interact/cli.mjs lab select '{"sessionId":"<id>","refs":["subject"]}'
node scripts/interact/cli.mjs lab drag '{"sessionId":"<id>","button":"left","from":{"x":420,"y":360},"to":{"x":760,"y":520},"steps":90,"durationMs":3000,"holdKeys":["attack"]}'
node scripts/interact/cli.mjs lab camera '{"sessionId":"<id>","camera":{"action":"focus","refs":["subject"]}}'
node scripts/interact/cli.mjs lab screenshot '{"sessionId":"<id>","name":"subject","presentation":"clean","subjects":["subject"]}'
node scripts/interact/cli.mjs lab record-start '{"sessionId":"<id>","name":"motion","maxDurationMs":10000,"resumeSpeed":1}'
node scripts/interact/cli.mjs lab order '{"sessionId":"<id>","playerId":1,"command":{"c":"move","units":["subject"],"x":1100,"y":960}}'
node scripts/interact/cli.mjs lab order '{"sessionId":"<id>","playerId":1,"command":{"c":"adjustProductionRepeat","buildings":["barracks-a","barracks-b"],"unit":"rifleman","delta":1}}'
node scripts/interact/cli.mjs lab record-wait '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs lab capture-fixed '{"sessionId":"<id>","name":"motion-fixed","fps":30,"frameCount":60}'
node scripts/interact/cli.mjs lab capture-cancel '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs lab export '{"sessionId":"<id>","kind":"setup","name":"two-unit-scene","reproduction":true}'
node scripts/interact/cli.mjs lab artifact-inspect '{"sessionId":"<id>","artifactId":"<artifact-id>"}'
node scripts/interact/cli.mjs lab import '{"sessionId":"<id>","kind":"setup","artifactId":"<artifact-id>"}'
node scripts/interact/cli.mjs lab close '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs lab shutdown
node scripts/interact/cli.mjs lab --help
node scripts/interact/cli.mjs lab help screenshot
node scripts/interact/cli.mjs lab screenshot --help
```

The bounded normal-match surface is separate from Lab authoring:

```bash
node scripts/interact/cli.mjs game open '{"opponent":"ai_2_3","viewport":{"width":1200,"height":800,"deviceScaleFactor":1}}'
node scripts/interact/cli.mjs game open '{"spectate":["ai_2_1","ai_turtle"],"autoSpectator":true,"viewport":{"width":1200,"height":800,"deviceScaleFactor":1}}'
node scripts/interact/cli.mjs game inspect '{"sessionId":"<id>","ownership":"owned","limit":100}'
node scripts/interact/cli.mjs game select '{"sessionId":"<id>","ids":[42]}'
node scripts/interact/cli.mjs game camera '{"sessionId":"<id>","camera":{"action":"focus","entities":[42]}}'
node scripts/interact/cli.mjs game camera '{"sessionId":"<id>","camera":{"action":"overview"}}'
node scripts/interact/cli.mjs game screenshot '{"sessionId":"<id>","name":"minimap","region":"minimap"}'
node scripts/interact/cli.mjs game record-start '{"sessionId":"<id>","name":"opening-move","maxDurationMs":10000}'
node scripts/interact/cli.mjs game move '{"sessionId":"<id>","units":[42],"x":1100,"y":960}'
node scripts/interact/cli.mjs game record-wait '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs game capture-timelapse '{"sessionId":"<id>","name":"whole-map","maxDurationMs":120000,"sampleEveryMs":1000,"speed":8,"region":"viewport"}'
node scripts/interact/cli.mjs game capture-timelapse '{"sessionId":"<id>","name":"minimap","maxDurationMs":120000,"sampleEveryMs":1000,"speed":8,"region":"minimap"}'
node scripts/interact/cli.mjs game capture-cancel '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs game give-up '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs game close '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs game shutdown
```

Dev scenarios use their existing server-owned launch fields and expose no gameplay mutations:

```bash
node scripts/interact/cli.mjs dev-scenario open '{"id":"direct_reverse_order","unit":"tank","count":1,"viewport":{"width":1000,"height":700,"deviceScaleFactor":1}}'
node scripts/interact/cli.mjs dev-scenario inspect '{"sessionId":"<id>","limit":100}'
node scripts/interact/cli.mjs dev-scenario select '{"sessionId":"<id>","ids":[42]}'
node scripts/interact/cli.mjs dev-scenario camera '{"sessionId":"<id>","camera":{"action":"overview"}}'
node scripts/interact/cli.mjs dev-scenario screenshot '{"sessionId":"<id>","name":"before"}'
node scripts/interact/cli.mjs dev-scenario record-start '{"sessionId":"<id>","name":"full-run","maxDurationMs":10000}'
node scripts/interact/cli.mjs dev-scenario record-wait '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs dev-scenario screenshot '{"sessionId":"<id>","name":"after"}'
node scripts/interact/cli.mjs dev-scenario capture-timelapse '{"sessionId":"<id>","name":"pathing","maxDurationMs":30000,"sampleEveryMs":500,"speed":4}'
node scripts/interact/cli.mjs dev-scenario capture-cancel '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs dev-scenario close '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs dev-scenario shutdown
```

Map Editor capture accepts a bundled map name, filename, or its repository-relative asset path:

```bash
node scripts/interact/cli.mjs map-editor open '{"map":"server/assets/maps/1v1.json","viewport":{"width":1200,"height":800,"deviceScaleFactor":1}}'
node scripts/interact/cli.mjs map-editor inspect '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs map-editor camera '{"sessionId":"<id>","camera":{"action":"overview"}}'
node scripts/interact/cli.mjs map-editor camera '{"sessionId":"<id>","camera":{"action":"zoom","zoom":1.25}}'
node scripts/interact/cli.mjs map-editor camera '{"sessionId":"<id>","camera":{"action":"focus","space":"tile","x":24,"y":24,"width":32,"height":32,"padding":48}}'
node scripts/interact/cli.mjs map-editor screenshot '{"sessionId":"<id>","name":"1v1-resources","presentation":"normal"}'
node scripts/interact/cli.mjs map-editor close '{"sessionId":"<id>"}'
node scripts/interact/cli.mjs map-editor shutdown
```

The complete surface is `open`, `close`, `reset`, `catalog`, `spawn`, `update`, `remove`, `order`,
`time`, `vision`, `inspect`, `select`, `drag`, `camera`, `screenshot`, `record-start`, `record-stop`, `record-wait`, `export`,
`import`, `artifact-inspect`, `capture-fixed`, `capture-cancel`, `status`, and `shutdown`. Success
writes exactly one JSON envelope to stdout. Failure writes a concise JSON error to stderr and exits
nonzero. Every command has an exact, bounded input shape; arbitrary state patches, protocol
messages, browser evaluation, and caller-selected artifact paths are not accepted.

`lab vision` switches the operator's ordinary server-authored recipient view between `all` and one
team's fog-filtered snapshot. This is the capture path for reviewing concealment and reveal behavior
without granting the capture omniscient state.

`lab drag` drives one real browser mouse gesture through the normal viewport listeners. Its points
are viewport-local CSS pixels and must lie inside the current rendered viewport. The button is
limited to left or right; interpolation is limited to 240 steps over at most ten seconds. The only
keys it can hold are the resolved Attack hotkey and Shift, which is enough to capture attack-line
and queued-order gestures without exposing arbitrary keyboard or browser input.

The complete `game` surface is `open`, `close`, `status`, `inspect`, `select`, `move`, `camera`, `screenshot`,
`record-start`, `record-stop`, `record-wait`, `capture-timelapse`, `capture-cancel`, `give-up`, and
`shutdown`. `game open` creates a fresh public-name-prefixed lobby. `opponent` creates exactly one
local player and one AI (AI 2.3 by default); `spectate:[ai,ai]` creates exactly two opposing AI seats and one spectator,
then starts through the ordinary lobby flow. The launch gate requires `interact-game-*`, player or
spectator role, and `interact=game`, so it cannot attach to an arbitrary room. `move` accepts only
currently visible, locally owned unit ids and an in-map destination. There is no arbitrary command,
attack, build, train, economy,
ability, input-event, DOM-selector, or browser-evaluation surface. `give-up` uses the normal player
surrender flow and returns only after the score screen appears. Spectator sessions expose neither
move nor surrender; their only mutation is the AI-only room's existing bounded speed control used
internally by time-lapse capture.
For AI-vs-AI launches, `autoSpectator:true` adds an Interact-only **Follow active fights** override
to the isolated launch URL. Ordinary spectator and replay sessions always start with fight-following
off. The returned game status projects
`autoSpectatorEnabled`, so media capture can prove the director is active rather than inferring it
from camera motion.
`select` replaces browser-local selection with up to 400 ids from the recipient's normal
fog-filtered snapshot; an empty list clears it. Player and spectator sessions may use selection to
drive the authentic renderer overlays and HUD, but selection itself sends no gameplay command.

The complete `dev-scenario` surface is `open`, `close`, `status`, `inspect`, `select`, `camera`, `screenshot`,
`record-start`, `record-stop`, `record-wait`, `capture-timelapse`, `capture-cancel`, and `shutdown`.
`dev-scenario open` accepts the same `id`, `unit`, `count`, optional `blocker`, and optional `case`
fields listed by `/dev/scenarios`. Its launch gate requires `watchScenario=1` and
`interact=dev-scenario`; the server still selects and constructs the scenario. The namespace exposes no
spawn, order, move, build, arbitrary protocol, input-event, DOM-selector, or browser-evaluation
surface. Scenario media defaults to clean presentation; use `presentation:"normal"` when the HUD
or minimap is part of the review.
Scenario `select` uses the same browser-local, visible-entity contract and does not expand the
namespace's server authority.

The complete `map-editor` surface is `open`, `close`, `status`, `inspect`, `camera`, `screenshot`,
and `shutdown`. `open` resolves `1v1`, `1v1.json`, and `server/assets/maps/1v1.json` to the same
bundled JSON file; traversal and arbitrary paths are rejected. Camera commands can frame the full
map, set zoom, center a world/tile point, or fit a world/tile rectangle. Screenshots retain the
Map Editor controls by default and use the ordinary Interact artifact and Tailnet Preview pipeline.

Global help returns the namespace catalog. `lab --help`, `lab help <command>`, and
`lab <command> --help` return the Lab command catalog or a command's exact accepted shape and
variants, defaults, bounds, and one JSON example. All help forms work outside a Git checkout and
never inspect or start a daemon; descriptor coverage is checked against the public command
catalog. Bare commands are rejected so later namespaces cannot silently inherit Lab behavior.

## Application ownership

`scripts/interact/command_registry.ts` is the single public-command definition source. Each
entry contains its daemon/session scope, execution lane, ordinary or lifecycle/media timeout
class, runtime validator, service handler key, and help descriptor. CLI recognition and help,
daemon request deadlines, validation, service dispatch, and semantic ordering all project from
that registry; `command_inputs.ts` owns the exact bounded parsers used by its entries.

The application dependency direction is intentionally small:

```text
cli.mjs -> cli.ts / daemon.ts
        |
command registry + command service lifecycle/dispatch + session coordinator
        |
namespace handlers normalize policy and public input
        |
shared inspect / select / camera / media capabilities
        |
driver + private server + recording / fixed capture / Tailnet / runtime helpers
        |
process runner / filesystem / Puppeteer / FFmpeg / Rust server / Tailscale
```

`command_service.ts` owns session lifecycle and generic registry dispatch. Namespace handlers own
their public policy and normalize differences such as Lab aliases versus Game entity ids,
inspection ownership, and presentation defaults. After normalization, shared capabilities own the
common inspect, select, camera, screenshot, recording, and capture workflows. A capability does not
expand a namespace's authority: the namespace handler must admit the command before calling it.
Driver and infrastructure ownership remains unchanged.

`session_coordinator.ts` owns the only generic semantic FIFO. Commands use four explicit lanes:

| Lane | Commands | Ordering contract |
| --- | --- | --- |
| `serialized` | reset, catalog, mutations, order/time/camera, screenshot, artifact transfer, recording start/stop, fixed capture | Run in admission order for the session. |
| `observation` | status, record-wait | Observe safe current/resource-local state without waiting behind the FIFO. |
| `cancellation` | capture-cancel | Reach an active fixed or time-lapse capture promptly. |
| `lifecycle` | open, close, shutdown | Own application lifecycle; close rejects new session admission and drains work already admitted. |

Resource-local recording completion, encoder backpressure, capture finalization, and watchdogs
remain with their driver/media owner; they are not a second command queue. The daemon alone
installs `SIGINT`, `SIGTERM`, and `SIGHUP` handlers and drives service/driver teardown. The driver
owns browser/page operations, but no process-signal, private-server, finite-child, or generic
semantic queue policy.

## External process and dependency ownership

`process_runner.ts` owns finite request-path children. It invokes direct argv without a shell,
caps stdout and stderr, accepts a timeout and `AbortSignal`, sends TERM before a bounded KILL
fallback, and resolves or rejects only after the child is reaped. Cargo builds, FFmpeg/ffprobe
capability checks and finite post-processing/probes, and `tailscale status --json` use this runner.
The streaming H.264 encoder remains a direct `spawn` owned by `recording.ts` because it requires
stdin backpressure and explicit finalization.

`private_server.ts` owns loopback URL validation/reuse, ephemeral port selection, Cargo build,
the long-running Rust server child, health polling, bounded log ownership, build metadata, and
TERM/KILL teardown. The command service owns the `AbortController` for a cold `open`; shutdown
aborts it before awaiting the open promise, so held Cargo startup cannot block daemon teardown.
The private server remains loopback-only and retains the artifact-transfer capability boundary.

`puppeteer-core`, TypeScript 5.8 or newer, and Node 22 typings are repository-root development
dependencies in `package.json` and `package-lock.json`. Interact and the browser/performance
tests import declared dependencies directly; daemon requests never install or hydrate packages.
`lab open` checks for Puppeteer and Chrome before starting an expensive Rust build and returns the
corresponding remediation immediately when browser tooling is unavailable. Run `npm ci` at the repository root,
or use `tests/run-all.sh`, whose pre-suite cache setup installs the root lock into the shared
lockfile-keyed cache and links the ignored root `node_modules`.

Intentional synchronous exceptions are bounded filesystem work and Git checkout inspection in
`workspace_inspection.ts`, daemon checkout identity in `runtime.ts`, and CLI worktree inspection in
`cli.ts`. They run before long external request work; architecture-checked daemon
paths contain no `spawnSync` or `execSync`.

`open` returns the `sessionId` required by session commands. It is idempotent: repeated or
concurrent calls return the one active session instead of starting another browser. Run `close`
before `open` when a fresh session or different launch options are required. Optional aliases match
`[A-Za-z][A-Za-z0-9_-]{0,31}` and remain private to that session. Unknown, duplicate, stale, or
cross-session aliases are rejected rather than guessed. A session may retain up to 400 aliases.
Only one session may be open per worktree across all four namespaces. Opening another
kind while a session is active returns `sessionKindMismatch` and preserves the current session.
Server-rejected Lab launches, such as an unknown map or scenario, return `launchFailed` with the
server's bounded error text as soon as the browser receives it rather than consuming the full
startup timeout.

`spawn`, `update`, and `remove` accept 1–400 items and each command reaches the authoritative game
as one atomic plural operation. `update` accepts `updates:[...]`; the legacy singular `update:{...}`
shape remains accepted and is normalized to a one-item `applyUpdates` request. Alias changes occur
only after a complete accepted batch. A rejection leaves the scene and aliases unchanged and
includes `error.details.failedIndex`; placement failures additionally preserve `attempted`, typed
`blockers`, and at most eight authoritative `suggestions`. Retrying the original batch with a
returned suggestion therefore uses the same placement rules rather than a client-side guess.
Successful `spawn` output is compact by default: `spawned` reports the count, whether its ordered
sample is truncated, and at most 12 `{index,alias,id}` rows, plus the authoritative snapshot tick.
Use `details:true` only when the caller needs every decorated entity and the raw authoritative
outcome. This does not reduce or truncate rejection diagnostics.

A cold first `open` may spend several minutes building the selected worktree's Rust server before
it writes its single JSON response. Cargo has a separate five-minute build deadline, and the CLI
remains attached beyond that bounded build plus server/browser readiness. A timed-out build returns
`serverBuildTimeout` with its exit/signal metadata and `cargo-build.log` path; a compiler failure
returns `serverBuild` with the same diagnostics. Keep that CLI process attached until it exits.
A concurrent `status` reports `opening: true` while startup is still in progress, and an idempotent `open` retry
recovers the same completed session if the original caller was interrupted. Daemon `shutdown`
aborts and reaps an in-progress Cargo/private-server startup instead of waiting for its normal
startup deadline. Global `--help`, `-h`, and `help` return the bounded namespace catalog without
requiring a Git worktree or starting a daemon; `lab --help` returns the Lab command catalog under
the same rule.

## Automatic daemon lifecycle

The first command starts a background daemon automatically. It is isolated by the real worktree
path and communicates over a mode-0600 Unix socket in a mode-0700 temporary runtime directory. A
versioned daemon identity and random capability in its mode-0600 state file must match every
request. This prevents a stale or unrelated local listener from being mistaken for the selected
worktree's daemon.

The daemon preserves its browser, private Rust server, aliases, and authoritative session across
CLI processes. Each accepted interaction resets a 30-minute idle deadline. An in-flight command
cannot expire. Idle expiry or `shutdown` closes the driver, browser, and Rust server, removes its
socket/state/runtime files, and exits. `RTS_INTERACT_IDLE_MS` is a bounded test-only override;
normal use should leave it unset. Visual preview delivery has a separate machine-level lifecycle:
issued URLs remain available after this per-worktree daemon exits.

The daemon state and compatible probe publish the checkout commit captured at daemon startup. The
CLI compares it with the selected worktree's current `HEAD` before dispatch. `status` remains
available and reports both commits and whether they match; `shutdown` also remains available. An
idle mismatched daemon with no session, opening/closing lifecycle, or other active request is
atomically shut down and refreshed. An active mismatch returns `daemonCheckoutMismatch`, preserves
the scene, and includes `node scripts/interact/cli.mjs lab shutdown` as the explicit recovery
command. A pre-feature daemon with no checkout field is treated the same as any other mismatch.
Because it may predate the atomic refresh handshake, it is preserved for explicit `status` and
`shutdown` rather than automatically restarted. Checkout metadata is optional IPC v1 probe/state
data and is not part of daemon authentication.

## Capture workflow

Query `catalog` before selecting owners, entity kinds, upgrades, abilities, or commands. Confirm
mutations with `inspect`, control authoritative time with `time`, and compose with `camera`.
Aliases, inspection, selection, camera focus, and screenshot subjects accept up to 400 entity references.
`screenshot` waits for fonts, relevant assets, two error-free render frames, and
authoritative state. The CLI returns an opaque Tailnet Preview URL plus bounded metadata; it
returns `preview.localPath` and a file URL when Tailscale is unavailable after a single bounded
status check. Display or attach this local copy normally without troubleshooting Tailscale. The
copy lives outside the worktree until removed or OS temporary cleanup. With Tailscale, it
withholds local PNG and manifest paths so callers share the Tailnet URL rather than a
raw file. Readiness checks cover every requested subject, while
the response and manifest record the subject count, `truncated` state, and at most 24 detailed
subject rows. `presentation: "clean"` hides UI chrome; `presentation: "normal"` retains visible Lab
panels and game UI. Game screenshots and recordings default to `normal`; Lab screenshots and
recordings default to `clean`. Inspect the Tailnet preview once before delivery.

Media capture uses the current CSS viewport dimensions unless a capture viewport is supplied.
Screenshots default to DPR 4. Real-time recordings, fixed-step videos, and sampled time lapses
default to DPR 2, increasing up to DPR 4 to reach 1440 pixels on the viewport's long edge.
This keeps camera framing independent of capture density. Crops and named UI regions record
only their selected area at that density. An explicit `viewport.deviceScaleFactor` overrides
the default. Capture completion restores the session viewport.

Successful visual responses include this delivery-shaped field (the URL is opaque and host-specific):

```json
{
  "preview": {
    "available": true,
    "url": "http://machine.tailnet.ts.net:port/interact-preview/<opaque-token>",
    "instruction": "Share this Tailnet URL with the user to preview the Interact artifact. Do not share a local file path."
  }
}
```

Private servers use the production 30 Hz simulation clock by default; an explicitly inherited
`RTS_TEST_TICK_MS` remains available to tests. Successful `order` results include an authoritative
enqueue receipt outcome `{accepted:true, admission:"enqueued", playerId, queuedAtTick}`. This
confirms validated queue admission, not a completed or non-no-op gameplay effect. Inspected entities
keep `state` and `orderPlan` for explicit simulation orders, while `activity: "engaging"`,
`targetId`, and `weaponFacing` expose a
visible acquired combat target without mislabeling autonomous fire as an explicit order.
Paused setup mutations fan out their accepted authoritative state without advancing combat. A
paused `order` still advances one bounded tick so the queued command can be consumed; use explicit
`time step` for any additional simulation progress.

Repeat production uses the normal authoritative `adjustProductionRepeat` game command. Its
`buildings` field accepts 1–100 aliases or ids and resolves the entire producer set before enqueue.
`delta:1` adds the requested `unit` to one eligible producer; `delta:-1` removes it from one
producer. Producer ownership, compatibility, allocation policy, resources, supply, and retry
behavior remain ordinary simulation rules.

Artifacts are first confined to `target/interact/<lab|game|scenario|map-editor>/<session-id>/` and ignored by Git.
On publication, Interact copies the PNG or MP4 into the machine-level `tailnet-preview` service
outside the worktree. That service binds the stable Tailnet port 8091, has no idle timeout, and
retains each copied artifact for at least 24 hours. The URL therefore survives Lab `close`,
`shutdown`, idle teardown, and removal of the originating worktree. A later publication restarts
the service if it is not running while retaining any unexpired copied artifacts.
Published URLs use the machine's fully qualified MagicDNS name from Tailscale status, with the
numeric private address retained only as a fallback when that name is unavailable.

Each URL has an unguessable per-artifact id, serves only its registered PNG or MP4 with no directory
route, and never exposes the private Lab game server or local filesystem paths. If Tailscale is
unavailable, deliver the returned `preview.localPath` copy. Follow
[visual delivery](visual-delivery.md) for sharing and service cleanup.
For a single-unit detail capture, camera `focus` defaults to close 32-world-pixel padding.
Multi-subject and non-unit focus defaults to 48 world pixels.

## Portable artifacts

`export` writes either a checkpoint-backed `setup` or an authoritative `replay` under
`target/interact/lab/artifacts/`. It returns an opaque `artifactId`, safe absolute paths, counts,
map/tick/build metadata, and optional concise reproduction text; it never prints the embedded
checkpoint or replay operation stream. An adjacent `.aliases.json` sidecar keeps aliases outside
protocol schemas. Setup imports reconcile ids through the server-returned `sourceEntityIdMap`;
replay imports restore aliases that still exist and report stale entries.
Import responses summarize restored and stale aliases independently with counts, truncation state,
and at most 12 rows each. `details:true` opts into every reconciliation row and the raw import result.

`import` destructively replaces only the current ephemeral Lab session. Select an artifact by its
opaque id or by a path already confined beneath this worktree's `target/interact/lab/`; URLs and
external paths are rejected. `artifact-inspect` reports schema, authoring, map, tick/duration,
entity/operation, build, and alias metadata without returning full artifact bytes. Files are capped
at 8 MiB. Alias sidecars accept 400 maximum-length aliases within the retained 64 KiB byte cap.

Large replays move through a loopback-only, environment-gated bridge between the driver and its
private Rust server. Every request needs the driver's random capability and uses a temporary opaque
transfer id. Transfers expire after ten minutes and are cleared for the room on `close`; server
teardown clears the full in-memory store. The room task remains authoritative for accepted ticks,
operation ordering, validation, future-history truncation, and destructive replay rebuild.
Production startup has no bridge capability and returns 404 for these routes.

## Real-time recording

`record-start` begins one 30 FPS, audio-free H.264 MP4 recording from the persistent headless page.
It keeps the selected presentation active and crops to the game viewport, so ordinary `order`, `time`,
mutation, inspection, and `camera` commands can continue through the same session while recording. Inputs
accept only a safe name, a 1–60 second maximum duration (10 seconds by default), an optional
viewport, `region:"viewport"`, `region:"minimap"`, or an in-viewport custom crop, and scale from
0.25 through 1. A second start returns
`recordingActive`; `status` with the current session id reports recorder state. Optional
`resumeSpeed` from 0.01 through 16 resumes authoritative time only after Chrome has delivered the
initial capture frame, within the same serialized command. This avoids paused dead air between
separate `record-start` and `time resume` calls.

Interact acknowledges raw Chrome DevTools screencast events as its composition cadence and takes
non-overlapping physical-resolution PNG source frames from the persistent page. It streams those
frames directly to a mobile-compatible H.264 MP4 with `yuv420p`, an `avc1` tag, and fast-start
metadata. One timing authority maps cumulative monotonic wall time to 30 FPS output slots; each slot
receives the newest physical source frame. There is no intermediate WebM timeline and no second
timestamp redistribution pass.
Odd dimensions are normalized to even values for H.264 compatibility. Finalization extracts
at most six representative PNGs,
creates a 3×2 contact sheet, probes the media, and returns a Tailnet MP4 preview plus a Tailnet
contact-sheet preview with bounded codec/frame diagnostics. Local video, frame, contact-sheet, and
manifest paths are deliberately withheld from CLI output.
The adjacent manifest records authoritative start/end ticks and room time, accepted CLI operations,
camera/time changes, aliases, workspace/build/browser/tool versions, and probe results. Frame
diagnostics report raw screencast events, raw Chrome timestamp span and largest gap, source frames
actually used, exact output-slot reuse, and source coverage. Coverage below 80% is marked
`deficient` and carries a warning to use `capture-fixed`; it is never described as an estimated
capture count. Alias summary metadata records the total and `truncated` state with at most 40
detailed rows. These diagnostics remain nondeterministic because Chrome composition, screencast
delivery, and wall scheduling vary between runs.

`record-wait` observes the current recorder outside the session mutation queue. An active or
finalizing recording awaits the same completion used by its watchdog and `record-stop`; an already
completed current recording returns the same result again. This lets callers start a recording,
continue issuing authoritative mutations, orders, time controls, inspections, and camera changes,
then receive the finalized artifact without sleeps or status polling. A session that has never
started a recording returns `recordingInactive`.

Recorder flush, MP4 transcode, and auxiliary FFmpeg stages derive bounded timeouts from the target
duration, capped at 45, 75, and 30 seconds respectively. `record-stop`, `record-wait`, `close`, and
`shutdown` use a dedicated 420-second IPC deadline; ordinary commands retain their existing
120-second deadline. Close, shutdown, and idle cleanup initiate recorder settlement before draining
queued session work, so an outstanding waiter cannot prevent the lifecycle action that resolves it.

Recordings live under `target/interact/<lab|game|scenario>/<session-id>/recordings/`, are capped at 64 MiB, and are
never printed through the CLI. The duration watchdog finalizes automatically. Session `close`,
daemon `shutdown`, and idle teardown attempt bounded finalization and remove a partial directory if
finalization fails; they do not leave FFmpeg owned by the session. Recording checks require
`ffmpeg`, `ffprobe`, and the `libx264` encoder on `PATH`, or explicit
`RTS_INTERACT_FFMPEG`/`RTS_INTERACT_FFPROBE` paths.

Real-time recordings are silent. Chrome's screencast API does not expose the page's WebAudio
graph, and Interact does not depend on macOS system-audio routing.

## AI-vs-AI time-lapse capture

`game capture-timelapse` requires a session opened with `spectate:[ai,ai]`. It temporarily selects
the AI-only live room's existing authoritative speed (8× by default), samples a PNG at a bounded
wall-clock interval (one second by default), and encodes the samples at 10–60 output FPS (30 by
default). It stops when the score screen appears or after 1–300 seconds. At most 1,800 samples and
64 MiB of H.264 MP4 are retained. The prior room speed, viewport, and presentation are restored on
success, cancellation, or failure.

`region:"viewport"` captures the full game screen; `region:"minimap"` resolves the live minimap DOM
bounds so responsive layouts do not require hard-coded coordinates. A custom
`region:{x,y,width,height}` is relative to the game viewport and must stay entirely inside it.
Minimap capture requires normal presentation because clean presentation hides the HUD. For a
stable whole-battlefield time-lapse, run `game camera` with `action:"overview"` first; this fits the
authoritative map bounds and disables the automatic spectator camera. Time-lapse results include
Tailnet video/contact-sheet previews, sampled ticks and hashes in the withheld manifest, the actual
stop reason, and the selected region. `status` reports progress and `capture-cancel` interrupts at
the next wait/frame boundary.

`dev-scenario capture-timelapse` uses the same sampling, region, encoder, progress, cancellation, and
preview contracts against an authored dev-scenario watcher room. It defaults to clean presentation,
records the scenario launch fields in the withheld manifest, and temporarily restores the prior
authoritative speed after capture. Run `dev-scenario camera` with `action:"overview"` first when a fixed
whole-map view is more useful than the normal watcher camera.

## Fixed-step capture

`capture-fixed` requires an open session whose authoritative room time is paused. Arrange the
scene, issue a normal `order` if movement or direct fire is wanted, and then request 1–1,800 frames
at an integer 10–60 FPS (one minute at 30 FPS). The command temporarily suspends the ordinary rAF loop, advances room
time only through the existing 30 Hz `time step` operation, advances the client render clock to
exact fractional milliseconds, and streams each PNG directly into FFmpeg. The Lab bridge
encodes the render worker's RGBA for the acknowledged frame, bypassing browser screenshots.
If the matching pixels are unavailable, the capture fails and removes partial output. It keeps at most six representative PNGs plus an H.264 MP4, contact sheet, and
manifest under `target/interact/lab/<session-id>/fixed/`.

Frame `i` uses `startTick + floor(i * 30 / outputFps)`. Thus 60 FPS intentionally renders each
authoritative state twice at two visual timestamps, while 15 FPS advances two ticks per frame;
fixed capture never mixes live rAF interpolation into either case. The manifest records the
scenario/seed, branch/head/build/runtime identity, tick and visual timestamp for every frame,
SHA-256 frame hashes, optional representative paths, and media paths. The bounded CLI response
returns only frame count, unique-hash count, and a Tailnet MP4/contact-sheet preview; full rows
remain in the manifest. The response also includes a stable `media_<32-hex>` artifact ID.
Fixed captures retain a lossless FFV1/BGRA source (512 MiB cap), streamed from the same
original PNG frames before H.264 encoding. Source frame counts are verified; an oversized or
truncated lossless source fails the capture. Representative local paths are deliberately withheld. Hash repeatability is
evidence only within the pinned local browser/GPU environment, not a cross-browser, cross-GPU, or
cross-OS golden-image promise.
Fixed-capture scene alias metadata uses the same 40-row detailed-summary cap.

The command is serialized with other session mutation, rejects an active real-time recorder, and
is treated as one in-flight daemon interaction so idle teardown cannot interrupt it. While it runs,
`status` returns bounded frame progress without touching the page and `capture-cancel` requests
cleanup at the next frame boundary. On failure or cancellation,
partial fixed media is removed and the normal render clock, rAF loop, viewport, and presentation
are restored. The initial supported review cases are idle/frame-strip animation, authoritative
movement, and direct-fire/recoil; audio and other wall-clock-only UI are intentionally outside the
fixed visual-time contract.

## Media finishing and artifact recovery

Prefer these commands over temporary FFmpeg/Python wrappers. All video captures (`capture-fixed`,
`record-stop`, `record-wait`, and time lapses) return `artifactId`. The machine-local registry copies
video, provenance, and any fixed-capture lossless source into private OS temporary storage. IDs work
across worktrees and survive session shutdown and removal of the originating worktree. On macOS,
capture registration requests a copy-on-write clone. Files remain independently editable. IDs can
expire through local maintenance or OS temporary cleanup. Save permanent deliverables elsewhere.
Repeated wait/stop results for the same file return the same ID. Capture setup/replay `artifact_*`
IDs remain a separate contract.

```bash
node scripts/interact/cli.mjs media export '{"artifactId":"media_<capture>","format":"webm","preset":"balanced","speed":2}'
node scripts/interact/cli.mjs media compare '{"artifacts":["media_<before>","media_<after>"],"layout":"before-after"}'
node scripts/interact/cli.mjs media compare '{"artifacts":["media_<one>","media_<two>","media_<three>"],"labels":["Broad sweeps","Broken gusts","Gentle breeze"],"layout":"grid"}'
node scripts/interact/cli.mjs media inspect '{"artifactId":"media_<result>"}'
node scripts/interact/cli.mjs media publish '{"artifactId":"media_<result>"}'
```

Export and comparison return a new artifact ID, codec/dimension/frame/duration verification, and
processing metadata. They do not publish automatically. `publish` also republishes expired links
without recapturing or encoding. It returns a 24-hour Tailnet link or a durable local fallback;
use the returned delivery instructions. No game server is needed for media commands. Missing
artifacts report `mediaArtifactMissing` rather than silently recapturing a different scene.

Run registry maintenance locally with Node 22.18 or later. Replace the placeholder with a real
artifact ID. The default dry run reports every proposed action in JSON. Use the same optional
`--since` UTC timestamp on each invocation to exclude recordings created before rollout.

```bash
node scripts/interact/media_retention.ts --dry-run
node scripts/interact/media_retention.ts --pin 'media_<capture>'
node scripts/interact/media_retention.ts --unpin 'media_<capture>'
node scripts/interact/media_retention.ts --apply --since 2026-12-26T00:00:00Z
```

Maintenance keeps unpinned registered videos and provenance for 14 days. It expires their
lossless sources after 48 hours, or oldest first after 24 hours when managed media exceeds the
20 GiB soft budget. The reported sizes are logical video bytes. Activity through Interact protects
an ID for another hour. Pins protect the entire record until unpinned and exclude it from the
budget. Pin before expiry for longer comparisons. OS cleanup can still remove pinned files.
After source expiry ordinary exports use the compressed video and pixel differences require
a fresh lossless capture. The tool skips unknown files and unsafe or incomplete records. It
never follows provenance paths into a worktree or publication directory.

Formats are VP9 WebM (default) and H.264/AVC MP4 with fast-start and YUV420p. Presets are `compact`,
`balanced` (default), and `quality`: WebM CRF 38/30/22, MP4 CRF 28/23/18. Output is silent 30 FPS;
`speed` 0.25–8 changes finished playback timing without rerunning the simulation. Exports preserve
source dimensions, padding odd dimensions to even values. Fixed-capture exports use the retained
lossless source to avoid recompressing H.264. Finished outputs are limited to 64 MiB and ten minutes;
encoding has a 180-second deadline. The entire output must decode and match its expected duration,
frame count (within one rounding frame), and codec. Size-cap truncation is a failure.

Comparisons accept 2–4 IDs. `grid` uses two columns; `before-after` is a two-column comparison with
Before/After headings; both end with the shortest clip. `concat` plays each complete clip in order.
Grid and before/after cells fit within 960×720. Concat cells fit within 2560×1440. Each layout
uses letterboxing as needed and adds a 48px heading. Labels accept up to 64 ASCII letters, digits, spaces, and `._()+:/-`, rendered with a
portable uppercase bitmap font; FFmpeg does not need drawtext or installed fonts. Layouts default to Case 1,
Case 2, etc.; user labels override them. Comparison provenance records source IDs and timing policy.

`layout:"difference"` requires exactly two original fixed captures with retained lossless sources.
It subtracts RGB pixels before scaling, labels, or lossy encoding, then encodes the difference for
viewing. Identical source pixels produce black. It rejects compressed-only exports and differences
in source dimensions, frame count/rate, duration, simulation ticks, visual timestamps, camera,
viewport/DPR, map/seed/scenario, or browser environment. This checks alignment, not equivalence of
all simulation state or assets: arrange the same setup, orders, selection, fog, and ready assets
in both revisions. A difference video is visual evidence; exact pixel counts still belong to
`client-render-parity.mjs`, not decoded lossy video.

For reproducible render timing, `lab capture-fixed` accepts optional `visualStartMs` (0–1e9). Choose
the same timestamp in both captures, at or after their current render clocks; a preceding timestamp
fails with `invalidVisualTime`. Omitting it preserves the existing current-clock behavior. Advancing
the render clock can age transient visual effects, so arrange those effects at corresponding times.

### Batch recipe: capture, finish, verify, deliver

Run this from the worktree root. One fixed capture supplies both playback speeds.
The helper uses the existing CLI in process and closes the Lab even if the callback throws.
It sets `exclusive: true` on Lab open. An existing or opening session produces `sessionActive`
without changing that scene. Ordinary CLI opens still recover the existing session.

```bash
node --input-type=module <<'JS'
import { withLab } from "./scripts/interact/review.ts";
await withLab(async lab => {
  await lab.spawn([{ owner: 1, kind: "rifleman", alias: "scout", x: 1088, y: 960 }]);
  await lab.focus("scout", 180);
  await lab.move("scout", 1220, 960);
  console.log(await lab.video("advance", {
    seconds: 3, speeds: [1, 0.25], frames: [0, 15, 45, 89],
    viewport: { width: 1000, height: 700, deviceScaleFactor: 1 },
  }));
}, { seed: 42 });
JS
```

- `withLab(callback, openOptions)` opens, pauses and queries the catalog. Pass optional
  `lab open` fields as the second argument. Use `lab.call(command, input)` for other Lab
  operations. The helper supplies the session ID and returns the command result.
- `lab.focus(aliasOrArray, padding)` accepts optional padding in world pixels.
  `lab.move(alias, x, y, playerId)` and `lab.attack(alias, targetAlias, playerId)` default
  to player 1. Use `lab.step(ticks)` to advance before capture or
  `lab.screenshot(name, { subjects: ["scout"] })` for a still with a `preview`.
- `lab.video(name, options)` defaults to three seconds at 30 FPS. Capture options include
  `seconds`, `viewport` and `visualStartMs`. Finishing options include `format` (WebM),
  `preset` (balanced), `speeds` (default `[1]`) and optional zero-based source `frames`
  for the contact sheet. Choose 1–4 distinct speeds from 0.25 to 8 and 1–12 strictly increasing
  frame indices. Omit indices for up to six evenly spaced samples. The frame selection leaves
  the exported clips intact.
- Keep the returned `artifactId` for the original capture. Inspect the local `review` PNG
  once with image tools. Each entry in `outputs` includes its own artifact ID, playback
  speed and delivery location. Use `localPath` when present, otherwise link `url`.

Import `reviewSheet` and `finishVideo` from the same module to reuse a saved video ID
after closing the Lab. `await reviewSheet(artifactId, { frames: [0, 5, 10] })` returns a
local PNG path without publishing. `await finishVideo(artifactId, { speeds: [0.5] })`
accepts the same finishing options and returns the same compact review and delivery fields.
To renew a link to an existing export, use `media publish` directly.

## Recovery

| Error | Correction |
| --- | --- |
| `unknownSession` | Run `open` and use its current session id. |
| `unknownAlias` / `staleAlias` | Inspect current state or create a new alias. |
| `invalidKind`, `invalidUpgrade`, or `invalidAbility` | Query `catalog` and use an exposed id. |
| `chromeUnavailable` | Install Chrome/Chromium or set `CHROME` before `open`. |
| `daemonStateUnavailable` / `daemonUnreachable` | Do not remove the socket; restore its owned state or stop the recorded daemon, then retry. |
| `daemonCheckoutMismatch` | Run `status` to inspect the preserved scene. When it is safe to discard, run the returned `shutdown` recovery command and retry from the current checkout. |
| `assetLoadFailed`, `captureRenderError`, or `captureTimeout` | Fix the reported source/render problem; do not accept a fallback capture. |
| `ffmpegUnavailable`, `ffprobeUnavailable`, or `h264Unavailable` | Install an FFmpeg toolchain with `libx264`, or set the explicit tool paths, then retry. |
| `tailnetPreviewUnavailable` | The active Tailnet preview service failed to publish; inspect the service error. Missing or disconnected Tailscale automatically uses local artifact delivery. |
| `recordingActive` / `recordingInactive` | Check session `status`, then stop/wait for the active recorder or start a new one. A wait before any start is inactive. |

## Focused verification

The fast contract set uses the fake driver and needs no Chrome or Rust server. FFmpeg and ffprobe
with H.264 support are required by the recording and fixed-capture contracts:

```bash
npm run check:interact-types
node scripts/check-interact-architecture.mjs
node scripts/check-source-file-sizes.mjs
node tests/interact_adapter_contracts.mjs
node tests/interact_cli_contracts.mjs
node tests/interact_artifact_contracts.mjs
node tests/interact_tailnet_preview_contracts.mjs
node tests/interact_driver_contracts.mjs
node tests/interact_bulk_contracts.mjs
node tests/interact_recording_contracts.mjs
node tests/interact_fixed_capture_contracts.mjs
node tests/interact_session_coordinator_contracts.mjs
```

The live browser canary needs Chrome/Chromium plus FFmpeg/ffprobe. Standalone mode starts and owns a
private Rust server; the browser smoke shard reuses its already-running loopback server. Both modes
run the same two-entity semantic workflow and clean their daemon runtime, UUID-owned session output,
and exact setup/alias-sidecar files on success or failure:

```bash
node tests/interact_cli_smoke.mjs
tests/run-all.sh --only-browser-scenarios=smoke
RTS_INTERACT_LAB_RECORDING_CANARY_MS=60000 node tests/interact_cli_smoke.mjs
node tests/interact_driver_smoke.mjs
```

Lab spawn entries optionally accept `factionId` (sets the target seat faction) and
`dao` (`wind`, `war`, `magic`, Novice only). Pass `daoMaster: true` with a Wind, War,
or Magic Adept kind to spawn it at Master rank. Catalog `unitOptions` exposes the
same unit and rank choices as the human palette.

Lab `record-start` also accepts `presentation:"normal"` to retain command-card and placement UI during gesture review. Default remains `clean`.

## Infantry review

The battlefield camera uses [35 degrees of tilt](design/client-rendering.md#battlefield-tilt)
from vertical. The HUD stays flat.

Use `visualProfile:"infantry-animation-55"` (or the same `visualProfile` URL parameter)
for a camera-only review view centered at world (2016,1900), framing scale1.8. It has
no art, terrain or effect overrides, so units use the same rendering as matches.
