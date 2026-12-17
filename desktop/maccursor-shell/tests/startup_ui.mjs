import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const shellRoot = new URL("../", import.meta.url);
const tauriConfig = JSON.parse(
  await readFile(new URL("src-tauri/tauri.conf.json", shellRoot), "utf8"),
);
const windowsLauncher = await readFile(new URL("run.cmd", shellRoot), "utf8");
const windowsArtifactBuilder = await readFile(
  new URL("build-unsigned-windows.mjs", shellRoot),
  "utf8",
);

assert.equal(tauriConfig.productName, "Bewegungskrieg");
assert.equal(tauriConfig.identifier, "dev.bewegungskrieg.Bewegungskrieg");
assert.equal(tauriConfig.build.frontendDist, "../ui");
assert.equal("externalBin" in tauriConfig.bundle, false);
assert.equal("resources" in tauriConfig.bundle, false);
assert.match(windowsLauncher, /cargo run --manifest-path/);
assert.match(windowsLauncher, /CARGO_TARGET_DIR=%LOCALAPPDATA%\\rts-0\\tauri-target-windows/);
assert.match(windowsLauncher, /CARGO_BUILD_JOBS=2/);
assert.doesNotMatch(windowsLauncher, /rts-server|server\.exe/i);
assert.match(windowsArtifactBuilder, /"--bundles",\s*"nsis"/);
assert.match(windowsArtifactBuilder, /unsigned-windows-nsis/);
assert.match(windowsArtifactBuilder, /rts-server\.exe/);
assert.doesNotMatch(windowsArtifactBuilder, /targets:\s*"msi"/);

import {
  LAST_PROFILE_KEY,
  fetchServerStatus,
  formatBuildLine,
  formatPlayersLine,
  formatStartupFailure,
  initialProfileId,
  invalidStartupProfiles,
  openProfile,
  parseServerStatus,
  profileForId,
  refreshServerStatuses,
  resolveStartupProfiles,
  serverStatusUrl,
  startupFailureFromLocation,
  storeLastProfileId,
} from "../ui/startup.js";

const profiles = [
  {
    id: "beta",
    label: "Beta",
    url: "https://rts-0-zvorygin-beta.fly.dev/",
    summary: "Playtest channel",
  },
  {
    id: "mainline",
    label: "Mainline",
    url: "https://rts-0-zvorygin.fly.dev/",
    summary: "Current public release",
  },
];

function storageStub() {
  const values = new Map();
  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

const root = {
  __RTS_DESKTOP_STARTUP: {
    profiles,
    defaultProfileId: "beta",
  },
};

assert.deepEqual(
  resolveStartupProfiles(root).map((profile) => profile.id),
  ["beta", "mainline"],
);
assert.equal(profileForId("beta", profiles)?.url, "https://rts-0-zvorygin-beta.fly.dev/");
assert.equal(profileForId("custom", profiles), null);

const storage = storageStub();
assert.equal(initialProfileId(root, storage, profiles), "beta");
storeLastProfileId(storage, "mainline");
assert.equal(storage.getItem(LAST_PROFILE_KEY), "mainline");
assert.equal(initialProfileId(root, storage, profiles), "mainline");
storeLastProfileId(storage, "local");
assert.equal(initialProfileId(root, storage, profiles), "beta");

assert.deepEqual(resolveStartupProfiles({ __RTS_DESKTOP_STARTUP: { profiles: [] } }), []);
assert.deepEqual(resolveStartupProfiles({ __RTS_DESKTOP_STARTUP: { profiles: [{ id: "beta" }] } }), []);
assert.deepEqual(
  invalidStartupProfiles({
    __RTS_DESKTOP_STARTUP: {
      profiles: [{ id: "bad", label: "Bad", url: "not a url", summary: "Broken" }],
    },
  }).map((profile) => profile.id),
  ["bad"],
);
assert.deepEqual(
  resolveStartupProfiles({
    __RTS_DESKTOP_STARTUP: {
      profiles: [{ id: "bad", label: "Bad", url: "not a url", summary: "Broken" }],
    },
  }),
  [],
);

const failure = startupFailureFromLocation({
  href: "tauri://localhost/index.html?failure=load-timeout&message=Timed%20out&url=https%3A%2F%2Frts.example%2F",
});
assert.deepEqual(failure, {
  code: "load-timeout",
  message: "Timed out",
  url: "https://rts.example/",
});
assert.equal(formatStartupFailure(failure), "Timed out (https://rts.example/)");

const invoked = [];
await openProfile(
  {
    __TAURI_INTERNALS__: {
      invoke(command, payload) {
        invoked.push({ command, payload });
        return Promise.resolve();
      },
    },
  },
  profiles[0],
);
assert.deepEqual(invoked, [{ command: "desktop_open_profile", payload: { profileId: "beta" } }]);

// Server status lines under each release channel.
const utc = { locale: "en-US", timeZone: "UTC" };
const plainSpaces = (text) => text.replace(/\s/g, " ");
const liveStatus = {
  version: "3c9f7c44e1b8",
  deployedAtUnixMs: Date.UTC(2026, 11, 5, 14, 38),
  startedAtUnixMs: Date.UTC(2026, 11, 5, 14, 40),
  players: { inLobby: 2, inGame: 5 },
};

assert.equal(serverStatusUrl(profiles[0]), "https://rts-0-zvorygin-beta.fly.dev/api/server-status");
assert.equal(serverStatusUrl(profiles[1]), "https://rts-0-zvorygin.fly.dev/api/server-status");

assert.deepEqual(parseServerStatus(liveStatus), liveStatus);
assert.deepEqual(
  parseServerStatus({ ...liveStatus, deployedAtUnixMs: null, startedAtUnixMs: "soon" }),
  { ...liveStatus, deployedAtUnixMs: null, startedAtUnixMs: null },
);
assert.equal(parseServerStatus(null), null);
assert.equal(parseServerStatus("<!doctype html>"), null);
assert.equal(parseServerStatus({ ...liveStatus, version: " " }), null);
assert.equal(parseServerStatus({ ...liveStatus, players: { inLobby: -1, inGame: 0 } }), null);
assert.equal(parseServerStatus({ ...liveStatus, players: { inLobby: 1.5, inGame: 0 } }), null);
assert.equal(parseServerStatus({ version: "abc" }), null);

assert.equal(
  plainSpaces(formatBuildLine(liveStatus, utc)),
  "Updated Dec 5, 2026, 2:38 PM UTC · Version 3c9f7c44e1b8",
);
assert.equal(
  plainSpaces(formatBuildLine({ ...liveStatus, deployedAtUnixMs: null }, utc)),
  "Running since Dec 5, 2026, 2:40 PM UTC · Version 3c9f7c44e1b8",
);
assert.equal(
  formatBuildLine({ ...liveStatus, deployedAtUnixMs: null, startedAtUnixMs: null }, utc),
  "Version 3c9f7c44e1b8",
);

assert.equal(formatPlayersLine({ inGame: 5, inLobby: 2 }), "5 players in games · 2 in lobbies");
assert.equal(formatPlayersLine({ inGame: 1, inLobby: 1 }), "1 player in a game · 1 in a lobby");
assert.equal(formatPlayersLine({ inGame: 0, inLobby: 0 }), "0 players in games · 0 in lobbies");

function fetchRoot(handler) {
  const requests = [];
  return {
    requests,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch(url, options) {
      requests.push({ url, options });
      return handler(url, options);
    },
  };
}

const okRoot = fetchRoot(async () => ({ ok: true, status: 200, json: async () => liveStatus }));
assert.deepEqual(await fetchServerStatus(okRoot, profiles[0]), liveStatus);
assert.equal(okRoot.requests[0].url, "https://rts-0-zvorygin-beta.fly.dev/api/server-status");
assert.equal(okRoot.requests[0].options.cache, "no-store");
assert.equal(okRoot.requests[0].options.credentials, "omit");

await assert.rejects(
  fetchServerStatus(fetchRoot(async () => ({ ok: false, status: 404, json: async () => ({}) })), profiles[1]),
  /HTTP 404/,
);
await assert.rejects(
  fetchServerStatus(
    fetchRoot(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    })),
    profiles[1],
  ),
  /Unexpected token/,
);
await assert.rejects(
  fetchServerStatus(
    fetchRoot(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    ),
    profiles[0],
    10,
  ),
  /aborted/,
);
await assert.rejects(fetchServerStatus({}, profiles[0]), /unavailable/);

function fakeElement(className) {
  return { className, textContent: "", hidden: false };
}

function fakeProfileButton(profileId) {
  const parts = {
    ".profile-build": fakeElement("profile-build"),
    ".profile-players": fakeElement("profile-players"),
  };
  return {
    dataset: { profileId },
    parts,
    querySelector(selector) {
      return parts[selector] || null;
    },
  };
}

const betaButton = fakeProfileButton("beta");
const mainlineButton = fakeProfileButton("mainline");
const fakeList = {
  querySelectorAll(selector) {
    assert.equal(selector, ".profile-option");
    return [betaButton, mainlineButton];
  },
};
const mixedRoot = fetchRoot(async (url) => {
  if (url.includes("beta")) return { ok: true, status: 200, json: async () => liveStatus };
  throw new TypeError("Failed to fetch");
});
await refreshServerStatuses(fakeList, mixedRoot, profiles, utc);

assert.equal(betaButton.dataset.serverStatus, "ok");
assert.equal(
  plainSpaces(betaButton.parts[".profile-build"].textContent),
  "Updated Dec 5, 2026, 2:38 PM UTC · Version 3c9f7c44e1b8",
);
assert.equal(betaButton.parts[".profile-players"].textContent, "5 players in games · 2 in lobbies");
assert.equal(betaButton.parts[".profile-players"].hidden, false);

assert.equal(mainlineButton.dataset.serverStatus, "unavailable");
assert.equal(mainlineButton.parts[".profile-build"].textContent, "Server info unavailable");
assert.equal(mainlineButton.parts[".profile-players"].hidden, true);
