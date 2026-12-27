# Phase 3: Infantry Fight Squads

Status: not started (rewritten 2026-12-17)

## Goal

Infantry and Panzerfaust fight orders fit 45 commands a minute received with no limit, and fight as
well as today's per-unit micro. Uncapped today, the matchup's Rifleman orders, the natural's
`natfight` and the pack's charges make up most of the fight demand outside Tanks.

## Touch Points

- `jeff_v1_1/matchup.rs` and `matchup/live.rs`: the Rifleman tactics avoid, kite, focus, pull and
  charge.
- `jeff_v1_1/natural.rs` (`natfight`): an idle Rifleman under fire attack-moves the nearest enemy,
  one unit at a time, every 2 s.
- `jeff_v1_1/faust_pack.rs` (charge): one Attack per Panzerfaust on its Tank. It can become one
  Attack per Tank, carrying every Panzerfaust on that Tank. Movement is already grouped (`pfgroup`).
- `ai-engage-lab.rs`, with the command count and cap from Phase 2.

## Design

An infantry squad in contact, the Phase 1 squad itself, picks one mode, with a dwell:
- **Advance:** one AttackMove.
- **Focus:** one Attack per target, carrying every unit on it.
- **Charge:** against Machine Gunners, one AttackMove onto the gun.
- **Back:** one Move to the squad's anchor.

Avoid (Riflemen against Tanks), kite and pull (the wounded) come from the `ctlex` exception budget,
units with the most at stake first. `natfight` becomes one AttackMove for all the line's idle
Riflemen under fire.

## Steps

1. **Lab.** Score today's micro against squad modes, with no limit and at 33 per 10 s: Rifleman
   against Tank, against Machine Gunner (Rush), against Rifleman, against Panzerfaust, and mixed.
   Tune the dwell and `ctlex`.
2. **Games behind `ctlinf`.** The protocol in plan.md, with Rush games added for the Machine Gunner
   matchup.

## Exit Criteria

- **Lab:** at least 95% of today's fight value per matchup with no limit, and better at 33 per 10 s.
- **Demand:** 45 or fewer infantry and pack fight orders a minute received with no limit. Total army
  demand with no limit is then about 160 a minute.
- **Outcome:** capped beats the Phase 2 result; no limit is within one standard error. Army lost per
  2-minute band (`lossmin.mjs`) is no worse.
- **Stop rule:** per matchup, as in Phase 2.

## Check by Eye

- Riflemen still leave a Tank's reach when no own Tank stands between them.
- Infantry still closes on a Machine Gunner instead of trading at range.
- Wounded infantry still steps back under fire.
- The pack still charges together, with every loaded Panzerfaust going for the same Tanks.

## Handoff

Give Phase 4:
- the switches and values;
- the lab table;
- total demand after the queue against 200;
- the capped and no-limit scores.
