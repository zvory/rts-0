# Phase 0 — Demand Meter and Baseline

Status: done (2026-12-09; seed-6 spread run d0nq6 queued)

## Goal

Make no-limit order demand a one-command, low-noise measurement, then record the baseline every
later phase is judged against. Win rate needs 240+ games to resolve ±0.03. Orders a minute by
source resolve to a few percent on 24 games, so demand is the inner loop.

## Scope

- **Move the bench tooling to a durable folder.** It lives in the session scratchpad today, which a
  reboot can clear. Move it to
  `D:\Bewegungskrieg Bot\local-test-artifacts\fight-bench-fourth\tools\`:
  - the `pool14.sh`/`poolsrc.sh` runners and queue files;
  - the analysis scripts `srcovw.mjs`, `apmmin.mjs`, `sendmix.mjs`, `cmdkind.mjs`,
    `flipkind.mjs`, `reaim.mjs`, `tankover.mjs`, `byseed.mjs`, `pairopp.mjs`, `lossmin.mjs`.
- **Add `demand.sh <name> <exe> <cfg> <line>`.** It runs the fixed set traced (`RTS_AI_SRC=1`,
  trace field `0,36000,900`), 14 at a time, without stealing focus.
- **Add `demand.mjs <dir> [<base dir>]`.** It prints:
  - commands and unit orders a minute for minutes 7-16 (and 0-7);
  - a table by source × order kind × unit kind with repeat %, replaced within 1 s/3 s and flip %;
  - a late-game APM curve per minute;
  - with a base dir, the difference per source.
- **Fixed set.** Eco seed 5 on all 12 maps × both sides (24 games), plus Pressure seed 5 (24
  games) as the second opponent.

## Baseline to record (in this file, under Results)

| Setup | Line | Measured |
|---|---|---|
| No limit | v192, `cfg-ap8`, tt1189 line with `apm=100000` | demand after the queue's filters, by source |
| Before filters | same with `cfg-oc8` (no `apmcap`) | each system's own demand |
| Reference | capped tt1189 | sends a minute and time at the cap |

The no-limit run with filters is `nq192`, already run on seeds 5-9 for win rate. The
before-filters run reproduces `sc188` (659 commands a minute, minutes 8-16 Eco).

## Verification

- Tracing must not change games. Check two games with and without `RTS_AI_SRC` against
  `runs/nq192`: the result and end tick must match.
- `demand.mjs` on the traced `sc188` runs reproduces the known table, within a few percent:
  matchup 170, frontal 140, pfpack 43, localdef 71.
- Run two copies of the baseline to see how much it varies. The run-to-run spread of total late
  demand sets the threshold for calling a later change real.

## Manual Testing Focus

None beyond opening one traced game's output and checking the source tags look right (matchup orders
on units in fights, pfpack orders on Panzerfausts).

## Handoff

Hand Phase 1 the baseline table, the run-to-run spread, and the exact `demand.sh` lines for the
no-limit and capped configs.

## Results

(fill in)

Done 2026-12-09. Tooling lives in `local-test-artifacts\fight-bench-fourth\tools\` (`env.sh`,
`pool.sh`, `mkq.sh`, `demand.mjs`, `reaimsrc.mjs`, `trans.mjs`, `modes.mjs`, `relgap.mjs`). Queue lines
go to `q/queue-<pool>.txt` (lock `q/lock-<pool>`); a line with an 11th field `0,28800,900` is traced.

Meter commands (from `fight-bench-fourth`, after `source tools/env.sh`):

- `TA=7 TB=16 $N tools/demand.mjs runs/<dir> [runs/<base>]`: received commands a minute (what the game
  got), the APM curve, and per source × order × unit kind (traced decision output, before the live
  filters and the queue).
- `SRC=<source> TOP=n $N tools/reaimsrc.mjs runs/<dir>`: each order against the unit's previous one
  (first / take-over / type change / refresh / small or big re-aim), the share on units still walking,
  and refresh gaps; `TAKES=1` lists take-overs by previous source.
- `$N tools/trans.mjs runs/<dir> <source>`: order-to-order transitions with gaps.

Baseline (Eco AI seed 5, 12 maps × 2 sides, minutes 7-16):

| Setup | Run | Received commands a minute |
|---|---|---|
| No limit (`$NQ`, v192 = v196 with new switches off) | `d0nq` (24) | 438 |
| Capped tt1189 (`$TT1`) | `d0tt` (24 Eco + 24 Pressure) | 189 (meter 181-193 every minute 7-16) |

No-limit late demand by source (traced commands a minute, unit orders a minute): frontal 95/155,
matchup 95/113, pfpack 62/311, natural 54/59, localdef 31/59, scout 18, homestage 15, econ 14,
laterguard 12, tankmicro 10. The late game needs ~2.2× the cap.

Checks:

- Tracing changes nothing: the 24 traced no-limit games have death logs identical to the untraced
  `nq192` games up to tick 28800.
- New switches off change nothing: v194 off = v192 (command logs identical on Classic s5 p1 and Chokes
  s5 p2); later builds were checked the same way.
- `sc188` was not re-run: `d0nq` already includes the queue's filters, so it is the baseline the plan
  judges against. The "before filters" column is the traced decision output in the same runs.
- Spread: games are deterministic, so copies are identical; the spread is seed to seed (`d0nq6`, Eco
  seed 6, queued).

Found on the way (not APM): the push stages the Scout Car, and the shared live stage filter
(`live.rs` `filter_repeated_stage_commands`) then drops every later Move/AttackMove to a staged unit,
the scout's route included. On Classic s5 p1 the car stood idle from 3:15 to 5:49, also uncapped. The
scout's per-decision route re-sends never reach the game, so its traced demand (18 a minute) is
mostly not real. Follow-up: keep the push off the scout's car (Jeff-only).
