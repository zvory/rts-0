# Phase 1 — Fight Micro That Commits

Status: done (2026-12-09): nothing adopted, see the checkpoint in phase-3.md

## Goal

Cut the matchup micro and Tank facing from about 196 commands a minute (late Eco, before filters) to
100 or fewer, without losing fights. Today the micro re-orders a unit as soon as its best choice
changes:
- a mode change re-orders at once;
- a same-mode target or point change re-orders after 0.5 s (`reorder` 15);
- an unchanged order is re-sent every 2 s.

So Tank Attacks are replaced within 3 s 93% of the time, and Tank AttackMoves flip back 55% of the
time.

## Touch Points

- `server/crates/ai/src/ai_core/decision/jeff_v1_1/matchup.rs`:
  - `Params` and `Params::parse` (new `mm` keys);
  - the `due` rule in `plan()`;
  - target choice in `decide()`.
- `jeff_v1_1/matchup/live.rs`: `finish`/`strip`, where held units are released back to their other
  orders.
- `server/crates/ai/src/ai_core/decision/tank_micro.rs`: Tank facing (`PointTanks`).
- `server/crates/ai/src/bin/ai-engage-lab.rs`: report commands issued per fight next to fight value, if it
  does not already.

## Design

Every rule is a new `mm` key whose default keeps today's behaviour exactly.

1. **Mode dwell (`dwell`, ticks).** A unit keeps its mode at least this long before a mode change
   re-orders it. Emergency exits skip the wait:
   - infantry or a Scout Car with an enemy Tank inside its reach (`Avoid`);
   - a wounded unit under fire (`Pull`);
   - a Tank whose target died.
2. **Target stickiness (`stick`, ratio).** A focus target is kept until it dies or leaves reach,
   unless another scores `stick` times better. Read `focus_keep` (`fk`, 1.3) first and extend it,
   rather than adding a second rule for the same thing.
3. **Release hysteresis (`relx`, tiles).** A held unit is released only after `release` ticks with
   no enemy within `contact + relx` tiles, so units at the edge of contact stop flipping between the
   micro's Hold and the push's AttackMove.
4. **Facing threshold (`facedeg`, degrees).** Tank facing is ordered only when the hull is more than
   `facedeg` off the wanted facing. `AiEntity::facing` gives the hull heading. Facing is not
   re-ordered while the threat's bearing moves less than `facedeg`.
5. **No same-order refresh in contact (`refresh`, ticks).** The 2 s re-send of an unchanged order
   is already dropped by the queue's exact-repeat rule while the cap is on. With no limit it only
   adds demand, so make its period a parameter.

## Steps

1. Add the parameters and confirm that an off value gives byte-identical games (2 games).
2. Score each rule alone in `ai-engage-lab` on the matchups that dominate demand:
   - Tank vs Tank;
   - Tanks + Riflemen vs Tanks + Panzerfausts;
   - Riflemen vs Tanks.

   Report fight value and commands per fight. Keep only values that hold fight value within the
   lab's noise.
3. Run the demand meter on each surviving rule, then on the best combination.
4. Run the win-rate check with no limit on seeds 5-9 (240 games) against `nq192` (0.884), then at
   200 (240 games) against `tt1192` (0.813).

## Exit Criteria

- **Demand:** matchup + facing ≤ 100 commands a minute in minutes 7-16 of Eco, before filters.
  Total late demand after filters falls by at least the matching amount.
- **No-limit win rate:** at least `nq192` − 0.02.
- **Measured checkpoint:** the capped score should move up roughly as the budget curve predicts.
  A 20% cut in demand is about +25% effective budget, worth about +0.015. If demand falls but the
  capped score does not move, stop. Re-examine the assumption that cutting low-value orders acts
  like more budget before starting Phase 2.

## Manual Testing Focus

Watch one release-mode AI match or replay of Jeff against Eco on Classic around minutes 7-10. Check
that:
- Tanks still stop to ramp their cannon when enemy Tanks come into sight;
- Tanks still turn to face a new enemy Tank;
- Riflemen still step out of an enemy Tank's reach.

## Handoff

For each rule, list whether it was adopted and at what value, with its lab, demand and win-rate
numbers. Also give the new baseline demand table and the capped score, and state which sources
Phase 2 starts from.

## Results (2026-12-09)

New `mm` keys in `matchup.rs` (all off by default, off = byte-identical, checked on 2 games):
`dwell`, `relx`, `jstick`, `refresh`, `facedeg`, `ptkeep`. `ai-engage-lab` now reports commands and
micro orders per fight (`cmds`, `micro`).

Lab (`lab/s2.txt`, `lab/s4.txt`; 24 fights a scenario, live `standfire` on in s4; net value, lab
commands):

| Rule | Lab result | Kept? |
|---|---|---|
| `dwell=60` | infantry net 48 → 75, Tank vs Tank 680 → 691, big mixed 1316 → 1275, commands −5..−17% | yes |
| `ptkeep=1` | fight value unchanged; commands −3..−27% (Tank hold fight −27%) | yes (harmless) |
| `relx` (busy units only) | neutral | no |
| `release=90/150` | infantry −31/−53 | no |
| `facedeg=60` | neutral | no |
| `fk=2/3` | worse Tank vs Tank | no |
| `refresh` high | lab micro −30..−45%, big fight −150; the queue drops exact repeats anyway | no |
| `jstick` | in-game demand unchanged (436 vs 438) | no |

In-game demand, no limit, Eco seed 5, received commands a minute, minutes 7-16 (base `d0nq` 438):
`dwell=60` 380, `ptkeep` 451 (no cut), `dwell=60,ptkeep=1` 393 (matchup −16, push −21: fewer
push↔micro handoffs). Runs agree to about ±15.

Changed plan: a 10% cut predicts about +0.008 capped, below what 240 games resolve (±0.024), so
Phases 1-3 are win-rate tested together (Phase 2 Results) instead of one by one.
