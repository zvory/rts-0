# Phase 1: Movement Squads

Status: not started (rewritten 2026-12-17; the old registry phase moved to the backlog in plan.md)

## Goal

Army movement fits its budget share of 70 commands a minute. That is received with no limit, in
minutes 6-12 of the 90 gap games; today it is 538 uncapped and 108 capped. Decisions must stay as
good as today's.

Capped, this should free at least 40-50 commands a minute for fights and joining orders, about the
240 dose, which gave +0.067. Freed budget is the only thing that has helped so far.

## Touch Points

**New: `server/crates/ai/src/ai_core/decision/jeff_v1_1/squad.rs`.** Squads, goals and events,
plus two submodules:
- `squad/shape.rs`: the game's slot prediction (below).
- `squad/send.rs`: the one-command senders.

Sources are already tagged by `actions.mark(..)` in `decision/mod.rs`, so the squad layer can count
its own commands per role.

**The game rules to predict** (sim, `services/move_coordinator`):
- `order_group_move`: a multi-unit Move or AttackMove becomes a compact grid around the goal tile
  (`formation/layout.rs`, `compact_grid_dimensions`).
- `formation/polyline.rs`, for a FormationMove:
  - slots lie evenly by arc length, the first and last exactly on the line's ends;
  - spacing is `max(1 tile, the largest unit's diameter + 0.25 tile)`;
  - a line too short for its units grows parallel ranks;
  - units take slots in ascending id order, each the nearest free slot;
  - each slot then snaps to a unique, free, reachable tile centre, and infantry prefer trenches.
- A lone infantry Move goes to the clicked tile's centre. A lone vehicle keeps its exact point.

**Natural (`ctlnat`):**
- `jeff_v1_1/natural.rs`, the support line:
  - posts on a rank `LINE_FORWARD_TILES` out, `LINE_SPACING_TILES` 2.5 apart, ranks of
    `RANK_WIDTH` 6;
  - `stable_seats`, `ON_POST_TILES` 1, `REORDER_TICKS` 3 s;
  - per-unit Holds on the post, and the `natfight` per-unit attack.
- `expansion_security.rs`: the two forward guards and their `arrived` check.

**Staging and defence (`ctlstage`):**
- `steps::stage_home_defense` (`steps.rs:512`);
- `later_bases::issue_guard_orders` (`later_bases.rs:882`);
- `jeff_v1_1/stations.rs`;
- local defence in `decision/mod.rs` (`localdef` mark).

**Push (`ctlpush`):**
- `frontal.rs` `issue_frontal_wave` (`:194`) and `frontal/formation.rs`;
- `jeff_v1_1/push.rs` and `push/march.rs`;
- `jeff_v1_1/mass_push.rs` and `jeff_v1_1/tank_pause.rs`;
- trap breach (`breach` mark; Doppelganger, 36 Tank Moves a minute uncapped, 77% repeats).

**Keep rules the squads replace.** These are on in the capped config: `natkeep`, `keepseat`,
`ngwalk`, `marchkeep`, `asmkeep`, `asmyield`, `pushown`, `sitepass` (`order_keep.rs`). `sqkeep`
(`squad_keep.rs`) is off. With a squad switch on, its role's keep rules do nothing, so each test
compares squads against the keep rules.

## Design

**Squad.** A squad has:
- an id and a role;
- members, taken from the owning system's own set: the natural's support set, a base's guards, the
  push's units;
- a goal and the last order sent.

**Goal.** A goal has:
- an anchor;
- a shape: a blob, a line given by its rank ends, or ranks;
- a kind: Move or AttackMove;
- a tolerance: `max(tol_min, rel × distance to the anchor)`, capped at `tol_max`, set per role.

**Events.** Each sends one command:
- **Goal moved** past the tolerance: the whole squad.
- **Members changed:** only the joiners get the current order. A blob joiner gets the blob's order;
  a line joiner gets the line again only if the predicted seats of the others do not change.
- **Arrival:** when most members stand within the shape's band, the members on their slots get one
  Hold, replacing today's per-unit Holds.
- **Stuck:** a member off its slot and still for `stuck` ticks gets its own order, paid from the
  exception budget.
- **Refresh:** at most once every `refresh` ticks, as a safety net.
- **Fight edge:** members in contact are handed to the fight systems, unchanged in this phase. The
  squad skips them until contact ends, then sends them back as joiners.

**Seats are predicted, not dealt.** For a line, Jeff runs the game's slot rules (ascending id,
nearest free slot, tile snap), seats each unit on the slot the game will give it, and checks
"on post" against that seat. This is the sender-side adoption that `apmadopt` lacked. Prediction
misses (a blocked tile, another unit on the tile) are counted. A miss is fixed by the band
tolerance or, failing that, the stuck rule.

**Roles:**
- **`ctlnat`:** each rank of the support line is one FormationMove, attack-move as today. The two
  forward guards are a line of two; the game puts the first and last slots exactly on the ends.
- **`ctlstage`:**
  - collinear posts (station lines, gun perimeters) are lines; anything else is a blob;
  - local defence is one AttackMove per responder set when the raid is seen or moves past the
    tolerance.
- **`ctlpush`:**
  - per Tank group, one Tank blob (Move or AttackMove as today);
  - the Riflemen are one blob, or a line where the wave uses rank posts;
  - re-sent only on events.

  Tanks never go in lines: the Tank front line (`front_line`, spacing 8) keeps per-Tank orders, at
  about 2 a minute.

## Steps

1. **The squad layer, with no callers.**
   - Unit-test the events on synthetic squads.
   - Test the slot prediction against the game: a sim-backed test that issues FormationMoves and
     group Moves on 3 maps and compares predicted with actual tiles. Target: 95% exact. Below that,
     fix the prediction before any role uses it.
2. **`ctlnat`.** The test protocol in plan.md. Measure:
   - natural commands a minute;
   - seat misses;
   - when the natural is secured and built;
   - the natural line's losses;
   - Rifleman swaps between seats.
3. **`ctlstage`.** Same protocol. Measure local-defence response time from raid seen to first
   order, against today.
4. **`ctlpush`.** Same protocol. Measure:
   - Tank losses in minutes 6-12;
   - contact time (`tankconc.mjs`);
   - Tank leash (`leash.mjs`);
   - when the push launches and arrives.
5. **All three together** on the 90, capped and with no limit, then on fresh seeds 20-24 before
   adopting.

## Exit Criteria

- **Demand:** movement is 70 or fewer commands a minute received with no limit, minutes 6-12 on the
  gap set (`AFTER=1 squadsim.mjs`).
- **Decisions:** the no-limit score on the 90 is within one standard error of `N221`. Natural
  timings and losses are no worse.
- **Outcome:** capped scores at least +0.05 against `sub/b221` on the 90, and fresh seeds agree.
- **Stop rule** (plan.md): after one round of fixes, if no-limit is worse by more than one standard
  error, or capped movement frees fewer than 40 a minute, stop and report.

## Check by Eye

- The natural line still stands in front of the natural, and its Riflemen keep their seats and dig
  in, not walking round the line.
- Base guards and stations do not shuffle, and local defence still meets a raid at once.
- The push still advances anchor to anchor and still pulls back when outweighed.
- Tanks do not clump into the Panzerfaust-sized blobs the earlier line tests produced.

## Handoff

Give Phase 2:
- the adopted role switches and their tolerances;
- seat-miss rates;
- demand by role against the budget;
- the capped army wait;
- scores and Tank losses;
- what is left of the budget for fights.
