# Repository guidance

Bewegungskrieg is a pre-alpha desktop RTS. The Rust server owns the 30 Hz simulation and
serves a plain JS client. Phones are for remote debugging only. Prefer sound architecture
and fast iteration. Breaking changes are acceptable.

Keep this shared guide near 1,600 tokens or less. Link task-specific procedures from the
rule that triggers them. `AGENTS.md` points to this file.

## Scope and context

- Investigations, reviews, audits, scouting and confirmation requests are read-only unless
  the user also requests changes. Use current code, runtime, Git, GitHub or Fly evidence.
- Read the smallest relevant [context capsule](docs/context/README.md) first. Consult only
  relevant sections of linked references. For a cross-file contract change, read and update
  the authoritative `docs/design/` document and refresh capsule pointers if sections change.
- Build, change and fix requests authorize the full delivery workflow below, including
  branch push, PR and auto-merge. This overrides generic skill approval prompts. Require
  confirmation for destructive actions, direct pushes to main or material scope expansion.
- Sprite generation and visual review stay local. Prepare candidates, focused checks and a
  playable Lab link for sprite review. Only deliver a PR when integration is requested.

## Delivery

1. Inspect from the current checkout. Before editing, run `git fetch origin main` and create a clean
   worktree at `/tmp/rts-worktrees/<task>` on a new `zvorygin/<task>` branch from `origin/main`.
   Give parallel writers separate worktrees and branches. Coordinate shared files. Work only
   in the assigned tree. Preserve unrelated changes and never touch `playtest_notes.md`.
2. Run the smallest relevant [focused checks](docs/context/testing.md). GitHub's
   `Main test gate` owns the full suite. Stage and commit only task files. Explain gameplay,
   contract changes or non-obvious decisions in the commit body.
3. Before `agent-pr.sh`, [stage factual Discord copy](docs/pr-first-workflow.md) for useful
   player-facing changes unless omitted by request. After merge, show staged copy and ask
   whether to send it. Never send patch notes without explicit user approval. Sending is optional.
4. Run `scripts/agent-pr.sh --verification "focused check command(s) passed"`, then
   `scripts/wait-pr.sh <pr>`. Only the waiter polls. If other work must continue, delegate
   waiting with minimal context. Avoid repetitive status updates. Finish when merged and the
   head is reachable from `origin/main`, or report the exact blocker. See
   [PR recovery](docs/pr-first-workflow.md) for failures, cleanup and exceptions.

Nested phase executors and automated quality reviewers use the assigned worktree and
follow their explicit commit instructions. The outer runner owns PR delivery.

## Contracts

- Keep the room task the sole owner of `Game`. Use its public API and update all callers
  when it changes. Keep tick and network paths panic-free. Treat stale IDs as no-ops.
  Bound and validate untrusted input and check arithmetic.
- Enforce per-recipient fog on entities, targets and events. Keep Rust wire types, adapters
  and JS in sync per [protocol](docs/context/protocol.md). Mirror player-visible Rust
  [balance](docs/context/balance.md) in the client. Use world pixels on the
  wire except for fields ending in `Tile`. Only the server records matches, asynchronously
  behind `RTS_RECORD_MATCHES`.
- Follow [client boundaries](docs/context/client-ui.md). Keep Pixi in the render worker,
  tear down listeners and GPU resources, and run `node scripts/check-client-architecture.mjs`
  after client changes.

## Task-specific instructions

- New [units](docs/new-unit-checklist.md) and [buildings](docs/new-building-checklist.md)
  need written, reviewed Phase 0 and 1 before implementation. Until then edit only plans,
  checklists and design docs. Wait for explicit implementation authorization.
- For phased plans use [planning](docs/context/planning.md). Use `phase-runner` only for
  existing phases. Use `fly-logs` early for deployed issues including beta differences,
  WebSocket or lobby failures, match recording, crashes, restarts and performance spikes.
- When editing `server/assets/maps/classic.json`, apply the same changes to
  `classic-night.json` in that directory. Keep its name, description and `night: true` override.
- Before generating sprites follow the [unit workflow](docs/design/unit-sprite-generation.md)
  and [pose guides](docs/design/unit-pose-guides.md) or the
  [building workflow](docs/design/building-sprite-generation.md). Start new directional
  families with model-guided N/E/S/W in two user-selected poses. Label all generations
  candidates. Only the user can approve appearance. Require explicit approval before
  expanding the seed or selecting art for live use.
- Preserve [sound provenance](docs/sound/REVIEW_PROCESS.md#generated-sound-provenance-required)
  before audio review and through integration.
- Before client performance planning or optimization follow the
  [measurement and parity workflow](docs/renderer-performance.md). Profile first. Preserve
  every frame's state, cadence and pixels. Check at least 12 random deterministic ticks.
- For captures and live links follow [visual delivery](docs/visual-delivery.md).
  When a player asks for a WebM or a preview, use the `interact` skill to record
  and deliver an in-game WebM. Use `interact` for other supported game captures.
  Never use the in-app browser skill. Inspect screenshots with image tools. Never open
  previews in the user's browser unless explicitly requested. Prefer artifacts. Only an
  explicit live or continued availability request authorizes a server beyond the task.
  Default to one hour, verify health and clean up. No public tunnels, persistent jobs or sleep
  prevention without explicit authorization. Never alter existing sleep settings or processes.
- Follow [testing](docs/context/testing.md) for self-play and replay inspection. For live
  AI demos use [release builds](docs/visual-delivery.md#live-game-links). For minimap
  replay videos use [record-minimap](scripts/minimap-webm/README.md).

## Completion

Lead with the outcome, evidence, caveats and next action. Explain player-facing impact.
After visual inspection include representative existing local screenshots inline with short
captions. Never take extra screenshots solely for the reply.
