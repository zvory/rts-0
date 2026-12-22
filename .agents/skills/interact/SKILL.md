---
name: interact
description: Inspect local Lab scenes, isolated matches, dev scenarios and maps. Capture Pixi screenshots, recordings or time lapses for graphics, HUD, camera, fog and match-flow review.
---

# Interact capture

From the task worktree use `node scripts/interact/cli.mjs <namespace> <command> '<JSON-object>'`.
Use `<namespace> help <command>` for exact inputs, bounds and defaults without starting
the daemon. See the [CLI reference](../../../docs/interact-cli.md#commands) for examples.

## Choose one scene

- `lab` for ephemeral server-authoritative setup. Run `catalog` before choosing owners or
  kinds. Batch related `spawn`, `update` or `remove` changes with aliases. Confirm with
  `inspect`. Check activity, target IDs and HP for combat even if orders appear idle.
  Pause or step with `time`.
- `game` for an isolated player-vs-AI match or observation-only AI matchup with
  `spectate:["ai_2_1","ai_turtle"]`. Player input is limited to move and give-up.
  For user-requested live demos follow [release setup](../../../docs/visual-delivery.md#live-game-links).
- `dev-scenario` for observation of a server-authored scenario from `/dev/scenarios`.
- `map-editor` for inspecting a bundled map and capturing the editor UI.

## Capture and deliver

1. Run `open` and retain `result.sessionId`. Allow time for cold builds. Check `status`
   after interruption. Repeating `open` recovers an active session. Close first only
   when a new scene is needed.
2. Compose with `camera` and use `select` where supported for rings or HUD. Take a
   `screenshot` with a bounded viewport. Use normal presentation for UI or minimap and
   clean for art. For comparisons match viewport, DPR, camera, ticks and render clock.
3. For video choose [recording](../../../docs/interact-cli.md#real-time-recording),
   bounded [time lapse](../../../docs/interact-cli.md#ai-vs-ai-time-lapse-capture) or
   [fixed steps](../../../docs/interact-cli.md#fixed-step-capture). Use returned artifact IDs
   with [media commands](../../../docs/interact-cli.md#media-finishing-and-artifact-recovery)
   for inspect, export, compare and publish. Use the documented batch recipe instead of
   custom wrappers, filesystem searches or manual FFmpeg for supported operations.
4. Inspect the result once. Follow [visual delivery](../../../docs/visual-delivery.md)
   using `result.preview.localPath` if present or `result.preview.url`. Do not probe
   Tailscale again. Keep manifests local. Run `close` when done and `shutdown` for
   immediate daemon teardown.

For [errors](../../../docs/interact-cli.md#recovery), inspect structured blockers and
retry corrected inputs. Fix asset or render failures before accepting captures. Never
silently replace a mismatched daemon or discard someone else's scene.
