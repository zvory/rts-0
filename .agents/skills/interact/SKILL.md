---
name: interact
description: Arrange authoritative Lab scenes and inspect isolated matches, dev scenarios and maps. Capture Pixi screenshots, recordings or time lapses for graphics, rigs, terrain, faction colors, animation, HUD, camera, fog and match-flow review.
---

# Interact capture

Run from the task worktree with Node 22.18+. Prefix each example with
`node scripts/interact/cli.mjs`. Use `lab help camera` or `<namespace> help <command>`
for exact options without starting the daemon. Replace `<id>` with `result.sessionId`
from the current `open`. One session per worktree. Stop on `ok:false`.

## Lab still

Lab changes are ephemeral. Run through `catalog` first, then adapt the owner, kind and
world coordinates to the scene. Batch related spawns, updates or removals (up to 400).
Use short aliases across commands.

```text
lab open '{"viewport":{"width":1000,"height":700}}'
lab catalog '{"sessionId":"<id>","categories":["players","units","commands"]}'
lab time '{"sessionId":"<id>","control":{"action":"pause"}}'
lab spawn '{"sessionId":"<id>","spawns":[{"owner":1,"kind":"rifleman","x":960,"y":960,"alias":"subject"}]}'
lab inspect '{"sessionId":"<id>","refs":["subject"]}'
lab camera '{"sessionId":"<id>","camera":{"action":"focus","refs":["subject"]}}'
lab screenshot '{"sessionId":"<id>","name":"detail","presentation":"clean","subjects":["subject"]}'
```

- Focus defaults to 32 world pixels of padding for one unit, 48 otherwise. Add
  `"padding":160` inside `camera` for more context. Screenshot subjects check readiness.
  For rings, cones or HUD run `lab select '{"sessionId":"<id>","refs":["subject"]}'`
  before capture. Clear with `"refs":[]`. Use `"presentation":"normal"` for UI.
- Lab and dev scenarios default to clean, game and editor to normal. Screenshots use
  DPR 4 and videos DPR 2 at the session's CSS dimensions. Override on the capture with
  `"viewport":{"width":1000,"height":700,"deviceScaleFactor":1}`.
- To advance a paused scene run `lab time '{"sessionId":"<id>","control":{"action":"step","ticks":3}}'`.
  Check `activity`, `targetId` and HP changes for combat even when explicit orders look idle.

## Motion and comparisons

For a real-time MP4, start from the paused setup. `resumeSpeed` starts the simulation
after the first frame. Issue orders while recording, then wait for the bounded clip.

```text
lab record-start '{"sessionId":"<id>","name":"motion","maxDurationMs":10000,"resumeSpeed":1}'
lab order '{"sessionId":"<id>","playerId":1,"command":{"c":"move","units":["subject"],"x":1100,"y":960}}'
lab record-wait '{"sessionId":"<id>"}'
```

For deterministic video, queue the order while paused and use
`lab capture-fixed '{"sessionId":"<id>","name":"motion","fps":30,"frameCount":60}'`
instead. Match state, camera, ticks, viewport, DPR and render time for comparisons.
Set the same future `visualStartMs` on both fixed captures.

## Matches and other scenes

Close the previous scene before switching. For a fixed whole-map AI time lapse, use
the new game ID. Overview disables the automatic spectator camera.

```text
game open '{"spectate":["ai_2_1","ai_turtle"]}'
game camera '{"sessionId":"<id>","camera":{"action":"overview"}}'
game capture-timelapse '{"sessionId":"<id>","name":"battle","maxDurationMs":60000,"sampleEveryMs":1000,"speed":8,"region":"viewport"}'
```

Use `"region":"minimap"` with normal presentation for the minimap. Check `status`
for progress or use `capture-cancel` to interrupt. Spectators only observe. For isolated
player UI use `game open '{"opponent":"ai_2_3"}'` (move and give-up only). For requested
live demos follow [release setup](../../../docs/visual-delivery.md#live-game-links).

Use `dev-scenario open '{"id":"direct_reverse_order","unit":"tank","count":1}'` for
server-authored observation or `map-editor open '{"map":"1v1.json"}'` for a bundled map.
See [commands](../../../docs/interact-cli.md#commands) for namespace-specific inputs.

## Finish and recover

- For WebM, use `media export '{"artifactId":"<capture>","format":"webm","preset":"balanced"}'`
  then `media publish '{"artifactId":"<export>"}'` using each preceding
  command’s `result.artifactId`. Use
  [media compare and the batch recipe](../../../docs/interact-cli.md#media-finishing-and-artifact-recovery)
  for supported tasks. Avoid custom wrappers, manual FFmpeg and capture directory searches.
- Inspect once. Deliver `result.preview.localPath` if present, otherwise link
  `result.preview.url`. Follow [visual delivery](../../../docs/visual-delivery.md).
  Never recheck Tailscale or share raw capture paths. For Lab run
  `lab close '{"sessionId":"<id>"}'`. For other sessions substitute their namespace.
  Use `shutdown` for immediate teardown.
- Cold builds take time. Check `status` after interruption. Repeat `open` to recover the ID.
  For `daemonCheckoutMismatch`, inspect status and use the returned shutdown command only
  when safe to discard the scene. Never silently replace a daemon.
- For `occupied` or `labRejected`, inspect blockers and retry the corrected batch at a
  suggested legal position. Refresh stale aliases with `inspect`. For `chromeUnavailable`,
  set `CHROME` to an installed browser. Fix asset, render or timeout failures before
  accepting a capture. See [recovery](../../../docs/interact-cli.md#recovery).
