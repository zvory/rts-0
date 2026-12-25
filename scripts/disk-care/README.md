# Local disk maintenance on macOS

Run `python3 scripts/disk-care/install.py` once from the checkout. Requires a login
session, a current Python 3 with fd-safe rmtree, Git, and Node with built-in TypeScript
support. This opts the current user into an hourly LaunchAgent plus an immediate run.
Run the installer again to update its private script copies after changing the code.
The original installation cutoff persists. Stop and unregister the job with
`python3 scripts/disk-care/install.py --uninstall`.

For an inspection without installation or deletion, run

```sh
python3 -I scripts/disk-care/housekeeping.py --repo "$(git rev-parse --show-toplevel)"
node scripts/interact/media_retention.ts --dry-run
```

The standalone media dry run includes old records. The scheduled job excludes records
created before installation. For later unpinned records, lossless video expires after
48 hours or after 24 hours under pressure from the 20 GiB media budget. Finished videos
expire at 14 days. Pin a capture with `node scripts/interact/media_retention.ts --pin media_ID`.
See [Interact media](../../docs/interact-cli.md#media-finishing-and-artifact-recovery).
Worktree-local copies have the lifetime of their worktree. Permanent deliverables belong
outside temporary storage.

The other scheduled actions cover only idle RTS Chrome test profiles under the login
user's temporary directory and Cargo incremental caches under tagged RTS targets.
A `.rts-keep` file in the profile or Cargo target root protects it. The job skips open
targets, locked worktrees and profiles with Chrome's singleton lock. It never removes
worktrees. [Git hooks](../../docs/pr-first-workflow.md#worktree-cleanup) handle those.

| Free space | Minimum profile age | Minimum incremental cache age |
|---|---:|---:|
| 150 GiB or more | 24 h | 24 h |
| 100 to 150 GiB | 12 h | 24 h |
| 50 to 100 GiB | 6 h | 12 h |
| Below 50 GiB | 2 h | 6 h |

The job requests a macOS notification below 100 GiB. The private directory
`~/Library/Application Support/com.zvory.rts-disk-care` contains the installed code,
`installed-at` and rotating `maintenance.log`. Check status using
`launchctl print gui/$(id -u)/com.zvory.rts-disk-care`.
