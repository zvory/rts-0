# Phase 3 — Panzerfaust Pack and Scout Routes

Status: done (2026-12-09): nothing adopted, see the checkpoint in phase-3.md

## Goal

Cut the Panzerfaust pack from about 81 commands a minute (43 moves + 38 queued dig-in Holds, late
Eco, before filters) to 30 or fewer, and Scout Car routes from about 25 to 10 or fewer. Charges,
flees and spotting must stay exactly as fast as now.

The pack rests `BACK_TILES` behind Jeff's biggest Tank group, with each Panzerfaust on its own slot.
Every decision it re-slots as the group's centre drifts and digs in again: its moves carry 178 unit
orders a minute, 62% jumping 2-4 tiles. Scout Cars get their route as a chain of queued waypoint
moves (15 queued a minute + 10 moves), which is re-sent when it is recomputed.

## Touch Points

- `server/crates/ai/src/ai_core/decision/jeff_v1_1/faust_pack.rs`: rest placement, slots, dig-in.
- `jeff_v1_1/faust_pack/safe.rs` (`pfsafe` route).
- `jeff_v1_1/scout.rs`.
- `jeff_v1_1/order_keep.rs`, where a shared keep rule fits better than in the module.

## Design

1. **Held rest anchor (`pfslack`, tiles).** The pack's rest anchor is held until the Tank group's
   centre is `pfslack` tiles from it, or the pack is out of its band (too far behind, or ahead of
   the Tanks). This is the `asmkeep` pattern. Slots are recomputed only when the anchor moves.
2. **Dig in once.** The queued Hold goes with a re-slot only, never on its own.
3. **Charges untouched.** Charge, rocket and flee orders bypass the slack completely.
4. **Scout routes (`scoutroute`).** A route is re-sent only when its next two waypoints moved more
   than a tile or the target changed. A Scout Car fleeing danger is ordered at once.

## Steps

1. Add the switches (`pfslack` off = today's behaviour) and confirm byte-identical games.
2. Mechanism check on 5-10 games using the PF hit log (`pfstats`/`pfhits.mjs`):
   - charges per game unchanged;
   - rockets fired per charge unchanged;
   - the distance from pack to Tank group at charge time unchanged.
3. Demand meter, then win rate with no limit, then the capped check.

## Exit Criteria

- **Demand:**
  - pfpack + its queued Holds ≤ 30 commands a minute, minutes 7-16 of Eco;
  - Scout Car orders ≤ 10.
- **Panzerfaust kills:** enemy Tanks killed by Panzerfausts per game within noise of the Phase 2
  no-limit runs.
- **No-limit win rate:** at least the Phase 2 result − 0.02.

## Manual Testing Focus

In one match against Eco, check that:
- the pack still follows the Tanks into a fight;
- the pack still charges an enemy Tank together;
- the Scout Car still reaches and watches its posts.

## Handoff

Give the adopted values, the PF charge and kill numbers, and the final demand table that goes into
Phase 4.

## Results so far (2026-12-09)

- `pfslack` (`faust_pack.rs`, tiles, default 3): the pack's slot/group drift before a re-send.
  `pfslack=6`, Eco seed 5 (24): received 438 → 413 a minute, pack −12 (−20%); its unit orders −25%.
  The pack re-sends on a member joining, a 3-tile centre drift and per screen Rifleman; every
  re-send is a Move plus a queued Hold.
- `scoutlean` (existing switch, only the swing point and vantage): scout −17 commands a minute in
  the combination. The scout's per-decision route re-sends mostly never reach the game anyway: the
  push stages the Scout Car and the live stage filter drops them (Phase 0 Results).
- `tpause`/`tpkeep` (`tank_pause.rs`, v199): Tank pace stops 45 ticks and stopped Tanks left out of
  the 2 s formation re-issue. On top of the combination with `sqkeep=600` (`p4tp`, Eco seed 5, 24):
  received 380 → 363 a minute, push −9 (push Tank AttackMove 29 → 23). Longer keeps (`p5`:
  `sqkeep=1800`, `pfslack=9`) cut nothing more (361): the natural's re-sends that remain are
  take-overs from other systems, and the pack follows a Tank group that keeps moving (its slot jumps
  more than 3 tiles every ~4 s while the push walks).

## Checkpoint (2026-12-09): the cuts do not act like budget, and the combination loses

Combination `cA198`/`cN198`: v198, `cfg-ap8sl`, `$MM,dwell=60,ptkeep=1`,
`sqkeep=360,posthold=3,pfslack=6`. Same seeds 5-9 as the references, paired by game:

| Run | vs | Games | Diff |
|---|---|---|---|
| capped `cA198` | old capped `tt1192` | 240 | −0.044 ± 0.030 (Eco −0.017, Pressure −0.071) |
| capped `cA198` | uncapped `bu192` | 240 | −0.100 ± 0.028 |
| no limit `cN198` | no limit `nq192` | 240 | −0.060 ± 0.023 (Eco −0.029, Pressure −0.092) |

- **The cuts don't shorten the waits that matter.** The capped queue log (`waitcmp.mjs`,
  `waitpick.mjs`, Eco seed 5, minutes 5-16) shows that with the cuts:
  - fight-now orders wait the same: p90 4.7 → 5.2 s;
  - joining orders also wait the same: p90 6.8 → 7.3 s;
  - only "other" orders go out sooner: p50 1.5 → 0.8 s, p99 47 → 30 s.

  The queue sends about 170 a minute either way. Demand stays above the budget, so the window is
  always full when a fight starts. Cutting low-value orders only helps once total demand falls well
  under 200 a minute. 20% is far from that.
- **The combination also decides worse.** It loses with no limit too, so the harm is in the
  decisions, not in how they fit the cap. Paired games split early: 191 of 240 diverge before
  minute 6, many at 2:00-3:00. That points at switches active from the opening (`sqkeep`,
  `posthold`, `scoutlean`, `dwell`) rather than the pack. Bisection arms `h1c` (`sqkeep`,
  `posthold`, `pfslack`) and `h2c` (`dwell`, `ptkeep`, `scoutlean`) are capped, on seeds 5-9.

### Bisection and cap-timing diagnostics (2026-12-09)

**Build check.** `k199` is v199 with every new switch off, on the `tt1192` line. Its first 16
games are byte-identical to `tt1192`, so the losses come from the switches, not the build.

**Bisection** (capped, seeds 5-9, paired vs `tt1192`):

| Arm | Switches | All (240) | Eco | Pressure |
|---|---|---|---|---|
| `h1c` | `sqkeep=360,posthold=3,pfslack=6` | −0.025 ± 0.026 | +0.008 | −0.058 |
| `h2c` | `dwell=60,ptkeep=1`, `scoutlean` | −0.040 ± 0.028 | −0.063 | −0.017 |

Neither half gains and both lean negative. **Nothing from Phases 1-3 is adopted.**

**Where the cap costs games.** These arms replay the 48 games whose result differs between
`tt1192` (capped, 18 of 48) and `nq192` (no limit, 35 of 48). Re-running a flipped game pulls its
result back toward the middle, so the reference is a null arm: `n204`, a 204 APM cap. It is the same
budget (34 vs 33 a window) and the game still diverges. Bench-only switches in v200/v201:
- `apmfrom`/`apmto`: the cap holds only inside a time window;
- `apmfree`: one class of orders goes past the cap uncounted.

| Arm | Wins of 48 | vs null |
|---|---|---|
| null `n204` | 30 | 0 |
| capped only from minute 6 (`f6`) | 30 | 0 |
| capped only before minute 6 (`t6`) | 37 | +7 |
| fight-now orders free (`x1`) | 32 | +2 |
| fight-now + joining free (`x2`) | 38.5 | +8.5 |
| all army orders free (`x3`) | 32.5 | +2.5 |
| Tank orders free (`x4`) | 34 | +4 |
| `apmttier=2` (`tt2`) | 29 | −1 |
| `apmttier=2,apmifight=2` (`q2`) | 26.5 | −3.5 |

Noise is about ±4.7 a comparison: `x3` frees more than `x2` yet scores lower. Two weak findings:
- **When:** the cap costs games after minute 6. The opening cap is free.
- **Which orders:** waits on fight and joining orders matter most. Freeing fight-now orders alone
  does nothing.

The legal versions of that priority (`tt2`, `q2`) don't help. Reordering stays zero-sum: whatever
goes first, something else waits. Late-game demand (about 440 a minute with no limit) is more than
twice the budget.
