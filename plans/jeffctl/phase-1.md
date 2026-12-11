# Phase 1 — Army Registry

Status: not started

## Goal

Give every Jeff army unit exactly one owner, held in one place, and end the take-over churn between
systems. Two take-over pairs alone run 100+ a minute before filters (8 traced Eco games, v208):
- home staging ↔ later-base guards;
- frontal ↔ matchup micro.

This phase does not aim at APM. It gives Phase 2 a stable squad to send one command to.

## Touch Points

- **New:** `server/crates/ai/src/ai_core/decision/jeff_v1_1/army.rs`, holding `ArmyMemory` in
  `V1_1Memory` (`jeff_v1_1.rs`).
- **`decision/mod.rs`:** the exclusion sets.
  - `frontal_exclusions` (about lines 954-1010) is built from `expansion_security`,
    `later_bases.guards`, `natural.support`, `natclear`, `breakout`, `counter`, `front_line`,
    `home_guard`, `rovers`, `raid_defense.reserved()`, the scout's car and the convoy.
  - The per-stage `held` sets (about lines 1082-1300).
- **`decision/memory.rs`:** `squad_reserved()`. It already spans the route line, opening rush,
  trap breach, third pressure, Tank raid, deny and meth strike.
- **Late passes in `steps.rs` `finish`:** `tank_micro::finish`, `jeff_v1_1::matchup::finish` and
  `jeff_v1_1::faust_pack::finish`. They run after every system and re-order units in contact.

## Design

A **squad** has:
- an id and a role;
- members;
- the tick its owner took it;
- later (Phase 2) a goal and what was last sent.

**Roles:**
- Push: Tanks and escorts.
- Pack: the push's Panzerfausts and their riflemen.
- LocalDefence, one per base.
- NaturalGuard.
- HomeStage.
- LaterGuard, one per base.
- Scout.
- Special: a named role per system that borrows units today. These are raid, breakout, third party,
  route line, natclear, deny, meth strike, Tank raid, counter and rovers.
- Reserve: new and unassigned units.

**API.** One registry call per action:
- `claim(role, units, stay)` returns the units granted;
- `release(units)`;
- `owner(unit)`;
- `members(role)`.

**Claim rules.** A unit claimed by one role stays at least `stay` ticks. Another role can take it
earlier only with a claim marked urgent:
- local defence answering a raid;
- a unit fleeing;
- a fight edge (Phase 3).

Precedence is today's: the order in which the exclusion sets are built and the stages run.

**Fights are not a role.** The matchup micro acts on whatever squad is in contact, inside that
squad, so frontal ↔ matchup take-overs become one owner's choice in Phase 3.

## Steps

1. **`army` (bookkeeping, trace only).**
   - Each decision, fill the registry from today's sets in today's precedence.
   - Record the owner of every unit, and trace which system actually ordered each unit next to its
     registered owner.
   - Games must be byte-identical to the switch off (check 4 games).
   - A trace tool reports orders by a non-owner a minute, by pair.
2. **`armyown` (behaviour).**
   - Systems take their units from the registry instead of the exclusion sets, one system family at
     a time: first staging and guards, then push, pack and defence.
   - Claims keep the minimum stay (`armystay` in `JEFF_V11_LINE`).
   - Measure on 24 traced no-limit games: take-overs, demand after the queue, and army lost per
     2-minute band (`lossmin.mjs`).
   - If those look sound, run a no-limit win-rate screen: 240 games, seeds 5-9, Eco and Pressure.

## Exit Criteria

- `army` gives identical games, and its owner table explains at least 95% of army orders, so that
  every order comes from the owner or an urgent claim.
- `armyown` cuts take-overs within 3 s by at least 80%.
- `armyown`'s no-limit win rate is at least the baseline − 0.02 (240 games), and army lost per band
  is no worse.
- **Stop rule:** if `army` cannot reproduce today's games, stop and redesign before Phase 2.

## Check by Eye

- Later-base guards stay at their base, and home staging no longer pulls them back and forth.
- New units still join the push or their base instead of standing at the rally.
- Local defence still pulls units to a raided base at once.

## Handoff

Give Phase 2:
- the roles;
- `armystay`;
- the take-over and demand numbers;
- which systems still order units they do not own, and why.
