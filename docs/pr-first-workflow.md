# PR-first workflow recovery

The normal agent lifecycle is:

1. Work on one `zvorygin/*` branch in one `/tmp/rts-worktrees/*` worktree.
2. Run focused local verification for the files or contracts changed.
3. Commit with the normal hook.
4. Open or update the owned PR with `scripts/agent-pr.sh --verification "..."`.
   Before the quality pass, the helper archives any plan newly completed by the branch and commits
   that move, so the archive lands in the final phase PR rather than as a post-merge local change.
   It then runs the same deterministic preflight before docs-only classification or review, and the
   quality pass repeats it on its formatted, committed final local head before either push or
   success status. The list is intentionally limited to `git diff --check origin/main...HEAD`,
   docs health, source-file sizes, selector verification, faction assumptions, and deploy assets;
   it is not a replacement for the GitHub full gate. A named failed command stops the lifecycle:
   before review it means no review, push, PR mutation, auto-merge, or success status; after review
   it leaves the local corrected head available for another fix but still unpushed and unmarked.
   The adversarial pass receives compact metadata instead of raw generated, binary, or oversized
   artifact bodies. It reviews the corresponding generator, authored inputs, and tests. This keeps large
   checkpoint and snapshot-stream refreshes from overflowing the helper or dominating review.
   The helper first classifies the branch diff against `origin/main`. If every changed file ends in
   `.md`, it skips the adversarial review, pushes the branch, posts a successful
   `adversarial-quality-pass` status with a docs-only skip description, and writes the skip report
   into the PR body. Otherwise it runs `scripts/adversarial-quality-pass.mjs` in the branch worktree.
   The first non-Markdown pass is Full and records a wrapper-owned reviewed-head marker after its
   final-head status succeeds. A later manually pushed CI fix gets an Incremental pass only when the
   existing PR body marker is strict and wrapper-owned, its exact SHA still has a successful status,
   the PR's remote head matches local `HEAD`, it is a local strict ancestor, the new commits are
   linear, and the PR still targets `main`.
   Incremental prompts and changed-path metadata cover only that correction range, while still
   allowing interaction checks against the complete checkout. Missing or ambiguous metadata,
   statuses, ancestry, merge/rebase-shaped history, or base selection falls back to Full. When the
   verified marker already equals `HEAD`, the helper launches no reviewer child and does not repost the
   status; it preserves the existing quality report and only refreshes ordinary PR metadata and
   auto-merge. The implementing agent's `--verification` text is limited to 2,000 characters,
   remains in PR metadata, and appears once in the child prompt as claimed prior evidence. The child
   can evaluate it and run offline, deterministic focused tests, linters, static policy scripts,
   format checks, and repository inspections, but must not attempt listeners, browsers, Chrome, Interact, Tailnet
   preview, or other unavailable machine/network validation. The implementing agent owns required
   live or visual validation. A missing material behavior must be reported as the specific
   unverified behavior and its impact, not as a generic sandbox or `EPERM` concern.
5. Run `scripts/wait-pr.sh <pr>` and do not claim completion until it reports the PR merged, the
   head SHA reachable from `origin/main`, and the local `main` checkout fast-forwarded with an
   ordinary `git pull --ff-only origin main`. The final refresh also runs the existing automatic
   merged-worktree cleanup, including when `main` was already current and Git's `post-merge` hook
   therefore did not fire. The waiter never sends patch notes. If the implementing agent staged a
   local patch note with `node scripts/patch-note-outbox.mjs stage --change "<change>"`, it reports
   the staged copy after merge and asks the user whether to send it. Only explicit approval permits
   running `node scripts/patch-note-outbox.mjs deliver --branch <branch>` from the refreshed main
   checkout. Optional `--before <png> --after <png>` inputs produce a labeled four-second
   comparison. Delivery is deliberately best-effort: failure leaves the local outbox entry for
   manual retry and never changes the successful merge result.

GitHub Actions owns the full-suite merge gate through the aggregate `./tests/run-all.sh` check in
the `Main test gate` workflow. The workflow runs split coverage jobs for server build, Rust
policy/lint, two complementary Rust nextest partitions, live Node, and two browser/tri-state shards,
then fails the aggregate check if any required coverage job fails. The nextest shards install
`cargo-nextest` and run `./tests/run-all.sh --only-nextest` with complementary `slice:1/2` and
`slice:2/2` partitions, matching the local nextest-backed Rust command path without dropping tests.
Local hooks
are intentionally cheap; they catch staged whitespace errors outside the human-owned
`playtest_notes.md`, run `node scripts/check-docs-health.mjs`, and run opportunistic cleanup on
`main`. Branch protection requires the `adversarial-quality-pass` status alongside
`./tests/run-all.sh`; this status means either the autonomous quality pass ran on the final PR head
or the PR helper classified the branch as pure Markdown (`.md`) and intentionally skipped it. It is
not a substitute for the full test gate. The owned PR body keeps the pass or skip summary, issues
found, changes made, verification, and remaining concerns for post-merge audit.

CI requires the `adversarial-quality-pass` status on the final PR head. The normal source is
`scripts/adversarial-quality-pass.mjs`, run by `scripts/agent-pr.sh`, which runs a headless
Claude Code reviewer (`claude -p`, permission mode `auto`, structured JSON report) for non-Markdown
branches. If Claude reports a usage or rate limit, the helper retries the review once with Codex.
Pass `--reviewer codex` to the helper to use Codex directly.
Manual verification is only a fallback when that helper cannot own the
branch/status flow. In that case, inspect `origin/main..HEAD`, run focused checks, check for local
state that could mask CI behavior, fix blockers, post the status, and record the evidence in the PR
body. PR #1283 used this fallback after manual review found a Schone Tage map/test mismatch hidden by
an untracked duplicate map asset.

When the Rust job is slow, use the ordinary job log first: the Rust context lines show
`CARGO_TARGET_DIR`, Rust/cargo/nextest versions, and the Actions Cargo cache exact-hit result,
while the `tests/run-all.sh` timing summary and nextest output show whether time was spent
compiling or running specific tests. Do not add a separate diagnostic workflow for that question.

## Recovery states

- Preflight failed: fix the exact named local check and rerun `scripts/agent-pr.sh --verification
  "..."`. A pre-review failure has not launched the reviewer or changed GitHub; a final-head failure has
  kept the reviewed local commit but has not pushed it or posted success.
- CI failed: inspect the failing check from the PR or `gh pr checks <pr>`.
  Fix the branch in its worktree, run the smallest relevant local verification,
  commit, push, and rerun `scripts/agent-pr.sh --verification "..."` so the PR
  body records the current evidence. A pushed linear correction can reuse the prior verified
  reviewed-head marker for an Incremental pass; a merge, rebase, missing marker/status, changed
  base, or other ambiguity deliberately receives Full review. A staged patch note remains in the
  local outbox across reruns.
- Branch stale or conflicted: fetch `origin/main`, merge it into the PR branch,
  resolve conflicts in the same worktree, rerun focused verification, and push.
  Do not claim completion or start follow-up work until `scripts/wait-pr.sh <pr>`
  reports the PR merged and its head reachable from `origin/main`.
- Auto-merge not armed: rerun `scripts/agent-pr.sh --verification "..."` from
  the branch so the quality pass and status are refreshed, or run
  `gh pr merge <pr> --auto --merge` after confirming the PR is still agent-owned
  and should merge when green.
- PR closed unmerged: reopen it if the work is still valid. Inactive task worktrees
  expire after 72 hours; their commits and dirty source remain recoverable as described below.
- GitHub API unavailable: leave the branch and worktree intact. Retry the
  helper later; serial automation must stop because it cannot prove merge state.
- Emergency admin/direct push: use only when explicitly authorized. Record the
  reason in the handoff or commit body, run the verification appropriate for the
  risk, push to `main`, fetch `origin/main` in active checkouts, then preview
  cleanup with `scripts/cleanup-worktrees.sh --dry-run`.

Run `scripts/pr-sweep.sh` when ownership or status is unclear. It lists open
agent PRs and flags missing owner metadata, missing auto-merge, failed CI,
conflicts, stale PRs, and `needs-human` state.

An open PR with auto-merge armed is a pending handoff, not a completed task. If
CI fails, GitHub is unavailable, the PR needs human input, or waiting would be
inappropriate for an explicitly user-requested stop, report the PR link and the
exact blocker instead of calling the work complete.

## Worktree asset sharing

With `scripts/install-hooks.sh` configured, the initial macOS checkout of a linked worktree
directly under `/tmp/rts-worktrees` (or `RTS_WORKTREE_ROOT`) automatically shares unchanged
game asset data with the main checkout. Git still needs room for the initial checkout.
The [post-checkout hook](../hooks/post-checkout) uses APFS copy-on-write clones, so writes
in either checkout remain independent. Unsupported filesystems can skip this optimization
without failing checkout. The hook ships with the checked-out revision.

For older worktrees, run from the main checkout while other tasks are idle:

```bash
python3 -B scripts/share-worktree-assets.py --batch           # preview
python3 -B scripts/share-worktree-assets.py --batch --apply   # share matching assets
```

The [helper](../scripts/share-worktree-assets.py) checks matching tracked regular files under
`client/assets` of at least 64 KiB. It compares bytes before replacing a file and copies the
destination's metadata, including permissions and modification time. It skips already shared
files, symlinks, and multiply linked destinations. Batch mode skips locked, recently active,
open, and in-progress task worktrees. It uses a one-hour grace period for worktree root, index
and HEAD changes, plus open-path checks. Use `git worktree lock` to exclude a task explicitly.
Replacements change inodes and parent directory timestamps, which can postpone retention cleanup.
Reported MiB are matched file sizes. Use `df` to measure the actual change in free space.

## Worktree cleanup

`scripts/cleanup-worktrees.sh` removes merged, clean task worktrees and expires task
worktrees after 72 hours without source or Git HEAD/reflog activity. It covers registered
`zvorygin/*` and detached worktrees directly under `/tmp/rts-worktrees`, legacy nested
`.codex-worktrees`, and sibling `<main-checkout-name>-*` directories. New worktrees belong
under `/tmp/rts-worktrees`, outside the main checkout.

The current checkout, main checkout, locked worktrees, active phase-runner markers, and
worktrees with modified `playtest_notes.md` (including staged changes) are protected.
Trees containing registered worktrees, embedded repositories, or submodules, and trees
with an unfinished Git operation or unresolved index conflicts, are also protected. Ignored build output does not
count as source activity. Before removing a worktree, cleanup preserves its HEAD under
`refs/worktree-recovery/` and saves metadata under the common Git directory's
`worktree-recovery/`. Dirty worktrees also get a binary patch against HEAD, a separate staged patch, and a tar
archive of changed and untracked source files. Branches are retained; ignored generated output is
discarded. Restore a removed worktree from the saved branch or recovery ref, then use the
patch/archive if needed. Apply `changes.patch` to the restored HEAD for working files;
apply `staged.patch` with `git apply --cached` to restore the index independently, and
restore untracked files from `source.tar.gz`. These recovery records are not automatically expired.

Cleanup runs opportunistically through the hooks and PR waiter below; 72 hours is an
eligibility threshold, not a scheduled deletion deadline. A recently active unmerged tree
stays intact even if it was created more than three days ago.

Use these commands to audit or run cleanup:

```bash
scripts/cleanup-worktrees.sh --dry-run
scripts/cleanup-worktrees.sh
```

The installed hooks run `scripts/cleanup-worktrees.sh --auto` after commits and
merges on local `main`. Auto mode skips cleanup from other branches and removes
only a bounded number of stale Cargo target directories per run. `scripts/wait-pr.sh`
also invokes auto cleanup explicitly after refreshing the local `main` checkout so
post-PR cleanup does not depend on whether the pull advanced `main` enough to fire
the `post-merge` hook.

## Rollout canaries

Before relying on a changed workflow broadly, run three canaries:

- A pure Markdown branch that opens with `scripts/agent-pr.sh`, skips the adversarial review,
  posts the `adversarial-quality-pass` status, has auto-merge armed, passes the aggregate
  `./tests/run-all.sh` check, and merges.
- A representative implementation branch with focused local verification in the
  PR body, auto-merge armed, and a successful merge through the same required
  gate.
- A throwaway docs-only phased plan through
  `scripts/phase-runner.sh --plan <name> --from <start> --to <end> --pr --wait`
  to prove the maintained Node runner waits for each PR to merge before continuing.

After canaries, run `scripts/pr-sweep.sh` and confirm there are no unowned open
`zvorygin/*` PRs and no unexpected stale, failed, conflicted, or missing
auto-merge states.

## Alternate runner fallback

Keep `tests/run-all.sh` as the portable full gate. If GitHub Actions pricing,
public-repository terms, or runner availability stop fitting the project, move
the same command to another runner instead of changing the agent lifecycle.

The durable contract is:

- PRs target `main`.
- The required check remains a stable full-gate signal named `./tests/run-all.sh`.
- The required status `adversarial-quality-pass` records that the final autonomous quality pass ran
  on the PR head, except for pure Markdown PRs where it records the intentional docs-only skip.
- The PR body records the full quality-pass report, or the docs-only skip report, including
  remaining concerns.
- Auto-merge is armed only after ownership metadata and focused verification are
  recorded.
- Serial automation waits for a definite merge and verifies the phase head is
  reachable from `origin/main`.

When moving runners, update the workflow or external CI integration first, then
update branch protection/rulesets to require the replacement check name. Keep
standard GitHub-hosted `ubuntu-latest` runners as the default until a deliberate
paid-runner or alternate-runner decision is recorded.

For opt-in hourly cleanup of local browser test profiles, build caches and Interact
media, see [macOS disk maintenance](../scripts/disk-care/README.md).
