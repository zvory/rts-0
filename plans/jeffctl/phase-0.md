# Phase 0 — Baseline on Today's Build and the Squad Meter

Status: done (2026-12-12)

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

## Results (2026-12-12)

### Build and configs

- Build v211 = local `zvorygin/jeff-fourth-base` with main d734ee0c0 merged (8e5566b9d test
  switches committed, 08db7eb76 merge). Main moved on to d5a8fc9b2 during the runs. That change is
  War Adept art only, with no change under `server/`, so it was merged (2f21d84ee) and v211 stays
  the bench build.
- `q/cfg-apsmo.txt` = `cfg-ap8` + `scoutmeet,scoutcare,meetonly`. Capped best = `cfg-apsmo`
  with `$MM` and `$TT1`.
- **Correction to step 2:** there is no `cfg-ocsmo`. `cfg-oc8` has no `apmcap`, so it does not run
  the queue at all. "No limit" (same queue and filters, no budget) = `cfg-apsmo` with `$NQ`
  (`$TT1` with `apm=100000`).
- Uncapped baseline = `cfg-mpsmo` (equal to the default build with no env vars).
- **Cap holds:** C7, 312 capped games: Jeff APM mean 130, peak 198, at 198+ for 37% of seconds,
  0 seconds over.

### Gap (capped C vs uncapped U, same build, same games, `pairopp.mjs`)

| Seeds | All | Eco | Pressure | Rush |
|---|---|---|---|---|
| 5-9 (U7/C7, 312 each) | −0.022 ± 0.019 | +0.008 ± 0.037 | −0.058 ± 0.030 | −0.014 ± 0.026 |
| 10-14 (U8/C8, 312 each) | −0.005 ± 0.019 | −0.037 ± 0.032 | −0.037 ± 0.028 | +0.104 ± 0.037 |
| 5-14 pooled (624 each) | −0.014 ± 0.013 | −0.015 ± 0.025 | −0.048 ± 0.021 | +0.045 ± 0.023 |
| 10-14, O4 vs U4 (v199, jeffapm phase 4) | −0.082 ± 0.024 | −0.125 ± 0.039 | −0.096 ± 0.038 | +0.014 ± 0.047 |

Win rates, uncapped / capped: seeds 5-9 0.87 / 0.85 (Eco 0.85/0.86, Pressure 0.87/0.81, Rush
0.91/0.90); seeds 10-14 0.87 / 0.86 (Eco 0.90/0.86, Pressure 0.86/0.82, Rush 0.83/0.93). Eco and
Pressure together: −0.031 ± 0.016 over seeds 5-14, against the plan's bar of −0.02. Pressure
(−0.048) is the opponent the cap still costs; on seeds 10-14 that is Chokes (0.90 → 0.60) and
Crossroads (1.00 → 0.80). Rush seeds 10-12 +0.104 is mostly The River (0.33 → 1.00 on 6 games).

**The gap mostly closed since jeffapm phase 4, and the capped side is what changed.** Same seeds
10-14:

| Pair | All | Eco | Pressure | Rush |
|---|---|---|---|---|
| uncapped U4 (v199) → U8 (v211) | −0.002 ± 0.023 | +0.004 | +0.008 | −0.028 |
| capped O4 (v199) → C8 (v211) | +0.075 ± 0.026 | +0.092 | +0.067 | +0.063 |

The meter barely moved (time at 198+: O4 39%, C8 36%; mean 131 → 130), so Jeff does not ask for
much less. He plays better under the same budget. Between v199 and v211:
- the Scout Car rendezvous (`scoutmeet`, `scoutcare`, `meetonly`, adopted 2026-12-10);
- three main merges: def0a72dd (Fortifications research), 3a0f79060 (vehicles yield to firing
  allies), d734ee0c0 (production repeat, Observation Post 150, Classic terrain refresh).

Which one helped the capped build is not measured. A run of v211 `cfg-ap8` (capped, no Scout Car
switches) on seeds 10-14 would split it.

### Demand after the queue (no limit, run `n0`)

48 traced games: Eco and Pressure, seed 5, 12 maps × 2 sides, `cfg-apsmo` + `$NQ`, dump
`0,36000,900`. Received commands a minute, minutes 7-16: Eco 434, Pressure 331 (APM by minute
climbs from ~90 at minutes 2-4 to ~186 at minute 5, ~260 at 6 and ~400 from 9). The old no-limit
run `d0nq` (v192) sent 397 army commands a minute with the same 2 s bound (113), so the Scout Car
change and the merges barely moved demand.

**Systems that order army units after minute 6** (both opponents, minutes 7-16, received). The
columns `/dec` to `/10s` are the squad bound: one command per source per tick it sends on (`/dec`), 2 s, 5 s or
10 s (`AFTER=1 squadsim.mjs`).

| Source | Role | Cmds/min | Unit orders/min | Repeats | /dec | /2s | /5s | /10s |
|---|---|---|---|---|---|---|---|---|
| matchup | fight | 85 | 123 | 2% | 52 | 17 | 8 | 5 |
| frontal | push | 76 | 158 | 22% | 20 | 17 | 9 | 5 |
| pfpack | pack | 57 | 305 | 6% | 22 | 12 | 7 | 4 |
| natural | defence | 54 | 65 | 27% | 34 | 18 | 10 | 5 |
| localdef | defence | 25 | 49 | 30% | 19 | 9 | 5 | 3 |
| scout | scout | 17 | 17 | 5% | 4 | 3 | 3 | 2 |
| homestage | defence | 14 | 17 | 0% | 11 | 8 | 5 | 3 |
| laterguard | defence | 10 | 14 | 4% | 7 | 5 | 3 | 2 |
| tankmicro | fight | 10 | 11 | 4% | 8 | 5 | 3 | 2 |
| gather | special | 6 | 6 | 34% | 5 | 4 | 4 | 3 |
| third | special | 6 | 7 | 19% | 5 | 2 | 1 | 1 |
| convoy | push | 6 | 19 | 29% | 6 | 6 | 4 | 2 |
| early, breakout, natguards, charge, deny, raid, breach, route, fwdtank, hometank | | ≤ 2 each | | | | | | |
| economy and production | econ | 15 | | | | | | |

By role (army only):

| Role | Cmds/min | /dec | /2s | /5s | /10s |
|---|---|---|---|---|---|
| defence | 107 | 59 | 24 | 11 | 6 |
| fight | 94 | 58 | 19 | 9 | 5 |
| push | 82 | 25 | 19 | 10 | 5 |
| pack | 58 | 22 | 12 | 7 | 4 |
| special | 21 | 16 | 9 | 6 | 4 |
| scout | 17 | 4 | 3 | 3 | 2 |
| all | 378 | 201 | 113 | 68 | 43 |

Per opponent (army, all sources): Eco 417 / bound 214, 116, 69, 43; Pressure 315 / bound 180, 107,
66, 43. Minutes 5-9 (both): 273 / bound 165, 93, 57, 36, with defence the largest role (108 raw,
62 /dec).

### Take-overs after the queue (`AFTER=1 takeover.mjs`, minutes 7-16)

Received unit orders 814 a minute; 100 a minute (12%) re-order a unit another source ordered less
than 3 s before (Eco 104 = 12%, Pressure 93 = 14%; minutes 5-9: 96 = 20%). Top pairs:

| Pair | Eco | Pressure |
|---|---|---|
| frontal > matchup | 18.5 | 20.0 |
| matchup > frontal | 16.8 | 18.6 |
| localdef > frontal | 4.5 | 6.3 |
| frontal > localdef | 4.6 | 4.8 |
| localdef ↔ natural | 5.8 / 5.5 | |
| frontal ↔ laterguard | 3.8 / 2.8 | |
| matchup ↔ tankmicro | 2.4 / 2.3 | 2.0 / 1.9 |
| localdef ↔ charge | | 2.2 / 2.0 |
| convoy ↔ laterguard | | 2.0 / 1.9 |

The home staging ↔ later-base guard churn from before the queue (110/102) is gone after the
queue's filters. The push ↔ fight pair (~37 a minute) is what the registry must end.

### Budget split (minutes 7-16, after the queue)

| Share | Cmds/min | Per 10 s | Why |
|---|---|---|---|
| fights (matchup, Tank facing, Panzerfaust pack) | 90 | 15 | Today's fight sources at one command per source per send tick come to 80 (Eco 83, Pressure 74). Fights keep that rate. |
| army movement (push, defence, scout, special) | 70 | 11 | Movement at one command per source per 2 s comes to 55 (Eco 57, Pressure 51); per send tick it is 104. Movement must come down to about one command per squad every 2 s. |
| economy and production | 25 | 4 | Measured 15 a minute in both matchups; room for expansions and production bursts. |
| slack | 15 | 3 | Bursts and emergencies. |
| total | 200 | 33 | |

Movement is the share that has to change most. The largest movement sources are `frontal` (76 a
minute, 22% repeats) and `natural` (54 a minute, 27% repeats, mostly station seats re-dealt).

## Handoff to Phase 1

- **Configs:** capped `cfg-apsmo` + `$TT1`; no limit `cfg-apsmo` + `$NQ`; uncapped `cfg-mpsmo` +
  `$TT1` (the line's APM keys do nothing without `apmcap`). Bench build v211.
- **Gap:** seeds 5-14 pooled −0.014 ± 0.013 (Eco −0.015, Pressure −0.048, Rush +0.045); Eco and
  Pressure together −0.031 ± 0.016 against the bar of −0.02. Down from −0.082 on v199 (seeds
  10-14), because the capped build improved.
- **Demand, bound and take-over tables:** above (runs `n0`, `U7`, `C7`, `U8`, `C8` in
  `fight-bench-fourth/runs`).
- **Budget split:** fights 90, movement 70, economy 25, slack 15. Written into Phase 2 and Phase 3
  exit criteria.
- **Roles for Phase 1** come from the source table: push (frontal, convoy, breakout, charge, deny,
  breach, raid), pack (pfpack), fight (matchup, tankmicro), defence (natural, natguards, localdef,
  homestage, laterguard, route, fwdtank, hometank), scout (scout), special (gather, third, early).
- **Tools:** `squadsim.mjs` and `takeover.mjs` take `AFTER=1` (each received `.cmd` line goes to the
  decision order with the same tick and units, else to the source that last ordered its first
  unit), `FILT=<opponent>`, and a `TA`/`TB` minute window.
- **Decide before Phase 1.** The plan was written for a −0.110 gap (Eco and Pressure). It is now
  −0.031, close to the −0.02 bar, with the same demand as before. Phases 1-4 remain the way to fit
  under 200 without orders waiting. The smaller remaining gap could also be chased directly: Pressure
  on Chokes and Crossroads, and whichever v199 → v211 change helped the capped build.

## Fresh-Seed Check (seeds 15-19, 2026-12-12)

Asked after Phase 0: does the cap already meet the bar? Same build (v211), same configs, U9
uncapped vs C9 capped, Eco and Pressure seeds 15-19 (120 each), Rush seeds 15-17 (72). C9: mean
129 APM, peak 198, at 198+ 36% of seconds, never over.

| Seeds | All | Eco | Pressure | Rush |
|---|---|---|---|---|
| 15-19 (U9/C9) | −0.030 ± 0.020 | +0.000 ± 0.038 | −0.063 ± 0.026 | −0.028 ± 0.038 |
| 5-19 pooled (936 each) | −0.019 ± 0.011 | −0.010 ± 0.021 | −0.053 ± 0.016 | +0.021 ± 0.020 |

Eco and Pressure together: −0.032 ± 0.023 on seeds 15-19 and −0.031 ± 0.013 over seeds 5-19.
**The cap does not meet the −0.02 bar.** The cost is Pressure, the same on every seed set
(−0.058, −0.037, −0.063).

Three Pressure maps carry about 85% of it (30 games each, seeds 5-19, uncapped → capped):

| Map | Seeds 5-9 | 10-14 | 15-19 | Pooled |
|---|---|---|---|---|
| Chokes | 1.00 → 1.00 | 0.90 → 0.60 | 1.00 → 0.60 | 0.97 → 0.73 (−0.233) |
| Doppelganger | 0.70 → 0.50 | 0.70 → 0.60 | 0.70 → 0.45 | 0.70 → 0.52 (−0.183) |
| Crossroads | 0.75 → 0.55 | 1.00 → 0.80 | 0.90 → 0.90 | 0.88 → 0.75 (−0.133) |

Other pooled losses: Eco Wald des Todes 0.87 → 0.70, Rush Schone Tage 0.47 → 0.30 (18 games), Eco
Schone Tage 0.80 → 0.70. Gains: Rush The River 0.66 → 1.00 (18 games), Eco 3 Player 0.83 → 1.00.
