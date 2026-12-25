---
name: interact
description: Arrange authoritative Lab scenes and inspect isolated matches, dev scenarios and maps. Capture Pixi screenshots, recordings or time lapses for graphics, rigs, terrain, faction colors, animation, HUD, camera, fog and match-flow review.
---

# Interact capture

Run from the task worktree with Node 22.18+ and dependencies installed (`npm ci`).
Use one session per worktree. For Lab reviews use the helper below. It opens an ephemeral
scene, pauses it, checks the catalog, passes the session ID and closes on exit.

## Lab screenshot or video

Run this from the worktree root. Adapt the owner, kind and world coordinates. For a still,
replace the last three lines inside the callback with the screenshot call below.

```bash
node --input-type=module <<'JS'
import { withLab } from "./scripts/interact/review.ts";
await withLab(async lab => {
  await lab.spawn([{ owner: 1, kind: "rifleman", x: 1088, y: 960, alias: "subject" }]);
  await lab.focus("subject", 160);
  await lab.move("subject", 1220, 960);
  console.log(await lab.video("motion"));
});
JS
```

- For a still use `console.log((await lab.screenshot("detail", { subjects: ["subject"] })).preview)`.
  Subjects check readiness. For UI select with `await lab.call("select", { refs: ["subject"] })`
  and set `presentation: "normal"` on the screenshot. Default Lab presentation is clean.
- For combat spawn both sides in one batch, then `await lab.attack("subject", "target")`.
  Use `await lab.step(3)` to advance three ticks. Check activity, target and HP with
  `await lab.call("inspect", { refs: ["subject", "target"] })`.
- Video defaults to three seconds at 30 FPS, exported and published as WebM.
  For two playback speeds from one capture use
  `console.log(await lab.video("motion", { speeds: [1, 0.25], frames: [0, 15, 30, 60] }))`.
  Frame indices select review thumbnails only. Screenshots default to DPR 4. Video starts
  at DPR 2 and increases up to DPR 4 to reach 1440 pixels on the long edge of small viewports.
  Use camera focus or zoom for close-ups. Set `viewport.deviceScaleFactor` when you
  specifically need a different pixel density. Check the final video's dimensions before delivery.

## Inspect, deliver and compare

Inspect the local `review` PNG once with image tools. Deliver each requested entry in
`outputs` using `localPath` if present, otherwise link `url`. For stills and CLI captures
use the same fields on `preview`. Follow [visual delivery](../../../docs/visual-delivery.md).
Never recheck Tailscale or share raw capture paths.

To review different frames or finish an existing video, use
[reviewSheet or finishVideo](../../../docs/interact-cli.md#batch-recipe-capture-finish-verify-deliver)
with the saved artifact ID. For [media compare](../../../docs/interact-cli.md#media-finishing-and-artifact-recovery)
keep the original capture IDs. Match state, camera, ticks, viewport, DPR and the same
future `visualStartMs` for both fixed captures.

## Matches and other scenes

Prefix commands with `node scripts/interact/cli.mjs`. Use `<namespace> help <command>`
for options. Replace `<id>` with `result.sessionId` from `open`. Stop on `ok:false`.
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

For real-time MP4 with live orders see [recording](../../../docs/interact-cli.md#real-time-recording).
Close manual sessions with `game close '{"sessionId":"<id>"}'` using the active namespace.
Use `shutdown` for immediate teardown.

## Recover

- For `sessionActive`, check `lab status`. The helper leaves an existing session untouched.
- Cold builds take time. Check `status` after interruption. Repeat `open` to recover the ID.
  For `daemonCheckoutMismatch`, inspect status and use the returned shutdown command only
  when safe to discard the scene. Never silently replace a daemon.
- For `occupied` or `labRejected`, inspect blockers and retry the corrected batch at a
  suggested legal position. Refresh stale aliases with `inspect`. For `chromeUnavailable`,
  set `CHROME` to an installed browser. Fix asset, render or timeout failures before
  accepting a capture. See [recovery](../../../docs/interact-cli.md#recovery).
