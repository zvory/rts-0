# Client performance optimization lessons

Start with [profiling and parity](renderer-performance.md), then consult relevant experiments here. This document records
measured wins, rejected experiments, misleading interpretations, and work that was tried locally
but never merged. It complements the benchmark contract in
[design/client-stress-tests.md](design/client-stress-tests.md) and the measurement workflow in
[perf-tracing.md](perf-tracing.md).

Sprite route audit: 2026-07-18. Runtime route counts below were regenerated from `origin/main` at
`b29a18b7`. Performance numbers are historical measurements and must be remeasured on current
`origin/main` before making a new acceptance decision.

## Start with the correct model

The source SVG definition, the animation stage used by a live route, and the Pixi objects actually
drawn are three different things.

- The **source SVG definition** contains all authored parts, anchors, bindings, and fallback pixels.
  Its size describes authoring complexity, not ordinary per-frame cost.
- A **PNG or frame-strip draw plan** determines which source parts are covered by raster sprites and
  which genuinely remain SVG. The plan and route coverage are cached.
- The **live animation stage** includes only the composite PNG anchor parts plus uncovered SVG parts.
  It is the relevant binding count for per-frame animation sampling.
- The **live Pixi route** contains the composite PNG sprites and the uncovered SVG parts. Covered
  source SVG parts are not secretly instantiated or drawn behind the PNGs.

Do not multiply a full source rig's part or binding count by the unit population and report the
result as live renderer work. That produced the incorrect claim that PNG support weapons evaluate
roughly 300 animation relationships per unit per frame.

Current live routes are:

| Kind | Runtime | PNG/frame sprites | Live SVG parts | Sampled parts | Evaluated bindings | Full source parts/bindings |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Anti-tank gun | PNG atlas | 6 | 1 shadow | 7 | 39 | 49 / 299 |
| Artillery | PNG atlas | 8 | 1 shadow + 3 muzzle effects | 12 | 80 | 54 / 332 |
| Mortar team | PNG atlas | 9 | 1 shadow | 6 | 30 | 52 / 306 |
| Scout car | PNG atlas | 2 | 1 shadow | 3 | 5 | 21 / 36 |
| Tank | PNG atlas | 5 | 1 shadow + 6 fuel/muzzle effects | 12 | 61 | 35 / 130 |
| Machine gunner | Frame strip | 1 | 1 shadow | 1 | 0 | 17 / 57 |
| Rifleman | Frame strip | 1 | 1 shadow | 1 | 0 | 6 / 9 |
| Scout plane | Frame strip | 1 | 1 shadow | 1 | 1 | 11 / 11 |
| Command car | SVG | 0 | 13 | 13 | 11 | 15 / 13 |
| Ekat | SVG | 0 | 19 | 19 | 19 | 19 / 19 |
| Golem | SVG | 0 | 4 | 4 | 2 | 4 / 2 |
| Worker | SVG | 0 | 4 | 4 | 2 | 4 / 2 |

Some packed/deployed variants and effects are resident but hidden for a given state. The table is a
route inventory, not a claim that every listed child produces pixels on every frame.

The narrowing path is owned by:

- `client/src/renderer/units.js`: selects frame-strip, PNG, or SVG rendering.
- `client/src/renderer/rigs/draw_plans.js`: caches coverage and selects sampled parts.
- `client/src/renderer/rigs/png_runtime.js`: creates only atlas sprites covered by the selected
  route and applies the sampled composite-part states.
- `client/src/renderer/rigs/animation.js`: resets the selected part states and evaluates only the
  compiled stage bindings.

The SVG definitions still matter to PNG units: they supply anchors, packed/deployed visibility,
facing, recoil, muzzle-flash state, tint, and related transforms. The opportunity is to skip or
simplify this **selected** work when evidence supports it, not to remove hundreds of SVG objects
that are not actually live.

## Canonical workload findings

Use only `fixed-roster-hellhole-stream` for fixed-roster client renderer comparisons. It exercises the
ordinary client-only decode, state, presentation, Pixi, fog, HUD, minimap, and animation-frame paths
without a WebSocket or server simulation.

The 2026-07-18 investigation measured 10.8-11.6 ms average frame work at CPU throttle 1, 23.0-24.4
ms at throttle 2, and 40.6-52.0 ms at throttle 4. The 4x cells reproduce the reported roughly 20
FPS failure class. Across 1024x768, 1440x900, and 1920x1080 at DPR 1 and 2, frame work barely moved.

Treat that as evidence of a CPU/scene-processing problem, not a texture-fill or render-resolution
problem. Texture compression and lower DPR may still improve download time, first-use stalls, GPU
memory, or a different device-specific bottleneck, but they are not the leading steady-state FPS
intervention without new contradictory evidence.

One canonical flame graph from the same audit measured 10.6 ms average frame work, including about
8.0 ms in the renderer, 4.5 ms in renderer update, 3.5 ms in synchronous Pixi present, 2.0 ms in the
unit phase, and 1.3 ms in presentation-frame assembly. Nested and self CPU percentages overlap; do
not add them together as independent savings.

The first 2026-07-19 Pixi v8.19.0 cutover mechanically preserved v7 immediate-mode drawing and
introduced a repeatable regression on this same workload. Two v7 baseline runs measured 9.2-9.6 ms
average and 12 ms p95 frame work. Four unoptimized v8 runs measured 10.4-11.2 ms average and 16 ms
p95. The cause was not extra scene work: per-primitive `fill`/`stroke` calls and per-frame HP-bar
`Graphics` clears dirtied v8 contexts and repeatedly rebuilt retained render instructions.

The corrected local port uses explicit native v8 paths for every continuous line, subpath, filled
outline, and joined polyline. A four-cell control on current main separated migration correctness
from general retained-geometry work. Three alternating runs per cell measured:

- stock v7 (`6cfb35a4`): 9.20 ms average, 12 ms p95;
- v7 plus equivalent retained HP/coalesced fog (`3be60d92`): 8.43 ms average, 12 ms p95;
- correctness-only v8 (`7928ac70`): 10.43 ms average, 16 ms p95; and
- v8 plus the same general optimizations (`a6f7df7c`): 9.23 ms average, 12 ms p95.

Therefore the native correctness-only migration cost remained 13.4% average with a 33% p95
increase. The final optimized comparison remained 9.5% slower than equivalently optimized v7,
although p95 returned to 12 ms. Do not use the 9.23-versus-9.20 unoptimized comparison as evidence
of parity. The general optimization pairs matched exactly across the same 16 deterministic decoded
RGBA ticks; v7 versus v8 changed 11.83% of pixels on average from engine rasterization and was
manually reviewed on nonblank battle frames.

Render groups were measured rather than assumed: a world group measured 9.8 ms average, an HP-only
group 10.2 ms, and grouping the volatile layers 10.5 ms with a 26.7 ms maximum. All were rejected.
Shared `GraphicsContext` resources remain a separate follow-up experiment; retain one only if
complete frame work improves without changing frame state, timing, or reviewed pixels.

## Experiment ledger

### Procedural grass: GPU pixel work and accepted specialization

The 2026-11-23 investigation supersedes the July CPU-only diagnosis for the newly released grass.
At 2056×1204 CSS pixels, three rotated canonical Hellhole capacity runs per historical revision
measured roughly 134 worker acknowledgments/s before the grass release versus 93 afterward at
DPR2. DPR1 stayed around 134–137/s. Timing-disabled controls reproduced the high-DPR loss.
These are uncapped, pipelined WebGL acknowledgments, not monitor FPS or GPU-completed frames.

The pre-atlas style 9 already ran on the GPU as a mesh; per-frame JavaScript mainly updated its time uniform.
Its fragment evaluated nine neighboring clumps with three blade masks each, plus
hash/noise, bending, shadows, cloud and wind-light math. `floor(vWorld/1.25)` quantizes artwork
coordinates without reducing native fragment invocations. DPR2 supplies four times the physical
pixels. A hypothetical full-grass 4112×2408 draw has up to 267 million blade evaluations per
frame; actual visible grass coverage is smaller. One draw call does not imply cheap shader work.

An isolated full-screen material probe (three rotated rounds, 48 valid GPU timer queries each)
measured default-grass median p50s of 9.056 ms at DPR1 and 15.575 ms at DPR2 on an Apple M5 Pro.
It omits units, relief lighting, water and simulation: do not substitute it for game frame time.
Removing only the blade loop, retaining grass resources and geometry, substantially restored
whole-client capacity. Real asynchronous GPU-fence controls confirmed GPU-path cost; their
deliberate wait removes CPU/GPU overlap, so they are conservative diagnostic floors.

The accepted change specializes the layer's fixed technique as a GLSL constant. Initial clean
paired runs improved DPR2 whole-client capacity from 92.5 to 118.0 acknowledgments/s, about 28%.
This recovers roughly half the loss and remains below the pre-grass baseline. Uniform style
branches do not imply divergent pixels; compiler pruning, folding and resource reduction are
plausible explanations, not measured register/occupancy results. The tiny decoded-pixel change
was explicitly reviewed and accepted in the [rendering ledger](design/rendering-parity.md).

Shipping validation on `54322c704` repeated three timing-disabled DPR2 pairs: baseline
90.88/91.00/91.25 versus specialized 116.25/116.25/116.50 acknowledgments/s (medians 91.00 and
116.25, +27.75%). Every cell preserved submitted/dispatched/completed equality and zero lost,
superseded, failed or stale frames. The fresh 12 seeded full-buffer comparisons changed
98–121 pixels/frame, maximum channel delta 1/255, no alpha changes; asset/error, input, nonblank
and changing-sequence checks passed. Exact equality failed and was accepted, not relabeled a pass.
All twelve grass styles compiled, drew and tore down in a real worker/WebGL smoke check.
Fourteen capacity cells were retained, including six DPR1 controls. Later DPR1 and fence cells
overlapped unrelated compilation/live rendering, so they do not establish a low-DPR gain or a
clean fence-throughput improvement. The fence pair's retained GPU-pass p50s were 8.763 versus
7.318 ms; these last-128-query summaries are diagnostic intervals, not whole-window frame times.

GPU occupancy and hardware ALU/texture limiters were not measured. Neither overall spare capacity
nor saturation can be inferred from JavaScript CPU idle time. Normal gameplay returns presentation
metadata, not a CPU readback of the image. Additional JavaScript workers or draw calls do not
automatically increase the parallelism of an already broad fragment draw.

Further experiments could cache invariant clump/root data in lookup textures, or share shading
within the existing quantized artwork cells while still updating animation every frame. Both
trade arithmetic for texture/pass cost and require fresh performance and exact-pixel checks;
they are unimplemented hypotheses. Apple's primary documentation explains
[specialization](https://developer.apple.com/documentation/metal/using-function-specialization-to-build-pipeline-variants),
[shader subsystem bottlenecks](https://developer.apple.com/documentation/xcode/reducing-shader-bottlenecks),
and [occupancy](https://developer.apple.com/documentation/xcode/finding-your-metal-apps-gpu-occupancy).

Two diagnostic pitfalls matter: Chromium's WebGL `finish()` implementation only flushes commands,
so the old `GPU_COMPLETE` switch is not evidence of GPU completion; use an actual sync fence when
that boundary is required. Also, DPR2 pixel capture must read `gl.drawingBufferWidth/Height`, not
Pixi's logical renderer dimensions. The investigation's external parity helper corrected the
readback on both sides and passed a 12-frame zero-difference self-control at full resolution.

### Animated grass atlas: accepted visual/performance tradeoff

The subsequent three-approach experiment compared cached clump inputs, an animated texture atlas,
and a simpler two-blade tuft shader against the shipped specialized shader on `1a4abeba8`.
The user reviewed the scene/close-up/difference WebMs and selected the atlas. Default style 9 now
bakes eight bending poses once and blends neighboring poses every frame with a wind lookup;
the simpler appearance is explicitly accepted in the [rendering ledger](design/rendering-parity.md).
Cloud/front simplification later proved visibly repetitive and was reverted to the original
world-space noise and irregular curved fronts, without reverting blade baking. The measurements
below describe the original atlas version, not the corrected atmospheric shading. A narrower
post-correction GPU comparison is recorded in the rendering ledger; it retains most of the
procedural-to-atlas material improvement without claiming updated whole-game performance.
Other Lab styles, including experimental matting style 12, retain their existing appearance.

On Apple M5 Pro, the isolated all-grass draw's DPR2 median across three per-run GPU-query p50s
changed from 14.794 to 1.265 ms (91.45% lower). Each cell required 48 valid asynchronous queries
after eight warmups, with no pending/dropped/disjoint results. This excludes simulation, units and
terrain-relief lighting and is not a whole-game frame time. RGBA8 atlas/wind textures total
2,162,688 bytes (2.0625 MiB), versus the old default ground texture's 0.25 MiB. Constructor timing
does not establish GPU-completed startup/first-use cost.

Three rotated, quiet-host canonical Hellhole pairs at 2056×1204 CSS/DPR2 improved median uncapped
worker acknowledgment capacity from 115.63 to 131.63/s (+13.84%). Initial runs overlapping unrelated
Rust builds were retained but excluded from that primary comparison. Four fresh shipping-validation
cells on `88255f48f` reproduced medians 115.63 versus 131.94/s (+14.1%). All cells passed health and
final queue checks. These are pipelined acknowledgments, not monitor FPS; remaining client work
limits the reference machine once grass becomes cheap.

The atlas uses portable WebGL shader/texture operations, without a Metal-specific path. A separate
SwiftShader/Vulkan check supplies compiler/API coverage, not physical Nvidia/AMD/Intel performance
evidence. Texture/ALU balance and gains on those GPUs remain unmeasured. Do not extrapolate the
Mac percentages to players' PCs or present CPU software-renderer timings as hardware GPU results.

### Worker fog and trench-occupant geometry reuse: merged win

On the render worker the fog facade was rebuilt from every frame message, so the renderer's
identity-keyed fog cache never hit and the full fog `Graphics` was cleared, rebuilt and
re-tessellated every frame. Each occupied-trench shadow/lip was likewise redrawn although it
is a pure function of trench radius and seed. The adapter now reuses the fog facade while the
worker keeps the same grid-snapshot objects, and trench occupants use keyed static slots.
Three alternating uncapped Hellhole pairs (medians, base `7250b70ff`): experimental graphics on,
worker update/present 4.10/3.53 -> 3.83/2.73 ms, 79.1 -> 87.1 presentations/s; off,
3.62/3.15 -> 3.16/2.23 ms, 83.4 -> 98.8/s. Twelve-tick exact RGBA parity passed in both modes.

### Per-layer Pixi render groups: rejected as specified

With map tilt the world is already a render group, so giving each identity-transform layer its
own group keeps vertices bit-identical. Relying on Pixi 8.19's incremental (non-rebuild) element
update path, however, failed exact parity (3-93 changed pixels on rocket-truck/AT crew parts),
while forcing a full rebuild of every group passed. A variant that rebuilds any group with a
pending change and skips only untouched groups passed 27 ticks, but measured rebuild time showed
only buildings/corpses/decals staying untouched (units, HP bars, shadows, fog and feedback
change every frame), worth roughly 0.2 ms of present in a noisy host. It was not shipped. Do not
trust Pixi's in-place `updateRenderable` path for exactness without a full-rebuild control.

### Retained HP/status geometry: rejected and reverted

The experiment reduced HP graphics clears by 96.1%, from 133.4 to 5.2 per frame. That dramatic
counter change produced only:

- 20% improvement in `renderer.selectionHp`, below its 40% gate;
- 1.8% improvement in complete `frame.work`, below its 2% gate; and
- 2.3% improvement in renderer update + present, below its 3% gate.

Exact pixel parity passed, but the runtime cache was removed because it did not buy enough complete
frame time. Do not propose retained HP geometry again based only on the large clear count. Revisit it
only if the HP path, workload composition, or measured phase cost changes materially.

The rejection and measurements existed only in an uncommitted `framewins-phase1` worktree as of the
audit. Main's active framewins plan did not contain the result.

### Shared entity preparation: one failed checkpoint and one stranded accepted result

A narrow first checkpoint that cached frame entity views saved only 0.025 ms and failed its gate.
That result does not establish that every shared-preparation design is ineffective.

The subsequent combined design performed one entity traversal and shared one safely detached
preparation across presentation and interaction consumers. Its five-sample median changed:

- target phases from 2.027 to 1.598 ms/frame (-21.2%, -0.429 ms); and
- complete frame work from 11.283 to 10.537 ms (-6.6%, -0.746 ms).

The original exact-parity claim was invalid because the stranded driver read a cleared WebGL
framebuffer and compared black images. After repairing the driver to read pixels in the render task,
warm assets, rebuild the match, and replay from frame zero, the recovered implementation passed a
fresh 16-tick exact decoded-RGBA comparison. It also reduced sampled allocation by 3.8% and kept
retained heap within the parent spread. However, the implementation and acceptance note were never committed,
pushed, or opened as a PR. The old worktree was already 207 commits behind `origin/main` at the
2026-07-18 audit. Recover the design and tests deliberately; do not blindly merge the stale files.

### Rig hot-loop cleanup: merged win

[PR #1062](https://github.com/zvory/rts-0/pull/1062) batched rig diagnostics, reused mutable animation
stages, compiled fallback stages lazily, cached draw planning, and preserved inactive-pool cleanup.
Its paired Hellhole evidence changed average/p95/max frame work from 13.2/17/23.1 ms to
11.8/16/20.2 ms while preserving exact pixels. This work is already in main; do not propose it as
unimplemented.

It made selected animation work cheaper. It did **not** add a complete unchanged-pose fast path, so
an evidence-backed pose signature remains a distinct possible experiment.

### Display-object flattening: wrapper removal was not enough

[PR #1041](https://github.com/zvory/rts-0/pull/1041) flattened frame-strip display objects and passed
an eight-round same-browser regression check, but recorded no meaningful performance win. It was
subsequently reverted by [PR #1045](https://github.com/zvory/rts-0/pull/1045).

A separate unmerged single-part SVG flattening prototype measured 12.7 versus 12.6 ms in its local
before/candidate flame graphs and was reverted. Treat that difference as noise, not a win.

Removing a container while retaining the same children is not equivalent to baking many visible
parts into one sprite. Any future node-count experiment must report the actual reduction in live
Pixi children and complete frame work.

### Minimap unit icons: exact per-layer overhead cut

The minimap was about 28% of busy main-thread time in `fixed-roster-hellhole-stream` (about 774
icon layers per frame for about 450 entities). Replacing per-layer `save()`/`restore()` with an
identity `setTransform` reset (same `translate`/`rotate`/`scale` calls in the same order) and
removing per-layer string keys cut paired in-page minimap render time from 1.43 to 1.21 ms and the
harness `match.minimap` per-frame median from 1.73 to 1.47 ms, with zero differing pixels over
about 1,180 frames (about 245 stream ticks) in a CPU-raster A/B comparison.

Dead ends: per-call canvas cost dominates what remains. Composing the layer matrix in JavaScript
for one `setTransform` is not exact, because Blink records `rotate()` as float degrees for Skia.
`ImageBitmap` sprites did not change `drawImage` cost in a microbenchmark. Caching the minimap
pose across frames, or skipping `layers()` for some entities, changes the animation history
(`motion`, setup records). The same-code control showed that history is call-sensitive.
For GPU-canvas A/B readbacks, Chrome may move the canvas to CPU raster after repeated
`getImageData`. The one frame where that switch happens differs even for identical code, so use
`--disable-accelerated-2d-canvas` for exact parity.

### Fog experiments: keep server and client work separate

[PR #1053](https://github.com/zvory/rts-0/pull/1053) sampled ordinary authoritative server fog at 15
Hz and improved its strict Hellhole **server simulation** throughput by about 46%. It is merged, but
it is not a client FPS optimization.

Client dirty-row fog rendering has not been implemented. The measured client fog phase was only
about 0.3 ms/frame in the 2026-07-18 audit, so it is a valid exact-work reduction with a small
ceiling, not a leading route to doubling FPS.

### Presentation entity preparation and assembly: merged exact win

The 2026-12-02 pass reduced main-thread allocation in `prepareEntitySnapshots` and
`PresentationFrameAssembler.assemble` without changing any record: reusable per-call traversal
scratch, a primitive fast path in the root clone (values still read before cloning, matching
`Object.entries`), closure-free entity pushes, pre-frozen anchors, and one frozen `visualBounds`
record per stat/dao-scale/tile size shared across entities and frames. Hellhole medians of three
uncapped runs (experimental graphics on / off): `match.frameEntityViews` 1.011→0.824 /
1.015→0.841 ms, `match.presentationFrame` 0.904→0.668 / 0.885→0.661 ms, `frame.work`
4.165→3.718 / 4.015→3.664 ms. A randomized old-versus-new harness compared prepared interactions,
debug counters, frozenness, key order and structured-clone output; 16 seeded ticks were
pixel-identical with experimental graphics on and off.

A follow-up removed the per-entity `anchors` record (`ground`/`selection`/`hp` points), which no
main-thread or worker consumer read, saving four frozen objects per entity in assembly and in the
`postMessage` structured clone. Median `renderWorker.mainSubmitMs` fell 0.82→0.73 / 0.82→0.75 ms
(experimental on / off) and `match.presentationFrame` about 0.03 ms; pixels stayed identical.

`scripts/client-render-parity.mjs` is not deterministic for Hellhole ticks below roughly 120: the
same commit flips between two renderings at ticks 2, 57, 72 and 98 across runs, so a
baseline-versus-baseline control can pass by chance. Select parity ticks from 120 onward (or run
the control several times) before treating an early-tick difference as a regression.

## Hellhole 3D unit experiments

These 2026-12-22 runs used Chrome on an M5 Pro at 1440×900, DPR 1, terrain shadows and
`fixed-roster-hellhole-stream`. Set `RTS_CLIENT_PERF_UNCAPPED=1`,
`RTS_CLIENT_PERF_EXPERIMENTAL_GRAPHICS=1` and `RTS_CLIENT_PERF_SHADOW_MODE=terrain`.
FPS here counts worker acknowledgments per second. Display refresh and physical GPU completion
are separate measurements. Run benchmarks and captures serially. Bracket candidates with
unchanged controls and reverse their order on repeat. Background load moved control means
by over 10 FPS. Compare within a batch and reprofile on the target hardware.

### Shipped change and early dead ends

[PR #2270](https://github.com/zvory/rts-0/pull/2270) compiled parent-first atlas traversal
plans, wrote transforms and colors directly into instance buffers, and reused procedural rigs.
Cars retained individual wheel state and tanks retained independent track rigs. Against
`520985dcc`, `2fb4c04d9` improved throughput **62.55 → 71.85 FPS (+14.9%)**.
The final ten-second runs followed the order main, compiled, compiled plus GPU tracks,
then the reverse. Mean worker update fell from 10.50 to 8.40 ms, presentation from 2.72 to
2.62 ms and main-thread `frame.work` averaged 3.40 and 3.35 ms respectively. Three other
paired comparisons gained 13–14%. Twelve seeded frames matched exactly with both default
and detailed shadows.

Against two early 61 FPS controls, limiting matrix/color uploads to active instance ranges
averaged 61.4, indexing duplicate infantry vertices while retaining triangles averaged 61.1,
and moving just the tank track shoe transforms into shaders averaged 61.35. Adding GPU tracks
to the compiled version averaged 71.30 FPS and changed 1–10 pixels per frame. None justified
shipping. A whole-rig GPU approach would need to remove work beyond tread transforms.

### Where the cost remained

At `4d41e56dc`, a 15-second profile averaged 67.73 FPS. Worker update/presentation averaged
9.10/2.93 ms. Sample attribution put 2.30 ms in per-model work outside the atlas, 0.90 in
picking outlines, 0.68 in part packing and 1.69 in Three.js page rendering and handoff.
Main-thread work averaged 3.7 ms and overlaps the worker.

Diagnostic runs deliberately broke the image to isolate costs. Rotating variants every
26 frames, discarding the first six and taking the median across 8–9 blocks gave 14.15 ms
per frame normally, 14.25 with half the triangles, 14.43 with one triangle per part instance
(about 8,350 instead of 3.4 million), and 14.31 bypassing the final tilt pass. Skipping
atlas page drawing and handoff reached 11.42 ms and skipping Pixi presentation reached
11.08 ms. These worker intervals exclude the final acknowledgment trip. A separate quarter-area
atlas trial reached 66 FPS against 65. Keep model detail unless fresh evidence shows a geometry
or fill bottleneck.

With battlefield drawing disabled, removing minimap drawing raised throughput from 145 to
303 acknowledgments/s. With the full battlefield it only raised 65.14 to 70.36. The first
comparison cannot predict the gain in a playable game. Never add these savings together.

### Unshipped prototypes on the compiled renderer

Each cell shows candidate / bracketing control mean FPS for two nine-second runs of each,
with minimap enabled. The last column gives the maximum changed pixels in any of 12
deterministic captures. The unchanged control matched exactly. Discarded asset-load
failures were retried. Any nonzero difference failed exact parity.

| Prototype | First batch | Repeat | Max pixels |
|---|---:|---:|---:|
| Direct infantry clip sampling | 67.06 / 62.05 | 70.33 / 72.61 | 0 |
| Deferred picking | 67.89 / 62.05 | 73.28 / 72.61 | 0 |
| Compact worker transport, corrected | 60.72 / 62.05 | — | 0 |
| Infantry batching plus sampling | 70.67 / 62.45 | 69.06 / 69.16 | 26 |
| Batching, sampling and deferred picking | 67.28 / 69.16 | — | 26 |
| Shared screen-sized model pass | 65.56 / 66.56 | — | 161,031 |
| GPU-resident infantry clips | 72.56 / 66.56 | 75.11 / 72.61 | 60 |

- **Sampling and batching.** Sampling used the original Three.js track interpolants directly
  instead of resetting the mixer per soldier. Batching also merged compatible opaque infantry
  parts, tagging vertices with part IDs and uploading a texture of CPU-computed transforms.
  The initial 13.2% batching gain disappeared on repeat. Combining it with deferred picking
  also failed to improve throughput.
- **GPU clips.** Riflemen and machine gunners fetched and interpolated rigid transforms from
  textures baked at roughly 480 samples/s. Panzerfaust kept the batched procedural kit.
  Picking, shadows, feet and muzzle anchors still needed CPU matrices. Vehicles retained the
  original path. Gains of 9.0% and 3.4% warrant testing broader coverage and eliminating
  duplicate CPU pose work. Measure startup, texture memory, detailed shadows and anchor
  accuracy before accepting this approach.
- **Picking.** A transferable frame held two projected transform rows and a support index
  per part (72 bytes plus support data and buffer slack). A coarse radius rejected distant
  point queries before reconstructing exact polygons. Trenches kept eager outlines.
  Tests covered 32 rotations and pointer jumps. Measure continuous marquee/viewport queries
  and transfer costs before revisiting. The repeat gained only 0.9%.
- **Transport.** Float64 motion deltas referenced the previous dispatched world, with
  replacements for changed bodies and full fallback. Idle pose coordinates and click outlines
  also used typed buffers. Decode before both compatibility consumers, including the Pixi
  adapter. The first version missed one consumer and was excluded. The corrected version
  still paid for record comparisons, packing and reconstruction.
- **Direct rendering.** A shared transparent color/depth canvas drew ordinary opaque models
  and a single inverse-projected Pixi mesh composited them. Special layers retained the atlas.
  Reusing a model context resolved launch failures. Presentation fell from about 2.86 to
  1.90 ms but worker update rose from 8.99 to 10.45 ms. Sampling changed and a single depth
  could misorder units against scenery. Revisit only with a plan for world ordering and lower
  preparation cost.

### Integrated GPU prototype on 043e97a1f

The next experiment kept the Three.js atlas, Pixi compositing, original model geometry and
minimap. It changed how the renderer prepared nine unit families together.

- Riflemen, machine gunners and Panzerfaust soldiers fetched rigid-part transforms from shared
  float textures. Bake the existing clips at roughly 480 samples/s and interpolate adjacent
  samples at each soldier's current animation time. Launcher windup and release need separate
  clips, and the loaded tube, spent head and muzzle flash need independent visibility.
  The CPU still resolves foot and muzzle anchors. The first version also baked transformed
  support points for picking. That cost about 79 MB beyond the 20 MB of CPU pose arrays and
  20 MB of GPU pose textures. A lean variant reused the CPU pose arrays to transform sparse
  picking points on demand each frame.
- Tanks, scout cars, command cars, artillery, anti-tank guns and mortar teams shared compatible
  material batches. Vertex part IDs indexed per-unit transforms for independently moving joints.
  The CPU still prepared joint matrices, movement, aiming and picking. A shader reconstructed
  54 tank tread positions from one phase. Keep travel state per tank when sharing a scratch
  rig. Preserve the boundary shoes for recoil and picking and clear the packed phase in
  non-track vertices. Detailed unit shadows fell back to the original vehicle path.
- Avoid combining this with a lower-resolution upright mesh by default. Changing Pixi's
  8×8 grid to 2×8 alone changed up to 36,334 pixels per frame. Background load varied too
  much during that trial to attribute a throughput improvement.

Ten-second uncapped runs used the settings above, in the listed order. Controls immediately
before and after each batch establish the comparison. These were local experimental builds.

| Run order | FPS in order | Mean change against controls |
|---|---|---|
| Control, integrated ×2, control | 72.3, 90.3, 89.3, 72.7 | +23.9% |
| Control, lean, integrated ×2, lean, control | 74.3, 87.3, 91.1, 90.5, 90.1, 74.0 | Integrated +22.5%, lean +19.6% |

Mean worker update fell from 8.19 to 5.83 ms in the first batch. In the repeat the integrated
and lean builds averaged 5.73 and 5.82 ms, respectively. For twelve sampled frames using the vehicle fallback, atlas
draw calls averaged 319 → 188 with equal model counts and triangle totals. Both prototypes
changed 737 pixels in total, at most 86 per frame. Exact parity failed. All 3,462 recorded
outline IDs across the sample matched and the largest support-line movement was below
0.012 world pixels. This test does not establish exact click behavior for other poses.

Use ticks 131, 150, 170, 177, 235, 398, 438, 557, 576, 752, 829 and 836 at 120000 ms for
comparison. The benchmark alone does not establish a production speedup.

A separate component comparison ran control, vehicles only, infantry only, integrated,
then reversed the order. Control averaged 69.25 FPS. Vehicles and support weapons alone
reached 75.3 (+8.7%), infantry alone 78.0 (+12.6%) and the integrated build 82.8 (+19.6%).
Use this within-batch comparison to judge the value of both parts together.

**Match the shadow setting between timing and capture.** The uncapped terrain-only harness
explicitly disables projected unit shadows. The game enables them by default. The parity
runner restarts the match after warming assets. Reapply the desired setting after the
restart and record the render worker’s actual setting. The initial 319 → 188 draw-call
comparison above reflects the vehicle fallback seen with detailed shadows. With unit shadows
explicitly disabled, six GPU vehicle rigs were active and the average dropped from 319 to
128. Submitted triangles rose slightly from 3.703 to 3.706 million as hidden parts were
rejected in the shader. Both integrated variants changed 834 pixels total, at most 92 per
frame, with the same outline IDs. The two capture modes measure different work.

With detailed shadows explicitly enabled, lean with the original vehicle path reached
79.25 versus 67.75 FPS (+17.0%). At 1379 ms on the same twelve ticks, 698 pixels differed
in total, at most 86 per frame. A further lean prototype extended joint and tread lookup
to the vehicle depth shader. It still computed all shoe transforms on the CPU for Pixi
ground shadows. The low Hellhole sun does not exercise every self-shadow configuration.

With detailed shadows enabled the extended build reached 81.3 and 80.6 FPS, bracketed
by 66.5 and 66.8 FPS controls (+21.5%). All twelve frames at 1379 ms retained their
click-outline IDs and changed 791 pixels in total, at most 94 per frame. The two detailed
batches used different controls, so they do not isolate the incremental vehicle benefit.

### Shipping the lean GPU renderer

We chose the lean version with the vehicle depth shader. The repeated detailed-shadow
batch on `043e97a1f` averaged 66.20 FPS for control, 76.00 with vehicle fallback
and 81.70 with the depth shader (+23.4% over control). Mean worker update with the
depth shader was 6.98 ms. Model draw calls fell from 319 to 128. Across the twelve
1379 ms captures all 3,462 outline and 3,015 muzzle records matched by ID, with
maximum outline movement of 0.011 world pixels. Of 15,552,000 pixels, 791 differed,
including two with a channel change above 50. We accept minor raster differences
from interpolating the original transforms while keeping the models, resolution,
cadence, lighting, shadows and overlays.

The three clip textures reuse 19.85 MB of CPU arrays and need about 20 MB on the GPU,
excluding geometry and driver overhead. Avoid the additional 79 MB transformed point
cache. Two cold starts per build measured worker ready at 851/794 ms for control and
841/820 ms for the lean depth-shader build. This small sample cannot predict loading
times on other machines.

Final validation against `957505220` used the same uncapped ten-second Hellhole
workload with detailed shadows. Main, candidate, candidate, main reached 57.2, 64.9,
53.1 and 39.4 acknowledgments/s. The means were 48.3 → 59.0 (+22.2%). Control
drift was substantial. An earlier batch before cleanup averaged 53.0 → 61.9 (+16.8%).
These runs support the direction of the improvement, with considerable uncertainty
about its size. Mean worker update fell from 13.91 to 9.71 ms, worker presentation
from 4.04 to 3.76 ms, and main-thread `frame.work` stayed around 4 ms. No submissions
failed, went stale or were superseded in the final batch.

The shipping code reproduced both twelve-tick comparisons above, with 834 pixels
changed at 120000 ms for terrain and 791 at 1379 ms for detailed shadows. Discard
and retry any warmup with aborted asset requests. Switching between models, sprites
and models again removed and restored the picking outlines. Switching detailed
shadows back on also kept the model outlines. At 125° azimuth and 65° elevation,
both sides used the directional shadow map in all twelve frames at 1379 ms. Model
draws averaged 445 → 189. Visual review accepted 1,012 differing pixels in total,
at most 128 per frame, with peak channel difference 59 and no lost outline IDs.

### GPU terrain shadows, shared WebGL and tank treads

**Keep the spinning treads. Move terrain shadow transforms to the GPU.** The
terrain-only change was the fastest prototype in both rounds against `26d857901`.
It retained full geometry and reduced worker update time by 0.90 ms on average.

These serial ten-second `fixed-roster-hellhole-stream` trials used Chrome at
1440×900, DPR 1, minimap enabled and `RTS_CLIENT_PERF_UNCAPPED=1`,
`RTS_CLIENT_PERF_EXPERIMENTAL_GRAPHICS=1`, `RTS_CLIENT_PERF_SHADOW_MODE=full`.
FPS counts worker acknowledgments per second. Display refresh and GPU completion
were outside this measurement.

| Prototype | First FPS | Repeat FPS | Mean FPS | Change | Mean worker update (ms) |
|---|---:|---:|---:|---:|---:|
| Control pairs | 66.40 | 56.75 | 61.58 | — | 9.26 |
| GPU terrain shadows | 71.2 | 60.6 | 65.90 | +7.0% | 8.36 |
| Shared WebGL context | 68.0 | 58.5 | 63.25 | +2.7% | 8.96 |
| Specialized tread transforms | 66.9 | 57.5 | 62.20 | +1.0% | 8.99 |
| Shared context plus GPU shadows | 70.9 | 56.9 | 63.90 | +3.8% | 8.41 |

Run order was control, shadows, shared, treads, control, combined, control,
treads, shared, shadows, combined, control. Changes compare two trials per
prototype with all four controls (67.2, 65.6, 60.1 and 53.4). The load drift
makes small gains uncertain. In a single match, alternating original and GPU
shadow passes in ABBA order reduced median worker intervals from 13.97 to
13.48 ms (33 and 34 blocks respectively). Both paths stayed resident. Each
26-frame block discarded six transition frames and timed the next 20.

- **Terrain shadows.** The GPU reconstructs shadow casters for nine families
  from infantry clip rows, vehicle joint palettes and tread phase. In the
  combined capture, active meshes for the model contribution to the terrain
  mask fell from 214 to 57 and mean instance count from 8,478 to 457. These
  counts exclude the color pass. Duplicating clip textures in the terrain
  prototype cost about 20 MB of GPU memory plus geometry and vehicle palettes.
- **Shared context.** Three rendered atlas tiles into 4× multisampled targets
  in Pixi’s context, preserving world order. This required private texture
  handles and retained peak allocations. Combining the prototypes still
  duplicated clip textures. Revisit only with a concrete plan to remove
  duplicate work or storage and measure the cost of resetting GL state.
- **Tank cost.** A tank without muzzle flash had 13,400 triangles, including
  5,936 for wheels and 3,888 for 54 pairs of tread shoes. The color pass
  batched the shoes across tanks. With roughly 63 tanks, `moveTracks` cost
  about 0.21 ms per frame. Specializing the matrix math and reusing identical
  phases matched 3,200 poses but gained little. In a separate block test,
  median worker intervals were 12.58 ms normally, 13.20 hiding shoes,
  12.16 skipping their terrain casts and 12.26 removing shoes, movement
  calculations and their picking and recoil contribution. Those diagnostic
  omissions break the image or behavior. They give little reason to remove
  spinning treads. They do not isolate wheel cost or establish a safe
  triangle budget for other scenes.

At 1379 ms the same twelve seeded frames listed above matched exactly for GPU
terrain shadows and specialized treads. Both shared-context variants changed
134 of 15,552,000 pixels, at most 36 per frame. All variants preserved 3,462
outline IDs and 3,015 sampled muzzle positions with no measured drift. GPU
terrain shadows also matched exactly across twelve frames at 120000 ms with
model lighting at 125° azimuth and 65° elevation, vehicle self-shadows active
and terrain projection using the map sun. Aborted asset requests invalidated
captures and required retries.

### Frame dispatch, point picks and Pixi batches

On b830c51c4, uncapped Chrome Hellhole with full shadows and 3D at 1440×900 DPR 1,
the render worker spent 4.2% of its sampled time in model bounds accumulation and
12.8% idle. In 37 matched four-way cycles, posting a second complete frame early
gained 6.6% median throughput, reusing a per-instance click shape gained 4.8%, and
both gained 11.0%. The worker still computes the actual pose and current anchors.

Tank trap contact marks accounted for 1,800 Pixi batch entries in the test scene.
Retain only contiguous runs, and use an instanced rectangle draw for ordinary HP
bars. A short four-way test was noisy and did not establish individual gains for
these batches. Longer paired tests of both together gained 4.9% and 4.8% on top of
the first two changes. The first prototype omitted world tint. The second restored
Pixi tint composition and matched all pixels at 12 sampled ticks with a 1379 ms clock.

The complete change won 20/22 matched pairs at DPR 1 with a median 19.4% gain.
Each pair alternated the optimized and control paths in 32-frame blocks, measuring
the final 24 acknowledgement intervals. Mean enqueue-to-ack time fell from 31.4 to
26.4 ms. These are worker acknowledgements, not display refresh or GPU completions.
For implementation 144bd6c0a the same mixed run measured 6 ms average main-thread
frame.work, worker update 10.33 → 9.62 ms and present 3.76 → 3.24 ms. The 12 live
selection samples compared fully posed and cached bounds on the same frames.
Two of 3,213 center probes and 187 of 25,714 probes near an inside edge picked a
different unit or none. Preserve current anchors, selection eligibility and the exact
marquee path when revisiting this approximation.

At 2880×1800 physical pixels, two runs with early dispatch gained only 2.5% together
over 36 pairs and produced longer stalls. Holding both rendering optimizations fixed
and toggling pipelining alone cost 3.0% across 18 pairs. The 95th-percentile
completion interval rose from 59 to 79 ms.
At 1920×1080 pipelining alone gained 6.6% across 21 pairs and the 95th percentile
fell from 27.6 to 25.9 ms. Use the largest measured winning pixel count as a
conservative dispatch limit, with no resolution change. Retest before raising it.
Even with serial dispatch at 2880×1800, turning on both overlay batches gave only
2.8% median throughput gain in 36 pairs and made the slowest frames worse in both
runs. That version used normal Pixi graphics there. These switches change scheduling and packing
only, without simplifying geometry or dropping animation, shadows or overlays.

Repeat the complete comparison before extrapolating. At 1440×900 the second and
third runs gained 4.6% and 4.2%. Across all three runs the median paired gain was
9.5% (51/70 wins). Mean enqueue-to-ack fell from 26.8 to 24.8 ms. The pooled
95th-percentile completion interval rose from 21.8 to 27.2 ms, so average throughput
improved at a cost to consistency under uncapped load. At 2880×1800 the guarded
path gained 0.8% in 14 pairs, indistinguishable from noise. No speedup is claimed there.

### 4K tilted battlefield and frame dispatch

The original 35° camera drew 7680×4320 pixels for a 3840×2160 output.
Inverse-project the viewport, pad for filtering and interpolation, and render only
the enclosing region at native density. Keep the original grid and remap UVs.
Rebuilding the perspective mesh on the smaller rectangle moved triangle edges and
changed 15.4% of pixels in the prototype. Preserving the grid reduced that to
0.0166% across 12 deterministic 4K Hellhole frames (indices 131, 150, 170, 177,
235, 398, 438, 557, 576, 752, 829, 836 at 1379 ms). All 12 differ under exact
comparison. We accept the minor sampling differences from changing the texture
and its coordinates. Mean absolute channel change was 0.00176 on a 0–255 scale.
The center battle and viewport edges were visually checked.

On a4a084172, Apple M5 Pro, Chrome 159, uncapped fixed-roster Hellhole, 3D and
full shadows, 1920×1080 CSS at DPR 2, two sequential before/after runs measured
57.3 → 92.6 and 62.7 → 86.6 completed frames/s. A fence followed each final Pixi
submission and was polled without blocking at later frame starts. This excludes
display scanout. Ignore the first 12 samples. Worker start interval p95 fell
from 43.1 to 21.4 ms and 40.7 to 23.5 ms. These are 15–17 second live samples
with variable load. Neither reaches a sustained 120 FPS.

After cropping, alternating early dispatch and both overlay batches together in
48-frame blocks raised throughput from 88.5 to 92.9 worker starts/s. Interval
p95 rose from 16.2 to 20.1 ms and outstanding fences from 2.9 to 4.8. Keep the
overload drain and use the tested 4K pixel count as the new upper bound.
At 2880×1800 the same toggle raised worker starts/s from 78.7 to 95.6
and lowered interval p95 from 21.7 to 17.0 ms. The earlier large-surface
results above used the uncropped renderer.

Holding all three model atlas allocations at their largest observed size cut
size changes from 11 to 5 across about 1,100 frames per variant. Alternating
32-frame blocks measured 95.1 starts/s normally and 94.4 with retained sizes.
Do not retain the extra memory on this evidence. Both block experiments exclude
the first quarter of each block and alternate the order across adjacent pairs.

A separate prototype modified five vertex shaders to project directly onto the
screen, bypassing the intermediate texture at a fixed 35° angle. Alternating
32-frame blocks on top of the new dispatch policy measured 97.5 worker starts/s
versus 93.1 for the cropped texture. Interval p95 was 12.8 versus 15.5 ms.
Direct projection changed filtering and 27.8% of pixels in one 4K comparison
(index 177), and omitted the screen-space drag marquee. Treat these as exploratory
numbers. The small gain does not yet justify replacing the projection path.

### 4K model atlas packing and direct unit drawing

**Prefer mixed tile sizes for the next atlas test.** They won 36 of 37 matched
pairs. Direct unit drawing also looks promising, but it changed filtering and
overlap. Both prototypes target the same atlas work, so their gains cannot be added.

These experiments used `48ba491c8`, the cropped battlefield above, an Apple M5 Pro,
Chrome with ANGLE Metal, 1920×1080 CSS at DPR 2, experimental 3D graphics, full
shadows and uncapped `fixed-roster-hellhole-stream`. Runs were sequential. Background
load varied considerably. Compare within runs where possible. Frame intervals
measure time between render worker starts. GPU completions count final Pixi
fences polled without blocking on subsequent frames. Neither measures monitor
refresh. Live comparisons advance the simulation in wall time.

#### Packing at unchanged texel density

A separate 29-second readback sampled every 60th frame. Only 3.55% of pixels
had nonzero alpha across 4,207 sampled 320×320 tiles. The short initial sample
missed parts of the tank firing envelope. Across the longer sample, tank pixels
extended from x=46 to 284 and y=41 to 220 inclusive. Machine gunners touched all
four edges of their 192×192 tiles, so the prototypes left infantry alone. Exclude
readback from timing. Sampled extents cannot establish safe bounds for every pose.

The uniform grid used 256×224 cells. Mixed packing reserved separate rows of
272×224 cells for tanks and 144×144 cells for other vehicle-atlas units. Around
200 units used 7.0 instead of 20.7–21.0 megapixels. Both layouts retained model
antialiasing. This saves space independently of the earlier allocation reuse test.

| Layout | Median paired throughput gain | Wins | Worker starts/s, original → trial | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|
| Uniform | 4.65% | 6/10 | 43.9 → 45.5 | 54.7 → 72.0 | 126.9 → 123.0 |
| Mixed 1 | 16.75% | 11/11 | 39.0 → 45.9 | 79.2 → 56.5 | 137.4 → 125.2 |
| Mixed 2 | 19.07% | 11/12 | 48.7 → 56.8 | 46.3 → 31.8 | 102.8 → 87.5 |
| Mixed 3 | 18.84% | 14/14 | 60.2 → 72.6 | 38.9 → 32.0 | 91.5 → 66.5 |

Alternate original and trial in 48-frame blocks, reversing order for each pair.
Measure the last 36 intervals of each interior complete block. Only complete
pairs count toward wins and median gain. GPU work can spill into adjacent
blocks. Check rare units, deployment, attachments, muzzle flashes, damage,
lighting and self-shadows for clipping or leakage into neighboring cells.
Verify anchors and click bounds after changing the texture rectangle.

#### Drawing units into the battlefield

This prototype kept the tilted battlefield texture. It replaced the model color
atlases with three model-family passes sharing depth on Pixi’s current framebuffer.
The earlier direct projection experiment instead removed the battlefield texture.
The prototype approximated upright projection and draw order, omitted multisample
antialiasing (MSAA) and assumed at most 400 instances per family. The 12 fixed
captures exercised 257–316 active models total.

- Two 15-second direct runs recorded 76.8 and 82.9 GPU completions/s between
  original runs of 62.9 and 49.0. Discard the first 12 frames of each run.
- In 12-second controls, disabling only model MSAA in the original renderer gave
  48.3 and 91.8 completions/s. The adjacent direct runs gave 55.1 and 81.6,
  respectively. The ranking reversed, leaving the contribution of MSAA unresolved.
- The final 12-second sequence measured 88.4 → 113.5 → 67.5 completions/s for
  original → direct → original. Worker interval p99 was 54.1 → 21.4 → 84.5 ms.
  Do not extrapolate the best run to a sustained 120 FPS.

Using the same 12 fixed indices and 1379 ms clock as the battlefield crop, exact
RGBA comparison failed on every frame for both mixed packing and direct drawing.
Mixed packing changed 0.351% of pixels with mean absolute RGB channel error
0.068 out of 255. Direct drawing changed 8.78% with error 1.985. The uniform grid
did not receive a parity check. Revisit direct drawing against mixed packing
with equivalent antialiasing, projection, depth and overlay ordering, including
dense infantry and vehicle overlaps as seen at index 177.

#### Follow-up with production tile bounds and 4× MSAA

**Keep the packed atlas as the comparison baseline.** Restoring multisampling
and Pixi ordering removed the earlier direct prototype’s throughput advantage.
These follow-ups used the same 4K Hellhole workload, hardware and timing
definitions as above.

The production candidate at `96321d087` expanded tank tiles to 288×248 and
artillery to 192×184 after pose sweeps. It retained 144×144 cells for smaller
measured rigs, full 320×320 cells for unmeasured rigs and original grid spacing
for directional self-shadows. In the 48-frame block test, the control forced
grid layout during the first push of each page and restored the lighting flag
before drawing. Around 200 units averaged 20.80 → 8.35 megapixels per page.
Packing won all 15 pairs, with a median 19.06% throughput gain. Worker starts/s
rose from 64.65 to 76.77, p95 fell from 39.57 to 24.72 ms and p99 fell from
72.11 to 68.49 ms. The dynamic texture update at `655ef5b7d` reproduced all
12 packed candidate image hashes. Against the original grid, all 12 images
differed, with 0.352% of pixels changed and mean absolute RGB channel error
0.068 out of 255.

The ordered direct prototype (local `3afed04b4`, based on `653e9ccba`) applied
inverse tilt per vertex. It split model runs around overlapping Pixi drawables
and resolved each run’s multisampled surface at its position in the draw order.
Paged atlas fallback handled overflow, shot reveals, outlines, special effects
and model self-shadows. This removed the earlier fixed instance cap.

A second variant resolved color and depth once, then composited 3–21 regions
through a depth-range shader. One resolved depth can misrepresent mixed MSAA
coverage at intersecting silhouettes. Visual parity remains unproven for both
direct paths.

Six sequential 14-second runs followed the order below. Exclude the first 12
frames after instrumentation. GPU completions use final-context fences and
interval percentiles use worker start times.

| Run | GPU completions/s | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|
| Packed atlas | 57.28 | 11.6 | 45.16 | 99.01 |
| Ordered direct | 42.57 | 16.9 | 62.66 | 141.59 |
| Single depth resolve | 48.89 | 15.7 | 37.40 | 52.70 |
| Single depth resolve | 53.43 | 15.2 | 35.12 | 55.06 |
| Ordered direct | 37.35 | 22.65 | 52.58 | 136.00 |
| Packed atlas | 53.41 | 14.8 | 36.70 | 88.80 |

The single resolve improved p99 in both trials but did not establish a
throughput gain over packing. Revisit only with a way to preserve per-sample
coverage and reduce the cost of interleaving models with other drawables.
Do not use the earlier 113.5 completions/s as a quality-equivalent comparison.

### Shared battlefield depth for live 3D units

The working approach draws opaque model batches straight into Pixi's battlefield.
Give each model a slice of the existing depth buffer, then place each group of
intervening Pixi objects at the boundary between adjacent models. A marker costs
a batch break but avoids a separate color resolve. Keep the existing world-Y
sort and painter order for the intervening objects. A diagnostic on dc146c0cc
found 158 trench lips, 67 other intervening containers and no canopy sprites
across 20 samples. This workload cannot establish performance in dense forests.

In the earlier four-mode prototype on dc146c0cc, split direct rendering achieved
45.08 GPU completions/s. A shared 4× MSAA buffer resolved once achieved 71.70,
the packed control 80.23, and writing in place with a single sample 94.57.
Enabling 4× MSAA on the whole tilted battlefield in a separate trial yielded
75.00. Two fresh-browser trials per side averaged 78.4 packed and 90.1 in place.
A single resolved depth value cannot preserve per-sample coverage. Avoid repeating
the split or whole-sheet variants without a different approach to edge quality.

The replacement removes the three independent Three.js canvases, model color
atlases, tile packing and cross-context canvas transfers. Fades, glow, outlines
and shot reveals use individual, reusable Pixi targets so opacity and filters
operate on the whole body. Those draws still cost time. Normal rendering retains
the terrain shadow mask, optional sun self-shading, pose palettes, muzzle
projection and model-based picking. The classic sprite preference is separate.

Compared with 6c96e6f3d on the Apple M5 Pro in Chrome, uncapped full shadows,
fixed-roster-hellhole-stream, 1920×1080 CSS at DPR 2. Each row is a fresh browser,
run sequentially in table order. Exclude 12 initial instrumented frames. Count
signaled WebGL fences in the final context, with nonblocking polling and a flush
after submission. Percentiles measure worker start intervals in milliseconds.
These numbers describe pipelined capacity rather than displayed or input FPS.

| Trial | Seconds | Path | Fences/s | p50 | p95 | p99 |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| 1 | 20 | Packed | 75.20 | 11.20 | 23.27 | 64.57 |
| 2 | 20 | Direct | 76.24 | 11.90 | 21.29 | 39.90 |
| 3 | 20 | Direct | 85.10 | 10.00 | 22.00 | 37.70 |
| 4 | 20 | Packed | 61.10 | 15.20 | 20.20 | 57.18 |
| 5 | 15 | Direct | 65.52 | 14.00 | 22.89 | 49.87 |
| 6 | 15 | Packed | 56.94 | 14.10 | 44.85 | 81.47 |
| 7 | 15 | Packed | 59.44 | 15.70 | 22.66 | 51.83 |
| 8 | 15 | Direct | 67.87 | 13.60 | 21.62 | 42.57 |

Trials 5–8 reverse the order after reducing isolated shadow allocation and
correcting disciple health-bar placement. The direct advantage was 18% in
the first series and 15% in the second. The absolute rate varied considerably.
An earlier 12-second smoke run reached 124 completions/s but had a startup
WebGL error and did not reproduce. Clear Pixi's DOM unpack flags before
Three initializes its array and volume textures. Both series above used the
fix and had no sampled GL errors or failed or superseded presentations.
Flat and tilted cameras with and without vehicle self-shading, plus two cycles
of classic and model graphics, were exercised separately from the timing runs.

At fixed visual time 1379 ms, compare stream frame indices 131, 150, 170,
177, 235, 398, 438, 557, 576, 752, 829 and 836. Exact RGBA comparison failed
on all 12, as expected from replacing antialiased model tiles with native
single-sample geometry. Across 99,532,800 pixels, 7.72% changed, 1.54% differed
by more than 32 in any RGB channel, and mean absolute channel difference
was 0.984/255. At native scale, tank treads and small weapons have sharper
and more uneven edges. The final isolated shadow and health-bar corrections
reproduced all 12 direct PNGs byte for byte. This does not validate every
lighting or item combination or establish temporal stability during camera motion.

#### Local follow-up with the expanded death animations

Against 703f77814, the local replacement submits the death pose after setting
the current opacity. This keeps opaque poses in the regular group and composites
a fading body as a whole. Four more 15-second runs used the method above.

| Trial | Path | Fences/s | p50 | p95 | p99 |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Packed | 79.89 | 9.30 | 31.80 | 67.68 |
| 2 | Direct | 88.31 | 9.10 | 23.20 | 37.06 |
| 3 | Direct | 87.94 | 9.10 | 23.60 | 39.04 |
| 4 | Packed | 77.31 | 9.50 | 32.28 | 70.87 |

That is a 12.1% increase in mean throughput, with fewer long stalls. The mean
of the two run-level p99 intervals fell from 69.28 to 38.05 ms. This still
misses the sustained 120 Hz target. The test covers direct model rendering
within the existing tilted battlefield. Terrain, the final projection, HUD
and fog still use the existing presentation pipeline.
The same 12-frame exact comparison against 703f77814 changed 7.85% of pixels,
with a mean absolute RGB difference of 0.997/255. All 12 frames differ.
Fine edges, particularly tracks and weapons, show the change in sampling.

## Local experiment — project the world into the final framebuffer

Keep Three's direct 3D units, and apply the same ground projection at the end of
Pixi world vertex shaders. This skips writing and resampling the cropped battlefield
sheet (4360 × 2682 here). Tree cards remain upright. HUD, filter inputs and shadow
targets keep their own coordinate systems. This result does not require a port to Three.

Pinned main `2ac9965c3`, Chrome 159 on M5 Pro, 1920 × 1080 at DPR 2, uncapped
fixed-roster Hellhole with experimental graphics and full shadows. Four independent
12-second runs per version, ordered ABC CBA CBA ABC. Sample nonblocking WebGL fences
each worker frame, discard 12 initial frames, then average the four rates. P99 below
is the mean of run-level worker start interval percentiles, not display timing.

| Version | GPU completions/s by run | Mean | P99 ms |
| --- | --- | ---: | ---: |
| A main | 99.27, 74.70, 80.61, 79.55 | 83.53 | 62.2 |
| B direct units with sheet | 88.94, 85.23, 89.47, 85.83 | 87.37 | 37.5 |
| C direct units and projected world | 101.92, 97.94, 101.71, 96.28 | 99.46 | 33.6 |

Main varied substantially. For a more controlled comparison of B and C we also
switched the same renderer between them in 48-frame blocks for two 24-second
runs (BCCB then CBBC). Exclude boundary blocks and the first 11 frames per block.
C finished the measured frame intervals faster in 44 of 51 pairs, with median
throughput gains of 7.4% and 6.9%. Fences can cross block boundaries, so compare
elapsed times within pairs. The older 78.6/s baseline was main at `703f77814`.

Exact pixel parity fails as expected. At 12 deterministic 4K frames with visual time
1379 ms, mean absolute RGB error was 2.32/255 against A and 2.03/255 against B.
33.45% of pixels changed versus A, 0.82% by more than 64 in any channel.
Fine edges look sharper and can alias. Check moving foliage and viewport-edge
filters separately before shipping. Shader hooks depend on Pixi 8.19.0 internals.

## Dedicated Tiger shadow geometry

The projected terrain and flash masks share a 692-triangle Tiger proxy. Keep
its four parts attached to the chassis, hull, turret and recoiling gun. Keep
the visible model, picking and vehicle self-shadow geometry independent.
Other projected rig meshes weld coincident positions within each part at
compilation. The timing experiment measures these changes together.

On main `72c2d46d1` with the pintle gun, 12 fixed 4K Hellhole captures
(visual time 1379 ms, full shadows) differed intentionally in 0.1624% of
pixels. Mean absolute RGB error was 0.009/255. The largest aggregate crop
difference was near tanks in frame 829. A separate flat-ground silhouette
check across 12 light/pose combinations averaged 97.1% intersection over union.

In one uncapped 27-second 4K run on M5 Pro, alternate old/new/new/old in
60-frame blocks, exclude the first pair and incomplete pairs, and discard 12
frames after each switch. The new masks won 13 of 21 pairs by worker start
interval, with median throughput gain 5.2%. P99 worker start interval fell
from 23.1 to 14.8 ms. Fences can cross block boundaries. Earlier runs on
`1d34990c6` ranged from +0.9% under CPU contention to +23.4% with a longer
GPU queue. Use paired timings and report background load when repeating.

## Three.js-only render worker experiment (local, 9ac97bb9f)

Keep the hybrid renderer. At 4K the replacement completed 7.3% fewer frames per
second, increased the P99 frame interval by 24% and added code. This result applies
to retaining our existing display API while replacing its implementation.

The local experiment replaced the entire battlefield worker backend,
including 2D terrain, trees, fog, effects, text, masks, paths, overlays and 3D models.
Loaded modules confirmed Three r187 and no Pixi library on the candidate. The baseline
worker used Pixi 8.19.0 and Three. Both kept the same game presentation code, 30 layers,
35-degree camera and model resolution. The DOM HUD stayed unchanged.

We removed cross-library WebGL state handoffs, private Pixi hooks and the separate
world projection helper. The cost was 1,115 lines across five new modules and **802
net additional client lines**. The prototype had to implement the display tree, batching, drawing, filters
and resource management behind a Pixi-shaped API. The first pass stalled in buffer
uploads. Rotating reusable geometry pages recovered much of the lost throughput.
These results include that optimization.

Six pairs of serial, order-balanced 12-second `fixed-roster-hellhole-stream` runs in
uncapped Chrome on Apple M5 Pro used full shadows, experimental graphics and
1920 × 1080 at DPR 2 (3840 × 2160). We sampled nonblocking GPU fences at worker
frame starts, discarded the first 12 frames and averaged per-run statistics.
Fence throughput measures completed GPU work. Display refresh and input latency
require separate measurements.

| Metric | Main | Three only |
| --- | ---: | ---: |
| GPU completions/s | 92.57 | 85.84 |
| Median worker start interval (ms) | 10.52 | 11.33 |
| P99 worker start interval (ms) | 17.38 | 21.58 |
| Mean worker render time including submission (ms) | 9.89 | 10.68 |
| Mean outstanding fences at frame start | 1.06 | 2.46 |

Paired rates in order (main / candidate) were 101.15 / 94.45, 90.51 / 92.22,
93.22 / 84.66, 91.52 / 77.08, 83.68 / 82.54 and 95.33 / 84.10.
No failed or superseded presentations. The candidate trailed in five pairs and
had worse P99 intervals in all six. Run variance limits precision.

Exact parity failed. Across 12 deterministic UHD frames at visual time 1379 ms,
4.59% of pixels differed, mean absolute RGB channel error was 0.0207 on a 255 scale,
and 0.00119% of pixels changed by more than 32 in any RGB channel. Ticks were
131, 150, 170, 177, 235, 398, 438, 557, 576, 752, 829 and 836. A normal AI match
also rendered. Blur, joins and filtering are approximate. Rare UI states, all
graphics modes and long-session resource lifetime remain unverified.

The isolated shoreline check needed the current fragment entry point and a
camera over water. Both backends differ from the historical shader at 4c429b3d2.
With the current shader, all 12 main vs Three captures matched exactly in RGB
across 21 million pixels at DPR 1 and 2.

Revisit if the presentation code can emit a smaller set of native draw commands
and retire display-tree behavior. Count the replacement code and benchmark the
whole worker with effects enabled before attributing savings to removing a library.

## GPU-resident instance streams and vehicle palettes

At 81d6c219f the hybrid renderer already retains geometry, infantry clips and
static terrain resources. We tested the remaining per-frame uploads in the
fixed-roster Hellhole stream at 3840 × 2160 with experimental graphics and
full shadows. Each trial used six serial, order-balanced pairs of separate
12-second uncapped Chrome runs on Apple M5 Pro. Rates count completed GPU
fences. P99 measures the interval between worker render starts. Both prototypes
matched the baseline exactly on the same 12 deterministic UHD samples.

1. Share projection data across material batches with identical rosters,
   share infantry matrices within each mask and send only the changed span
   of live attributes. Attribute subuploads fell from 1,107 to 310 calls/frame.
   Throughput was essentially flat at 106.29 → 105.85 completions/s.
2. Also grow vehicle pose textures by observed occupancy, skip unchanged shadow,
   flash and health-bar instance uploads, and republish Pixi buffers on length
   changes. Throughput rose 110.39 → 114.27 completions/s (+3.52%), with
   P99 falling 14.42 → 13.50 ms. All six pairs favored the prototype on both.
   The first four pairs alone gained 3.70%. After local cleanup the last two
   pairs used a different static server binary on both arms with the same
   offline stream. This comparison measures the combined changes. It does
   not isolate the contribution of palette sizing.

Separate 120-frame upload traces estimated 7.43 → 3.59 → 1.75 MB/frame for
typed buffers plus vehicle pose textures. Submitted data volume does not
measure GPU memory bandwidth. Instanced draws still processed around 19 million
vertex/index references per frame across passes. The CPU still calculates live
transforms and compares them with retained copies. This tests upload avoidance
and sharing, leaving GPU-side simulation and draw generation untested.

## Rocket Truck instancing

Rocket Trucks now share draws for identical boxes and cylinders with the
same material. The 368 meshes use at most 69 batches per page. Each copy
keeps its own matrix, visibility, color and destination tile.

On the expanded Hellhole stream, four 12-second uncapped 4K runs alternated
candidate (3003070c7), baseline (450b9c364), baseline and candidate. Chrome
159 on M5 Pro used 1920 × 1080 at DPR 2, experimental graphics and full
shadows. After discarding the first 12 frames, nonblocking GPU fences
measured 48.71, 37.90, 38.99 and 48.82 completions/s respectively (+26.8%
on average). Mean p95 time between worker starts fell from 30.58 to 23.82 ms.
All 12 deterministic UHD captures matched exactly (seed `rocket-palette`).

An earlier vehicle palette prototype changed a few body pixels. Combining
terrain casters also changed overlapping impact flashes because each mask
write replaces the previous opacity. Keep a separate shadow key per source
part and page until batching preserves that order.

### Rocket Truck shadows

The sunlight mask writes solid coverage, so identical shapes can share a
draw across model pages. The flash pass still visits each part in its
original order using row indices into those shared buffers. Within the
frame it reuses light projections at matching ground coordinates.

Four order-balanced pairs on the same 4K setup above compared fe7e1e32f
with cac132422. Nonblocking GPU fence throughput rose from 48.14 to 52.58
completions/s (+9.2%). Mean p95 worker start interval fell from 24.08 to
22.31 ms. All four pairs improved. A separate instrumented comparison
measured 2,928 versus 1,685 WebGL draws per frame across the whole scene.
Twelve deterministic frames matched exactly (seed `rocket-shadows`).

## Animated Steel Mines and Pump Jacks

At `eb4d7130d`, the original Hellhole profile measured 4.2 ms average
main-thread frame work and 8 ms p95. It contained no saturated perimeter
economy. Compare the following tests separately. The render change is
`d02c304fd`. All throughput numbers count full-frame WebGL fences polled
without blocking on an M5 Pro at 1440 × 900 CSS pixels, DPR 2.

- **Paused Classic at tick 9466.** Six depots, 150 supply, 68 active mines,
  18 active pumps. At 1× centered on (736, 576), 22 extractors needed
  body slots instead of 86. The shared vehicle and building pass used two
  pages instead of three. A page with both kinds and visible debris used
  four extractor batches instead of 17. Seven-second runs in candidate,
  baseline, baseline, candidate order measured 242.95, 243.94, 229.24 and
  260.68 completions/s. The two-run means rose from 236.59 to 251.82/s.
  Worker update medians in run order were 2.7, 2.8, 3.0 and 2.7 ms. Present
  medians were 0.6, 0.7, 0.8 and 0.6 ms. Panning away for over 60 frames
  and back recovered all visible textures, including at full zoom-out.
- **Hellhole with 90 active extractors.** Two baseline runs bracketing two
  candidate runs measured 81.85, 83.86, 80.60 and 64.57 completions/s over
  7.5 seconds each. Concurrent builds made this too variable to infer a
  general speedup. A separate experiment using smaller 112-pixel extractor
  pages gave little benefit at full zoom-out, so retain 192-pixel cells.

The requested visual tolerance allowed small differences from batching
and tile reassignment. Twelve deterministic Hellhole frames at 1440 × 900,
DPR 1, visual time 120000 ms and seed `six-saturated` differed at 4,141 of
15,552,000 pixels (0.0266%). Mean absolute RGB error was 0.000854 on the
0–255 scale. Animation timing and geometry were unchanged.

## Late-game Eco AI replays at 4K

Compare stock `c87cb7ca8` with renderer commit `2a3ad7045` on that
revision. These are match replays, separate
from [fixed-roster Hellhole](design/client-stress-tests.md). Headless Chrome
on an M5 Pro ran 12-minute recordings at 1×, 1920 × 1080 CSS pixels, DPR 2.
Afrika used four Eco AIs, player 1 vision and the mean position of that
player’s tanks at maximum zoom-out (0.679×). The Classic control used
all-player vision at 0.60×. Compare builds within each row.

The table gives uncapped render-worker throughput and p95 frame intervals
during minutes 8–12 of one uninterrupted run per build. The final column
shows the share of candidate intervals exceeding the 120 FPS budget of 8.33 ms.

| Replay | FPS, stock → candidate | p95 ms, stock → candidate | Over budget |
| --- | ---: | ---: | ---: |
| Afrika 2v2, seed 7 | 61.6 → 111.3 | 22.7 → 13.3 | 55.4% |
| Afrika 2v2, seed 19 | 71.9 → 121.5 | 19.4 → 12.4 | 38.2% |
| Classic 1v1, seed 7 | 92.9 → 145.8 | 14.6 → 9.3 | 13.8% |

Reversing run order on Afrika seed 7 reproduced 61.8 → 110.6 FPS.
Late gaps over 33.3 ms fell from 249 to nine in the first pair. Early
pacing regressed on one measure. In the first four minutes, intervals
over 8.33 ms rose from 0.34% to 2.36%. All 174 deterministic 4K frame
comparisons matched exactly.

On the busy seed 7 stretch around 9:44–10:35, overlapping host and worker
preparation and clipping tank tracks alone reached about 65 FPS. The
broader build also batched model work, reused building textures, skipped
redundant scene updates and limited GPU backlog. Two runs per build
in stock, candidate, candidate, stock order with per-frame WebGL fences
confirmed 49.8 → 89.4 GPU completions/s. This excludes display scanout
and input latency. Both builds logged duplicate cancellation errors on
the initial seek in short tests. Uninterrupted runs were clean.

**Profile both population and motion.** In a fixed view with identical
on-screen entity IDs (76 on average), switching vision raised the active
population from 449 to 646 and cut throughput from 108 to 91 FPS. Fog
also changed, so this does not isolate the cost of off-camera entities.
Panning continuously with nearly unchanged on-screen counts cost another
1.6–1.8 ms per frame in separate tests. Check Pixi transforms and click
outline projection while preserving off-camera shadows and picking.
The custom trench batch saved only 0.11–0.12 ms in submission and depends
on Pixi 8.19 internals. Recheck its value when upgrading Pixi.

## Do not repeat these mistakes

- Do not treat full SVG source parts or bindings as live PNG-route work.
- Do not claim covered SVG parts are drawn behind PNG sprites; inspect cached route coverage and
  uncovered steps first.
- Do not infer a per-kind hotspot from shared `sampleRigAnimationInto` flame-graph frames. Add
  bounded per-kind measurements or controlled ablations.
- Do not recommend retained HP geometry solely because clear counters are large; the measured full
  frame result already failed.
- Do not call simple wrapper flattening "baking" or assume it materially reduces Pixi traversal.
- Do not present server fog throughput as client render throughput.
- Do not lead with texture compression, DPR reduction, or viewport reduction for steady-state FPS
  while the resolution matrix remains flat.
- Do not add inclusive flame-graph percentages, nested phase timings, and self time as if they were
  disjoint.
- Do not accept background-tab, unfocused-window, cold-load, or browser-throttled runs. The valid
  workload requires an uninterrupted visible and focused tab after warmup.
- Do not improve the benchmark by reducing entity reconciliation, fog, animation, or overlay
  cadence, presenting stale state, or moving unaccounted work outside the measured frame.

Deliberate lower-fidelity art is different from stale presentation. A simplified sprite or
zoom-selected LOD can still be chosen and positioned every frame from current state.

## Reasonable next experiments

Prioritize experiments by their measured complete-frame ceiling, not by alarming source counts.

1. Reconstruct the accepted shared-preparation design on current main and repeat the five-sample
   comparison.
2. Add bounded per-kind counters/timers around selected stage sampling, PNG/SVG instance update, and
   resident/visible Pixi children. This is required before naming the worst unit kind.
3. Prototype a true unchanged-pose fast path. Continue updating the entity's outer position every
   frame, but bypass selected internal stage sampling only when every pose-relevant input is equal.
4. If reduced fidelity is acceptable, test a genuinely low-piece tank or command-car route. A useful
   prototype collapses actual child sprites/parts; it does not merely remove a wrapper.
5. Consider one-sprite idle/deployed poses or a current-state zoom LOD for complex units. Keep
   facing, position, selection, HP, and gameplay feedback current every frame.
6. Reprofile before spending a phase on dirty-row fog, empty-overlay guards, or other sub-millisecond
   work.

Every accepted rendering optimization should record the base/head commits, complete `frame.work`,
renderer update/present, the directly targeted phase/counters, repeated-run method, and any explicit
fidelity tradeoff. Preserve rejected results here so a later agent does not rediscover them from
scratch.
