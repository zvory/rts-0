# Client renderer performance

## Before proposing optimization phases

1. Use a clean worktree based on current `origin/main`. Run
   `node scripts/client-flamegraph.mjs --preview` from the repository root. Inspect the PNG
   with image tools alongside the ranked JSON and the harness frame-budget summary.
2. Read the hottest functions and the relevant [prior experiments](client-performance-optimization-lessons.md).
   For models, check the [Hellhole 3D unit experiments](client-performance-optimization-lessons.md#hellhole-3d-unit-experiments)
   for prior ablations, repeated comparisons and remaining CPU work.
   Base phases on current measurements. Follow the [benchmark contract](design/client-stress-tests.md).
3. Use `fixed-roster-hellhole-stream` as the only fixed-roster client renderer benchmark.
   Compare [fight, pan and jump timings](design/client-stress-tests.md#camera-route-and-timing)
   separately so faster views cannot hide a regression during movement.
   Report production-hardware evidence separately. Do not add a competing supply fixture.
   The 240 FPS (4.17 ms) reference-machine target estimates headroom for about 60 FPS on
   hardware with one quarter of the performance.

## Before claiming a speedup

Preserve state, timing and pixels on every frame. Exact caching, batching, culling and
redundant-work removal are valid. Do not reduce presentation cadence or fidelity, update
entities, fog, animations or overlays less often, present stale state, or split a logical
frame across frames. Account for the scheduling impact of any main-thread work moved outside
the measured frame.

For rendering optimizations, randomly sample at least 12 deterministic ticks. Capture each
tick before and after with identical simulation state, viewport, DPR, render clock and ready
assets. Compare decoded pixels exactly. Fail on any changed pixel unless the visual change is
intentional, reviewed and documented. See [fixed-step capture](interact-cli.md#fixed-step-capture)
and [media comparison](interact-cli.md#media-finishing-and-artifact-recovery).
