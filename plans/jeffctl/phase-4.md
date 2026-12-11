# Phase 4 — Integration Under the Cap

Status: not started

## Goal

Capped Jeff with control groups plays as well as uncapped Jeff, on seeds nothing was tuned on.

## Steps

1. **Check the build.** Run `check-beta.ps1`, merge `origin/main` if it moved, and build. If games
   changed, re-run the uncapped baseline too.
2. **Re-check the queue settings** on top of the adopted switches: `apmttier`, exact drops and
   `apmsup`. Squads change what waits, so the old best may not hold. Use the flipped-games method
   from jeffapm phase 3, with a null arm at 204 APM.
3. **Final check.** Capped vs uncapped on seeds 15-19, paired by game:
   - Eco and Pressure, 120 games each;
   - Rush, 72 games (seeds 15-17).
4. **APM check** (`apmj.mjs`): peak ≤ 200 in every game, plus mean APM and time at 198+.
5. **120-game guard** against the live Jeff, only if step 3 meets the bar.

## Exit Criteria

- Eco and Pressure together: capped vs uncapped ≥ −0.02. Rush is not worse.
- The cap holds in every game.
- The 120-game guard is no worse than the live Jeff.

## Ship

Only when the user asks:
- bake the adopted switches into `JEFF_V1_1_FEATURES` and the line values into `JEFF_V1_1_LINE`;
- remove the bench hooks (plan.md);
- run the focused checks and the test suites;
- open the PR with `gh pr create --repo zvory/rts-0`, labels `agent-owned` and `needs-human`, and
  no auto-merge.

## Handoff

Report:
- the final scores with error bars;
- the APM numbers;
- the 120-game result;
- the switches baked in;
- the PR link if shipped.

If the bar is not met, say by how much, and which phase's gain fell short of its budget share.
