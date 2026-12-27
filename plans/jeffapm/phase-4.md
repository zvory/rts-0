# Phase 4 — Integration Under the Cap

Status: done (2026-12-09): exit criteria NOT met; nothing to ship

## Goal

Run every adopted switch from Phases 1-3 together under the 200 APM cap and show, on seeds no
earlier phase was tuned on, that capped Jeff is back to its uncapped win rate. Then prepare the
ship for the user.

## Scope

1. **Combined demand.** Run the demand meter on the combined set. Target: late-game demand after
   filters of about 215 commands a minute, half of today's ~430.
2. **Queue settings.** Re-check them on top: tt1189's `apmttier=1`, exact drops (`apmsup=0.25`)
   and `apmtank=1`. With half the demand the order mix changes, so re-run only the two settings
   most likely to move, `apmtank` and `apmttier`, on a 24-game screen each.
3. **Final evaluation on new seeds 10-14:**
   - Eco 120 and Pressure 120, capped, against uncapped Jeff (`cfg-mp`) on the same seeds;
   - Rush 70 for both;
   - the 120-game regression test (`tools\start-120.ps1`) against the current live Jeff.
4. **APM check.** Peak APM ≤ 198 on the game's meter in every game, never over 200.

## Exit Criteria

- Capped Jeff on seeds 10-14 is at least uncapped Jeff − 0.02 against Eco and Pressure combined,
  and not worse against Rush.
- The 120-game test is no worse than the last shipped Jeff.

## Ship (only when the user asks)

1. Bake the adopted values into the V1.1 feature/param defaults (`JEFF_V1_1_FEATURES`, the `mm`
   line, the APM line).
2. Remove the bench hooks:
   - `run_logged`;
   - the `RTS_AI_TRACE` commits;
   - the `JEFF_APM_LOG`/`ECO_APM` S/R/X log lines;
   - `RTS_AI_SRC` tagging (local commit 5c4ddc100);
   - `pushclock`.
3. Merge the newest `origin/main` and run the focused checks: `cargo build`, `cargo clippy`, the
   AI nextest set, and `check-sim-architecture`.
4. Open the PR with `gh pr create --repo zvory/rts-0`, labels `agent-owned` and `needs-human`, no
   auto-merge, and no Discord patch note.

## Manual Testing Focus

Play or watch one live match against Jeff on beta-like settings. Check that:
- the APM meter never shows more than 200;
- the army still pushes, defends and charges the way it did uncapped.

## Handoff

Report the final scores on seeds 10-14 with error bars, the 120-game result, peak and mean APM, and
the list of switches baked in. If shipped, also give the PR link.

## Results (2026-12-09)

Phases 1-3 adopted nothing, so the final capped Jeff is the old capped best, tt1. Its config is
`cfg-ap8`, `$MM`, the `$TT1` line: `apm=200`, exact repeat drops (`apmsup=0.25`), `apmtank=1`,
`apmttier=1`.

**Queue settings re-check** (step 2), on the 48 games whose result flips between capped and no
limit on seeds 5-9. The null reference is a 204 APM cap at 30 of 48:
- `apmttier=2` scored 29;
- `apmttier=2,apmifight=2` scored 26.5.

`apmtank=0` was not run, because freeing Tank orders from the cap (`x4`) scored above the null, so
dropping their priority goes the wrong way. Settings unchanged.

**Final evaluation on seeds 10-14** (not used by any earlier phase). Arms are `O4` (capped, v199
with the new switches off) and `U4` (uncapped, `cfg-mp`). Paired by game:

| Opponent | Games | Uncapped | Capped | Diff |
|---|---|---|---|---|
| Eco | 120 | 0.892 | 0.767 | −0.125 ± 0.039 |
| Pressure | 120 | 0.854 | 0.758 | −0.096 ± 0.038 |
| Rush (seeds 10-12) | 72 | 0.854 | 0.868 | +0.014 ± 0.047 |
| All | 312 | 0.87 | 0.79 | −0.082 ± 0.024 |

Eco and Pressure combined: −0.110, against the exit bar of −0.02. Rush is not worse. The biggest
map losses are Eco Wald des Todes −0.50, Pressure 3 Player Map −0.40 and Eco Open Basin −0.30, at
10 games each.

**APM check** (`apmj.mjs`): capped Jeff peaked at 198 in all 312 games with 0 seconds over 198. It
averaged 131 APM and sat at 198+ for 39% of the time. Uncapped Jeff averages 768 APM and peaks at
6,306.

**120-game test: not run.** It guards a ship against the live Jeff. The capped Jeff already misses
the bench bar by about 0.09 against uncapped Jeff, so no ship is on the table and the guard cannot
change that.

**Exit criteria: not met.**
- On fresh seeds the cap gap is −0.056 (seeds 5-9) to −0.110 (seeds 10-14) against Eco and
  Pressure.
- The loss comes after minute 6, when Jeff asks for about 440 orders a minute against a budget of
  200 (see the phase-3 checkpoint).
- Phases 1-3 cut demand by about 20% but decided worse, and the cuts did not shorten the waits
  that matter.
- Reordering the queue is zero-sum.

## Handoff (2026-12-09)

- **What is left.** Getting back the win rate under 200 needs the late-game army to work on about
  half the orders, with no loss in decisions. Incremental per-system keeps don't do that.
- **Candidates.**
  - **Control groups** (deferred backlog): a few persistent squads, each moved with one group order
    rather than per-unit orders from many systems. This is a large redesign of the push, pack and
    defence ownership.
  - **Budget-aware re-aims:** largest error first within a tier. This is cheap, but it is a
    reordering, and dropping small re-aims already cost −0.03.
- **Code state.** The switches built here stay in the worktree, uncommitted and off by default:
  - `mm` keys `dwell`, `relx`, `jstick`, `refresh`, `facedeg`, `ptkeep`;
  - `sqkeep`, `posthold`, `pfslack`, `tpause`/`tpkeep`, `scoutlean`;
  - bench-only `apmfrom`/`apmto`/`apmfree`.

  Off, every switch plays byte-identically (checked: `k199` vs `tt1192`). None should ship.
