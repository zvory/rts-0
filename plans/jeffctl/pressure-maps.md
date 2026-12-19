# Where the Cap Costs Against Pressure (Chokes, Doppelganger, Crossroads)

Date: 2026-12-13. Build v211 (bench `fight-bench-fourth`), capped `cfg-apsmo` + `$TT1` vs uncapped
`cfg-mpsmo` + `$TT1`, Pressure, seeds 5-19 (runs U7-U9 / C7-C9; subsets `sub/m3-<map>-U|C`).
Traced replays: runs `tU` / `tC` (all 30 Doppelganger games, plus the 7 Chokes and 9 Crossroads
games capped Jeff did worse in). Every traced game replays its untraced result exactly.

## Summary

Over seeds 5-19 the cap costs Pressure −0.053, and about 85% of that is these three maps (pooled,
uncapped → capped, 30 games each): Chokes 0.97 → 0.73, Doppelganger 0.70 → 0.52, Crossroads
0.88 → 0.75. Capped worse in 29 games, better in 7.

- **Not production and not the opening.** Tanks built by minute are the same capped and uncapped
  on all three maps (`tankmade.mjs`), and losses before minute 6 are about equal.
- **Tank losses in minutes 6-11.** Jeff Tanks lost (30 games): Doppelganger 46 → 183, Chokes
  134 → 173, Crossroads 105 → 142, almost all to enemy Tanks. Over all 360 Pressure games capped
  Jeff loses 3.7 Tanks to enemy Tanks in minutes 6-12 against 2.8.
- The extra losses come from three different decision paths, one per map, all set off by the cap
  shifting timing. None is the Tank micro losing fights it would otherwise win.

## Doppelganger: the trap breach starts too early

`trap_breach.rs` opens trap lines across Jeff's route. A line with a trap on Jeff's half opens as
soon as 8 Tanks are spare (`START_TANKS`); only enemy-half lines need Jeff to outnumber the enemy
Tanks it knows of. The breach takes every spare Tank, including new ones at home, so they reach the
line strung out.

| | Uncapped (30) | Capped (30) |
|---|---|---|
| Breach start | 7:54-10:50; side 1 8:13-10:23 | 7:17-17:09; 15 games before 8:30 |
| Jeff Tanks at start | 11-17 | 7-9 when before 8:30 |
| Pressure Tanks alive at start | 0-5 (0 in the 7:54 starts) | 1-7 when before 8:30 |
| Tank deaths owned by the breach (min 6-11) | 2 of 46 | 71 of 183 |
| Side 1 losses | 0 | 7, every one with a breach at 7:17-8:23 |

In the early capped starts Jeff knew of 0-4 enemy Tanks (`enemy_tanks_known`, mostly 0-1) while
Pressure had 1-7 alive. Side 1 early starts lose 5-12 Tanks in the next 3 minutes; side 2 early
starts lose 2-9 and kill 6-16. Uncapped Jeff starts the breach only after it has beaten Pressure's army.

The breach code is identical in both builds. The cap only shifts timing so that Jeff reaches 8 spare
Tanks before Pressure's army is beaten. Gating on known enemy Tanks would not stop it: with 8 Tanks,
the enemy-half rule (1.2 × known + 2) passes even at 4 known. A gate needs another signal: the push's remembered enemy army (`enemy_army`), a
higher Tank minimum for an early line, or a recent win.

## Chokes: the push falls back from its first anchor

In the 7 traced capped losses (all wins uncapped), the capped push falls back at its first anchor
(`anchor` falls) in 6 games, up to 5 times a game. The uncapped push never does, in any of the 7.
While launched in minutes 7-11, the capped push carries fewer Tanks (5.2 vs 6.8, same Riflemen 4.9
vs 5.0). Example s15-p1: both trade about evenly in the 8:20-8:45 forward fight. Uncapped
regroups 4-6 Tanks within 30 s, relaunches at 9:30 and holds the forward ground, where it kills
~27 Pressure Tanks for 3. Capped has 3 Tanks left, its push stays empty to ~10:10, and Pressure
masses and pushes Jeff back. Dying Tanks' owner: `frontal` 34 of 82 capped vs 19 of 34 uncapped.

## Crossroads: the push launches late or not at all

In the 9 traced capped flips the push launches at 8:28-9:11, or not by 12:00 in 3 games; uncapped
launches at 6:34-9:05 (median ~7:20). Capped pushes carry fewer Riflemen (3.8 vs 6.8). Without a
push, capped Jeff's Tanks stay at home under local defence and the forward Tank, or go on Tank
raids, and fight Pressure's waves there: `matchup` owns 37 of 83 capped Tank deaths (8 of 25
uncapped), `fwdtank` 12, `localdef` 9. Why the launch waits is not yet isolated.

## What This Means

- **Doppelganger is a Jeff decision bug the cap exposes:** an early breach with 8 Tanks into an
  intact enemy army. It is fixable on its own as a Jeff-only switch, and it would also protect
  uncapped Jeff from the same timing. Doppelganger as a whole is about 0.015 of
  Pressure's −0.053.
- **Chokes and Crossroads are thinner, slower pushes:** fewer escorting units and later or repeated
  regrouping. That is unit movement under the budget, what Phases 1-2 of this plan target, not
  one rule to fix.

## Tools (bench `tools/`)

- `pushsum.mjs <dir> [map]`: per traced game, the result, breach start, first push launch,
  falls (time and reason), empty-push seconds, and Tanks lost.
- `tankowner.mjs <dir> [map]`: for each Jeff Tank death, which source last ordered it, and which
  ordered it most in its last 20 s.
- `lossmin.mjs` (fixed for deaths after minute 20), `tankmade.mjs`, `timeline.mjs`, `gamecmp.mjs`,
  `flips.mjs`.

## Doppelganger under the 22-per-5 s cap (2026-12-15)

The 30 W22 Doppelganger games traced (`runs/tW22`, ship/v212.exe, `cfg-apsmo` + `$T22`; every
traced game replays its W22 game command for command), against `tU` (uncapped) and `tC` (cap 200).

**Where the gap is.** Jeff Tanks lost in minutes 6-11: uncapped 46, W22 120, cap 200 183. The
breach owns 37 of W22's 120 (uncapped 2 of 46). The losses sit on one start corner: Jeff
bottom-right as side 1 (seeds 7, 8, 9, 12, 14, 15, 17, 19), where W22 goes 0-6-2 (uncapped 3-0-5).
There W22 loses 9-12 Tanks in minutes 6-11 and kills 7-14; uncapped loses 0-5 and kills 16-21.
From the other corner W22 starts the breach at 10:00 or later and loses no game.

**What the bad breaches look like** (`tools/breachst.mjs`, `brsig.mjs`, `brroom.mjs`):

| | W22 bottom-right starts | Uncapped starts before 9:00 |
|---|---|---|
| Start | 8:05-8:48 | 7:54-8:58 |
| Jeff Tanks / taken | 9-12 / 8-9 | 11-14 / 9-10 |
| Pressure Tanks alive | 4-5 | 0-1 |
| `enemy_tanks_known` | 0-4 (mostly 1) | 0-1 |
| Next 3 min, lost / killed | 5-13 / 2-16 | 0-2 / 0-14 |

The line is Pressure's natural line, 3 traps at (36, 39-43), on the enemy's half, so the start
only needs `superior` (own Tanks ≥ 1.2 × known + 2). Jeff remembers 1 of Pressure's 4-5 Tanks,
so it passes. The push's own `enemy_army` does not separate good and bad starts either (0-1,430
in bad ones, 0-1,505 in good ones). (The trace prints positions in Jeff's mirrored frame on this
corner: x, y = 166 - real.)

Two ways the bad breaches lose:

1. **No room for a volley, Tanks parked in front of the line** (W22 s8, s14, s17; cap 200 s8,
   s14, s15, s17). In `clear_step`'s Look stage every Tank is first sent to `rest`, 21 tiles
   back from the trap along the route, here about (50-56, 55-62), in front of Pressure's natural.
   Then `concave_posts`/`fire_posts` find no room (remembered enemy Tanks), the trap is "passed
   over", and with all three passed over `pick_target` returns nothing and no new order goes out.
   The Tanks stay parked there. Every 20 s (`SKIP_TICKS`) the cycle sends them to `rest` again,
   until the 90 s stall hands them back. Pressure's Tanks pick them off there (deaths at
   51-56, 59-63), and new Tanks walk in one at a time from home. These breaches never form a
   volley (`contested 0`). Every breach that went well formed at least one.
2. **Volley line formed in front of an intact army** (W22 s12, s15): one trap had room, the
   concave formed, Pressure's 4-5 Tanks plus new ones came at it: 10 lost for 2 killed, and
   13 for 10.

The breach start resets the push (`memory.containment = Default`), so the push's own retreat
rules no longer apply to those Tanks. Why uncapped Jeff waits to about 9:40-10:20 on the same
seeds is not traced (the breach logs nothing while idle). When it does start, Pressure has 0-2
Tanks left.

**Fix candidates (Jeff-only switches, not built):**
- Room check before starting: an enemy-half breach starts only if some trap in the line has room
  for a volley, so the push is not reset for nothing; and in Clear, no Tanks go to `rest` before
  the room check, and a line with no room anywhere and nothing shot hands the Tanks back. Covers 3 of
  the 5 W22 breach losses (cap 200: 4 of 6).
- A stronger start gate for the volley-into-army case: a higher Tank minimum for enemy-half
  starts, for example 12 taken. W22's bad starts took 8-9; uncapped's good early starts took 9-10,
  so those would wait a minute or two too.

### `brroom` test (2026-12-16): fixes the parking, no outcome change

Switch `brroom` (Jeff's AI V1.1, off; branch zvorygin/jeff-breach-room 61af93aea on top of
jeff-apm-cast f3b3ab763 = newest main 641a3da6a + apmcast on + the other session's `brmin`/`brodds`,
both off; exe ship/spbr1): (1) no breach start unless some trap of the line has room to work it
(on Jeff's half: safe posts; anywhere: a concave reachable from the group and firing posts);
(2) in the Look stage the room check comes before any Tank moves; (3) with nothing to work and
nothing worked yet, the Tanks go back to the push (Assemble, 60 s restart wait). Off = sp224
command for command (runs/idR: Pressure Doppelganger s17 p1 = BA33, Eco s15 p1 = FA).

At the user's 200 cap (33 per 10 s, `TT1`, cfg-apsmoe), runs/R33 traced, against the other
session's switches-off bases (BA33 + A for Pressure, A + FA for Eco; sub/B33D):

| Doppelganger | n | Base | brroom | Diff | Tanks lost 6-12 |
|---|---|---|---|---|---|
| vs Pressure, s5-19 | 30 | 0.967 | 1.000 | +0.033 ± 0.033 | 5.37 -> 4.93 |
| vs Eco, s10-19 | 20 | 0.700 | 0.675 | -0.025 ± 0.077 | 10.90 -> 10.15 |

- Mechanism works: 0 "no room for a volley" parkings (447 traps passed over before moving,
  64 hand-backs, 308 held starts).
- On this build Pressure Doppelganger is already near the ceiling. The W22 side-1 losses
  (v212, no escort, no apmcast) do not happen here. Pressure s5-19 has only 4 openings, so
  ±0.04 is about the resolution.
- Eco Doppelganger's early breaches (other session's traced BB33) lose 7-12 Tanks for 1-5. Only
  3 of the 8 bad ones are the no-room parking; 5 form a volley line about 20 tiles from Eco's natural
  line and lose it to Eco Tanks and machine gunners Jeff did not remember (Jeff remembers ~1,000
  value while Eco has ~9 Tanks). Remembered-army gates (`brodds`) cannot see that either.
- Side effect to fix before any reuse: the start check is looser than `pick_target` (one firing
  post instead of `SHOOTERS_TO_FIRE`, no skip filter). So several breaches start, hand back after
  1-16 s and restart a minute later (130 starts in 50 games), and every start resets the push.

**Verdict:** not adopted. The real Eco Doppelganger loss is the volley into an army Jeff has not
seen. The next candidate there is a look before a contested volley on the enemy's half: no Scout
Car look, no concave.

### `brlook` test (2026-12-17): the look works, the Eco losses are elsewhere

**Why the bad Eco volleys happened** (`tools/brlook.mjs` on the other session's BB33 and R33
traces, every Look stage end before 14:00; Tanks lost / killed in the next 2 min):

| Look outcome | vs Pressure | vs Eco |
|---|---|---|
| Car at the peek, sees Tanks | 0.70 / 6.96 (23) | 0.25 / 3.25 (4) |
| Car short, peek would have seen Tanks | 1.94 / 7.06 (36) | 5.86 / 6.21 (28) |
| Car at the peek, empty | 0.38 / 3.27 | 0.64 / 2.41 |
| Car short, empty | 0.64 / 3.68 | 2.82 / 3.23 |
| No car, Tanks remembered | 2.82 / 8.03 | 1.08 / 2.38 |

The 20 s look timed out with the Scout Car 20-30 tiles short. It started up to 45 tiles away,
idled ~4 s, and the fight micro (`matchup`) gave it attack orders that stopped it: the breach's car
is not in matchup's reserved set. Then the concave formed blind into Eco Tanks a real look would
have seen.

**Switch `brlook`** (Jeff's AI V1.1, off; zvorygin/jeff-breach-room c60690527 + fix 08de4c302, on
top of newest main c3a46d57a, which makes Tank Traps slow overlapping vehicles):
- A trap on the enemy's half is volleyed only after the Scout Car really stood at the peek.
- No 20 s timeout volley: 40 s wait (`brlook=N` for N s), then the trap is passed over.
- The fight micro leaves the breach car alone while it looks.
- Nothing looked at and workable: the Tanks are handed back.
- Fix (08de4c302): a car killed on the look ends the breach. The first version passed to the
  next trap of the same line and volleyed it blind (6-8 Tanks lost each, Eco s17-p1, s19-p2).
  For 180 s after, with no car left, no blind enemy-half volley and no enemy-half-only start.
- With no car at all, the old blind look still applies. Off is identical: runs/idK and runs/idM
  (Pressure s17 p1, Eco s15 p1) match runs/L2 byte for byte.

The main change means old baselines don't apply. Fresh base runs/L2 = spbr2 off; runs/K1 =
first brlook (spbr2); runs/M1 = with the fix (spbr3). All TT1 (33 per 10 s), cfg-apsmoe, traced,
Pressure Doppelganger s5-19 and Eco Doppelganger s10-19, both sides.

| Doppelganger | n | Base | brlook | brlook + fix | Tanks lost 6-12 (base / fix) |
|---|---|---|---|---|---|
| vs Pressure | 30 | 1.000 | 1.000 | 0.983 (-0.017 ± 0.017) | 4.67 / 5.20 |
| vs Eco | 20 | 0.850 | 0.875 | 0.875 (+0.025 ± 0.057) | 9.25 / 9.30 |

Volleys started before 14:00 (count, Tanks lost, Tanks killed in the next 2 min):

| | Base | brlook | brlook + fix |
|---|---|---|---|
| vs Pressure | 110, 58 lost, 363 killed | 66, 34, 268 | 55, 16, 195 |
| vs Eco | 26, 30 lost, 62 killed | 15, 22, 17 | 14, 0, 24 |

- Mechanism works: no "car short" volley is left, and Eco volleys lose nothing. Notes in M1:
  57 "no look in 40 s", 32 cars killed on the look, 7 "no car since one was killed".
- Pressure volleys become far cheaper (0.29 lost per volley against 0.53) but half as many, so
  fewer kills. Pressure Doppelganger is at the ceiling on this main (30/30 base).
- **The Eco losses are not the volley.** In minutes 6-12, Eco costs Jeff 9.3 Tanks per game:
  6.75 outside any breach and 2.55 during breach time. During breach time they now die at the
  rest point while the car looks: 28 of 51 deaths come right after "enemy Tanks close: standing to
  fight". Eco's larger Tank army comes out through the line wherever the Tanks wait.
- On this main the bad volley was already rarer: base Eco volleys lost 30 Tanks over 20 games
  before 14:00, against 5.9 per bad look on the older build.
- Per game it is a wash. Eco s14-p2 went from losing to winning; s19-p2 (now a loss) and s16-p1
  (extractors 0/25) went worse. Pressure s13-p1 went from a win to mixed.

**Verdict:** not adopted. `brlook` is correct behaviour and cheaper per volley, but outcome-neutral.
The Eco Doppelganger gap is the Tank fight outside the breach (6.75 of 9.3 Tanks lost in minutes
6-12). Tools: `tools/brlook.mjs` (look outcomes, mirror-aware), `tools/pairall.mjs` (paired score
plus Tanks lost 6-12).

### Eco Doppelganger Tank losses (2026-12-17): the push's first-anchor fall-back

Read-only study of the traced runs/L2 (base, switches off) and runs/M1 (brlook), TT1 33/10, newest
main c3a46d57a. 20 Eco Doppelganger games (s10-19, both sides), 30 Pressure Doppelganger games as
the comparison. New bench tools: `tankkill.mjs`, `launches.mjs`, `tankctx.mjs`, `pushend.mjs`.

**Where the Tanks die.** Eco costs Jeff 9.25 Tanks per game in minutes 6-12, Pressure 4.67.
- Inside a launched push it is the same against both: 3.25 against 3.33 per game.
- Outside it, 6.00 against 1.33. That is the whole gap.
- At each Eco death there are 8.3 Machine Gunners, 4.1 Tanks and 3.2 Panzerfausts within 10
  tiles (Pressure: 1.3 Tanks, 0.7 Panzerfausts). Eco Tanks fire 79% of the killing shots, MGs 17%.
- The deaths are 0.64 of the way to Eco's start, and 47% of the dead Tanks last had an order from
  the frontal push (a `move`, 0-2 s before death).

**What happens.** The push launches at ~6:40-6:50 and again at ~9:00. About a minute later it turns
round: 26 of 41 Eco push ends are the `anchor` fall-back (`outweighed` in push.rs), against 2 of 34
in Pressure games. The fall-back moves every Tank and Rifleman to the regroup point with plain move
orders, and Eco's army follows.

| 41 Eco push ends, minutes 6-14 | n | In the push: lost / killed | Next 60 s: Tanks lost / killed | Next 60 s: value lost / killed |
|---|---|---|---|---|
| `anchor` fall-back | 26 | 0.54 / 0.96 | 5.50 / 3.23 | 4,114 / 3,111 |
| Other ends | 15 | 0.93 / 3.53 | 1.20 / 1.47 | 1,018 / 2,274 |

- 62% of all Eco Tank losses in minutes 6-12 (5.70 of 9.25 per game) come in the 60 s after an
  anchor fall-back. Against Pressure it is 0.27 of 4.67 (6%). M1 is the same (5.70 of 9.30).
- **Every one of the 26 falls was a near-even sighting.** The enemy the push saw (spotters
  included) was 1.00-1.29 times its own weight. In 17 of 26, the enemy within the push's own sight
  was *smaller* than the push (own-sight / ours 0.07-0.99).
- The rule: at the first anchor the push falls back at front > ours (ratio 1.0, `holdfirst` off),
  and `front` counts what spotters see up to 16 tiles out (`contactfront` off). Raids and forced
  waves wait for ROUT_RATIO 1.5. The shipped V1.1 push has no anchors, so "first anchor" is the
  whole march. Neither switch is in JEFF_V1_1_FEATURES, so live Jeff behaves like the bench.
- This is the November Classic-vs-Pressure finding ([[jeff-field-gate]]: 19 of 21 first-anchor
  falls at f/o 1.0-1.3) reappearing against Eco. `holdfirst` was then noise-level vs Pressure and
  never tried against Eco, which did not exist yet.
- The cap makes it worse (the APM session's Eco fight study: capped Tanks lost in the 45 s after
  a fall 5.77 against 4.36 uncapped). `fbhold` (hold under fire while re-forming, 53fb5869a) did not
  help: standing still under fire trades no better than walking away.

**Candidates** (none built; both switches already exist in push.rs):
1. `holdfirst`: fall back only at 1.5x. All 26 Eco falls were below 1.29.
2. `contactfront`: weigh only enemies in the push's own sight. That would have kept 17 of 26.
3. Launch side: no launch into a fight it would turn round from (ours against the remembered
   enemy at launch). Needs code.
Test 1 and 2 on the same 50 Doppelganger games (Pressure s5-19, Eco s10-19) against runs/L2, then
the wider Eco set, since `holdfirst` cost Classic vs Pressure in November.
