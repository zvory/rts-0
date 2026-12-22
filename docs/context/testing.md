# Capsule: testing

Use for tests, CI/hooks, or focused verification.

## Look up by task
[Testing contracts](../design/testing.md) cover scripted self-play (§9), dev scenarios (§10),
suite selection (§11), PR CI (§12) and the doc drift sweeper (§13).

## Suites
- `node tests/server_integration.mjs` — full server pipeline; needs a running server.
- `node tests/regression.mjs` — hardening/DoS/robustness guards; needs a running server.
- `node tests/ai_integration.mjs` — dep-free AI opponent lobby flow; needs a running server.
- `node tests/lab_mortar_regression.mjs` — mortar event regression; needs a server.
- `node tests/minimap_input_contracts.mjs` — minimap/router pointer-lock contracts.
- Interact commands, dependencies, architecture/lane checks, and canary ownership modes are
  in `docs/interact-cli.md`.
- `tests/run-all.sh --only-rust` — architecture policy plus Rust nextest and lint only.
- `tests/run-all.sh --only-rust-checks` — policy plus lint, without nextest.
- `RTS_NEXTEST_PARTITION=slice:1/2 tests/run-all.sh --only-nextest` — one CI partition.
- `tests/run-all.sh --only-live-node` — JS contracts plus live Node API suites only.
- `tests/run-all.sh --only-browser` — browser smoke plus configured tri-state browser suites only.
- `tests/run-all.sh --only-browser-scenarios=smoke,phase-0.5` — browser shard.
- `cargo nextest run --config-file .config/nextest.toml --manifest-path server/Cargo.toml --profile
  default` — sim behavior plus fast scripted self-play; no server needed.
- `RTS_FULL_AI_TESTS=1 cargo nextest run --config-file .config/nextest.toml --manifest-path
  server/Cargo.toml --profile default` — long AI self-play/simulation coverage.
- `tests/run-all.sh --full-ai` — full orchestrator plus long AI coverage.
- `node tests/select-suites.mjs --from=<base-ref>` — suites.
- `node scripts/check-docs-health.mjs` — docs map, capsule cap, and Markdown links.
- `node scripts/check-wiki.mjs` — wiki route hardening, generated stats, and faction catalog
  parity.
- Canonical client CPU flame graph: `node scripts/client-flamegraph.mjs --preview`.
- `node scripts/check-source-file-sizes.mjs` — enforce the 1500-line source cap.
- `node scripts/check-crate-boundaries.mjs` — enforce crate direction.
- `cargo run --manifest-path server/Cargo.toml -p rts-archcheck -- check-sim-architecture` —
  enforce `rts-sim::game` internal architecture ratchets.

## Invariants
- The required PR gate is `./tests/run-all.sh` in `Main test gate`. Split CI covers server build,
  Rust policy/lint plus complementary nextest partitions, live Node, and complementary browser
  smoke/tri-state shards; docs-only still runs cheap policy checks.
- `tests/run-all.sh` requires nextest and gives an install hint.
- Live Node suites need a server. Use `tests/run-all.sh`, or start `cd server && cargo run` first.
- Installed hooks run staged whitespace checks, excluding `playtest_notes.md`, plus docs health.
  They do not run `tests/run-all.sh`; GitHub Actions owns the full-suite gate.
- `agent-pr.sh` skips review for pure `.md` diffs and otherwise formats touched Rust.
  Patch notes use a local outbox and require user approval.
- Root npm tools require Node 22.18+ and run `scripts/ensure-node-deps.sh` for shared dependencies.
- Local `tests/run-all.sh` uses per-worktree Cargo target dirs under `/tmp/rts-cargo-target/`.
  Override with `CARGO_TARGET_DIR` only when a task needs a specific target location.
- Skip only when `tests/select-suites.mjs` maps changed files away from the suite.
- Media CI selection: design §12; local opt-out is `RTS_RUN_MEDIA_TESTS=0`.

## Self-play failure protocol
For unclear failures inspect `summary.log`, `diagnostic.json` and `replay.json` under
`target/selfplay-failures/`. For playback use a private port, the same Cargo target and
`/?replayArtifact=<artifact_name>`. Only open the user's browser on explicit request.
See [live demos](../visual-delivery.md#live-game-links) for release setup.

## Dev scenarios
Use Interact `dev-scenario` for no-fog watcher captures. Read `/dev/scenarios` on the local
server for launch options.

The scenario index owns the current URL shapes and ids. Scenario setup remains server-side under
`server/crates/sim/src/game/setup/dev_scenarios.rs`; do not expose arbitrary spawning or map editing
through client commands.

## Cross-capsule triggers
- Touching client rendering, input, HUD, or lobby tests → [client-ui.md](client-ui.md).
- Touching message shapes or snapshot/event fields → [protocol.md](protocol.md).
- Touching sim behavior, AI, pathing, combat, or dev-scenario setup → [server-sim.md](server-sim.md).
- Touching deployment, hooks, or CI recovery guidance → [deployment.md](deployment.md) and
  [docs/pr-first-workflow.md](../pr-first-workflow.md).
