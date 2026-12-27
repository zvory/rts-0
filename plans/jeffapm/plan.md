# Jeff Under 200 APM Plan

## Purpose

Bring Jeff's AI V1.1 under the 200 APM cap (`apmcap`, the queue in
`server/crates/ai/src/live/jeff_apm.rs`) back to its uncapped win rate. The queue work is done and
measured. The remaining gap comes from how many orders Jeff's own systems ask for, so this plan
changes those systems so that each one sends about half as many orders without deciding worse.

## Outcome (2026-12-09)

**All phases are done, and the target is not met.** Phases 1-3 cut Jeff's order demand by about
20%, but every cut also made Jeff decide worse. They lost even with no limit (−0.060 ± 0.023), and
the bisection found no half that helps, so nothing was adopted. The final capped Jeff is still the
old best, tt1. On new seeds 10-14 it scores −0.110 against uncapped Jeff on Eco and Pressure, and
+0.014 on Rush. The cap held in every game (peak 198).

The cap costs games only after minute 6. There, demand is about 440 orders a minute against a
budget of 200, and reordering the queue is zero-sum. Details are in phase-3.md (checkpoint) and
phase-4.md (results and handoff).

## Current Evidence (2026-12-08, fresh seeds 5-9, 120 games per opponent per point)

- **The cap is the whole gap.** Every score is the average of Eco and Pressure, and the baseline
  is uncapped Jeff at 0.869.
  - The best capped config (tt1189) scores 0.813 (−0.056 ± 0.025).
  - The 13 source cuts alone (no cap) cost nothing (−0.004).
  - The cuts plus every queue filter, with no limit, cost nothing either (+0.015).
- **The cost depends on how short the budget is.**
  - 200 APM: −0.056.
  - 212 and 240 APM: no better than 200.
  - 300 APM: −0.035.
  - 400 APM: −0.008.
  - With all filters on, Jeff asks for 390-490 orders a minute from minute 7 of an Eco game.
  - To recover at 200 the late game has to fit in about 215 a minute: half today's demand.
- **Where the demand comes from.** These are traced uncapped games, minutes 8-16 against Eco,
  659 commands a minute before the queue's filters (~430 after):

  | Source | Cmds/min | Notes |
  |---|---|---|
  | matchup micro | 170 | Tank Hold 42, Tank Attack 35, Tank AttackMove 33, Rifleman Attack 29. Most are replaced within 3 s (Tank Attack 93%, Hold 61%). Tank AttackMoves flip back 55% of the time. |
  | frontal / push | 140 | Half are exact repeats, which the queue already drops. Rifleman AttackMove 60, Tank AttackMove 54. |
  | Panzerfaust pack | 43 + 38 queued Holds | Moves carry 178 unit orders a minute; pack slots jump 2-4 tiles as they follow the Tank group. |
  | local defence | 71 | 53% repeats. |
  | Tank facing (PointTanks) | 26 | 60% replaced within 1 s. |
  | natural, scout, homestage, third, raid, breakout, guards, convoy | ~110 | Many small sources. |

- **What failed, and why the work must move to the source.** The queue cannot tell which re-aim
  matters.
  - Dropping re-aims under one tile cost −0.029 with no limit, yet saved only 4%: points drift, so
    the next one goes out anyway.
  - Slowing every re-target (`reorder=45`) lost fights.
  - Turning infantry micro off cost −0.033.
  - Priority, reserves and lines were all noise or worse.
- **What worked.** The previous round of source cuts, made per system in `jeff_v1_1/order_keep.rs`
  and nearby, halved uncapped APM at no fight cost. Examples: march re-sends kept while a unit walks
  to the same slot (`marchkeep`), and an assembly centre held until the Tanks move (`asmkeep`).
  Each owning system knows why its point moved, so it can judge which re-aims matter.

## Phase Summaries

### Phase 0 — Demand meter and baseline

Build a single command that runs a fixed set of uncapped, no-limit games and reports orders a minute
by source, order kind, unit kind and churn (replaced within 1 s or 3 s, flips back). It also records
the late-game demand curve (minutes 7-16) that the 200 budget has to fit. This replaces 240-game
win-rate runs as the inner loop: demand is measured to a few percent on 24 games, while win rate
needs hundreds.

### Phase 1 — Fight micro that commits

The matchup micro (`matchup.rs`, `matchup/live.rs`) and Tank facing (`tank_micro.rs`) currently
change mode, target or facing as soon as the best choice changes. They should commit instead:
- a minimum time in each mode, with emergency exits;
- a target kept until it dies or leaves reach, unless a clearly better one appears;
- a release that waits for real loss of contact;
- facing changed only when the hull is well off.

Each rule is a Jeff-only parameter scored first in `ai-engage-lab` for fight value per command. It
then runs in the demand meter and in a win-rate check with no limit, then at 200.

### Phase 2 — Army squads that re-aim on events

The push and march, frontal wave, local defence, natural/home staging, later-base guards and convoy
give each unit its own slot point, recomputed every decision from moving anchors. They become squads
that re-aim when something happens:
- the anchor moves past a tolerance scaled to distance;
- the squad's assignment changes;
- the squad arrives;
- a fight starts or ends.

Each re-aim sends one formation or padded line command for the whole squad instead of one per unit,
reusing the `order_keep.rs` pattern of per-system keep rules behind Jeff-only switches.

### Phase 3 — Panzerfaust pack and scout routes

The pack (`faust_pack.rs`, `faust_pack/safe.rs`) re-slots and digs in again whenever the Tank group
it follows drifts. It should re-slot only when its anchor has moved several tiles or the pack falls
out of its band, then dig in once. Scout Car routes (`scout.rs`) are re-sent as queued waypoint
chains, and should be sent again only when the route really changes; neither change may delay a
charge or a flee.

### Phase 4 — Integration under the cap

Run every adopted switch together under the 200 cap, re-check the queue settings on top (tt1189's
`apmttier=1` and exact drops), and compare on new seeds (10-14) with uncapped Jeff. Pressure, Eco
and Rush are all included, plus the 120-game regression guard. If the user then asks to ship, bake
the switch values, remove the bench hooks and open the PR with the direct `gh` flow.

## Overall Constraints

- **Local first.** Everything stays local on `zvorygin/jeff-fourth-base` (worktree
  `worktrees/jeff-fourth-base`) until the user asks to ship.
  - Ship only with `gh pr create --repo zvory/rts-0`, labels `agent-owned` and `needs-human`, and
    no auto-merge.
  - Never use `scripts/agent-pr.sh`, Codex tooling or Discord patch notes.
  - These user rules override this repo's usual owned-PR and auto-merge workflow.
- **Jeff only.** Never change AI 2.1, Pressure, Rush or Eco behaviour. Every change is gated on Jeff's
  AI V1.1, and other bots get copies of Jeff logic, never shared helpers.
- **Switches.** Every new switch or parameter defaults off and can be measured on its own; a switch
  that is off must give byte-identical games (check 2 games).
- **Same-or-better decisions.** A change counts only if it lowers no-limit demand without lowering
  the no-limit win rate. The phase check-in tolerance is −0.02 on 240 fresh-seed games. Capped
  score is the result, not the tuning target.
- **Testing discipline.**
  - Always test on the newest beta: run `tools\check-beta.ps1 -Worktree <worktree>` before each
    batch, and merge `origin/main` when it moved.
  - Runs never steal focus.
  - No lints, fmt or full suites while iterating.
  - Small samples first: mechanism on 5-10 games, the demand meter on 24, win-rate screens only
    for clear demand wins. Use fresh seeds for any win-rate claim, because variants picked as best
    on seeds 0-4 regressed on 5-9.
- **Bench.** `local-test-artifacts/fight-bench-fourth` (`eco-bench`), with runs queued through
  `pool14.sh`. Configs:
  - `cfg-oc8` + `apm=100000` is no limit;
  - `cfg-ap8` + tt1189's line is the capped best;
  - `cfg-mp` is uncapped Jeff.
- **Before any ship**, remove these bench hooks:
  - `run_logged`;
  - the `RTS_AI_TRACE` commits;
  - the `JEFF_APM_LOG`/`ECO_APM` S/R/X log lines;
  - `RTS_AI_SRC` tagging;
  - `pushclock`.

## Handoffs

After implementing each phase, the agent writes a handoff for the next agent. It covers:
- what changed;
- the demand and win-rate numbers against the phase's baseline;
- which switches were adopted or rejected;
- what the next phase should start from.

It also names the core behaviour to check by eye in a replay or live AI match, for example
"Tanks still turn to face a new enemy Tank" or "the pack still charges", not an exhaustive matrix.

Each phase ends with its phase file marked done in a local commit. A phase is not pushed or opened as
a PR until the user asks, and when they do it goes through the direct `gh` flow above.

## Deferred Backlog

- **Budget-aware systems.** The live queue would tell Jeff's decision layer how much of the window
  is left, so systems re-aim the units with the largest error first under pressure. Build it only
  if Phases 1-3 fall short of the target.
- **Repeat production for Train.** About 12 Train orders a minute are back-to-back pumping, which
  `AdjustProductionRepeat` would cover. It hands spend timing to the game, and +6% budget measured
  as noise.
- **Control groups.** Squads that persist across systems, the way a player keeps hotkeyed groups.
  Planned on 2026-12-10 in [the control groups plan](../jeffctl/plan.md).
