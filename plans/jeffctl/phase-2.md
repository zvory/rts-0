# Phase 2 — Movement Through Squads

Status: not started

## Goal

Army movement fits its share of the budget (Phase 0's split: 70 commands a minute, 11 a 10-second
window, in minutes 7-16, after the queue) without deciding worse with no limit.

Systems stop ordering units. They set their squad's goal, and the squad layer decides when one
command goes out. The upper bound says this can fit: one command per source every 5 s is about 116
a minute, all sources together.

## Touch Points

- **New:** `jeff_v1_1/army.rs` (goals and events) and `jeff_v1_1/army/line.rs`. The padded
  formation line moves out of the queue into the squad layer: it is the `apmpad` construction in
  `live/jeff_apm.rs`, exact slots with up to 64 units a command.
- **Push:**
  - `frontal.rs` (`issue_frontal_wave`);
  - `jeff_v1_1/push.rs` and `push/march.rs` (formation re-issue, assembly);
  - `jeff_v1_1/mass_push.rs`;
  - `jeff_v1_1/tank_pause.rs`.
- **Pack:** `jeff_v1_1/faust_pack.rs` and `faust_pack/safe.rs`.
- **Defence and staging:**
  - `decision/mod.rs` (`localdef`, `natural`);
  - `steps::stage_home_defense` (`homestage`);
  - `later_bases::issue_guard_orders` (`laterguard`);
  - `jeff_v1_1/stations.rs`;
  - convoy.
- **Existing keep rules to retire as squads take over:** `jeff_v1_1/order_keep.rs` and
  `squad_keep.rs` (`sqkeep`, off).

## Design

A **goal** has:
- an anchor;
- a shape: a blob, a rank line, or explicit slots;
- an order kind: Move or AttackMove;
- a tolerance: `max(tol_min, rel × distance to the anchor)`, capped at `tol_max`, set per role. A
  far march tolerates more than a line in contact.

**Events** that send one command for the whole squad:
- **Goal moved** past the tolerance.
- **Members changed.** Joiners get the current order in one command, and the others get nothing.
- **Arrival.** Most of the squad stands in its slot band, and the goal differs from where it stands
  by more than a small amount.
- **Fight edge.** Contact starts or ends within the squad's radius; Phase 3 owns what happens next.
- **Stuck.** A unit off its slot and not moving for `stuck` ticks is sent again on its own.
- **Refresh**, at most once every `refresh` ticks, as a safety net.

**Shapes:**
- A blob gets one AttackMove or Move to the anchor.
- Slots get one padded FormationMove, so every unit lands exactly on its own slot.

The pack becomes a sub-squad of the push. Its slots are fixed relative to the push's goal, so it
re-slots on push events, not on Tank drift (today its slot jumps 2-4 tiles every ~4 s while the push
walks).

**Switches**, one role family each, in this order:
1. `ctlpush`: frontal wave, march, mass push and Tank pause.
2. `ctlpack`.
3. `ctldef`: local defence, home and natural staging, later-base guards, stations and convoy.

## Steps

1. Build goals, events and the line command in `army.rs`, with no callers. Unit-test the event rules
   on synthetic squads.
2. Move one family at a time, behind its switch. After each, check:
   - 24 traced no-limit games: demand by role after the queue, and `squadsim.mjs` per role;
   - `lossmin.mjs`;
   - a no-limit win-rate screen (240 games, seeds 5-9) only once the demand target and losses look
     right.
3. Run all three together: the no-limit screen first, then the capped check against Phase 0's gap.

## Exit Criteria

- **Demand:** army movement (push, defence, scout and special roles) is at most 70 commands a minute
  in minutes 7-16 of Eco and Pressure (Phase 0: 227 received, 55 at one command per source per 2 s),
  after the queue.
- **No-limit win rate:** at least the Phase 1 result − 0.02 (240 fresh-seed games).
- **Army lost** per 2-minute band is no worse than Phase 1's no-limit runs.
- **Stop rule:** if movement squads cost more than −0.02 with no limit, and one round of fixes does
  not recover it, stop and report.

## Check by Eye

- The push still advances anchor to anchor, and still pulls back when outweighed.
- The pack still screens the push and still charges.
- Local defence still meets a raid at the right base.
- Riflemen still hold their stations and lines.

## Handoff

Give Phase 3:
- which families moved and under which switches;
- the tolerances;
- the demand, loss and win-rate numbers;
- the remaining demand table: what is left for fights.
