---
name: phase-runner
description: Run existing RTS plan phases or work as the assigned phase executor. Planning and final review stay separate.
---

# Phase runner

## Calling agent

From current main, run `scripts/phase-runner.sh --plan <name> phase-1 --pr --wait`
with the requested phase IDs. The runner requires `--pr`. Omitting `--wait` leaves the
first PR pending and stops the chain. See [phase selection](../../../docs/context/planning.md)
for ranges. Wait for the runner. Poll at most every five minutes if necessary and leave
executor logs alone during normal progress.

## Assigned executor

If already assigned a worktree and phase, never launch another runner. Read [planning](../../../docs/context/planning.md),
the plan, target phase and relevant handoffs. Follow the supplied executor prompt. Implement,
verify, mark done and commit only that phase. Return the requested handoff with impact,
checks, manual testing and next steps. Report blocked for unresolved scope, ownership,
contract, design or verification issues. The outer runner owns push, PR and merge monitoring.
