# Visual delivery

Prefer existing screenshots, recordings and local links. Inspect generated screenshots with
image tools. Never open previews in the user's browser unless explicitly requested.

## Choose the delivery method

- For local files, display or attach the artifact directly. For a requested Tailnet file link
  use `scripts/tailnet-preview --ttl 1h <file>`. Substitute the requested duration when given.
  Pass the TTL explicitly because the CLI defaults to 24 hours. Use `--keep` only by request.
- For [Interact captures](interact-cli.md#capture-workflow), use the returned local copy or
  opaque preview URL. Share Tailnet URLs as clickable Markdown links, never inline images.
  Never share raw `target/interact` paths or start another game server to serve a capture.
  Interact retains published copies for at least 24 hours, independent of the game session.
- Both tools check Tailscale once. Use their result without another probe. For manual delivery,
  check `tailscale status --json` once with a two-second timeout. If the CLI or daemon is
  unavailable, status is invalid, or there is no running connection with a usable Tailnet
  address, immediately use local files or localhost for interactive pages. Do not install,
  authenticate, retry or troubleshoot Tailscale unless asked.
- The shared preview service uses port 8091 and OS temporary storage. File expiry does not stop
  the service. If you started it, arrange bounded cleanup after the last required artifact
  expires. Preserve other active previews and never stop another owner's listener.

## Live game links

A capture or inspection request does not authorize a server that outlives the task. Reuse a
suitable listener first. Stop task-only servers before completion. Only leave one running on
an explicit request for a live link or continued availability.

For a live AI-vs-AI demo use release builds for both matchup setup and serving to avoid
debug-only simulation interruptions. Use a replay only if requested or the release match
cannot run. For a local game, run `cargo run --release` in `server/`. With working Tailscale,
set `RTS_ADDR=0.0.0.0:<port>` for a needed game server. Use `Self.DNSName` without its trailing
dot, falling back to Tailscale IPv4 only if the name is absent. Prefer Serve HTTPS only when
`tailscale serve status` shows a working endpoint. Never enable Funnel or another public tunnel
without explicit authorization. Do not infer the user's device or substitute beta.

- For a live spectator matchup, choose a fresh room and use the launch convention
  `/?rtsLaunch=match&rtsRoom=mobile-ai-<unique>&rtsRole=spectator&rtsAi=1:ai_2_1&rtsAi=2:ai_turtle&rtsStart=1`.
- For deterministic review run
  `cargo run --release --bin ai-matchup -- ai_2_1 ai_turtle --seed <n> --save-replay <name>`
  in `server/` and use `/?replayArtifact=<name>`.

## Lifetime and cleanup

Live links expire after one hour unless the user specifies another duration. Use a bounded
detached process with timed cleanup, verify health before sharing and report PID, purpose,
port and expiry. Keep an absolute deadline across restarts. At expiry stop the owned server
and supervisor, remove any owned scheduler registration and launch file, and release any
explicitly authorized sleep assertion.

Never create login items, persistent LaunchAgent/LaunchDaemon files, auto-restart jobs or
sleep-prevention assertions (including `caffeinate`) without an explicit request. Never change
the user's existing sleep settings or sleep-prevention processes. Never replace unrelated listeners.
