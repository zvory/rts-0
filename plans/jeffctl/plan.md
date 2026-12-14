# Jeff Control Groups Plan

## Purpose

Bring Jeff's AI V1.1 under the APM cap (22 commands in any 5 s since 2026-12-14; was 200, 33 in any
10 s) back to its uncapped win rate by changing how Jeff commands its army. The army becomes a few
persistent squads (control groups). Each unit belongs to
exactly one squad, each squad has one owner at a time, and a squad moves with one command when
something happens, not one command per unit per decision.

This follows [the APM plan](../jeffapm/plan.md), which ended on 2026-12-09 without meeting its
target. Control groups were its deferred backlog item and its handoff's main candidate.

## Current Evidence (2026-12-10)

- **The gap.** Capped vs uncapped Jeff on seeds 10-14 (jeffapm phase 4):
  - Eco −0.125 ± 0.039;
  - Pressure −0.096 ± 0.038;
  - Rush +0.014 ± 0.047;
  - Eco and Pressure together −0.110, against an exit bar of −0.02.

  This was measured before the Scout Car rendezvous (`scoutmeet`, `scoutcare`, `meetonly`) was
  adopted and before two main merges, so Phase 0 measures it again. **Phase 0 (v211): seeds 10-14
  −0.005 ± 0.019, seeds 5-9 −0.022 ± 0.019; Eco and Pressure together −0.031 ± 0.016.** The capped
  build improved by +0.075 on the same seeds; the uncapped build did not change.
- **When and which orders.**
  - The cap costs games only after minute 6.
  - After the queue's filters, Jeff asks for about 440 commands a minute in minutes 7-16 against a
    budget of 200.
  - Waits on fight and joining orders matter most.
  - Reordering the queue is zero-sum.
  - More budget closes the gap: 300 APM costs −0.035, 400 APM −0.008 (seeds 5-9).
- **Raw demand.** These are 8 traced uncapped Eco games (seed 10, v208, minutes 7-16, `demand.mjs`)
  with no queue. Jeff sends about 1,400 commands a minute, and nearly every one carries a single
  unit:

  | Source | Cmds/min |
  |---|---|
  | Panzerfaust pack | 655: 290 single-unit Moves + 294 queued Holds |
  | frontal | 239 |
  | natural | 145 |
  | matchup micro | 130 |
  | local defence | 90 |

  Batching every tick's same-kind single-unit orders into one command saves only 26%
  (jeffapm phase 2, `batchub.mjs`): orders are spread over decisions, because each unit is
  re-ordered on its own condition.
- **Upper bound for squads** (`squadsim.mjs`, same games). Suppose each source sent all its units
  one shared command, at most once per interval:

  | One command per source per… | Cmds/min |
  |---|---|
  | decision | 1,092 |
  | 2 s | 251 |
  | 5 s | 116 |
  | 10 s | 64 |

  So groups re-aimed every few seconds fit the budget with room for fights. The open question,
  which this plan tests, is whether they decide as well.
- **Systems fight over units** (`takeover.mjs`, same games). 17% of unit orders (692 a minute
  before filters) re-order a unit that another system ordered less than 3 s before:
  - home staging ↔ later-base guards: 110 and 102;
  - frontal ↔ matchup micro: 62 and 59;
  - the Panzerfaust pack against home staging, matchup and local defence: 10-20 each.

  Today ownership is a set of exclusion lists that `decision/mod.rs` builds every decision
  (`frontal_exclusions`, per-stage `held` sets, `memory.squad_reserved()`). About 40 stages run in a
  fixed order, and a later stage can override an earlier one.
- **What failed before.**
  - Per-system keep rules (jeffapm phases 1-3) cut demand 20% but cost −0.060 with no limit.
  - Turning infantry micro off cost −0.033.
  - Every queue reordering was noise or worse.

  The lesson: per-unit precision matters, so squads must keep exact slots (padded formation lines)
  and fight well. Dropping or delaying per-unit orders does not do that.

## Approach

1. **Army registry.** Every army unit is in exactly one squad, and every squad has one role. Roles
   claim and release units through the registry, with a minimum stay. This replaces the exclusion
   sets rebuilt each decision, and ends take-over churn.
2. **Squad orders.** An owning system sets its squad's goal: an anchor, a shape and an order kind.
   The squad layer sends one command when an event happens:
   - the goal moves past a tolerance scaled to distance;
   - members join or leave (joiners get the current order);
   - the squad arrives;
   - a fight starts or ends;
   - a unit is stuck.

   A blob gets one AttackMove or Move. Slots get one padded FormationMove (the `apmpad`
   construction: exact slots, up to 64 units a command).
3. **Squad fights.** In contact, a squad picks its fight mode and its shared targets at squad level:
   - one Attack command per focus target;
   - a squad Hold for a Tank stand.

   Per-unit exceptions (avoid, pull, kite) come from a small per-squad budget.

## Phase Summaries

### Phase 0 — Baseline on today's build and the squad meter

Re-measure the cap gap on the current build, and extend `squadsim.mjs` and `takeover.mjs` to the
no-limit queue's output: what the game would receive, attributed to sources. Then set a budget
split for minutes 7-16 that the later phases must meet.

Done 2026-12-12 (phase-0.md): gap on v211 seeds 5-14 −0.014 ± 0.013 overall, Eco and Pressure
−0.031 ± 0.016 (Pressure −0.048); budget split fights 90, movement 70, economy 25, slack 15.
Fresh seeds 15-19: −0.030 ± 0.020 overall, Eco and Pressure −0.032 ± 0.023: the bar is not met.
Pressure (−0.053 over seeds 5-19) is the cost, mostly Chokes, Doppelganger and Crossroads.
Review of those maps: pressure-maps.md (Doppelganger early trap breach; Chokes and Crossroads
thinner, slower pushes). Action report + budget test: apm-actions.md (capped Jeff sends 184/min,
built-in mechanics could free 16-27%; apm=275 on those 90 games +0.133 ± 0.046 vs 200, ~73% of
the gap; apm=240 +0.067 ± 0.049, about half: budget matters on v211). Savings bundle
(`apmthere` + padded lines) at 200: -0.028 ± 0.046; lines cut the wait but cost Tank fights,
`apmthere` alone +0.039 ± 0.042 and cuts no wait; nothing adopted (apm-actions.md section 8).
AlphaStar-shaped cap, 22 in any 5 s (264/min): +0.100 ± 0.041 vs 200, ~55% of the gap, ADOPTED as
the cap default 2026-12-14 (apm-actions.md section 9); the capped baseline is now `runs/W22`.

### Phase 1 — Army registry

First, build the registry as bookkeeping only (`army`): it is filled from today's sets in today's
precedence and must give byte-identical games. Then make systems claim units through it with a
minimum stay (`armyown`). That is the first behaviour change, and its target is take-overs, not
APM.

### Phase 2 — Movement through squads

Move the army's movement onto squad goals and squad events, one role at a time, each behind its own
switch:
- `ctlpush`: frontal wave, march and mass push;
- `ctlpack`: the pack, as a sub-squad of the push that re-slots on push events, not Tank drift;
- `ctldef`: local defence, home and natural staging, later-base guards and convoy.

### Phase 3 — Fights at squad level

Turn the matchup micro's tactics into squad tactics with a per-unit exception budget. Score each
matchup in `ai-engage-lab` (fight value per command) before any of it runs in a game.

### Phase 4 — Integration under the cap

Run every adopted switch together, capped vs uncapped, on fresh seeds 15-19. If the bar is met,
run the 120-game guard against the live Jeff. Ship only if the user asks.

## Stop Rules

- **After Phase 1.** If the bookkeeping registry cannot reproduce today's games exactly, stop and
  redesign it before anything uses it.
- **After Phase 2.** If movement squads cost more than −0.02 with no limit (240 fresh games), and
  one round of fixes does not recover it, stop and report. The premise that group orders decide as
  well would then have failed, as the per-unit keeps did.
- **After Phase 3.** If squad fights lose more than 5% fight value in the lab for a matchup that
  matters (Tank vs Tank, Rifleman vs Tank, Rifleman vs Machine Gunner), keep per-unit micro for that
  matchup. Then measure whether movement squads alone fit the budget.

## Overall Constraints

- **Local first.** Everything stays local on `zvorygin/jeff-fourth-base` (worktree
  `worktrees/jeff-fourth-base`) until the user asks to ship.
  - Ship only with `gh pr create --repo zvory/rts-0`, labels `agent-owned` and `needs-human`, and
    no auto-merge.
  - Never use `scripts/agent-pr.sh`, Codex tooling or Discord patch notes.
  - These user rules override this repo's usual owned-PR and auto-merge workflow.
- **Jeff only.** Never change AI 2.1, Pressure, Rush, Eco or Jeffs Cult behaviour. Every change is
  gated on Jeff's AI V1.1. Shared files (`decision/mod.rs`, `frontal.rs`, `frontal/containment.rs`,
  `steps.rs`) only branch to Jeff code. Other bots get copies of Jeff logic, never shared helpers.
- **Switches.** Every new switch or parameter defaults off and can be measured on its own; a switch
  that is off must give byte-identical games (check 2 games).
- **Same-or-better decisions.** A change counts only if it lowers no-limit demand without lowering
  the no-limit win rate. The check-in tolerance is −0.02 on 240 fresh-seed games. Capped score is
  the result, not the tuning target.
- **Testing discipline.**
  - Always test on the newest beta: run `tools\check-beta.ps1 -Worktree <worktree>` before each
    batch, and merge `origin/main` when it moved. A merge that changes games needs a new baseline.
  - Runs never steal focus.
  - No lints, fmt or full suites while iterating.
  - Small samples first: mechanism on 5-10 games, the demand meter on 24, win-rate screens only for
    clear demand wins.
  - Seeds: tune on 5-9. Seeds 10-14 were used for jeffapm's final check, so the final claim uses
    seeds 15-19.
- **Bench.** `local-test-artifacts/fight-bench-fourth` (`eco-bench`), with runs queued through
  `pool.sh` and `mkq.sh`. Configs:
  - `cfg-mpsmo` is uncapped Jeff (today's default, with the Scout Car rendezvous);
  - `cfg-apsmo` is capped best (`cfg-ap8` plus the scout switches, with `$TT1`); no limit is
    `cfg-apsmo` with `$NQ` (the queue on with `apm=100000`). There is no `cfg-ocsmo`.
- **Tools.**
  - `demand.mjs`: orders a minute by source, after the queue.
  - `squadsim.mjs`: the squad upper bound.
  - `takeover.mjs`: cross-system churn.
  - `lossmin.mjs`: army lost per 2-minute band.
  - `apmj.mjs`: APM peaks.
  - `pairopp.mjs`: paired score differences.
- **Before any ship**, remove the bench hooks listed in [the APM plan](../jeffapm/plan.md) and the
  `army` trace lines.

## Handoffs

After each phase, the agent writes a handoff for the next agent. It covers:
- what changed;
- the demand, take-over and win-rate numbers against the phase's baseline;
- which switches were adopted or rejected;
- what the next phase should start from.

It also names the core behaviour to check by eye in a replay or live AI match, for example "the
push still pulls back when outweighed" or "the pack still charges", not an exhaustive matrix.

Each phase ends with its phase file marked done in a local commit. Nothing is pushed until the user
asks.

## Deferred Backlog

- **Budget-aware squads.** The live queue would tell the squad layer how much of the window is left,
  so squads with the largest goal error re-aim first. Build it only if Phases 2-3 come close but
  bursts still wait.
- **Repeat production for Train.** About 12 Train orders a minute are back-to-back pumping
  (`AdjustProductionRepeat`). It measured as noise.
- **Game-side groups.** The game has no group command; squads stay on the AI side. A protocol
  change is out of scope.
