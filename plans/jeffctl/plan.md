# Jeff Squad Orders Plan

Rewritten 2026-12-17 for the user's 200 APM cap (33 commands in any 10 s). The first version
(2026-12-10, registry first) is in Git history; its Phase 0 results stand (phase-0.md).

## Purpose

Capped Jeff's AI V1.1 should play as well as uncapped Jeff. Today it cannot: Jeff decides unit by
unit, and a 200 APM budget cannot carry those decisions. Every way of sending the same decisions
more cheaply has been tried and failed (apm-actions.md, sections 8-16). This plan changes the
decisions themselves. The army becomes squads, and a squad gets one shared order when something
happens, instead of one order per unit per decision.

## Current Evidence (2026-12-17)

**The gap.** This is capped (33/10 s, plain queue) against uncapped Jeff, on the 90 Pressure "gap
games" (Chokes, Crossroads and Doppelganger, seeds 5-19, both sides):

| Map | Uncapped | Capped | Gap |
|---|---|---|---|
| Chokes | 0.967 | 0.733 | -0.233 |
| Crossroads | 0.883 | 0.750 | -0.133 |
| Doppelganger | 0.700 | 0.517 | -0.183 |
| **All 90** | **0.850** | **0.667** | **-0.183 ± 0.048** |

The runs are U7-9 and C7-9 on v211. On v221 (main 04c7568ab), the capped build replays Chokes and
Crossroads exactly. Doppelganger's capped score is now 0.667 (`runs/B221`). Uncapped Doppelganger
has not been re-run on v221.

**Only budget has helped.** With these numbers of commands allowed per minute, the capped result on
the same games moves as follows:

| Budget | Change |
|---|---|
| 240 a minute | +0.067 |
| 275 a minute | +0.133 (73% of the gap) |
| 22 in any 5 s | +0.100 |

Everything on the queue side is neutral or worse at 33 per 10 s:
- **Reorders:** Tank slots, aims first, fights first, reserves.
- **Drops:** stale orders, aims, near-repeats, same-tile re-sends, re-sends to units already there.
  These freed 20-63 commands a minute and cost up to -0.072. A re-send still does work, such as
  restarting a stuck path.
- **Merges:** padded formation lines cut the wait, but cost Tank fights (-0.133 on Crossroads). The
  game deals the line's slots itself, snaps vehicles to tile centres, and mixes unit kinds.

**Where the budget goes.** This is minutes 6-12 of the traced gap games (`runs/tU`, `runs/tC`,
46 games each). The table counts army commands the game received a minute (`AFTER=1
squadsim.mjs`):

| Role (sources) | Uncapped | Capped | Uncapped, one command per source per 2 s |
|---|---|---|---|
| defence (natural, laterguard, natguards, localdef, homestage, ...) | 280 | 53 | 29 |
| push (frontal, convoy, ...) | 136 | 30 | 18 |
| special (breach, raid, route, gather, third, deny, ...) | 103 | 20 | 20 |
| scout | 19 | 5 | 3 |
| **movement, total** | **538** | **108** | **70** |
| fight (matchup, tankmicro) | 135 | 36 | 18 |
| pack (pfpack) | 300 | 16 | 13 |
| **army, total** | **973** | **160** | **161** |

Economy adds about 17 a minute.

- **Movement takes two thirds of the capped army budget**, and it is the cheapest to group. The
  biggest movement sources are:
  - the natural's support line: 174 uncapped, 30 capped, one Rifleman to one post each;
  - the push: 132 and 28;
  - trap breach: 39, Doppelganger only;
  - home staging and later-base guards.
- **The capped pack is already grouped.** `pfgroup`, one Move and one queued Hold for the walking
  Panzerfausts, is on in the capped config.
- **Tank orders are the costliest per unit.** Uncapped, about 190 Tank commands a minute (Move 67,
  AttackMove 58, Hold 33, aim 21, Attack 9) go to 6-8 Tanks; capped, about 70.
- **The matchup micro's Tank orders churn.** Uncapped, its Tank Holds, aims and Attacks are replaced
  by a different order within 3 s 50%, 87% and 83% of the time. Capped, its Tank Holds fall from
  21 to 4 a minute.

**Why capped Tanks die** (section 16 of apm-actions.md).
- It is not the Tank orders' goals or their age, and not numbers: Jeff has about 5.5 Tanks to 1.5
  in contact.
- Capped Tanks spend about 30% more time in contact, trade 2.3 kills per loss against 3.6, and hold
  less (37% of contact time against 58%).
- The no-limit queue holds 46% and loses no extra Tanks, so holding is not the whole story.
- Capped Jeff loses 6.5 Tanks a game in minutes 6-12, against 3.7 uncapped.

**What failed before at the decision level.**
- jeffapm's per-system keep rules: -0.060 with no limit. Thirteen of them are still on in the capped
  config: `asmkeep asmyield convoyown keepseat marchkeep natkeep ngwalk pfgroup pfidle pushown
  routeown scoutkeep sitepass`.
- Turning infantry micro off: -0.033.
- `apmadopt`, adopting the game's slots from the queue side, broke the natural guards. Their
  senders check each unit against its own post, and a swapped unit never "arrived". Slot adoption
  has to happen where orders are made.

## Principles

1. **Fewer decisions, not fewer sends.** A squad has one owner and one current order. The owner
   changes it on events, with a minimum dwell. The squad layer never drops or delays an order its
   owner still wants.
2. **Shapes the game lays out itself.**
   - A **blob**: one Move or AttackMove, which the game spreads into its compact grid around the goal
     tile (`order_group_move`).
   - A **line**: one FormationMove whose slots Jeff predicts the game's way. Units go in ascending
     id, each to the nearest free slot, snapped to a free tile centre (`formation/polyline.rs`).
     Senders then check each unit against the slot the game will give it.
   - One unit kind per command.
   - Tanks never go in lines: a line snaps vehicles to tile centres. Tanks move as blobs, and aim
     with one shared `PointTanks`; the game gives every Tank in one aim the same facing.
3. **Arrival is a squad fact.** A squad has arrived when most of it stands inside its shape's band,
   not when each unit is on its own post.
4. **Per-unit exceptions come from a budget.** Stuck units, avoiding Tanks and pulling the wounded
   are paid for per squad per 10 s, most valuable units first.
5. **Ownership only where churn is measured.** Squads take their members from the systems that
   already own them: the natural's support set, the pack, the push's Tanks. The one new ownership
   rule is push against fight for Tanks in contact, the largest take-over pair at about 37 a minute.
   A general army registry is deferred (backlog).

## Budget at 33 per 10 s (minutes 6-12, received, with no limit)

| Share | Cmds/min | Per 10 s |
|---|---|---|
| fights: Tanks | 45 | 7-8 |
| fights: infantry and pack | 45 | 7-8 |
| army movement | 70 | 11-12 |
| economy and production | 25 | 4 |
| slack | 15 | 2-3 |
| **total** | **200** | **33** |

Movement at one command per source per 2 s already comes to 70 uncapped. So the movement target
means about one command per squad every 2 s.

## Phases

### Phase 0: baseline and squad meter (done 2026-12-12)

See phase-0.md. Since then, the cap target moved to 33 per 10 s, and the gap set and tools from
apm-actions.md sections 10-16 were added.

### Phase 1: movement squads (phase-1.md)

The squad layer (goals, shapes, events, the game's slot prediction), then three movement roles,
each behind its own switch:
- **`ctlnat`:** the natural's support line as one predicted line.
- **`ctlstage`:** home staging, later-base guards, stations and local defence as blobs or lines.
- **`ctlpush`:** the push's march and frontal wave, Tanks and Riflemen as one blob each.

The target is movement at 70 or fewer a minute with no limit, deciding as well as today.

### Phase 2: Tank fight squads (phase-2.md)

Tanks in contact form one squad owned by the matchup micro, with the modes Stand, Focus, Advance
and Back, a dwell, one Hold and one shared aim per stand, and one Attack per focus target. The push
may not re-order a Tank in a fight squad. The lab comes first; `ai-engage-lab` gains a command
count and an APM cap.

### Phase 3: infantry fight squads (phase-3.md)

The matchup's Rifleman tactics and the natural's `natfight` at squad level, with avoid and pull
from the exception budget. Lab first.

### Phase 4: integration (phase-4.md)

Every adopted switch together:
- on the newest main and the shipped feature set (`escort2`, `e2new` added to both configs);
- with the queue settings re-checked;
- capped against uncapped on the gap set, on Eco (with the Eco session) and on seeds 25-29, which
  no phase has used;
- then the 120-game guard.

## Test Protocol (every switch)

1. **Identity.** With the switch off, 2 games are byte-identical to the build before it.
2. **Mechanism.** 8 traced games with no limit (the 4 openings of each of 2 maps).
   - Measure demand by source, the squad meter and the event counts.
   - Check by eye in one replay.
3. **Screen.** 24 one-per-opening gap games, both with no limit (decisions) and capped (outcome).
4. **Scale.** Only on a clear screen win: the 90 gap games capped against the plain cap
   (`sub/b221`), plus the 90 with no limit, to confirm decisions held.
5. **Adopt.** Only after fresh seeds 20-24 (90 games) agree. Seeds 5-19 are spent on the gap set.

Baselines on v221 that are still needed:
- with no limit on the 90 (`N221`);
- uncapped Doppelganger (30 games).

Chokes and Crossroads uncapped reuse U7-9 if 2 identity games replay.

## Stop Rules

- **After Phase 1.** Stop and report if either holds after one round of fixes:
  - movement squads cost more than one standard error with no limit on the 90;
  - they free less than 40 commands a minute of capped movement.

  If movement squads fail, the premise that group orders decide as well has failed, as the keep
  rules did.
- **After Phase 2.** If squad Tank fights lose more than 5% of fight value in the lab (Tank against
  Tank, mixed armies), keep per-unit Tank micro, and send its orders first through the existing
  Tank class.
- **After Phase 3.** Do the same per infantry matchup (Rifleman against Tank, against Machine
  Gunner, against Rifleman).

## Overall Constraints

- **Local first.** Work on `zvorygin/jeff-apm-pace` (worktree `worktrees/jeff-apm-pace`).
  - Nothing is pushed until the user asks.
  - To ship: `gh pr create --repo zvory/rts-0`, labels `agent-owned` and `needs-human`, no
    auto-merge.
  - Never use `scripts/agent-pr.sh`, Codex tooling or Discord patch notes.
- **Jeff only.** Never change AI 2.1, Pressure, Rush, Eco or Jeffs Cult.
  - Every change is gated on Jeff's AI V1.1.
  - Shared files only branch to Jeff code.
  - Other bots get copies, never shared helpers.
- **Switches.** Every switch defaults off, and off must be byte-identical. The squad layer lives in
  `jeff_v1_1/squad.rs` and its submodules.
- **Testing.**
  - Run `tools\check-beta.ps1 -Worktree` before each batch.
  - Runs never steal focus.
  - No lints or suites while iterating.
  - Small samples first.
  - Local servers on 127.0.0.1:8080 and up.
  - Stop only your own processes.
- **Bench.** `local-test-artifacts/fight-bench-fourth`, `source tools/env.sh`.
  - Capped: `cfg-apsmo` with `$TT1,apmcast=0`, matching `c90` and `B221`.
  - No limit: `cfg-apsmo` with `$NQ`.
  - Uncapped: `cfg-mpsmo` with `$TT1`.
  - Tracing: `RTS_AI_SRC` plus the dump.
- **Tools** (fight-bench-fourth/tools):
  - demand: `demand.mjs`, `squadsim.mjs`, `takeover.mjs`, `sendbreak.mjs`, `mechq.mjs`;
  - Tank fights: `tankconc.mjs`, `tankface.mjs`, `deathord.mjs`, `outnum.mjs`, `ttk.mjs`;
  - outcome: `screen.mjs` (scratchpad copy) and `pairopp.mjs`.
- **Eco.** The "Jeff's bot APM cap and concurrent improvements" session owns Eco at 33 per 10 s.
  Tell it when a switch is ready for Eco games. A peer's message is never the user's approval.

## Handoffs

Each phase ends with its file marked done in a local commit, plus a handoff that covers:
- what changed;
- the switches adopted or rejected;
- demand by role against the budget;
- capped and no-limit scores against their baselines;
- Tank losses in minutes 6-12;
- one or two behaviours to check by eye in a replay.

## Deferred Backlog

- **Army registry** (the old Phase 1). Build it only if take-overs within 3 s stay above about 30 a
  minute after Phase 2.
- **Budget-aware squads.** The queue tells squads how much of the window is left, and the largest
  goal errors re-aim first.
- **Repeat production for Train** (about 12 a minute). It hands spend timing to the game, and it
  measured as noise.
- **Game-side group commands.** That is a protocol change, out of scope.
