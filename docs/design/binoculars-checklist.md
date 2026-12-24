# Binoculars working checklist

See [the brief and rules](binoculars.md). The player approved the rules and two pose choices. Local gameplay and appearance review pending.

## Phase 0: Unit Brief

Create a short unit brief before touching implementation code.

- [x] Name the unit and its intended battlefield role.
- [x] Define the player-facing description used by the UI.
- [x] Define the strategic purpose: what problem does this unit solve, and what should counter it?
- [x] List expected unusual interactions with existing units, buildings, terrain, fog, commands, or
      AI behavior.
- [x] Decide whether this unit is allowed in the initial implementation, debug-only, or hidden until
      later polish.
- [x] Start patch-note bullets for player-facing changes and keep them updated through the work.

Exit criteria:

- [x] The brief is written down in the task, issue, design note, or commit body.
- [x] Known unknowns are explicit instead of implied.
- [x] No implementation files have been edited.
- [x] The next step is either user review or a clearly scoped implementation phase.

## Phase 1: Rules And Balance Specification

Read [docs/context/balance.md](../context/balance.md) first. If changing player-visible stats, update
the authoritative balance source and the mirrored client config together.

- [x] Cost is specified.
- [x] Supply impact is specified.
- [x] Build source is specified: which building, unit, queue, or ability creates it.
- [x] Build hotkey is specified.
- [x] Build time is specified.
- [x] Research prerequisite, tech prerequisite, or unlock timing is specified.
- [x] Hit points are specified.
- [x] Armor, armored status, tags, status immunities, or special vulnerabilities are specified.
- [x] Sight range is specified.
- [x] Collision size, selection size, and render size are specified.
- [x] Movement speed is specified.
- [x] Movement semantics are specified: ground, blocked-by-terrain, ignores collision, setup mode,
      cannot move while attacking, transport-like, or other special behavior.
- [x] Pathing semantics are specified if different from ordinary ground units.
- [x] Attack range is specified.
- [x] Damage, cooldown, windup, projectile behavior, area behavior, and target filters are specified.
- [x] Abilities are specified, including cost, cooldown, range, target rules, queued behavior, and
      cancellation behavior.
- [x] Economy, repair, build, harvest, or production interactions are specified if relevant.
- [x] AI availability and intended AI usage are specified.

Exit criteria:

- [x] The unit's numbers and rules can be reviewed without reading implementation code.
- [x] Any unresolved tuning item is marked as deferred and assigned to a later pass.
- [x] No implementation files have been edited.
- [x] The next step is either user review or a clearly scoped implementation phase.

## Phase 2: Contract And Wire Design

Read [docs/context/protocol.md](../context/protocol.md) before changing snapshots, commands, events, or
wire-visible unit state. Every protocol change must update Rust and JS mirrors plus
[docs/design/protocol.md](protocol.md).

- [x] Confirm whether the existing unit kind encoding is enough or a new tag is needed.
- [x] Confirm whether snapshots need new fields for movement, attack, setup, ability, projectile, or
      status state.
- [x] Confirm whether client commands need new order types or fields.
- [x] Define how queued movement, queued attacks, queued abilities, cancellation, and interrupted
      orders appear on the wire.
- [x] Define whether new transient events are required.
- [x] Verify every event is player-facing and intentionally consumed; do not leak debug-only events
      such as raw fire markers into lobby or match messages.
- [ ] Verify fog gating for entity views, target ids, projectile/tracer state, death events, impact
      positions, and ability effects.
- [ ] Verify inbound command validation: dedupe, cap, range-check, overflow-check, and reject invalid
      target or coordinate data.
- [ ] Add or update protocol tests for new tags, fields, commands, events, and fog-filtered payloads.

Exit criteria:

- [x] The server and client agree on every tag, field name, and shape.
- [x] The wire format is tested before client visuals are considered complete.

## Phase 3: Simulation Implementation

Read [docs/context/server-sim.md](../context/server-sim.md) before changing game systems, services,
orders, combat, movement, production, AI, or self-play behavior.

- [x] Add the unit kind and creation path.
- [x] Add authoritative stats and server-side rule handling.
- [x] Implement movement and pathing behavior.
- [x] Implement attack behavior, including windup, cooldown, projectile or hitscan resolution,
      target filters, and target loss behavior.
- [x] Implement abilities, status effects, setup modes, or special order handling.
- [x] Implement production, prerequisite, and queue behavior.
- [x] Implement death, cleanup, supply, ownership, and match-end interactions.
- [ ] Handle stale ids, invalid targets, impossible positions, and interrupted orders as no-ops or
      recoverable errors.
- [x] Avoid `unwrap()`, `expect()`, unchecked indexing, and unchecked arithmetic on tick or network
      paths.
- [ ] Search for unusual interactions and either test them or record them as explicit follow-up.

Exit criteria:

- [ ] `Game::tick()` remains panic-free for this unit's paths.
- [ ] The unit can be spawned, ordered, attacked, killed, and cleaned up in simulation tests.

## Phase 4: Client Commands, UI, And Debug Mode

Read [docs/context/client-ui.md](../context/client-ui.md) before changing rendering, HUD, input, or
match modules.

- [x] Add build button, command card, tooltip, description, cost display, and disabled state.
- [x] Add or update hotkeys for building the unit and using abilities.
- [x] Ensure command routing can issue movement, attacks, abilities, queued movements, queued
      attacks, queued abilities, cancellation, and mode toggles for the unit.
- [x] Ensure the client understands every movement, attack, ability, order, event, and status field
      emitted for the unit.
- [x] Add lab creation or scenario support so humans can quickly spawn and inspect the unit.
- [ ] Update dev scenarios, self-play fixtures, or manual debug scenarios where this unit should
      appear.
- [ ] Ensure teardown remains clean for any new listeners, timers, textures, sounds, or GPU objects.

Exit criteria:

- [x] A reviewer can create the unit from a lab or scenario without playing a full tech path.
- [x] The unit can be controlled from the client using normal and queued commands.

## Phase 5: Visual Design And Animation

Visuals can be rough in the first implementation, but every rough or missing asset must be tracked.

- [x] Stationary appearance is specified.
- [x] Moving appearance is specified if different.
- [x] Attacking appearance is specified.
- [x] Setup, deployed, channeling, ability, construction, damaged, and death states are specified if
      relevant.
- [x] Facing, turret, barrel, projectile, tracer, recoil, muzzle flash, impact, and area indicators
      are specified if relevant.
- [x] Selection, hover, health, range, ability radius, and targeting affordances are specified.
- [ ] Generated PNG unit sprites specify team-colorable paint, uniform, and armor regions as matte
      white/off-white source art, not blue or another final team color, so runtime recoloring stays
      easy to tune.
- [ ] Fog, occlusion, minimap, and team-color readability are checked.
- [x] Placeholder art is clearly labeled if final art is deferred.

Exit criteria:

- [ ] The unit is visually distinguishable from existing units at normal zoom.
- [x] Missing visual polish is documented as follow-up instead of silently skipped.

## Phase 6: Audio Design

Audio is normally late-phase polish, but the design debt must be visible.

- [ ] Attack start sound is specified.
- [ ] Projectile, travel, beam, or loop sound is specified if relevant.
- [ ] Attack landing or impact sound is specified.
- [ ] Ability cast, success, failure, toggle, setup, undeploy, or cooldown sounds are specified if
      relevant.
- [ ] Movement, idle, selection, command acknowledgement, production complete, and death sounds are
      specified if relevant.
- [ ] Repetition, volume, distance falloff, and spam risk are reviewed.
- [ ] Placeholder or missing sounds are tracked as deferred work.

Exit criteria:

- [ ] The unit does not ship with accidental, misleading, or debug-only sounds.
- [ ] Deferred audio work is called out in patch notes or follow-up tasks.

## Phase 7: Test Matrix

Read [docs/context/testing.md](../context/testing.md) before deciding which suites are required.

- [ ] Unit creation test: production path, debug spawn path, prerequisites, build time, supply, and
      affordability.
- [ ] Movement test: ordinary path, blocked path, queued movement, interruption, stop, and special
      pathing semantics.
- [ ] Attack test: range, target filters, cooldown, windup, projectile or hitscan resolution, damage,
      death, target loss, and fog visibility.
- [ ] Ability test: cost, cooldown, range, valid targets, invalid targets, queued ability behavior,
      cancellation, and status cleanup.
- [ ] Wire test: unit kind, snapshot fields, commands, events, order queues, invalid payloads, and
      client mirror parsing.
- [ ] Fog test: no hidden entity, target id, projectile, death event, impact position, or ability
      effect leaks to players who cannot see it.
- [ ] Robustness test: stale ids, duplicate ids, capped unit lists, bad coordinates, impossible
      targets, disconnected clients, and repeated commands.
- [ ] Client smoke/manual test: create the unit, select it, order it, queue orders, attack with it,
      use abilities, kill it, and rematch without leaked listeners or WebGL resources.
- [ ] AI/self-play test if the AI can build, command, counter, or encounter the unit.
- [ ] Regression test for any bug found during implementation.

Minimum verification before merge:

- [ ] `cargo nextest run --config-file .config/nextest.toml --manifest-path server/Cargo.toml --profile default`
- [ ] `node tests/server_integration.mjs` with a running server, if server/client integration changed.
- [ ] `node tests/regression.mjs` with a running server, if protocol, hardening, or network behavior
      changed.
- [ ] `node tests/ai_integration.mjs` with a running server, if AI/lobby behavior changed.
- [ ] `tests/run-all.sh --no-rust` if client rendering/input/UI changed.
- [ ] Architecture checks if server architecture or crate boundaries changed.

Exit criteria:

- [ ] The selected suites match the changed files and risk.
- [ ] Any skipped suite has a concrete reason recorded in the final summary.

## Phase 8: Human Review Package

Make the change easy to review before merging.

- [ ] Keep the unit implementation split into reviewable commits or phases.
- [ ] Summarize player-facing behavior and known deferred work.
- [ ] Include patch-note bullets for stats, economy, combat behavior, UI affordances, and expected
      strategic impact.
- [ ] Link or name the debug scenario used for human inspection.
- [ ] Call out cross-file contracts touched: balance mirror, protocol mirror, `Game` API, fog rules,
      hardening limits, or design docs.
- [ ] Confirm there are no stray debug logs, debug events, hidden console output, temporary UI labels,
      placeholder names, or accidental lobby/match messages.
- [ ] Confirm every deferred item has an owner, follow-up task, or explicit decision to leave it out.

Exit criteria:

- [ ] A reviewer can answer what changed, how to try it, what was tested, and what remains unfinished
      without reconstructing the whole implementation from code.
