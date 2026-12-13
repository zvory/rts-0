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
