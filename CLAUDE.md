# Repository guidance

This is a server-authoritative Bewegungskrieg game. The Rust server in `server/` owns the 30 Hz
simulation and serves the plain JavaScript/PixiJS client in `client/`. Clients send commands; the
server sends per-player, fog-filtered snapshots.

This is a pre-alpha game: prioritize strong architectural foundations and moving fast; breaking changes are acceptable, and backward compatibility or careful migrations are not required.

Desktop UI is the product target. Phone support exists only for remote debugging and inspection; mobile gameplay is unsupported.

## Start with relevant context

Read the smallest relevant capsule in `docs/context/` before exploring broadly. The index covers
server simulation, client UI, protocol, balance, testing, deployment, planning, and match history:
`docs/context/README.md`.

When changing a cross-file contract, read and update its source-of-truth file in `docs/design/`.
This applies to the wire protocol, `Game` API seam, balance mirror, fog rules, and hardening surface.
Refresh a capsule's section pointers when the design document's structure changes.

## Scope and evidence

- For requests to investigate, review, audit, scout, or confirm, inspect and report. Keep the pass
  read-only unless the user also requests a change.
- Sprite generation and visual-review requests stay local: prepare candidates, focused checks,
  and a playable Lab link, but do not create a PR, push, arm auto-merge, or merge merely to ask
  for appearance review. Run the PR delivery workflow only when the user requests integration.
  This exception overrides the general build/change/fix delivery rules below.
- A request to build, change, or fix authorizes the complete normal delivery workflow: make the
  in-scope edits, run focused non-destructive validation, commit and push the task branch, open an
  owned PR, arm auto-merge, and wait for the PR to merge.
- Base claims about current gameplay, balance, deployments, CI, PRs, and merged state on current
  repository, runtime, Git, GitHub, or Fly evidence rather than agent memory.
- Require confirmation for destructive actions, direct pushes to `main`, or material scope
  expansion. Normal task-branch pushes, owned PR creation, and auto-merge do not require a separate
  request or confirmation.
- This repository's authorization rules override generic skill requirements to seek approval before editing.

## Editing and Git workflow

Read-only inspection may use the current checkout. Before editing, work in a clean task-specific
worktree based on current `origin/main`; parallel writers must use separate worktrees and branches.

```bash
git rev-parse --show-toplevel
git branch --show-current
git status --short
mkdir -p /tmp/rts-worktrees
git fetch origin main
git worktree add /tmp/rts-worktrees/<task> -b zvorygin/<task> origin/main
```

- Branch names start with `zvorygin/`. Edit only the assigned worktree and coordinate ownership of
  shared contracts, generated files, and design documents.
- Preserve unrelated user changes. Ignore a dirty `playtest_notes.md`; never edit, stage, revert, or
  otherwise manage it.
- Stage and commit only task files. Use a clear commit subject and add a body for gameplay impact,
  contract changes, testing nuance, or non-obvious reasoning.
- Use focused local checks during development. GitHub's `Main test gate` is the authoritative full
  suite for PR delivery.
- For every requested build, change, or fix, run
  `scripts/agent-pr.sh --verification "focused check command(s) passed"`, then
  `scripts/wait-pr.sh <pr>`. Completion means the PR merged and its head is reachable from
  `origin/main`, or a reported blocker identifies the exact failed check, conflict, API failure, or
  human decision needed.
- Let `scripts/wait-pr.sh` exclusively own routine PR polling. Do not add separate GitHub polling
  or repetitive pending-status updates. If monitoring must continue while the main agent handles
  other work, delegate the waiter to a sub-agent with minimal context rather than the full
  conversation history. Report only completion, an actionable failure, or a user-requested status.
- See `docs/pr-first-workflow.md` for recovery, serial phases, PR audits, and exceptional workflows.

## Focused commands

```bash
# Run the server and client
cd server && cargo run

# Build, lint, and check the simulation seam
cd server && cargo build && cargo clippy
cargo run --manifest-path server/Cargo.toml -p rts-archcheck -- check-sim-architecture

# Live Node suites require a running server on the runner's private port
node tests/server_integration.mjs
node tests/regression.mjs
node tests/ai_integration.mjs
tests/run-all.sh --no-rust

# Simulation and scripted self-play; no running server required
cargo nextest run --config-file .config/nextest.toml --manifest-path server/Cargo.toml --profile default
```

Choose the smallest check that covers the changed area. There is no JavaScript build step; PixiJS
is loaded from the CDN, and `cargo run` from `server/` serves the client.

## Contract invariants

- **Wire protocol is mirrored.** `server/crates/protocol/src/lib.rs` ⇄ `server/src/protocol.rs`
  ⇄ `client/src/protocol.js` must agree on every tag, field name, and shape. Change them together
  (and `docs/design/protocol.md`).
- **Balance is mirrored.** `server/crates/rules/src/balance.rs` is authoritative;
  `server/src/config.rs` is a compatibility shim; `client/src/config.js` mirrors the
  UI/render/fog subset (costs, supply, sight, sizes). Change the authoritative Rust values and
  client mirror together.
- **The `Game` API is the seam.** `lobby.rs`/`main.rs` touch the simulation only through the public
  API in `game/mod.rs` (documented in `docs/design/server-sim.md`). Keep the signatures stable; if
  you must change one, update the doc and all callers.
- **`Game::tick()` must be panic-free.** No `unwrap()`/`expect()`/unchecked indexing on the tick
  path; treat stale ids as no-ops. Use checked arithmetic on anything derived from client input
  (a panic kills the whole room task).
- **Fog is authoritative and cheat-proof.** Anything sent per-player — entity views, `target_id`
  tracers, death/positional events — must be gated on visibility/ownership. Never send a player an
  entity or position they can't see.
- **Clients are untrusted.** Validate and bound everything from the wire: command unit lists are
  deduped + capped (`MAX_UNITS_PER_COMMAND`), WebSocket frames are size-limited, placement coords
  are range/overflow-checked. See `docs/design/hardening.md`.
- **Match history is server-only and env-gated.** Only the server writes the `matches` table, and
  only when `RTS_RECORD_MATCHES` is truthy (so local `cargo run` reads but never writes). Detached
  write on `end_match` — never block the room task on the DB. See
  `docs/design/match-history.md`.

## Code conventions

- **Rust:** edition 2021; the owned-PR lifecycle formats only branch-touched Rust files with the
  pinned toolchain. Keep warnings low. Prefer small pure helpers in
  `game/services/`. `systems.rs` is the thin orchestrator that calls services in order. The room
  task is the single owner of its `Game` — no locks around it. Don't panic on the network or tick
  paths; handle errors and keep the room alive.
- **JS:** ES2020 modules, no framework, one small class per file (see
  `docs/design/client-ui.md`). Modules receive their collaborators via **dependency injection**
  from `main.js`; they do **not**
  cross-import each other (only `protocol.js`/`config.js`). PixiJS is the global `PIXI` (v7) — do
  not `import` it.
- **Client teardown:** any module that holds DOM/window listeners or GPU resources must implement
  `destroy()`. `Match.destroy()` calls it on every module between matches — omitting it leaks
  listeners/WebGL contexts across rematches.
- **Coordinates:** world pixels on the wire everywhere; tiles only where a field name ends in
  `Tile`.

## Specialized workflows

- Generated directional unit art: first render a posed 3D model/mannequin with
  `scripts/art/render-unit-pose-guide.mjs`; use it as the primary pose/camera reference
  and existing art as the secondary character/style reference. For new families, start with
  N/E/S/W in two user-selected key poses (normally relaxed idle and one run frame): one
  eight-cell candidate seed, not complete animation sets in NE/SW first. Play the model
  animation and let the user choose phases before generating additional sprite frames.
  After seed approval, expand in coherent sheets while retaining the approved cardinal seed.
  Follow the [cardinal-seed workflow](docs/design/unit-sprite-generation.md#cardinal-seed-and-incremental-expansion).
  This reduces design drift but does not establish consistency or visual approval. Follow
  the reproducible [pose-guide method](docs/design/unit-pose-guides.md) and
  [directional sheet guidance](docs/design/unit-sprite-generation.md#geometry-guided-generation).
  Use that same model as the source of physical scale, attachment pivots and simplified
  shadow boxes. Calibrate generated views against a named, stable body feature rather than
  their whole outlines; review heading changes at a fixed world anchor and camera. Follow
  [shared-model size and shadows](docs/design/unit-pose-guides.md#shared-model-size-and-shadows).
  Verify humanoid scale estimators with labeled crown/pelvis/sole body landmarks and inspect
  their selected-pixel overlays; exclude weapons and fringe. Compare each phase numerically
  with adjacent approved views after matching-model projection correction, report uncertainty,
  and review at one fixed world anchor. Estimator thresholds never grant visual approval.
  Check shadows from the same simplified model early, with idle/run/combat side by side.
  For upright infantry, lock the visible sprite bottom to the selection-oval bottom using
  renderer-owned offsets; keep the authoritative position and selection circle fixed.
  Apply final sprite registration to the shadow proxy too, and do not add per-foot circles
  to conceal a grounding mismatch.
- Generated building art: follow [the building sprite workflow](docs/design/building-sprite-generation.md).
  Use an editable model and grid-aligned guide, natural materials with magenta designated paint
  on transparency, registered model shadows/contact supports, and terrain integration reviewed
  in actual game screenshots on grass and sand. Replace old background-key/whole-white recipes;
  preserve exact historical sources and prompts as provenance.
- Generated sprites: only the user may approve appearance. Agents may reject candidates for
  defects but must never grant visual approval. Keep fresh generations labeled candidates;
  the declared cardinal/two-pose seed is a candidate sheet, and obtain explicit user visual
  approval before calling it approved, expanding it into further headings/phases, or selecting
  it for live rendering. Automated checks, agent review and passing or merged PRs do not constitute visual approval. Follow
  [the sprite workflow](docs/design/unit-sprite-generation.md#user-only-visual-approval).
  This appearance gate does not require additional permission for routine code or documentation PRs.
- Generated sound effects: follow [the sound provenance policy](docs/sound/REVIEW_PROCESS.md#generated-sound-provenance-required).
  Save each candidate's exact prompt, API/model or generator, settings, invocation, and processing
  history alongside its audio before review; preserve matching provenance when integrating it.

- To record a minimap video of a selected replay, use `node scripts/record-minimap.mjs <match-id> <output.webm>`; see `scripts/minimap-webm/README.md` for server selection, setup, and re-encoding.

- Never use the in-app browser skill.
- Inspect generated screenshots with image tools. Never open images or previews in the user's
  browser unless explicitly requested.
- For player-facing gameplay or presentation changes, stage concise factual Discord copy before
  `agent-pr.sh`: `node scripts/patch-note-outbox.mjs stage --change "<player-facing change>"`.
  Repeat `--change` as useful; for visual comparisons add matching Interact PNG paths or preview
  URLs with `--before <png> --after <png>`. Staging is optional when no player-facing note is useful
  or the user asks to omit it. Patch-note delivery is opt-in: after the PR is merged, tell the user
  what is staged and ask whether it should be sent. Do not invoke `patch-note-outbox.mjs deliver`
  without explicit user approval. Delivery remains best-effort and must never block completion.
- New units: complete Phase 0 and Phase 1 (unit brief and rules/balance specification) before
  implementation. Until the user explicitly authorizes implementation, edit only planning,
  checklist, and design documents.
- Deployed behavior: use the `fly-logs` skill early for beta/mainline differences, WebSocket or lobby
  failures, match history, crashes, restarts, and performance spikes.
- Planned implementation phases: use the `phase-runner` skill only for an existing phase file.
- Pre-alpha/prototype plans: keep expensive-to-reverse architecture and authority/security on the
  critical path. Let actual scope determine the phase count, use playtests or measured checkpoints
  where they reduce risk, and keep speculative hardening/content in a deferred backlog.
- Client performance planning: before proposing browser optimization phases, run
  `node scripts/client-flamegraph.mjs --preview` from a clean worktree on current `origin/main`.
  Inspect the returned PNG and ranked JSON together with the harness frame-budget summary, then
  read the hottest functions before writing phases. Use `fixed-roster-hellhole-stream` as the sole
  fixed-roster client renderer benchmark. Treat production-hardware claims as separate evidence
  rather than adding a competing checked-in supply fixture. The 240 FPS/4.17 ms reference-machine target is a
  headroom proxy for roughly 60 FPS on hardware with one quarter of the performance, not a license
  to reduce presentation fidelity or cadence. Do not claim progress by reconciling entities, fog,
  animation, or overlays less often; intentionally presenting stale state; staggering one logical
  frame across multiple frames; or moving main-thread work outside the measured frame without
  accounting for its scheduling impact. Exact caching, batching, culling, or redundant-work
  elimination is valid only when every frame keeps the same state, timing semantics, and pixels.
- Rendering optimization parity: sample at least 12 randomly selected deterministic ticks and
  capture each tick before and after with identical state, viewport, DPR, render clock, and ready
  assets. Compare decoded pixels exactly; any changed pixel must fail the check unless the visual
  change is intentional, reviewed, and documented.
- Testing and self-play: follow `docs/context/testing.md`, including its replay-inspection workflow.
  For a user-requested live AI-vs-AI demo, run the matchup setup and local server with `--release`
  so debug-only simulation invariants do not interrupt play; use a replay only when requested or
  when the release match cannot run.
- Local visual delivery: check Tailscale availability once with a bounded
  `tailscale status --json` call (two-second timeout). If the CLI is missing, the daemon is
  unreachable, the status is invalid, or it is not running with a usable Tailnet address, use
  normal image/video display or attachment and local artifact links immediately. Do not install,
  authenticate, retry, or troubleshoot Tailscale unless the user asks. `scripts/tailnet-preview`
  and Interact do this check automatically and return a local copy when unavailable; use that
  result without probing again. For local interactive pages without Tailscale, share localhost.
  The Tailnet-only rules below apply only when Tailscale is available.
- Preview power and cleanup: prefer screenshots, recordings, and local artifact links when they
  satisfy the request. A request to inspect or capture a visual does not authorize a persistent
  server. Start a server that outlives the task only when the user explicitly requests a live link
  or continued availability. Reuse a suitable existing listener before starting another one.
  Do not create login items, persistent LaunchAgent/LaunchDaemon files, automatic restart jobs,
  or sleep-prevention assertions (including `caffeinate`) unless the user explicitly requests that
  behavior. Never change the user's existing sleep settings or sleep-prevention processes.
- Local visual inspection through Tailscale: when Tailscale is available and a live link is
  requested, use `Self.DNSName` without its trailing dot for a MagicDNS link, falling back to the
  Tailscale IPv4 only when DNSName is unavailable. Use `RTS_ADDR=0.0.0.0:<port> cargo run --release`
  for a needed game server. Do not infer the user's device or substitute a beta deployment.
  Prefer Tailscale Serve HTTPS only when `tailscale serve status` already reports a working
  endpoint. Never enable Tailscale Funnel or another public tunnel without explicit user request.
  For a live spectator AI matchup, use a fresh room name with the existing launch convention,
  for example `/?rtsLaunch=match&rtsRoom=mobile-ai-<unique>&rtsRole=spectator&rtsAi=1:ai_2_1&rtsAi=2:ai_turtle&rtsStart=1`.
  For deterministic replay review, run `cargo run --release --bin ai-matchup -- ai_2_1 ai_turtle
  --seed <n> --save-replay <name>` from `server/`, then use `/?replayArtifact=<name>`.
- Preview lifetime: live links expire after one hour unless the user requests another duration.
  Use a bounded detached process with timed cleanup, and report its PID, purpose, port, and expiry.
  Verify the server is healthy before sharing. At expiry, cleanup must stop the owned server and
  supervisor, remove any owned scheduler registration and launch file, and release any explicitly
  authorized sleep assertion. Expiry must survive a restart and must never reset on relaunch.
  Stop task-only servers before completion. Never kill or replace an unrelated existing listener.
- Artifact sharing: Interact returns an opaque Tailnet Preview URL; share it as a normal clickable
  Markdown link. Do not embed private Tailnet URLs as images or offer raw `target/interact/lab`
  paths. Do not start another game server for an Interact artifact. When a Tailnet artifact link is
  requested, use `scripts/tailnet-preview --ttl <duration> <file>` with the requested lifetime
  (one hour by default); do not use `--keep` unless explicitly requested. The helper copies files
  into OS temporary storage and uses port 8091. Its file TTL does not stop the shared service:
  arrange a bounded cleanup of an owned service when its last required artifact expires, without
  interrupting other active previews. Otherwise deliver the image/video or local artifact directly.

## Completion

Lead with the outcome. Include the evidence needed to support it, material caveats, and the next
action. For gameplay-affecting changes, explain the player-facing impact. Omit filler and repeated
process narration.

When visual inspection was performed, include the most representative existing screenshots
inline in the final response, with brief captions explaining what they demonstrate. Prefer a
small, useful selection. Use local image embeds for inline display; preview links may supplement
them. Do not capture additional images solely for the final response.
