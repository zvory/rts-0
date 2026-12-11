# Phase 0 — Baseline on Today's Build and the Squad Meter

Status: not started

## Goal

Know the gap and the demand on the build this plan starts from, and turn the squad upper bound into
a meter the later phases can use. The jeffapm numbers predate the Scout Car rendezvous (adopted
2026-12-10, local 79495a8e0) and main 3a0f79060, so they are re-measured here.

## Touch Points

- Bench `local-test-artifacts/fight-bench-fourth`:
  - `q/cfg-*.txt` configs;
  - `tools/squadsim.mjs` and `tools/takeover.mjs` (written 2026-12-10, both read traced `.dump`
    lines before the queue);
  - `tools/demand.mjs`, which already splits the queue's output by source.
- No game code changes.

## Steps

1. **Check the build.** Run `check-beta.ps1`, merge `origin/main` if it moved, and build.
2. **Make the configs.**
   - `cfg-apsmo`: `cfg-ap8` plus `scoutmeet,scoutcare,meetonly`, with `$MM` and `$TT1`. This is
     the capped best.
   - `cfg-ocsmo`: no limit. The same queue and filters with `apm=100000`.

   Check that `cfg-apsmo` holds the cap (`apmj.mjs`, peak ≤ 200) on 4 games.
3. **Measure the gap.** Capped vs uncapped (`cfg-mpsmo`) on seeds 5-9:
   - Eco and Pressure, 120 games each;
   - Rush, 72 games (seeds 5-7).

   Use `pairopp.mjs`. If the build is unchanged since `mo6`, uncapped seeds 10-14 already exist,
   but tuning stays on 5-9.
4. **Measure demand.** Run 24 traced no-limit games, Eco and Pressure seed 5, `cfg-ocsmo`, with a
   dump of `0,36000,900`. Then:
   - `demand.mjs` gives received commands a minute by source and order kind, minutes 5-9 and 7-16;
   - extend `squadsim.mjs` with an `AFTER=1` mode, which counts what the queue sent (the `.cmd`
     log) attributed to sources the way `demand.mjs` does;
   - report the bound at 2, 5 and 10 s per source, and per role as Phase 1 will define roles;
   - extend `takeover.mjs` the same way, and report the top pairs after the queue.
5. **Set the budget split** for minutes 7-16 (at most 200 a minute, 33 a 10-second window), for
   example:
   - fights 90;
   - army movement 70;
   - economy and production 25;
   - slack 15.

   Fix it from the measured economy demand and the fight orders the no-limit games send.

## Exit Criteria

- The capped-vs-uncapped gap on seeds 5-9 is recorded with error bars, per opponent.
- The no-limit demand table after the queue (minutes 7-16) is recorded, with the squad bound per
  source and role, and the top take-over pairs.
- The budget split is written into Phase 2 and Phase 3's exit criteria.

## Handoff

Give Phase 1:
- the configs;
- the gap;
- the demand, bound and take-over tables;
- the budget split;
- the list of systems that order army units after minute 6, with their order counts. Phase 1's
  roles come from this list.
