# Phase 4: Integration Under the Cap

Status: not started (updated 2026-12-17 for 33 per 10 s)

## Goal

Capped Jeff with squad orders plays as well as uncapped Jeff, on seeds nothing was tuned or
adopted on.

## Steps

1. **Build.**
   - Run `check-beta.ps1 -Worktree` and merge `origin/main` if it moved.
   - Add the shipped `escort2,e2new` to both bench configs, so the bench plays what ships.
   - Re-run the uncapped and no-limit baselines where games changed.
2. **Queue settings.** Re-check them on top of the adopted switches: `apmttier`, `apmtank`, `apmsup`
   and `apmref`, and the 13 keep rules in the capped config, which the squads may have made
   redundant. Squads change what waits, so the old best may not hold.
3. **Final check.** Capped against uncapped on seeds 25-29, paired by game:
   - the Pressure gap maps (Chokes, Crossroads, Doppelganger), 30 games each;
   - Eco and Pressure on all maps, 120 games each, Eco together with the Eco session;
   - Rush, 72 games.
4. **APM check** (`apmj.mjs`): no 10 s window above 33 in any game. Also report the mean APM and the
   time spent at the cap.
5. **120-game guard** against the live Jeff, only if step 3 meets the bar.

## Exit Criteria

- **Gap set and all-map Eco and Pressure:** capped against uncapped is -0.02 or better. Rush is no
  worse.
- **Cap:** holds in every game.
- **Guard:** the 120-game guard is no worse than the live Jeff.

## Ship

Only when the user asks:
- bake the adopted switches into `JEFF_V1_1_FEATURES`, and line values into `JEFF_V1_1_LINE`;
- remove the bench hooks;
- run the focused checks and the suites;
- `gh pr create --repo zvory/rts-0` with labels `agent-owned` and `needs-human`, and no auto-merge;
- no Discord patch notes.

## Handoff

Report:
- the final scores with error bars;
- the APM numbers;
- the 120-game result;
- the switches baked in;
- the PR link, if shipped.

If the bar is not met, say by how much and which phase's share fell short.
