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

**Recommendation**: before building more merging, re-measure the value of budget on v211: the
capped config at apm=275 (about what the per-decision savings free) on the Pressure games of
Chokes, Doppelganger and Crossroads (~24 games, same seeds as C7-C9). If 275 does not beat 200
there, the mechanics above cannot close the gap either and the work stays on decision changes
(Phases 1-3 and the breach start). If it does, the cheapest wins are, in order: `apmthere`
(repeats to units already on their point, ~12/min, already written), lines for the frontal push
and scouts (~50/min uncapped demand), then production repeat (~9/min).
