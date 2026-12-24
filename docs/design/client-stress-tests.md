# Client stress-test reports

This document owns the cross-file contract for the shareable client-only Hellhole benchmark:
`/stress-test`, `StressTestRunner`, the stress-test HTTP API, and `client_stress_tests` persistence.

## Route and workload

`/stress-test` automatically launches the checked-in `fixed-roster-hellhole.rtsstream` through
`SnapshotStreamNet`. It uses the normal snapshot decode, `GameState`, `Match`, Pixi module worker, fog, HUD,
minimap, and animation-frame paths, but never opens a WebSocket or runs a server simulation.
The release image must include this recording. Download or decode failures appear in the
stress-test panel without the server disconnect warning. The canonical recording starts with 589 projected entities. It uses Player 1's view of the
2v2 battle plus all 120 scattered Tank Traps. The server starts with 666 entities. Each player
has 77 ground units (2 Workers, 13 Riflemen, 8 Machine Gunners, 8 Panzerfausts, 8 Mortar Teams,
4 Rocket Trucks, 9 Scout Cars, 16 Tanks and 9 Command Cars). Up to four temporary Scout Planes
can join the fight. Supply costs do not determine the mix.

Six additional Resource Depots surround the central fight. Player 3 owns them so the mining
workload survives combat and stays in Player 1's allied view. All 12 Steel patches and three
Oil patches per site start with completed extractors. The decoded recording must keep 72 Steel
Mines and 18 Pump Jacks active across all 900 frames and consume resources at every patch.

The two central armies fire barrages, launch planes and use Breakthrough amid overlapping Scout
Car and mortar smoke. Rear batteries use both manual fire and autocast. The map includes barbed
wire and each of the four original depots starts its rooftop Observation Post upgrade. The decoded recording contract
checks actual effects in the nominal default sample (ticks 91–540), including moving troops
under Breakthrough inside smoke, and checks for sustained combat in the last five seconds.
Completion of the rooftop upgrade is checked over the whole recording. Compare results only
against the same recording revision. Earlier recordings used a different workload.

The static benchmark map carries two long parallel five-level ridges and a northwesterly sunset sun
at 12 degrees above the horizon. This intentionally keeps terrain relief, long terrain shadows, and
the active GPU unit-shadow path inside the canonical renderer workload rather than measuring the
flat-map bypass. Static terrain visibility is a four-samples-per-tile light-space cache built once
when that map enters the worker; it is invariant under benchmark viewport, DPR, zoom, and frame
count. Dynamic unit receivers still update every submitted frame.
`?label=<text>` adds a bounded human label to every artifact. `?seconds=<2..25>` exists for local
iteration. The shareable default is fifteen seconds after a three-second warmup. The cap keeps the
measurement inside the finite 30-second recording.

The route response alone sends `Document-Policy: js-profiling`. The pinned Pixi ESM module is loaded
inside the render worker. Chromium browsers with the JS Self-Profiling API collect the main-page
10 ms sampled trace and SVG flame graph; that browser API does not make the page trace a worker CPU
profile. Browsers without it still complete the run with the same bounded main-thread phase/frame
summary, render-worker queue/timing diagnostics, and long-frame observations. The canonical CLI
harness profiles the page and render worker independently.

## Camera route and timing

Both `/stress-test` and the CLI workload use `hellhole-v1` during measurement. The route
scales with wall time so a slow client encounters the same transitions. The camera keeps
its zoom and follows these targets in map tiles, using normal camera clamping.

| Default seconds | Camera |
| --- | --- |
| 0–3 | Hold the central fight at (63, 63) |
| 3–6 | Pan to (85, 60) and back |
| 6–7.5 | Jump to the west depot at (6, 56) and hold |
| 7.5–9 | Jump back and hold the fight |
| 9–12 | Pan to (40, 73) and back |
| 12–13.5 | Jump to the north depot at (56, 6) and hold |
| 13.5–15 | Jump back and hold the fight |

The CLI writes `camera` in summary.json. The web report stores the same object at
`frameSummary.camera`. Compare the same recording, route, duration, viewport and DPR.
Check start and end ticks because CLI warmup can vary. Use `RTS_CLIENT_PERF_STATIONARY=1`
for a CLI control on the same recording. Its `panControl` and `depotControl` windows
keep the camera at the fight during the corresponding segments.

Phase FPS counts worker acknowledgments inside the window attributed to the submitted
camera view, divided by scheduled phase duration. Counts can differ slightly from worker
diagnostics around reset and drain. Each phase includes camera-update-to-acknowledgment
latency, completion intervals (median, p95 and maximum), superseded submissions and
intervals exceeding 1/30 second. The gap into a jump is reported separately. Each jump
records the delay from its scheduled time to the first camera request, time from that
request to the first acknowledged destination frame, and the gap since the preceding
completion. A superseded request does not end the timer. Missing observations are null.
These timings exclude display scanout and physical input latency.

## Measurement and validity

The runner mounts only a compact progress/result status surface; there is no preflight form. It
uses the initial `Match` constructed by `App.onStart`. Each attempt applies the first snapshot
before that match's first animation frame, then holds playback at tick one. Warmup waits for a
visible, focused tab, loaded graphics, minimap icons and fonts, and two distinct completed
presentations without render errors. A loading timeout or failed asset ends the test without
uploading. Once ready, `SnapshotStreamNet` starts its clock and delivers tick two one tick
interval later. Loading time cannot consume the warmup or shorten the available recording.

The runner disables periodic live network reports for each stress-test match so their ten-second
profiler resets cannot truncate the measured window. Three seconds of playback warm the renderer
before `Match.frameProfiler` and worker diagnostics are reset together. Compare runs with the same
measurement duration and recording revision.

The report includes main-thread frame-work, renderer submission, fog, scheduling, and
diagnostic-counter summaries from `FrameProfiler`; a separately reset render-worker measurement
window with submitted/completed/superseded/failed counts and
queue/display/main-submit/worker-update/worker-present timings; actual average
completed-presentation throughput; the static stream
identity; Long Tasks and Long Animation Frames
when supported; and a JS trace/flame graph when supported. The result UI reports the p95 frame-work
tier and the approximate work reduction or headroom against 16.67 ms. This is a relative
frame-work indicator, not a claim that the display actually presented at 120 or 240 Hz.
The host `requestAnimationFrame` callback rate is labeled separately and must never be reported as
rendered or presented throughput. The server's indexed average-throughput headline is derived from
worker `completed`, not host frame count. Submitted frames that the bounded worker host queue
supersedes remain visible in the artifact rather than inflating throughput.

The local harness has an opt-in uncapped capacity lane (`RTS_CLIENT_PERF_UNCAPPED=1`) for the
canonical stream. It pauses only Match's rAF ownership, keeps the snapshot stream at its authored
30 Hz wall cadence, and drives the exact live frame path with a completion-paced two-frame pipeline.
Every iteration still performs input, camera, entity-view preparation, fog, immutable presentation
assembly and cloning, worker update/present, HUD, minimap, health, and observer work. The lane must
finish with submitted = dispatched = completed, zero superseded/failed/stale responses, and no
in-flight or pending frame. Its `match.liveFrame.workerAcknowledged` headline is independent of
display refresh but remains a pipelined WebGL capacity measurement. Set
`RTS_CLIENT_PERF_GPU_COMPLETE=1` to add `gl.finish()` before each worker acknowledgment. Its legacy
`match.liveFrame.gpuComplete` label does not prove GPU completion: Chromium implements WebGL
`finish()` as a command flush. Do not treat this switch as a GPU-complete floor or gameplay FPS.
A diagnostic that needs actual completion must use a GPU sync fence and wait for it to signal;
that deliberately removes normal CPU/GPU overlap and must be reported separately.

For exact shadow-cost comparisons, `RTS_CLIENT_PERF_SHADOW_MODE=none|full` selects no cast
shadows or the standard terrain and detailed unit shadows. The harness defaults to `full`.
Both modes retain the same current ridge map, authored sun, elevation relief, entity stream,
viewport, and presentation cadence. Historical pre-shadow fixtures were flat and are not a causal
comparison for the current shadow workload.
If reset occurs while a worker frame is already in flight, that job retains its prior-window epoch.
Diagnostics expose it as `carriedInFlight` and, after settlement, `carriedCompleted`; it is excluded
from new-window completion counts and timings. Thus every measurement window preserves
`completed <= submitted` without cancelling or double-submitting a presentation.

Opt-in renderer experiments use `AsyncGpuTimerQueries` with
`EXT_disjoint_timer_query_webgl2`. Query results are polled only after the browser reports them
available; disjoint intervals are discarded, pending query and retained-sample counts are bounded,
and teardown deletes every query. `runRafIndependentGpuSamples` schedules a fixed number of warmup
and measured callbacks through independent tasks, so a diagnostic sample count does not inherit the
host display's rAF ceiling. It is a diagnostic building block: each renderer experiment still owns
the exact draw callback and must report its GPU interval separately from worker CPU update/present
and end-to-end display age.
Set `RTS_CLIENT_PERF_GPU_TIMING=1` on the performance harness to opt into bounded asynchronous GPU
queries before renderer startup. Harness diagnostic resets also reset pending worker queries and
samples; each presented acknowledgment returns the current bounded summary, which is persisted as
`renderWorker.gpuShadowTiming` in the workload artifact. Unsupported implementations report
`supported: false` rather than blocking or substituting a CPU timer.
Worker display age covers the complete interval from host acceptance through acknowledgment,
including bounded host-pending time, message construction/cloning, dispatch, worker update, and
presentation. Queue age uses the same acceptance boundary through worker task start.

Warmup and measurement require an uninterrupted visible, focused tab. If either condition changes,
the current attempt and its browser profile are discarded without uploading; the runner waits for
the tab to return, rebuilds the match from the recording's first snapshot, repeats the full warmup,
and starts a fresh measurement. A completed
foreground window with at least one rendered frame is accepted, so a truly slow machine remains
measurable; fewer frames trigger another local restart instead of a misleading zero-FPS artifact.

## Identification and privacy

The page accepts an explicit `label`, creates a random stable device id in localStorage, and hashes
a coarse environment fingerprint. It records browser/UA client hints when available, OS/platform,
CPU architecture/bitness, logical cores, approximate memory, WebGL vendor/renderer, screen and
viewport dimensions, DPR, estimated refresh rate, locale/timezone, and coarse Network Information
API values. Browsers do not expose an OS username or personal name. The route does not request
geolocation permission and the server does not store a raw client IP in the artifact.

## HTTP and persistence

`POST /api/stress-tests` accepts schema v1 and issues both an unguessable run id and a filename-safe
artifact label. `GET /api/stress-tests/{run_id}` downloads the complete labeled JSON artifact;
`GET /api/stress-tests/{run_id}/flamegraph.svg` downloads the SVG when a JS profile exists. The
server logs one structured headline row for every accepted report and retains the latest 64
artifacts in process memory, so local end-to-end testing works without a database.

Postgres persistence is independent of match-history writes. It occurs only when both
`DATABASE_URL` is available and `RTS_RECORD_STRESS_TESTS` is truthy. Local `cargo run` should leave
the gate off; beta/mainline should enable it when shareable artifacts must survive restarts. The
`client_stress_tests` table stores indexed throughput/p95 headline columns plus the complete JSON artifact. Run-id
lookups check the bounded memory cache first and Postgres second whenever a database is configured,
even when new writes are gated off. There is intentionally no public list endpoint.

## Untrusted-input limits

The POST body is capped at 2 MiB before JSON extraction. The server validates the workload and
schema, label/device/fingerprint lengths and character sets, 1.5–30 second duration, status,
invalid-reason count, profile kind, trace-table sizes (4,000 samples, 12,000 stacks/frames, 1,000
resources), and a 750 KiB SVG cap. The client falls back to phase timings if a JS profile would
exceed the table, SVG or body limits. The server generates run ids, durable artifact labels,
build ids, and receive timestamps. The SVG validator rejects scriptable elements,
event-handler attributes, and links before the same-origin download endpoint can serve it. The SVG
response also applies a restrictive CSP sandbox and MIME-sniffing protection.
Retrieval accepts only the run-id shape generated by the server.
