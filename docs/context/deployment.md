# Capsule: deployment & hardening

Use when changing server bind/config, the build pipeline, or the input-hardening surface.

## Relevant sections
- [docs/design/hardening.md](../design/hardening.md) — input limits and server bind
- [docs/design/client-stress-tests.md](../design/client-stress-tests.md) — bounded report ingestion
  and the `RTS_RECORD_STRESS_TESTS` persistence gate

## Run / build
```bash
cd server && cargo run            # serves client + /ws on RTS_ADDR
cd server && cargo run --release  # fast build
cd server && cargo build && cargo clippy
node scripts/check-wiki.mjs       # wiki routes, player wiki generator, stats, catalog parity
node scripts/check-crate-boundaries.mjs
```

No JS build step (plain ES modules + PixiJS from CDN). The client is served from `../client`
relative to the server crate, so `cargo run` from `server/` is the whole dev loop. Release Docker
builds pin the repository Rust toolchain and use independent stages for the native `rts-server`
binary and prediction WASM. Runtime client files are copied after both stages so client-only edits
reuse the Rust layers. `.dockerignore` retains the public Hellhole recording but excludes other local snapshot streams and obsolete or
Lab-only sprite textures; these remain in the checkout for local review. Deployed visual profiles
that depend on those textures require a local server instead. The rig audit derives required textures from
building and Master routes, HUD and minimap output and direct asset loads.
Only the sound manifest's takes, the shared tree shadow cards and the distinct pine cards ship.
Only `wreckage.png` ships from the ground decal directory. Run `node scripts/check-deploy-assets.mjs` after
changing asset exclusions. The WASM stage runs `scripts/build-sim-wasm.sh` into a separate output, and
the final image fails if `client/vendor/sim-wasm/rts_sim_wasm.js` or
`rts_sim_wasm_bg.wasm` is missing. Beta workflow summaries report each deploy phase and cache hit.
Every push to `main` triggers beta deployment independently of post-merge CI. Required PR checks
still gate merging; serialized deploys finish the active rollout and coalesce pending pushes.

## Invariants
- **Clients are untrusted.** Validate and bound every wire input:
  - ordinary command unit lists deduped + capped (`MAX_UNITS_PER_COMMAND`); lab command-limit
    bypass lists use the larger bounded `LAB_MAX_UNITS_PER_COMMAND`
  - WebSocket frames size-limited
  - placement coords range/overflow-checked
- **No panics on tick or network paths.** Stale ids = no-op. Use `checked_*` arithmetic on
  anything derived from client input. Debug builds have overflow checks **on** (a bad `Build`
  coord can panic in `cargo run` but silently wrap in `--release`). Keep placement math
  `checked_*`.
- Keep the room task alive: handle errors, don't propagate panics out of message handlers.
- `rts-server` is the only crate that may own Axum/Tokio WebSocket/static-file serving.
- Missing static asset URLs must not fall back to the SPA shell. App routes may fall back to
  `index.html`, but `/vendor`, `/src`, `/assets`, and root asset files should return 404 when the
  requested file is absent.
- **Deploy drain is bounded.** SIGTERM/Ctrl-C starts the 295s app drain inside Fly's 300s stop
  window: natural match drain, forced aborted finalization for eligible live matches, tracked
  match-history/replay write wait, then WebSocket/Axum slack. Beta/mainline validation should check
  logs for forced-finalization success/failure, `match recorded outcome=aborted replay=true`, and
  any write-wait timeout before treating an interrupted deploy as healthy.
- `/wiki` is server-rendered and read-only. `/wiki/` is the player wiki, generated once per
  process by `server/crates/wiki` (`rts-wiki`) from the compiled `rts-rules` definitions, faction
  catalogs and the sim research table; numbers are never copied into its data. The player
  presentation filters archived/playtest-hidden content via `server/crates/wiki/src/visibility.rs`
  before pages, tables and search are built (see `docs/design/balance.md`). Its only file
  inputs are `docs/wiki/` (Markdown notes, `icons.json`, `history.json`, all fixed names) and the
  client's `rules_mirror.js` for labels/tooltips. Developer docs live at `/wiki/dev/` and may serve
  only allowlisted Markdown from `docs/context` and `docs/design`; the old `/wiki/docs|context|design/...`
  links redirect there. `/wiki/stats` must be generated from `rts-rules` definitions and faction
  catalogs, not scraped from client config or rendered docs. The release image copies `docs/wiki`
  alongside `docs/context` and `docs/design`.
- `docs/wiki/history.json` (changelog with PR attribution) and `icons.json` (unit art drawn by the
  client) are refreshed outside CI by the local wiki tool (`update-wiki.cmd -ExportTo <checkout>`);
  a build newer than the last export still shows current numbers everywhere.

## Cross-capsule triggers
- Touching the wire surface → [protocol.md](protocol.md).
- Touching sim correctness → [server-sim.md](server-sim.md).
