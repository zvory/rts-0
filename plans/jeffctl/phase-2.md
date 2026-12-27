# Phase 2: Tank Fight Squads

Status: not started (rewritten 2026-12-17; the old movement phase is now Phase 1)

## Goal

Tank fight orders fit 45 commands a minute received with no limit (uncapped today: about 74 from
the matchup micro and Tank facing). Capped Tanks should fight as uncapped ones do:
- Tank losses in minutes 6-12 on the gap set fall from 6.5 a game halfway or more toward
  uncapped's 3.7;
- the exchange rate (2.3 against 3.6 kills per loss) and contact time recover with them.

## Why Tanks

- Tank losses are the measured cost of the cap.
- Tank commands are the costliest per unit: about 190 a minute uncapped for 6-8 Tanks.
- The matchup micro's Tank orders churn. Uncapped, its Holds, aims and Attacks are replaced within
  3 s 50%, 87% and 83% of the time. Under the cap, its Tank Holds fall from 21 to 4 a minute, and
  Tanks in contact hold 37% of the time instead of 58%.
- The push and the matchup take Tanks from each other about 37 times a minute, the largest take-over
  pair.
- Caveat: the no-limit queue holds 46% and loses no extra Tanks, so holding alone does not explain
  the losses. The lab and the mechanism runs must show what the squads change.

## Touch Points

- `jeff_v1_1/matchup.rs` and `matchup/live.rs`: `finish`, `strip`, the stand and focus tactics and
  `Params`.
- `tank_micro.rs` (`PointTanks`, facing) and `jeff_v1_1/home_duel.rs` (`homeduel`).
- The push and frontal senders from Phase 1, which yield fight-squad Tanks.
- The sim's `commands/tank_point.rs` `heading()`: every Tank in one aim gets the same facing, from
  the Tanks' centre to the point.
- `server/crates/ai/src/bin/ai-engage-lab.rs`: add commands per fight, and an optional APM cap
  through the live queue (`live/jeff_apm.rs`).

## Design

**A contact group** is Jeff's Tanks within reach of enemy Tanks, and of one another. It is one
squad, owned by the matchup micro while contact lasts. The push, frontal, Tank facing and staging
may not re-order its members: this is the one new ownership rule.

**Modes**, kept for at least `ctldwell` ticks unless an emergency exit fires (a Tank below
`ctlhp`, or the strength ratio crossing `ctlback`):
- **Stand:** one Hold for the squad, plus one shared `PointTanks` when the squad's facing is off by
  more than `ctlface` degrees from the threat.
- **Focus:** targets shared out as today's `focus` does. Each target gets one Attack carrying every
  Tank on it, kept until it dies or leaves reach.
- **Advance:** one AttackMove toward the enemy.
- **Back:** one Move to the squad's last safe anchor.

**Mode changes happen on fight events:**
- a new enemy Tank in contact;
- the focus target dead;
- the ratio crossing a threshold;
- contact ending, when the members go back to their Phase 1 squad as joiners.

**Exceptions** come from `ctlex` commands per squad per 10 s. Pulling a wounded Tank back is the
main one.

## Steps

1. **Lab.**
   - Add the command count and the cap to `ai-engage-lab`.
   - Score today's per-unit micro against the squad modes in Tank against Tank (2v2, 4v4, 6v4) and in
     mixed armies (Tanks and Riflemen against Tanks, Riflemen and Panzerfausts). Score each with no
     limit and at 33 per 10 s: fight value and commands per fight.
   - Tune `ctldwell`, `ctlface` and `ctlex` there.
2. **Games behind `ctltank`.** The test protocol in plan.md. Measure:
   - Tank orders a minute by kind, and churn within 3 s;
   - Hold share in contact and contact time (`tankconc.mjs`, `tankface.mjs`);
   - kills per loss, time to kill (`ttk.mjs`) and orders at death (`deathord.mjs`);
   - Tank losses in minutes 6-12.

## Exit Criteria

- **Lab:** with no limit, squad modes keep at least 95% of today's fight value in every listed
  matchup. At 33 per 10 s they beat today's micro.
- **Demand:** Tank fight orders are 45 or fewer a minute received with no limit.
- **Outcome:** capped Tank losses in minutes 6-12 are 5.1 or fewer a game on the 90. The capped score
  beats the Phase 1 result, and the no-limit score is within one standard error of it.
- **Stop rule:** a matchup below 95% keeps per-unit Tank micro, with its orders first in the existing
  Tank class.

## Check by Eye

- Tanks still stop and fire at full range against Tanks, and turn together to face a new enemy Tank.
- An outweighed Tank group still steps back, and a wounded Tank still leaves.
- After contact, Tanks rejoin the push instead of standing where the fight ended.

## Handoff

Give Phase 3:
- the lab table;
- the switches and values;
- Tank demand;
- the Tank-loss, exchange and score numbers;
- what is left of the fight budget for infantry.
