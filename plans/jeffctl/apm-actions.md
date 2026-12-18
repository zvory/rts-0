# Jeff's actions: what he sends and what the game's own mechanics could save

2026-12-13, build v211 (jeff-fourth-base 2f21d84ee). Data: the seeds 15-19 runs (U9 = uncapped, no
queue, 312 games; C9 = capped at 200, 312 games; Eco + Pressure on 5 seeds, Rush on 3) and n0 (48
traced runs, Eco and Pressure seed 5, the queue with no limit = `cfg-apsmo` + `$NQ`). Tool:
`fight-bench-fourth/tools/actrep.mjs <dir>` (TA/TB minutes, WIN/WINF merge windows in ticks).
Minutes 7-16 unless noted (the mid-game where the cap binds).

## 1. What the game counts

- **One action = one command the server receives** (`sim/src/game/apm.rs`: every `command_log`
  entry). The unit count does not matter: one command may name up to 256 units
  (`contract::MAX_UNITS_PER_COMMAND`). A queued (shift) order is its own command. The live meter is
  the last 10 s x 6. The score APM is the game's average after the first minute.
- **Selection costs nothing.** Box select, click select, control groups (`client/src/input/
  control_groups.js`) and the camera are client-only and never reach the server. A bot names its
  units in every command, so there is nothing to "select" or "put on a hotkey". The bot version of
  a player's box-select is **one command for many units**.
- So APM is saved only by sending fewer commands. Each unit-level order that could share a command
  with another one is the waste.

## 2. Built-in mechanics and whether Jeff uses them

| Mechanic (protocol) | What it saves | Jeff today |
|---|---|---|
| Multi-unit command (`units: [...]` on any order) | N units, same order, 1 command | Decision code: no (96% of raw commands name one unit). The capped queue regroups same-point orders (`apmgroup`) |
| Formation line (`FormationMove`, up to 128 points) | N units, each to its own spot, 1 command | Queue only: `apmform/apmexact/apmown` fold one-infantry moves that lie on a line. `apmpad` (padded lines, any points) was built and tested: no gain (v190) |
| Queued orders (`queued: true`) | Move then Hold without waiting | Used: Move + queued Hold per unit. One queued Hold for the whole group is a single command (queue groups holds) |
| Not re-ordering units that already do it | Repeat clicks | Queue drops repeats within 10 s (`apmref=10`), Holds to unmoved units (`apmhold`), same rallies (`apmrally`). `apmthere`/`apmwalk` (no time limit) exist, off |
| Production repeat (`AdjustProductionRepeat`) + `SetAutoBuildSettings` reserves | One command per change instead of one per unit trained | Not used by Jeff (Pressure uses it) |
| Rally points (`SetRally`, multi-stage, attack-move for army) | New units' first order | Used. Repeats dropped (`apmrally`): 1.9-2.9 rallies/min |
| Autocast (`SetAutocast`) | Ability re-casts | Only the Mortar has it; Jeff has no Mortars |
| Attack-move instead of per-target `Attack` | Fight micro | By design: matchup and Panzerfaust pack aim per unit |

## 3. What Jeff sends (minutes 7-16, commands per minute)

| Kind | Raw decisions (U9) | units/cmd | Queue, no limit (n0) | units/cmd | Capped (C9) | units/cmd |
|---|---|---|---|---|---|---|
| Move | 505 | 1.13 | 112 | 2.22 | 51 | 2.26 |
| AttackMove | 428 | 1.26 | 128 | 1.60 | 55 | 1.95 |
| HoldPosition | 376 (82% queued) | 1.04 | 63 (43% queued) | 3.34 | 21 (27% queued) | 3.73 |
| Attack | 54 | 1.19 | 29 | 2.01 | 12 | 2.34 |
| FormationMove (attack + plain) | 0 | - | 27 | 2.6 | 15 | 2.7 |
| PointTanks | 18 | 1.00 | 18 | 1.00 | 14 | 1.00 |
| Train | 11 | - | 11 | - | 11 | - |
| SetRally | 8 | - | 3 | - | 3 | - |
| Build, Research, UseAbility | 2 | - | 2 | - | 1 | - |
| **Total** | **1,403** | | **395** | | **184** | |

Over minutes 1-20: raw 880, no limit 258, capped 140 commands/min.

- The decision code orders unit by unit: 96% of raw Move/AttackMove and 99% of Holds name one
  unit. Most of it is the same order again (236/min exact repeats) or a Move + queued Hold pair
  per unit.
- The queue already removes 72% of the raw stream with no limit at all (1,403 -> 395), and under
  the cap it groups harder because orders wait (Hold 3.7 units per command, 15 lines/min).
- Even capped, 83-85% of Move/AttackMove commands still name one unit: those units go to
  different points, so only a formation line can carry them together.

## 4. What the mechanics could still remove

"Each" = that mechanic alone. "Stacked" = applied in order: repeats, rallies and unchanged Trains
dropped first, then the same order to several units in one decision merged, then the decision's
remaining Moves/AttackMoves (same kind) folded into one formation line. The line count is an
upper bound: it assumes any points can share a line, which needs `apmpad`-style padding.

| Mechanic | Raw (U9) | No limit (n0) | Capped (C9) |
|---|---|---|---|
| Repeat drop (unit already got this order) | 236 | 37 | 13 |
| Same order, same decision, one command | 278 | 13 | 2 |
| Formation line per decision | 505 | 96 | 22 |
| Production repeat instead of Train | 9 | 9 | 9 |
| Rally repeats | 8 | 0 | 0 |
| **Stacked, per decision** | **1,036 of 1,403 (74%) -> 367 left** | **155 of 395 (39%) -> 240 left** | **50 of 184 (27%) -> 134 left** |
| Stacked, movement orders wait up to 2 s (fights per decision) | | 186 (47%) -> 209 left | |
| Stacked, movement orders wait up to 5 s | | 210 (53%) -> 185 left | |
| Stacked, every order waits up to 1 s | | 215 (54%) -> 180 left | 72 (39%) -> 112 left |

Capped repeats left: 83% repeat an order sent over 10 s earlier, and 95% of those go to a unit
that has not moved away from that point since. They change nothing in the game; the 10 s repeat
window lets them through. `apmthere` would drop them.

### By source (no limit n0, stacked per decision)

| Source | Sent | Removable | Left | Repeat | Merge | Line |
|---|---|---|---|---|---|---|
| matchup (fights) | 84.7 | 16.5 | 68.1 | 1.8 | 5.1 | 9.6 |
| frontal push | 76.0 | 43.2 | 32.8 | 5.3 | 0.3 | 37.6 |
| pfpack (fights) | 58.4 | 16.6 | 41.8 | 0.0 | 7.0 | 9.7 |
| natural | 54.5 | 28.6 | 25.9 | 18.1 | 0.0 | 10.6 |
| localdef | 25.2 | 7.3 | 17.9 | 3.6 | 0.1 | 3.6 |
| scout | 16.6 | 12.4 | 4.2 | 0.8 | 0.0 | 11.6 |
| economy (Train, SetRally, Build) | 14.3 | 9.2 | 5.1 | 9.2 | 0.0 | 0.0 |
| homestage | 13.1 | 4.9 | 8.2 | 0.0 | 0.0 | 4.9 |
| laterguard | 10.6 | 2.8 | 7.9 | 0.5 | 0.0 | 2.3 |
| tankmicro (fights) | 9.7 | 2.4 | 7.3 | 0.4 | 0.1 | 1.9 |
| others (gather, third, convoy, raid, ...) | 30 | 10 | 20 | | | |

By Phase 0's budget: fights (matchup, pfpack, tankmicro) 153 -> 117 left (budget 90); movement
228 -> 118 (budget 70); economy 14 -> 5 (budget 25).

- **Movement is where the mechanics help**: the frontal push, natural guards and scouts order
  units to their own spots on the same decision. One line per decision would carry them; if
  movement may wait 2-5 s, more than half goes.
- **Fights barely shrink**: matchup and the Panzerfaust pack send each unit its own target or
  point, and no built-in command takes per-unit targets. Only fewer fight orders (Phase 3) cut
  them.
- **Economy**: production repeat would replace ~9 of 11 Trains/min (buildings switch unit only
  1.4-1.6 times a minute), but it hands spend timing to the sim's reserve settings instead of
  Jeff's spend plan.

## 5. What it would buy, and what has been tried

- Realistic savings under the cap, with no extra waiting: repeats to units already on their point
  ~12/min, production repeat ~9, lines ~7 (what `apmpad` actually added, 26 -> 33/min, of the 22
  upper bound), merges ~2: **~30 commands/min, ~16% of what Jeff sends capped**. Upper bound per
  decision 50 (27%), with 1 s waits 72 (39%).
- Freeing 16-27% is like raising the cap from 200 to ~240-275 at today's sending. On v192 a
  bigger cap did not help: apm 212 and 240 were no better than 200 (Eco+Pressure seeds 5-9,
  -0.006 and -0.025). `apmpad` (lines) -0.011 ± 0.019, production repeat judged not worth it (6%
  of budget), `apmthere`/`apmwalk` drops tested in the 2026-12-05/06 bundles and not adopted.
- Since then the capped build improved (+0.075 on seeds 10-14) and the remaining gap is Pressure
  Tank losses in minutes 6-11 on three maps, with Doppelganger's largest piece a trap-breach start
  rule, not budget (pressure-maps.md).

**Recommendation (before the test)**: before building more merging, re-measure the value of budget on v211: the
capped config at apm=275 (about what the per-decision savings free) on the Pressure games of
Chokes, Doppelganger and Crossroads (~24 games, same seeds as C7-C9). If 275 does not beat 200
there, the mechanics above cannot close the gap either and the work stays on decision changes
(Phases 1-3 and the breach start). If it does, the cheapest wins are, in order: `apmthere`
(repeats to units already on their point, ~12/min, already written), lines for the frontal push
and scouts (~50/min uncapped demand), then production repeat (~9/min).

## 6. Budget test on v211 (2026-12-13): budget matters now

The capped config at apm=275 (45 commands per 10 s instead of 33) on all 90 Pressure games of
Chokes, Doppelganger and Crossroads, seeds 5-19 both sides (`runs/R275`, ship/v211.exe,
`cfg-apsmo` + `${TT1/apm=200/apm=275}`). Two games at apm=200 with the same line (`runs/R200chk`)
reproduced C9/C7 command for command. Tool: `tools/budgetcmp.mjs sub/allP-U sub/allP-C runs/R275`.

| Map | n | Uncapped | Cap 200 | Cap 275 | 275 - 200 | 275 - uncapped | Tanks lost 6-11 (U/200/275) | APM mean 200/275 |
|---|---|---|---|---|---|---|---|---|
| Chokes | 30 | 0.967 | 0.733 | 0.950 | +0.217 ± 0.082 | -0.017 ± 0.051 | 4.5 / 5.8 / 5.1 | 143 / 177 |
| Crossroads | 30 | 0.883 | 0.750 | 0.833 | +0.083 ± 0.093 | -0.050 ± 0.081 | 3.5 / 4.7 / 3.6 | 137 / 159 |
| Doppelganger | 30 | 0.700 | 0.517 | 0.617 | +0.100 ± 0.061 | -0.083 ± 0.087 | 1.5 / 6.1 / 5.9 | 152 / 186 |
| **All** | 90 | 0.850 | 0.667 | 0.800 | **+0.133 ± 0.046** | -0.050 ± 0.043 | 3.2 / 5.5 / 4.8 | 144 / 174 |

- 275 recovers ~73% of the cap's cost on these maps (gap 0.183 -> 0.050). Peak 270, never over.
- It is not noise: of the 54 games the cap did not change, 275 moved 6 up and 5 down (mean 0.00);
  of the 29 games the cap made worse, 275 won back 17 and lost 2 more; of the 7 the cap made
  better, 2 fell back.
- The extra ~42 commands/min (minutes 6-11) go to movement: Move +16, AttackMove +14, Hold +8,
  Attack +3, PointTanks +1. The share of single-unit orders is unchanged (86-88%).
- Doppelganger's Tank losses barely move (6.1 -> 5.9): its trap-breach start is not about
  budget (pressure-maps.md). Chokes is almost fully fixed.
- This reverses the v192 result (212 and 240 no better than 200). The capped build has improved
  since, and these are the maps that carry the gap.
- Only the three gap maps against Pressure were run. Eco, Rush and the other maps were not.

So the built-in savings are worth building: every command they free is budget the cap can spend
again. Per-decision savings of 16-27% equal a cap of ~240-275 at today's sending. Next: an
apm=240 run on the same 90 games, to see how much of the gain the realistic ~30/min of savings
would buy. Then, in order: `apmthere` (~12/min, already written), formation lines for the frontal
push and scouts, then production repeat (~9/min).

## 7. Dose check: apm=240 (2026-12-13)

Same 90 games, same build and line with apm=240 (40 commands per 10 s; `runs/R240`). The
escort change adopted the same day (escort2 + e2new, 947ea949a) is not in v211 and not in these
runs, so all four columns pair exactly.

| Map | Uncapped | Cap 200 | Cap 240 | Cap 275 | 240 - 200 | 240 - 275 |
|---|---|---|---|---|---|---|
| Chokes | 0.967 | 0.733 | 0.867 | 0.950 | +0.133 ± 0.093 | -0.083 ± 0.076 |
| Crossroads | 0.883 | 0.750 | 0.733 | 0.833 | -0.017 ± 0.094 | -0.100 ± 0.097 |
| Doppelganger | 0.700 | 0.517 | 0.600 | 0.617 | +0.083 ± 0.068 | -0.017 ± 0.081 |
| **All 90** | 0.850 | 0.667 | 0.733 | 0.800 | **+0.067 ± 0.049** | -0.067 ± 0.049 |

- Points: 200 -> 0.667, 240 -> 0.733, 275 -> 0.800, uncapped 0.850. Each +36 APM buys about
  +0.07 here; 240 gets about half of 275's gain. The 240-275 difference is 1.4 SE.
- 240 wins back as many of the 29 games the cap made worse as 275 does (17 each; 10 the same
  games, 7 only by 240, 7 only by 275, 5 by neither). It loses more of the rest: of the 54 the cap
  did not change, 3 up and 8 down (275: 6 up, 5 down); of the 7 the cap made better, 3 fall back
  (275: 2).
- Tanks lost in minutes 6-11: Chokes 5.8 -> 4.5, Doppelganger 6.1 -> 4.4, Crossroads 4.7 -> 5.4
  (cap 200 -> 240). Mean APM 164, peak 240.

What it means for the built-in savings: the realistic ~30/min (16%, a ~240-equivalent cap) is
worth roughly +0.07 on these maps, with wide error; the 27% upper bound (~275) roughly +0.13. No
single piece is measurable alone on 90 games (`apmthere` ~12/min would be worth ~+0.02), so a
test needs the pieces together: `apmthere` + formation lines for the movement sources (frontal
push, natural guards, scouts), at apm=200, on these 90 games, against the 240 and 275 points.
Merged orders are not identical to more budget (lines assign slots their own way, dropped repeats
lose their nudge), so the bundle has to be measured, not inferred.

## 8. Savings bundle at apm=200 (2026-12-13/14): lines lose, `apmthere` is noise

Same 90 games, v211, TT1 at apm=200 plus `apmthere=1.5` (drop a move/attack-move like the unit's
last one to a point it already stands within 1.5 tiles of, units in a fight excluded) and
`apmpad=2` (padded formation lines, Tanks and Scout Cars in lines of their own). `runs/B1`.
Production repeat was left out (shared training helper, hands spend timing to the game).

**The mechanism worked.** Minutes 6-16, cap 200 -> bundle on the same games:

| Map | Army order wait | Time at cap | Lines/min | Units/cmd | Dropped as "already there"/min |
|---|---|---|---|---|---|
| Chokes | 2.03 -> 1.01 s | 68% -> 52% | 12.7 -> 29.0 | 1.78 -> 2.24 | 9.6 -> 47.3 |
| Crossroads | 1.83 -> 1.12 s | 64% -> 48% | 7.9 -> 20.6 | 1.86 -> 2.22 | 10.0 -> 38.5 |
| Doppelganger | 4.26 -> 1.32 s | 69% -> 51% | 20.6 -> 39.7 | 2.13 -> 2.72 | 10.5 -> 36.5 |

Army orders waited less than at apm=275 (1.43 s on the 8-game check).

**The games did not.** The bundle scored 0.639: -0.028 ± 0.046 vs cap 200, -0.094 ± 0.051 vs
240, -0.161 ± 0.053 vs 275. Chokes 0.767 (+0.033), Doppelganger 0.583 (+0.067 ± 0.057),
Crossroads 0.567 (-0.183 ± 0.081). On Crossroads it killed fewer enemy Tanks for the same
losses from minute 8 on (by minute 12: 19.4 vs 21.7 killed, 6.1 lost both).

**Crossroads split** (30 games each, same seeds):

| Arm | Score | vs 200 | Jeff Tanks lost by 12:00 | Enemy Tanks killed by 12:00 | Army wait |
|---|---|---|---|---|---|
| Cap 200 | 0.750 | – | 6.1 | 21.7 | 1.83 s |
| `apmthere` alone | 0.817 | +0.067 ± 0.067 | 4.5 | 22.0 | 1.94 s |
| `apmpad=2` alone | 0.617 | -0.133 ± 0.107 | 7.5 | 20.9 | 1.34 s |
| `apmthere` + `apmpad=1` (infantry lines) | 0.683 | -0.067 ± 0.092 | 6.3 | 21.2 | 1.32 s |
| Bundle | 0.567 | -0.183 ± 0.081 | 6.1 | 19.4 | 1.12 s |

- **Lines are the loss, even infantry-only ones.** They cut the wait, but units no longer land
  where Jeff sent them: the game assigns slots itself, a vehicle in a line goes to its tile
  centre instead of its exact point, and with `apmpad` on, kinds share a line (Tanks with Scout
  Cars, Riflemen with Panzerfausts and guns), so a swap is not a swap of equals. Only 10% of
  lines were fight-now orders (tier 0); 90% were joining and other army orders (tiers 1-2),
  so "lines outside fights only" would not remove the problem. This matches the earlier
  `apmpad` screen (no gain).
- **`apmthere` alone, all 90 games:** 0.706, +0.039 ± 0.042 vs 200, -0.028 ± 0.046 vs 240,
  -0.094 ± 0.047 vs 275. Chokes 0.700 (-0.033 ± 0.089), Crossroads 0.817 (+0.067 ± 0.067),
  Doppelganger 0.600 (+0.083 ± 0.059). It drops 20-32 more orders a minute, but the freed
  slots go to the backlog: army wait 2.03 -> 1.91 s (Chokes), 1.83 -> 1.94 s (Crossroads),
  4.26 -> 3.87 s (Doppelganger), time at cap 2 points lower. So whatever it does is not a budget
  effect; the likely one is that a Tank already at its spot no longer gets a fresh order that
  restarts its path and weapon teardown. Tank losses minutes 6-11: Crossroads 4.7 -> 3.9,
  Doppelganger 6.1 -> 5.9, Chokes 5.8 -> 7.5.
- Every variant "wins back" some of the 29 games the cap made worse (bundle 10, `apmthere` 13,
  240 and 275 17 each): that is partly regression to the mean, so only the means are compared.

**Verdict:** adopt nothing. Merged orders are not the same as more budget: the line route buys
back wait time but costs placement, which costs fights. `apmthere` is within noise and not a
saving. Production repeat (~9/min, econ tier) would not touch the army wait either. The 275 gain
came from movement orders getting out sooner (~42 more a minute); to get it at 200, the next
step is to find which waiting army orders those are (by source, from traced games) and send
those first, rather than to merge orders.

## 9. AlphaStar-shaped cap: 22 in any 5 s (2026-12-13/14), ADOPTED

Prompted by a review of how the game counts APM against SC2 (one command = one action whatever
the unit count, selection and camera free, so counting is lenient; the strict part was the cap's
shape: 33 in any 10 s, no room for a burst). AlphaStar's final limit was 22 agent actions in any
5 s (264/min), and one agent action (select + ability + target) is the same unit as one of our
commands. New switch `apmwin` (cap window in seconds); build v212 = v211 + `apmwin`, with it unset
byte-identical to cap 200 (Chokes s15 p1 = C9, Doppelganger s7 p2 = C7). Run `runs/W22`: the same
90 games and line with apm=264, apmwin=5.

| Map | Uncapped | Cap 200 | Cap 275 | 22 per 5 s | 22/5 - 200 | 22/5 - 275 |
|---|---|---|---|---|---|---|
| Chokes | 0.967 | 0.733 | 0.950 | 0.833 | +0.100 ± 0.056 | -0.117 ± 0.066 |
| Crossroads | 0.883 | 0.750 | 0.833 | 0.917 | +0.167 ± 0.084 | +0.083 ± 0.072 |
| Doppelganger | 0.700 | 0.517 | 0.617 | 0.550 | +0.033 ± 0.072 | -0.067 ± 0.079 |
| **All 90** | 0.850 | 0.667 | 0.800 | 0.767 | **+0.100 ± 0.041** | -0.033 ± 0.042 |

- About 55% of the cap-200 gap back (275: 73%; 240: 36%). Against 275 it is within noise.
- Mechanism: no 5 s window above 22 in any game (5 s peak 264/min); score APM 170 (cap 200: 139),
  live meter at 264 about half of the time. Sustained rate is higher than 200 (264 vs 198) but
  bursts are smaller (22 in 5 s vs 33).
- Tanks lost minutes 6-11: Chokes 5.8 -> 4.3, Crossroads 4.7 -> 2.9, Doppelganger 6.1 -> 4.0.
- For scale, humans in this game (40 recent beta games): score APM median 68, 10 s peak median
  234, 5 s peak median 300.

**Verdict:** ADOPTED by the user on 2026-12-14 as the cap's default: `CAP_APM` 264,
`CAP_WINDOW_SECONDS` 5 (v213). apm=200,apmwin=10 replays the old cap. The bench's capped
baseline is now W22 (`T22` in tools/env.sh); `TT1` keeps the old cap, pinned with apmwin=10. The
cap (`apmcap`) is still a bench switch, not in the shipped feature list.

## 10. Which waiting orders the 275 cap gets out (2026-12-14, traced)

The 46 traced games of the three-map review (all 30 Doppelganger, plus the 16 Chokes and
Crossroads games cap 200 lost) were already traced at cap 200 (`runs/tC`) and uncapped (`tU`).
They were traced again at apm=275 (`runs/tR275`, same v211 line). Every traced 275 game replays
its untraced R275 game exactly. New tool `tools/srcwait.mjs` gives each sent command the source
of the latest traced decision for its first unit, and its wait from the queue log; all 242,382
sends paired.

**Minutes 5-12, all 46 games, cap 200 -> 275:**

| Source | What it is | Sent/min | Mean wait | Unit-wait s/min |
|---|---|---|---|---|
| `matchup` | fight micro | 31.1 -> 42.4 | 1.11 -> 0.50 s | 58 -> 39 |
| `frontal` | the push | 23.5 -> 30.3 | 2.32 -> 1.06 s | 135 -> 73 |
| `natural` | Rifleman stations, natural guards | 27.6 -> 33.9 | 3.52 -> 1.29 s | 158 -> 65 |
| `pfpack` | Panzerfausts with the push | 13.9 -> 18.1 | 2.18 -> 0.98 s | 211 -> 118 |
| `homestage` | home staging | 10.3 -> 13.5 | 2.98 -> 1.31 s | 52 -> 29 |
| `scout` | scouting | 7.5 -> 10.6 | 2.78 -> 1.52 s | 21 -> 16 |
| `localdef` | home defense | 7.1 -> 7.0 | 2.71 -> 1.23 s | 45 -> 23 |

(Unit-wait = each sent order's wait times the units it moves, summed per minute.)

- 275 sends ~39 more orders a minute here, spread over all army sources. Fight micro gets the
  most extra (+11/min), then the push (+7), natural (+6) and Panzerfausts (+4). Every source's
  wait about halves. No single source carries the difference.
- At cap 200, fight-now orders (tier 0) waited about as long as the rest (`matchup` 1.3 s,
  `localdef` 3.2 s), because a unit's wait runs from its oldest unsent order.
- Games 275 won that 200 did not (22) against the rest (19 unchanged, 5 worse): the same sources
  sped up in both groups. The one outlier is home defense, `localdef` 59 -> 17 in the flipped
  games against 37 -> 30 in the unchanged ones. That is a hint, not a test.

**The adopted cap already gets this.** Army order wait, minutes 6-16 on the full 90 games:

| Map | Cap 200 | Cap 275 | 22 per 5 s (W22) |
|---|---|---|---|
| Chokes | 2.03 s | 0.75 s | 0.73 s |
| Crossroads | 1.83 s | 0.60 s | 0.94 s |
| Doppelganger | 4.26 s | 1.88 s | 1.92 s |

W22 waits as little as 275 and scores within noise of it (-0.033 ± 0.042). So "send these first"
would mostly redo what the new cap already did. What is left is the gap from W22 to uncapped
(-0.083: Chokes -0.133, Doppelganger -0.150, Crossroads +0.033).

**What still waits at that level (Doppelganger, 275, minutes 6-16):** `natural` 2.6 s (55 sent a
minute, its largest source), `pfpack` 1.7 s, `frontal` 2.3 s. 65% of `natural` re-orders repeat
the unit's previous attack-move to the same point, a median 10.2 s later. That is just past the
10 s repeat window (`apmref`), so the repeat rule does not catch them. `frontal` is the same,
69% identical every 2.1 s, but those are caught. `pfpack` orders really move (42% by 2-4 tiles,
every 1.8 s).

## 11. A 15 s repeat window on Doppelganger (2026-12-14): noise

The W22 line (ship/v212.exe, `cfg-apsmo`, `T22`) with only `apmref` 10 -> 15, on the 30
Doppelganger Pressure games, seeds 5-19 both sides (`runs/WR15`). Tool: `tools/mechcmp.mjs`,
`tools/budgetcmp.mjs sub/allP-U runs/W22 runs/WR15`.

**Mechanism (minutes 6-16, W22 -> WR15):** repeat drops 159 -> 189 a minute: AttackMove +14/min
(the natural guards' ~10.2 s repeats), Move +17/min. Sends 227 -> 221 a minute, army wait
1.92 -> 1.68 s (minutes 5-12: 0.91 -> 0.71 s), lines 24 -> 21 a minute, time at the cap
81% -> 76%.

| Doppelganger | Uncapped | W22 | 15 s window | Window - W22 | Window - uncapped |
|---|---|---|---|---|---|
| Score | 0.700 | 0.550 | 0.617 | +0.067 ± 0.071 | -0.083 ± 0.064 |
| W-L-D | 12-0-18 | 9-6-15 | 11-4-15 | | |
| Tanks lost minutes 6-11 | 1.5 | 4.0 | 4.6 | | |

- Under one standard error, and the games moved like noise: of the 13 the cap made worse than
  uncapped, 6 got better and none worse; of the 6 the cap made better, 4 got worse.
- The losses that stay are side-1 openings (s8, s12, s17 p1 lose in both). Tanks lost in
  minutes 6-11 did not fall (4.0 -> 4.6 against 1.5 uncapped), so what is left on Doppelganger is
  the early Tank fight from the three-map review (pressure-maps.md: trap breach), not order waits.

**Verdict:** not adopted; not scaled to the other maps (no clear win on its target map).

## 12. Toward 200: 16 in any 5 s (2026-12-14/15), queue changes are noise

The ~200 level in the adopted shape: `apm=200` on the 5 s window = 16 per 5 s = 192 a minute.
Bench builds v213 (cap default), v214 (bench log: own wait, Tank, slots left, hot), v215
(`apmpace`), v216 (`apmjres`); all off = v213 byte for byte (M16 = W16 on 12 games, PI and JI =
M16). v214+ lines add `apmcast=0` to pair with v213. Runs in `fight-bench-fourth/runs`, tools in
`tools/` and the session scratchpad (`freshwait.mjs`, `openings.mjs`, `early.mjs`).

| 90 Pressure games (Chokes/Crossroads/Doppelganger s5-19) | Score | vs W16 |
|---|---|---|
| Uncapped (U, no queue) | 0.850 | +0.144 ± 0.048 |
| 22 per 5 s (W22, adopted) | 0.767 | +0.061 ± 0.047 |
| 16 per 5 s (W16) | 0.706 | |
| 33 per 10 s (C7-9, the old cap) | 0.667 | -0.039 ± 0.048 |
| W16 + `apmjres=6` (J6) | 0.722 | +0.017 ± 0.051 |

- **The 90 games are about 24 openings.** Hashing Jeff's commands to 2:00, Crossroads and
  Doppelganger have two openings per side (7-8 seeds each, alike to about 6 minutes) and Chokes
  16. Every capped run takes the same early branch, so a chance event repeats in all capped runs:
  the worst Doppelganger opening (side 1, seeds 8/9/12/14/15/17/19: uncapped 0.64, every cap
  0.00-0.14) is Pressure's 6:13 wave leaving 4.5 s later with its Tank in it, which then kills
  Jeff's lone forward Tank. Treat ± on this set as too small.
- **Where the window goes (M16, minutes 5-12, a minute):** Tank orders 66 of 192 (mostly one Tank
  each: Move, AttackMove, PointTanks, Hold), other army 52, joining 26, economy 18, infantry
  fighting now 11. Late urgent orders (fight now or Tank, own wait > 0.5 s): 25 a minute; the
  window from 5 s before they arrived until they went out held Tank 55%, other army 18%, economy
  11%, joining 10%.
- **Early fights:** minutes 2-4, enemy army killed per opening 4.8 uncapped, 4.0 with the queue
  and no limit (NQ24), 2.8 at 16 per 5 s, for about the same Jeff losses (4.9 / 4.8 / 5.2). One
  traced home raid (Crossroads s5 p1, 3:41): 15 joining/other-army orders filled the window just
  before contact and the fight's own orders waited up to 4.4 s.
- **`apmpace`** (army orders outside the Tank, economy and cast classes go out only at their
  share of each second; 1 = joining and other army, 2 = other army; 12 games each): late urgent
  orders unchanged (24-27 a minute), fight-now p90 unchanged (~1.5 s), only p99 shorter; early
  kills unchanged; results 5 flips each way. Not scaled.
- **`apmjres`** (while the fight reserve holds, everything below the fight tier leaves N slots
  free; Tank, economy and fight-now orders can still use every slot): one game per opening (24),
  vs W16 0.708: N=3 0.833, N=6 0.875 (+0.167 ± 0.098), N=10 0.833; at 22 per 5 s, N=6 0.896 vs
  W22 0.854. But W22 (+0.146) and NQ24 (+0.188) gain as much on those 24 games, and on the other
  66 J6 is 0.667 vs 0.705. Full 90: +0.017 ± 0.051; Tanks lost minutes 6-11 4.7 -> 5.5. Early
  kills only 2.8 -> 3.4. Mechanism: fight-now p99 11.8 -> 4.9 s, joining p90 3.0 -> 5.0 s.
- **Drops left to take:** walking infantry re-aimed to near their old point (same kind, within
  20 s) are 4-6 whole commands a minute at 16 per 5 s (uncapped: 110-160); the queue already
  merges or replaces the rest while they wait.

**Verdict:** nothing adopted; both switches stay off. At 16 per 5 s the queue's levers are spent
(reordering, pacing and reserves move results like noise, savings are ~3%). What is left of the
gap is demand: the Tank class (~1 order per Tank every 3 s) and decisions per unit, which only
fewer or larger orders at the source can cut.

**Out-of-sample check of matchup `reorder=30` (2026-12-15).** The other session's Eco-4 gain at 16
per 5 s (+0.094 ± 0.039: the matchup re-targets every 1 s, not 0.5 s; `refresh` follows at 4x)
on these 90 Pressure games, v213 `cfg-apsmo`, MM + `reorder=30` (`runs/RW16`, `runs/RW22`):

| Pressure 90 | Base | reorder=30 | Paired, games | Paired, per opening (24) |
|---|---|---|---|---|
| 16 per 5 s (vs W16) | 0.706 | 0.689 | -0.017 ± 0.050 | +0.080 ± 0.079 (8 better, 7 worse) |
| 22 per 5 s (vs W22) | 0.767 | 0.728 | -0.039 ± 0.040 | -0.016 ± 0.044 (2 better, 5 worse) |

Crossroads -0.133 at 16 per 5 s (3 of 4 openings worse); Tanks lost minutes 6-11 4.7 -> 5.8. No
gain on Pressure at either cap. Per-opening scoring is the honest unit here but coarse: even
uncapped vs W16 is only +0.197 ± 0.073 over the 24 openings, so this set resolves ~0.15 at best.

## 13. The user's 200: 33 in any 10 s (2026-12-16): Tanks die on pushes

User decision 2026-12-16: the 200 cap means 33 commands in any 10 s, the game's own meter
(`apm=200,apmwin=10`, `TT1`). The bench default stays 22 per 5 s until the user says otherwise.
Newest main 641a3da6a merged into zvorygin/jeff-apm-pace (v217): byte-identical to C7 on 12
games at 33/10s and to M16 on 2 at 16/5s, so every baseline carries over.

- **Waits at 33/10s (M33, minutes 5-12)** are a little better than at 16/5s: fight-now mean
  0.50 s (p99 6.1 s; 16/5s 0.73 s, 11.8 s), late urgent 21 a minute (25). The longer window
  does not stall fights, so `apmjres` was not re-run.
- **Tanks (90 games, minutes 6-12, Jeff Tanks lost per game):** uncapped 3.67, no-limit queue
  3.63 (24 games), 22/5s 4.36, 16/5s 5.61, 33/10s 6.47. Nearly all to enemy Tanks; Jeff's Tanks
  kill as many enemy Tanks either way. The extra losses are far forward (70+ tiles from home
  2.94 vs 1.19) and less concentrated (own Tanks within 8 tiles at death 2.5 vs 3.5).
- **What the cap cuts (minutes 8-12, no-limit queue -> 33/10s, a minute):** Rifleman orders
  ~100 -> 37, Scout Car moves 24 -> 13, Panzerfaust holds 12 -> 4, Tank orders 104 -> 83 (per
  Tank-minute 8.4 -> 7.9; the queue alone already halves uncapped 16.2).
- **Free-class diagnostic (`apmfree`, bench only, 24 one-per-opening games, vs C 0.750):**
  Tank orders free (F4) +0.125 ± 0.062, Tanks lost 6.50 -> 5.54; fight-now + joining free (F2)
  +0.021 ± 0.088, Tanks lost 4.83; uncapped +0.167. Freeing a class also frees its ~80-96 sends
  a minute for everyone, so this localises only loosely: Tank orders are worth the most per
  slot, and neither class alone restores the Tank losses.
- The other session found every capped Pressure Doppelganger loss starts a trap breach with
  7-9 Tanks (uncapped never below 11) and is testing `brmin` / `brodds` (breach start gates).

## 14. Three skip/delay candidates at 33/10s (2026-12-16): all rejected

v218 = v217 + newest main 39eade0cc + two bench switches (both off; off replays 4 M33 games
command for command, so main 39eade0cc does not change play). 24 one-per-opening Pressure games,
`TT1` + `apmcast=0`, paired vs C (0.750 on these games, Jeff Tanks lost minutes 6-12 6.50).

| Arm | What it does | Score vs C | Tanks lost 6-12 (far) | Enemy Tanks lost | Orders cut |
|---|---|---|---|---|---|
| `apmostale=3` (OS3) | drop orders away from fights (tier 2), not to Tanks, that Jeff has not re-given for 3 s, and their queued followers | -0.042 ± 0.095 | 6.13 (2.17) | 18.46 | ~29/min (AttackMove 21) |
| `apmpoint=1` (PT1) | no turret aims except to Tanks fighting now | +0.021 ± 0.093 | **8.58** (2.33) | 21.63 | 16/min aims |
| `apmtres=4` (TR4) | orders outside economy/Tank/cast classes leave 4 of 33 slots free | **-0.167 ± 0.078** | **8.17** (3.13) | 19.54 | none (reorders) |

- **Stale drop:** orders away from fights stop waiting (mean 1.82 -> 0.67 s, p99 10.1 -> 2.9 s),
  but Tank waits do not move (0.50 -> 0.48 s): when a Tank or fight order waits, the slots ahead
  of it went to other Tank orders 55% of the time. Fewer enemy Tanks killed; no gain.
- **Aim skip:** turret aims are worth far more than their count suggests: without aims to Tanks
  joining or elsewhere, Tank losses rise a third. Aims are also the Tank orders that wait longest
  (M33: mean 0.70-0.91 s, against 0.35-0.61 s for Tank moves and holds).
- **Tank slots:** Tank waits fall (0.50 -> 0.29 s) but infantry fight orders double theirs
  (0.58 -> 1.13 s, p99 6.2 -> 11.0 s) and joining infantry too; Tank losses rise. Same verdict as
  `apmtres` on the 60 s window: infantry fight orders cannot be made to wait for Tanks.
- What is left on the queue side is the order inside the Tank class itself (aims wait longest and
  matter most), not budget for infantry.

## 15. Aims first inside the Tank class (2026-12-16): screen gain, no mechanism

v219 = v218 + `apmaim` (bench, off; off replays 2 M33 games command for command). 1 = turret aims
ahead of every other Tank order; 2 = ahead of Tank orders of their own tier. Same 24 games and
line as section 14, vs C 0.750.

| Arm | Score vs C | Tanks lost 6-12 (far) | Enemy Tanks lost | Aim wait (joining / elsewhere) |
|---|---|---|---|---|
| C (M33 waits) | – | 6.50 (2.25) | 21.33 | 0.70 / 0.91 s |
| `apmaim=1` (AF1) | +0.104 ± 0.080 | 6.63 (2.38) | 21.46 | 0.56 / 0.47 s |
| `apmaim=2` (AF2) | +0.063 ± 0.076 | 6.58 (1.67) | 22.50 | 0.62 / 0.75 s |

- Aims go out sooner and a little more often (13.8 -> 16.4 a minute), other orders wait a bit
  longer (away from fights 1.82 -> 2.16 s), and Tank losses do not move.
- The score gain is the same games every variant wins back here (Chokes s10 p1/p2, Doppelganger
  s10 p1, s12 p1/p2; F4 and NQ24 flip the same ones): AF1 5 up / 1 down, AF2 3 up / 1 down. On
  this set J6 also screened +0.125 and was worse on the other 66. Not adopted on the screen alone;
  the test would be the other 66 games.

**Confirmation on the other 66 games (2026-12-17): not confirmed, not adopted.** Newest main
c3a46d57a (Tank Traps slow overlapping vehicles #2231, Rocket Truck costs #2230) merged as v220.
It changes the Doppelganger games (2 of 2 differ) but not Chokes or Crossroads (6 of 6 replay
command for command), so Doppelganger got a new plain-cap baseline (`runs/C220`, 26 games) and
Chokes/Crossroads kept C7-9. `apmaim=1` (`runs/AF66`) vs plain cap on the 66 games outside the
screen: +0.008 ± 0.044 (0.682 -> 0.689); Chokes +0.036 ± 0.111, Crossroads -0.058 ± 0.075,
Doppelganger +0.058 ± 0.058. Jeff Tanks lost minutes 6-12 5.45 -> 5.79. On all 60 Chokes and
Crossroads games (screen + confirmation, same main) the two tie at 0.742. The screen's +0.104 was
the usual false gain on the one-per-opening set.

Side note: the trap change alone lifts the plain cap on those 26 Doppelganger games from 0.538 to
0.654. Doppelganger baselines from before c3a46d57a are stale.

## 16. Why capped Tanks die, and a near-free savings bundle (2026-12-17)

**Where capped Tanks lose (90 gap games, minutes 6-12; new tools in fight-bench-fourth/tools:
leash, escortlead, pfcover, tankconc, tankface, deathord, outnum, ttk, sametile, tankshare,
sendbreak, diverge2, mechq).** Uncapped U7-9 vs capped C7-9 (33/10s), with the no-limit queue
NQ24 and the budget runs R240/R275/W22 for reference:

- Tank orders are not the problem. Goals of pushing Tanks lie as far ahead of the Tank group
  capped as uncapped (running ahead 15.7% vs 18.0% of Tank-seconds); Tank order ages match the
  no-limit queue (p50 3.2 vs 3.1 s), which loses no more Tanks than uncapped.
- Escort: fewer Riflemen/Panzerfausts stay with the pushing Tanks capped, but neither tracks
  the losses: Panzerfausts kill almost no enemy Tanks (0.02-0.21/game) and are as rare beside a
  dying Jeff Tank either way; the no-limit queue has half the uncapped rifle screen and the same
  Tank losses.
- Fights: Jeff is rarely outnumbered vs Pressure (about 5.5 Tanks to 1.5 within 10 tiles, 2-6%
  of contact time outnumbered). Time-to-kill once in range is the same (3.5-3.9 s). Capped Jeff
  has more local duels (contact time 139 vs 105 Tank-s/game; no-limit 93) at a worse exchange
  (2.3 vs 3.6 kills per loss), and its dying Tanks have fewer Tanks near (1.8 vs 2.6 within 6).
- In contact, capped Tanks hold less (37% vs 58%; no-limit 46%) and drive more (Move 12% vs 7%,
  Moves older than 5 s 5% vs 1%). The extra deaths spread over every order kind (Hold, Attack,
  aim, Move each +0.5-0.8/game). No single order type or source: budget everywhere.
- The Eco session found the same on Eco (outnumbered entries 64% vs 41% of fight-seconds there).

**Waste left in capped sends (181/min):** same-tile one-infantry re-aims 8/min (+3 vehicle),
small goal shifts ~20/min, aims to the same point for several Tanks 4.9/min (but given one
Tank at a time ~2 s apart, so nothing waits together to merge), Train 12.6/min, Scout Car route
11.2/min. Most capped sends really change something.

**Bundle (v221 = v220 + newest main 04c7568ab + `apmtile`/`apmaimgrp`, both off; local
354bafe9c).** `apmtile=1`: drop a one-infantry move/attack-move into the same tile as its last
(the game puts an infantry goal on the clicked tile's centre: the re-send only restarts the
path). With `apmthere=1.5`. Mechanism (4 games, MT1 vs IDt): 38 more re-sends dropped a minute,
sends 183 -> 153/min; `apmaimgrp` merged nothing (dropped). Identity: v221 off replays C7 on
Chokes/Crossroads; Doppelganger changes from ~6:10 (trap changes #2232/#2233), new baseline
`runs/B221` (30 games). Outcome run `runs/TB` (90 games) vs c90 + B221: see below.

**Outcome: rejected.** `runs/TB` (`apmthere=1.5,apmtile=1`) vs plain cap (C7-9 for Chokes and
Crossroads, `runs/B221` for Doppelganger) on all 90 games: 0.717 -> 0.644, **-0.072 ± 0.048**;
Chokes -0.017 ± 0.091, Crossroads -0.117 ± 0.095, Doppelganger -0.083 ± 0.064. Jeff Tanks lost
minutes 6-12 5.76 -> 6.13. On Doppelganger (same build both sides) the bundle dropped 63 more
re-sends a minute (kept 11.9 -> 75.0), sends 185 -> 173/min, and waits fell only a little (Tank
orders away from fights 1.22 -> 0.94 s, other army orders 3.36 -> 3.00 s). Second time that
dropping re-sends to units already on their point costs games (see `apmthere` in section 8):
those re-sends do work (restart a stuck path, pull back a unit that drifted), so they are not
free budget. An early look at 38 games (+0.079) was wrong; only the full run counts.

New main 04c7568ab also moved the plain cap on Doppelganger: C220 0.654 (26 games) -> B221 0.667
(30); uncapped Doppelganger was 0.700 on v211 (not re-run on the new main).

**State after section 16:** every queue-side lever is spent at 33/10s: reorders (Tank slots,
aims first, infantry fight first, reserves), drops (stale, aims, near-repeats, same-tile,
already-there) and merges (lines) are all neutral or worse; only more budget has ever helped
(275: +0.133, 240: +0.067 on these games). What is left is the decision side: fewer per-unit
orders by design (squad orders, `plans/jeffctl` phases 1-3) or tactics that need fewer orders
under the cap.
