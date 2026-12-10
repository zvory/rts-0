# Phase 2 — Army Squads That Re-aim on Events

Status: done (2026-12-09): nothing adopted, see the checkpoint in phase-3.md

## Goal

Cut the army's movement orders from about 270 commands a minute (late Eco, before filters) to 110 or
fewer. The army systems are push/march, frontal wave, local defence, natural and home staging,
later-base guards and convoy. Today each unit gets its own slot point, recomputed every decision
from anchors that keep moving: the Tank group's centre, the push anchor, the nearest enemy. So the
same unit is re-aimed every few seconds, often by under a tile. 58% of Rifleman AttackMove re-aims
move under a tile; Tank re-aims are a mix of under a tile (33%) and 4+ tiles (39%).

The queue cannot tell a meaningful re-aim from drift: a 1-tile drop cost games and saved 4%. The
system that owns the point can. The previous `order_keep.rs` cuts (`marchkeep`, `asmkeep`, and
others) showed that per-system keep rules cut demand at no fight cost.

## Touch Points

- **New helper:** `jeff_v1_1/squad.rs`, a Jeff-only squad order helper.
- **Existing keep rules:** `jeff_v1_1/order_keep.rs`.
- **Push:** `jeff_v1_1/push.rs` and `push/march.rs` (march formation re-issue, assembly).
- **Frontal wave:** `server/crates/ai/src/ai_core/decision/frontal.rs`
  (`issue_frontal_wave`, `actions::attack_move_units`).
- **`decision/mod.rs`:** local defence (`localdef`) and natural staging (`natural`).
- **Home staging:** `steps::stage_home_defense` (`homestage`).
- **Later-base guards and convoy:** `decision/later_bases.rs` (`issue_guard_orders`, `laterguard`)
  and convoy.

## Design

A squad is a group of units, a goal and an order kind (Move or AttackMove), owned by one system.
The goal is an anchor plus a shape (blob, rank line, or explicit slots). The helper remembers what
it last sent each squad and sends a new order only on an event:

- **Membership change.** Units that join get the current order; the units already in the squad get
  nothing.
- **Anchor moved.** The anchor moved past `max(tol_min, rel × distance to the anchor)`, capped at
  `tol_max`. Each system sets its own values: a far-off march tolerates more than a line in
  contact.
- **Arrival.** Most of the squad stands within its slot band, and the goal differs from where it
  stands by more than a small amount.
- **Fight edge.** Contact begins or ends within a squad radius. In contact the matchup micro owns
  the units, so the squad does not compete with it.
- **Stuck unit.** A unit off its slot and not moving for `stuck` ticks is sent again on its own.

A re-aim sends one command for the whole squad:
- a padded formation line, for explicit slots;
- one AttackMove to the anchor, for a blob.

The padded line is the `apmpad` construction, which lands every unit exactly on its slot, moved
from the queue into the helper. Systems switch to the helper one at a time, each behind its own
switch, starting with the biggest: frontal/push, then local defence, then the staging and guard
systems.

## Steps

1. Build `squad.rs` with no callers; unit-test the event rules on synthetic squads.
2. Move the frontal wave and push march onto it behind switch `sqpush`. Then run the demand meter,
   the engagement and loss tools (`lossmin.mjs`), and win rate with no limit.
3. Repeat step 2 for `sqdef` (local defence) and `sqstage` (natural/home staging, later guards,
   convoy).
4. Run the combined screen, then the capped check against Phase 1's capped result.

## Exit Criteria

- **Demand:** army movement ≤ 110 commands a minute in minutes 7-16 of Eco, before filters, and
  total late demand after filters falls to match.
- **No-limit win rate:** at least the Phase 1 no-limit result − 0.02 on 240 fresh-seed games.
- **Army lost:** army lost per 2-minute band (`lossmin.mjs`) is no worse than today's no-limit runs
  in minutes 5-12, where the cap's damage showed up.

## Manual Testing Focus

In one match against Pressure and one against Eco, check that:
- the push still advances anchor to anchor, and still pulls back when outweighed;
- local defence still meets a raid at the right base;
- new units still join their squad instead of standing at the rally.

## Handoff

List which systems moved to squads and under which switches, their per-system tolerances, and the
demand, loss and win-rate numbers. Give Phase 3 the remaining demand table.

## Results so far (2026-12-09)

Built instead of the full squad helper first (adjusted plan): two cheap source-side rules.

- `squad_keep.rs` (`sqkeep` ticks, `sqtol`, `sqrel`, `sqprog` in `JEFF_V11_LINE`): before the
  fight passes, a body Move/AttackMove is dropped for a unit whose last order was the same kind to
  a point within `max(tol, rel × distance)`, sent less than `sqkeep` ago, while the unit walks and
  closes in. A FormationMove goes whole or not at all (its points are a line the game spreads the
  units along; a first version paired units with points and changed formations, run `p2sq`
  discarded).
- `posthold` (tiles, `stations.rs`): a Rifleman standing on its post keeps it while the line's new
  post lies within that distance of it.

Phase 2+3 combination `p2c1` (v198, `dwell=60,ptkeep=1` + `sqkeep=360,posthold=3,pfslack=6` +
`scoutlean`), Eco seed 5, 24 games, received commands a minute: minutes 7-16 441 → 380
(−14%), minutes 5-9 288 → 247 (−14%). By source (18 games): matchup −14, pfpack −16, scout −17, push −8,
natural −5, local defense −5.

What stays: nearly every command carries one unit. An upper bound that batches every tick's
single-unit Move/AttackMove/Hold/Attack of one kind into one command cuts only 26% (`batchub.mjs`):
the orders are spread over decisions because each unit is re-ordered on its own condition. Halving
demand needs fewer orders per unit (squad-level re-aim events), not bigger commands.

Remaining big items (combination, minutes 7-16, commands a minute): natural Rifleman AttackMove 37
(long walks re-sent every 10-20 s, and take-overs from home staging), push Tank AttackMove 33 and
Rifleman 24 (2 s formation re-issue; Tank pause Hold↔resume every ~4 s), matchup ~81, pack ~43.
