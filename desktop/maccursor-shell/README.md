# Tauri Desktop Shell

This is the Tauri shell for the live Bewegungskrieg web client. It opens a
shell-owned startup selector first, then loads one of the built-in release
channels in the same window:

- Beta: `https://rts-0-zvorygin-beta.fly.dev/`
- Mainline: `https://rts-0-zvorygin.fly.dev/`

Each channel on the selector shows when its server was last deployed, its build
version, and how many people are in games and in lobbies. The page fetches this
from the channel's `GET /api/server-status` when it opens and every 30 seconds;
a server that does not answer (for example one deployed before that endpoint
existed) shows "Server info unavailable".

The MVP startup UI intentionally has no local server profile, loopback option,
or custom URL entry. The shell does not start `rts-server` and does not serve or
bundle game assets; the selected release website provides the client, maps, and
WebSocket endpoint.

Run it from the repo root on macOS:

```bash
scripts/open-tauri-game.sh
```

Or run it from this directory:

```bash
./run.sh
```

On Windows, run the shell from Command Prompt or PowerShell:

```powershell
.\run.cmd
```

The Windows launcher builds only this Tauri shell crate. It defaults to two Cargo build jobs and a
Windows-local target directory under `%LOCALAPPDATA%\rts-0\tauri-target-windows`; both defaults can
be overridden with `CARGO_BUILD_JOBS` and `CARGO_TARGET_DIR`. When the checkout is accessed through
WSL, map its UNC path for the command with `pushd` first:

```powershell
cmd.exe /d /c "pushd \\wsl.localhost\Ubuntu\home\alex\dev\rts-0\desktop\maccursor-shell && run.cmd"
```

The WebView injects `window.__RTS_DESKTOP_RUNTIME` before client scripts run.
Remote beta/mainline pages receive the same native cursor bridge as the earlier
spike:

```js
{
  shell: "tauri",
  platform: "macos",
  nativeCursorBackend: true,
  nativeCursorCapture: true,
  pointerLockDisabled: true,
  aggressiveCursorLock: true,
  serverMode: "startup" | "release" | "developer",
  serverUrl: "https://rts-0-zvorygin-beta.fly.dev/" | "https://rts-0-zvorygin.fly.dev/" | null,
  releaseChannel: "beta" | "mainline" | null
}
```

Pointer Lock is deliberately disabled inside the macOS shell. Cursor-lock requests
use `window.__RTS_NATIVE_CURSOR`, a Tauri-injected native bridge that hides and
disconnects the macOS cursor, forwards native mouse movement/down/up/wheel
events to the client, and exposes `diagnostics()` with the active backend,
native event count, JS processed count, dropped event count, delivery latency,
and whether movement is batched. The current visible cursor is a DOM cursor
painted directly in the native event handler (`visual: "dom-event-time"`), not
a native overlay.

Windows keeps its native backend opt-in. Press **F11 from any screen** (including
the startup selector, Beta, Mainline, lobby, and a running match), or use
**Settings > Game > Use fullscreen mode**. The mode starts disabled. Enabling it
enters a temporary Win32
`CDS_FULLSCREEN` display mode on the window's current monitor, removes the
window chrome without using Tauri's borderless fullscreen API, positions the
native `HWND` over the exact monitor rectangle, marks it fullscreen through
the Windows taskbar API, and switches cursor lock to Win32 Raw Input. Entry is
only reported after `GetWindowRect` confirms the monitor-sized window. The
shell hides and confines the physical cursor while captured; relative
movement, buttons, and wheel input continue through the same
`window.__RTS_NATIVE_CURSOR` event contract as macOS. WebView2 Pointer Lock
remains available while the setting is off and is not used while the Windows
native backend is active.

F11 toggles the mode and Escape turns **Use fullscreen mode** off. Interactive
Settings and hold-Tab menus temporarily release native cursor capture so their
controls remain clickable, then restore match capture after the menu closes.
Alt-Tab remains available: losing
application activation releases Raw Input capture, cursor hiding/confinement,
the taskbar fullscreen marker, and the temporary display mode. If the
preference is still enabled, activating the game again restores the display
mode and the match re-captures the native cursor.

Once a non-replay match starts in a native-cursor mode, the web client
aggressively requests native cursor capture, retries on focused unlocks, and
grabs the cursor again after the window regains focus. Alt-Tab releases capture
through the shell's `WM_ACTIVATEAPP` handler; activating the game window again
re-captures it.

Developer-only shortcuts for local debug runs:

- `RTS_DESKTOP_SERVER_URL=http://127.0.0.1:<port>/ ./run.sh` skips the startup
  selector and opens a loopback server started outside the shell. Non-loopback
  URLs are rejected. This override is ignored by release builds so the packaged
  MVP path always starts at the Beta/Mainline selector.
- `RTS_DESKTOP_AUTOSTART=1` and `RTS_DESKTOP_AUTOLOCK=1` are still available as
  engineering aids after a release channel or developer loopback server loads.
  They do not run on the startup selector page.

## Unsigned macOS artifact

Build a local unsigned playtest artifact from this directory:

```bash
./build-unsigned.mjs
```

Prerequisites:

- macOS with Xcode command line tools installed.
- Rust/Cargo and `cargo tauri` 2.x available on `PATH`.
- Node.js 18 or newer for the build wrapper.
- A git checkout so the artifact manifest can record the exact commit SHA.

By default the output is written under:

```text
src-tauri/target/unsigned-playtest/
```

The artifact directory and zip are named
`bewegungskrieg-v<version>-<short-sha>-<arch>`. Each artifact directory
contains `Bewegungskrieg.app`, `manifest.json`, `README.md`, and
`contents.txt`. The manifest records the git SHA, build date, target
architecture, shell version, Tauri product metadata, release-channel URLs, and
the thin-shell asset check. `contents.txt` lists the payload files with SHA-256
hashes and byte sizes.

The command invokes `cargo tauri build --bundles app --no-sign --ci` with a
temporary config override that enables the app bundle target. The artifact is
not Developer ID signed, notarized, or stapled. The command copies only the
Tauri app bundle into the artifact directory, creates a zip, and fails if the
bundle contains obvious game runtime assets such as `rts-server`, `client/`,
`maps/`, `lab-scenarios/`, or match-history data. The app still loads all game
content from the selected beta or mainline website.

Use `./build-unsigned.mjs --output <dir>` to write the artifact somewhere else.

## Unsigned Windows artifact

Build the unsigned NSIS installer from Windows PowerShell or Command Prompt:

```powershell
node .\build-unsigned-windows.mjs
```

When building through the WSL UNC checkout, use a Windows-local Cargo target directory and limited
parallelism on machines without a page file:

```powershell
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'rts-0\tauri-target-windows-release'
$env:CARGO_BUILD_JOBS = '1'
cmd.exe /d /c "pushd \\wsl.localhost\Ubuntu\home\alex\dev\rts-0\desktop\maccursor-shell && node build-unsigned-windows.mjs"
```

Output defaults to `src-tauri/target/unsigned-windows/`. The artifact directory contains
the unsigned x64 NSIS setup executable, its SHA-256 checksum, `manifest.json`, playtester `README.md`,
and `contents.txt`. The builder fails if Tauri config adds external binaries/resources or the
artifact exposes server, client, map, Lab-scenario, or match-history payloads.

## Local logs

The shell writes local JSONL diagnostics to Tauri's app log directory:

```text
~/Library/Logs/dev.bewegungskrieg.Bewegungskrieg/shell.log
```

On Windows the corresponding path is:

```text
%LOCALAPPDATA%\dev.bewegungskrieg.Bewegungskrieg\logs\shell.log
```

The startup screen has **Copy log path** and **Reveal logs** actions. Log-path
commands are guarded so loaded beta/mainline pages can record bounded runtime
events but cannot read or reveal local filesystem paths.

Logged events include shell startup, app version, optional build id,
dev/packaged mode, configured release profiles, selected profile id/URL,
navigation start/finish/rejection/timeout, native cursor capture start/failure,
and desktop autostart/autolock failures. URLs are logged without query strings
or fragments. The shell does not upload logs, record gameplay commands, collect
telemetry, or include secrets intentionally.

Installed-app Pointer Lock attempts also emit bounded `pointer_lock_*` lifecycle
records for support detection, focus preparation, raw request invocation,
promise/event completion, lock-element changes, failures, state transitions, and
exit. The client retains the latest 80 records in `window.__rtsPointerLockTrace`;
failed attempts copy that trace, the last request, and shell-write status into the
on-screen diagnostic panel and `window.__rtsPointerLockDebug`.

Manual check:

1. Run `./run.sh`.
2. Confirm only Beta and Mainline choices appear, each with an "Updated ... ·
   Version ..." line and a player-count line under its address.
3. Choose Beta and confirm the loaded page uses
   `https://rts-0-zvorygin-beta.fly.dev/`.
4. Restart, choose Mainline, and confirm the loaded page uses
   `https://rts-0-zvorygin.fly.dev/`.
5. From the lobby, use **Open Lab** and confirm the lab opens in the same
   shell window and starts the lab room.
6. Start a one-player sandbox or AI match from either release channel.
7. Press F11 on the startup selector, Beta, Mainline, lobby, and in-match
   screens; confirm each press toggles temporary display-mode fullscreen. Also
   confirm **Settings > Game > Use fullscreen mode** stays synchronized.
8. Confirm the shell locks the cursor automatically in-match. Open Settings and
   hold Tab, and confirm each menu releases the cursor and remains clickable.
   Close each menu and confirm capture resumes. Then Alt-Tab away
   and back to confirm the display mode and cursor capture restore cleanly.
   Move over terrain/HUD/minimap, right-click move units, box-select, drag, and
   wheel zoom. Press Escape and confirm the cursor and display mode restore.
   Inspect
   `window.__RTS_NATIVE_CURSOR.diagnostics()` if movement feels delayed.
9. Use **Copy log path** or **Reveal logs** from the startup screen and confirm
   `shell.log` contains startup and selected-profile events.
