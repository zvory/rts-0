# Capsule: balance

Use when tuning costs, supply, sight, sizes, unit/building stats, or any number a player feels.

## Read first
- Mortar Autocast
- [docs/design/vector-field.md](../design/vector-field.md) — Magic Dao field ranks, displacement, placement, and particles
- [docs/design/balance.md](../design/balance.md) — balance definitions & constants
  - [Big Gun](../design/balance.md#big-gun-formerly-artillery) — direct fire and Heavy Guns unlock
  - Final source-of-truth map and guardrails
  - [Observation Post](../design/balance.md#observation-post)
  - Client mirror boundary inventory
  - §5.1 Target theme and MVP combat loop
  - §5.2 Current implementation constants
  - Three Dao Pavilion prototype
  - Technique Library
  - Tournament Grounds
  - Portal Adept production
  - Proving Grounds
  - [Building repair and AT gun Dao targets](../design/balance.md#building-repair-and-at-gun-dao-targets)

- Cultivator Shop; [2X XP](../design/balance.md#2x-xp); Cosmic Energy and Breakthrough

## Code map
- `server/crates/rules/src/defs.rs` — authoritative unit/building stat records
- `server/crates/rules/src/faction.rs` — authoritative faction catalogs, train/build/research
  availability, and Rust-exported ability/command-card metadata
- `server/crates/rules/src/balance.rs` — stable public balance surface; internal
  `server/crates/rules/src/balance/*.rs` modules group timing, map, economy, supply, body,
  support-weapon, upgrade, ability, and stat-helper definitions
- `server/crates/sim/src/command_budget.rs` — sim-owned command admission caps mirrored by the
  client and checked by faction catalog parity
- `server/src/config.rs`, `server/crates/sim/src/config.rs` — compatibility shims for local callers
- `client/src/config.js` — stable public facade for the UI/render/fog mirror; internal
  `client/src/config/*.js` modules split timing, Rust-owned rules mirror data, faction helpers, and
  client-owned presentation data

## Invariants
- **Mirror.** Change the Rust rules balance surface and `client/src/config.js` facade together when
  the value is visible to the client (cost, supply, sight, size, anything used by HUD/render/fog).
  Server-only tuning (damage curves, internal timers) stays in Rust rules/sim code. Command budget
  values stay sim-owned but must continue to match the client exports.
- **Parity.** Run `node scripts/check-faction-catalog-parity.mjs` after client-visible rules,
  faction catalog, upgrade, ability descriptor/effect, resource amount, or mirrored config changes.
- The player wiki (`/wiki/`, `server/crates/wiki`) and `/wiki/stats` are generated from Rust rules
  definitions and faction catalogs. Run `node scripts/check-wiki.mjs` after visible rules, catalog,
  upgrade, or ability metadata changes so the generated pages, reference tables and client catalog
  mirror are checked together. Its `rts-wiki` tests fail when a renamed constant or unit leaves a
  `{{...}}` reference in `docs/wiki/content/` notes broken; fix the note in the same change.
- Patch notes: collect player-facing bullets as you work (changed stats, economy, combat
  behavior, UI affordances, expected strategic impact). Factual, evidence-backed; if uncertain,
  say what changed and what to watch in playtest.

## Cross-capsule triggers
- Any rule/behavior change beyond a number → [server-sim.md](server-sim.md).
- New field on the wire → [protocol.md](protocol.md).
