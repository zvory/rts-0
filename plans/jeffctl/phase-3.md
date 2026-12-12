# Phase 3 — Fights at Squad Level

Status: not started

## Goal

Fights fit their share of the budget (Phase 0's split: 90 commands a minute, 15 a 10-second window,
in minutes 7-16) and win as often as today's per-unit micro.

The matchup micro (`jeff_v1_1/matchup.rs`, `matchup/live.rs`) and Tank facing (`tank_micro.rs`) run
after every system and re-order units one at a time. Today:
- Tank Attacks are replaced within 3 s 93% of the time;
- Tank AttackMoves flip back 55% of the time;
- frontal and matchup take units from each other 60 times a minute each way, before filters.

## Touch Points

- `jeff_v1_1/matchup.rs` and `matchup/live.rs`:
  - `Params`;
  - the plan and decide steps;
  - `finish` and `strip`.
- `tank_micro.rs` (`PointTanks`).
- `jeff_v1_1/army.rs`: fight mode per squad.
- `server/crates/ai/src/bin/ai-engage-lab.rs`: score fight value per command for each matchup.

## Design

**A squad in contact chooses one fight mode** at squad level, kept at least `dwell` ticks unless an
emergency exit fires:
- **Advance:** one AttackMove toward the enemy, letting the game's auto-targeting fire.
- **Focus:** the squad's targets split among its units the way `focus` shares out expected damage
  today. Each target gets one Attack command carrying every unit on it, kept until the target dies
  or leaves reach.
- **Stand:** Tanks that see enemy Tanks get one squad Hold, plus one `PointTanks` per facing
  change, sent only when the hull is well off.
- **Back:** a squad outweighed steps back to its last safe anchor in one Move.

**Per-unit exceptions** come from a budget of `ctlex` commands per squad per 10 s:
- avoid (Riflemen and Scout Cars against Tanks);
- kite;
- pull wounded infantry.

They go to the units with the most at stake first: expected damage taken, or value.

**Mode changes happen on fight events:**
- a new enemy kind in contact;
- the focus target died;
- the squad's strength ratio crossed a threshold;
- contact ended.

## Steps

1. **Lab first.** In `ai-engage-lab`, compare squad tactics with today's per-unit matchup micro:
   - matchups: Tank vs Tank, Rifleman vs Tank, Rifleman vs Rifleman, Rifleman vs Machine Gunner,
     Rifleman vs Panzerfaust, and mixed armies;
   - measure fight value and commands per fight;
   - tune `dwell` and `ctlex` there.
2. **Move the micro.** Behind `ctlfight`, the micro runs inside each squad. Then check:
   - 24 traced no-limit games: fight demand, take-overs and `lossmin.mjs`;
   - the no-limit win-rate screen (240 games, seeds 5-9).
3. **Facing.** Behind `ctlface`, Tank facing joins the Stand mode.

## Exit Criteria

- **Lab:** squad tactics keep at least 95% of today's fight value in every matchup listed. A matchup
  that falls short keeps per-unit micro (the stop rule in plan.md).
- **Demand:** fight orders (matchup, Tank facing, Panzerfaust pack) are at most 90 commands a minute
  in minutes 7-16, after the queue (Phase 0: 152 received, 80 at one command per source per send
  tick). Economy keeps 25 and slack 15.
- **No-limit win rate:** at least the Phase 2 result − 0.02 (240 fresh-seed games). Army lost per
  band is no worse.

## Check by Eye

- Tanks still stop and fire at full range against Tanks, and still turn to face a new enemy Tank.
- Riflemen still leave a Tank's reach when no own Tank stands between them.
- Infantry still closes on a Machine Gunner instead of trading at range.
- Wounded infantry still steps back under fire.

## Handoff

Give Phase 4:
- the switches and their values;
- the lab table;
- the demand and win-rate numbers;
- the total demand after the queue in minutes 7-16, against 200.
