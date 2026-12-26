// tests/client_contracts/lobby_contracts.mjs
// Domain contract assertions imported by ../client_contracts.mjs.

import fs from "node:fs";
import {
  assert,
  assertDeepEqual,
} from "./assertions.mjs";
import {
  fakeClassList,
  findFakes,
  withFakeDocument,
} from "./fakes.mjs";
import {
  LOBBY_BROWSER_ACTIVITY_WINDOW_MS,
  LOBBY_BROWSER_REFRESH_INTERVAL_MS,
  MAX_LOBBY_TEAMS,
  Lobby,
  countdownSoundId,
  lobbyBrowserAutoRefreshEligible,
  shouldAcceptSpectatorDrop,
  shouldAcceptTeamDrop,
  teamSlotsForLobby,
} from "../../client/src/lobby.js";
import {
  LobbyBrowserView,
  LobbyCreateModal,
  formatLobbyAge,
  lobbyJoinIntent,
  lobbyActionLabel,
  lobbyStatusLabel,
  sortLobbySummaries,
  suggestLobbyName,
  validateLobbyName,
} from "../../client/src/lobby_browser_view.js";
import {
  AI_PROFILES,
  LOBBY_SELECTABLE_FACTIONS,
  LobbyRosterView,
} from "../../client/src/lobby_view.js";
import {
  BirthdayBanner,
  isSoupmanBirthday,
} from "../../client/src/birthday_banner.js";
import {
  LOBBY_MAP_PRESENTATION,
  LobbyMapSelector,
  lobbyMapPresentation,
  orderLobbyMaps,
} from "../../client/src/lobby_map_selector.js";

import { textWithin } from "./dom_text.mjs";

{
  const root = { hidden: false };
  const lobbyScreen = { hidden: false };
  root.closest = () => lobbyScreen;
  const tankIconElements = [{ innerHTML: "" }, { innerHTML: "" }];
  const mountedIcons = [];
  let timestamp = Date.parse("2026-08-12T03:59:30Z");
  let refresh = null;
  let visibilityChanged = null;
  let observerDisconnected = false;
  const banner = new BirthdayBanner(root, {
    now: () => timestamp,
    setTimeoutFn(callback) { refresh = callback; return 1; },
    clearTimeoutFn() {},
    createVisibilityObserver(callback) {
      visibilityChanged = callback;
      return {
        observe() {},
        disconnect() { observerDisconnected = true; },
      };
    },
    tankIconElements,
    mountTankIcon(element, index) {
      const controller = { element, index, destroyed: false, destroy() { this.destroyed = true; } };
      mountedIcons.push(controller);
      return controller;
    },
  });
  assert(!root.hidden, "birthday banner remains visible late on August 11 in New York");
  assert(mountedIcons.length === 2 && mountedIcons.every((controller, index) => controller.index === index),
    "birthday banner mounts one renderer-authored tank icon controller on each side");
  lobbyScreen.hidden = true;
  visibilityChanged();
  assert(mountedIcons.every((controller) => controller.destroyed),
    "birthday banner stops decorative icon animation while the lobby screen is hidden");
  lobbyScreen.hidden = false;
  visibilityChanged();
  assert(mountedIcons.length === 4 && mountedIcons.slice(2).every((controller) => !controller.destroyed),
    "birthday banner restarts decorative icon animation when the lobby screen returns");
  timestamp = Date.parse("2026-08-12T04:00:00.050Z");
  refresh();
  assert(root.hidden && mountedIcons.every((controller) => controller.destroyed),
    "birthday banner hides at New York midnight and stops both icon animation cycles");
  banner.destroy();
  assert(observerDisconnected, "birthday banner disconnects its lobby visibility observer on teardown");

  assert(isSoupmanBirthday(Date.parse("2026-08-11T04:00:00Z")),
    "birthday date begins at midnight in New York");
  assert(!isSoupmanBirthday(Date.parse("2026-08-11T03:59:59Z"))
    && !isSoupmanBirthday(Date.parse("2026-08-12T04:00:00Z")),
  "birthday date excludes the instants immediately outside August 11 in New York");
}

{
  const indexHtml = fs.readFileSync(new URL("../../client/index.html", import.meta.url), "utf8");
  const styles = fs.readFileSync(new URL("../../client/styles.css", import.meta.url), "utf8");
  assert(/<aside\s+id="birthday-banner"[^>]*\shidden(?:\s|>)/.test(indexHtml),
    "birthday banner starts hidden so non-birthday page loads cannot flash the announcement");
  assert(!indexHtml.includes("birthday-shot") && !styles.includes("birthday-tank-recoil"),
    "birthday banner delegates recoil and muzzle flash to the live icon rig without parallel CSS effects");
  assert(!indexHtml.includes("birthday-banner-dismiss") && !styles.includes("birthday-banner-dismiss"),
    "birthday banner has no dismissal control or dismissal styling");
}

{
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    _ready: false,
    _roomKind: "normal",
    _spectator: false,
  });
  lobby._setReadyState(true);
  lobby._setReadyState(true);
  lobby._setReadyState(false);
  assert(!lobby._ready, "ready transitions remain local state only");
}

// ---------------------------------------------------------------------------
// Lobby team UI helpers
// ---------------------------------------------------------------------------
{
  const mapNames = Object.keys(LOBBY_MAP_PRESENTATION);
  const otiMaps = ["Doppelganger", "Schone Tage"];
  assert(otiMaps
    .every((name) => lobbyMapPresentation(name).author === "oti"),
  "oti-authored maps credit lowercase oti");
  assert(lobbyMapPresentation("Wald des Todes").author === "Alex",
    "Wald des Todes credits Alex");
  assert(lobbyMapPresentation("The River").author === "Jeff",
    "The River credits Jeff");
  assert(mapNames.filter((name) => ![...otiMaps, "The River"].includes(name))
    .every((name) => lobbyMapPresentation(name).author === "Alex"),
  "all Alex-authored maps credit Alex");
  assert(mapNames.every((name) => lobbyMapPresentation(name).preview.endsWith(".jpg")),
    "bundled lobby previews use high-DPR JPEG assets");
  assertDeepEqual(
    mapNames.filter((name) => lobbyMapPresentation(name).archived),
    ["1v1 No Terrain", "Vintage", "Chokes", "Lighting Test", "Open Basin"],
    "retired maps are explicitly marked as archived in lobby presentation metadata",
  );
  assertDeepEqual(
    orderLobbyMaps([
      { name: "Vintage" },
      { name: "Crossroads" },
      { name: "Open Basin" },
      { name: "Doppelganger" },
    ]).map((entry) => entry.name),
    ["Crossroads", "Doppelganger", "Vintage", "Open Basin"],
    "lobby map ordering preserves catalog order within active and archived sections",
  );
}

{
  const indexHtml = fs.readFileSync(new URL("../../client/index.html", import.meta.url), "utf8");
  const selectorStyles = fs.readFileSync(
    new URL("../../client/lobby_map_selector.css", import.meta.url),
    "utf8",
  );
  assert(indexHtml.includes('href="/lobby_map_selector.css"'),
    "the client shell loads the map selector's dedicated stylesheet");
  assert(selectorStyles.includes(".lobby-map-popover") && selectorStyles.includes("@media (max-width: 720px)"),
    "the dedicated map selector stylesheet owns desktop and mobile popover layout");
}

{
  withFakeDocument(() => {
    const selected = [];
    const root = document.createElement("div");
    root.contains = (target) => target === root;
    const selector = new LobbyMapSelector(root, { onSelect: (name) => selected.push(name) });
    let previewAssignments = 0;
    let previewSrc = null;
    selector.previewImage.getAttribute = (name) => name === "src" ? previewSrc : null;
    selector.previewImage.removeAttribute = (name) => {
      if (name === "src") previewSrc = null;
    };
    Object.defineProperty(selector.previewImage, "src", {
      configurable: true,
      get: () => previewSrc === null ? "" : new URL(previewSrc, "https://example.test").href,
      set: (value) => {
        previewAssignments += 1;
        previewSrc = value;
      },
    });
    const maps = Object.keys(LOBBY_MAP_PRESENTATION).map((name) => ({ name }));
    selector.render({ maps, selectedMap: "Chokes", visible: true, disabled: false });
    selector.render({ maps, selectedMap: "Chokes", visible: true, disabled: false });
    selector.preview("Chokes");

    assert(!root.hidden && selector.triggerLabel.textContent === "Chokes",
      "custom map selector reflects the authoritative selected map");
    assert(previewAssignments === 1,
      "repeated selected-map renders do not restart an in-flight preview request");
    selector.previewImage.listeners.error();
    selector.render({ maps, selectedMap: "Chokes", visible: true, disabled: false });
    selector.open();
    selector.close();
    assert(previewAssignments === 1 && selector.previewImage.hidden && !selector.previewFallback.hidden,
      "repeated renders and dropdown toggles preserve the failed preview fallback");
    selector.preview("Crossroads");
    assert(previewAssignments === 2 && !selector.previewImage.hidden && selector.previewFallback.hidden,
      "switching maps after a failed preview requests and reveals the new image");
    selector.preview("Unknown map");
    assert(previewSrc === null && selector.previewImage.hidden && !selector.previewFallback.hidden,
      "maps without previews clear the image source and show the fallback");
    selector.preview("Crossroads");
    assert(previewAssignments === 3 && !selector.previewImage.hidden && selector.previewFallback.hidden,
      "returning from a map without a preview restores the image request");
    assert(root.children[0] === selector.previewFigure && root.children[1] === selector.control,
      "selected map preview renders above the dropdown control");
    assert(selector.optionButtons.length === maps.length,
      "custom map selector renders every server-advertised map name");
    assertDeepEqual(
      selector.optionButtons.map((button) => button.dataset.mapName),
      ["Afrika (2v2)", "3 Player Map", "4 Player Map", "Classic", "Classic (Night)", "Crossroads", "Doppelganger",
        "Fastest Map Possible", "Schone Tage", "The River", "Wald des Todes", "1v1 No Terrain", "Vintage", "Chokes", "Lighting Test",
        "Open Basin"],
      "custom map selector groups archived maps after active maps",
    );
    const archivedGroup = findFakes(
      selector.optionList,
      (child) => child.className === "lobby-map-archive-group",
    )[0];
    assert(
      archivedGroup?.role === "group" && archivedGroup?.["aria-label"] === "Archived maps" &&
        archivedGroup.children[0]?.className === "lobby-map-archive-heading" &&
        archivedGroup.children[0]?.textContent === "Archived" &&
        archivedGroup.children.slice(1).every((child) => child.classList.contains("is-archived")),
      "custom map selector exposes archived options as a labeled accessibility group",
    );
    selector.open();
    const schoneTage = selector.optionButtons.find((button) => button.dataset.mapName === "Schone Tage");
    schoneTage.listeners.mouseenter();
    assert(selector.previewImage.src.endsWith("/schone-tage.jpg"),
      "hovering a map shows its bundled 512px minimap preview");
    assert(selector.previewAuthor.textContent === "Created by oti",
      "hovered preview shows the requested lowercase creator credit");
    schoneTage.listeners.focus();
    assert(selector.previewName.textContent === "Schone Tage",
      "keyboard focus updates the same preview as mouse hover");
    schoneTage.click();
    assert(selected.join(",") === "Schone Tage" && selector.popover.hidden,
      "choosing a custom option emits its stable map name and closes the popover");

    selector.trigger.listeners.click();
    root.listeners.keydown({ key: "ArrowDown", target: selector.trigger, preventDefault() {} });
    assert(document.activeElement === schoneTage,
      "keyboard opening focuses the selected map option");
    root.listeners.keydown({ key: "Escape", target: schoneTage, preventDefault() {} });
    assert(selector.popover.hidden && document.activeElement === selector.trigger,
      "Escape closes the selector and restores trigger focus");
    selector.render({ maps, selectedMap: "Chokes", visible: true, disabled: false, readOnly: true });
    selector.open();
    schoneTage.listeners.mouseenter();
    schoneTage.click();
    assert(
      !selector.trigger.disabled && !selector.popover.hidden &&
        root.classList.contains("is-readonly") &&
        schoneTage.classList.contains("is-unavailable") &&
        selected.join(",") === "Schone Tage" && selector.selectedMap === "Chokes" &&
        selector.previewName.textContent === "Schone Tage",
      "guest selectors browse previews but mark options unavailable and emit no selection",
    );
    selector.close();
    selector.render({ maps, selectedMap: "Schone Tage", visible: false, disabled: true });
    assert(root.hidden, "hidden replay selectors remain unavailable");

    selector.destroy();
    assert(!document.listeners.pointerdown && !root.listeners.keydown,
      "custom map selector removes document and root listeners on destroy");
  });
}

{
  assert(MAX_LOBBY_TEAMS === 4, "lobby exposes four host-managed team slots");
  assert(countdownSoundId("Drei!", 0, 3) === "countdown_drei", "countdown maps Drei to the first voice cue");
  assert(countdownSoundId("Zwei!", 1, 3) === "countdown_zwei", "countdown maps Zwei to the second voice cue");
  assert(countdownSoundId("Eins!", 2, 3) === "countdown_eins", "countdown maps Eins to the final voice cue");
  assert(countdownSoundId("2", 1, 3) === "countdown_zwei", "countdown maps numeric labels to voice cues");
  assert(countdownSoundId("Ready", 0, 3) === "countdown_drei", "three-word countdowns fall back to display order");
  assert(countdownSoundId("Go", 0, 1) === null, "non-countdown words stay silent");
  assertDeepEqual(
    LOBBY_SELECTABLE_FACTIONS,
    [{ id: "kriegsia", label: "Kriegsia" }, { id: "cultivators", label: "Cultivators" }],
    "normal lobby faction selector exposes Kriegsia and Cultivators",
  );
  assertDeepEqual(
    AI_PROFILES,
    [
      { id: "ai_2_3", label: "AI 2.3" },
      { id: "jeffs_ai_v1_1", label: "Jeff's AI" },
      { id: "rush_ai", label: "Rush AI" },
      { id: "pressure_ai", label: "Pressure AI" },
      { id: "eco_ai", label: "Eco AI" },
      { id: "jeffs_cult", label: "Jeffs Cult" },
    ],
    "lobby AI profile selector exposes all supported player opponents",
  );
  const slots = teamSlotsForLobby([
    { id: 3, teamId: 1 },
    { id: 4, teamId: 2 },
    { id: 9, teamId: 0, isSpectator: true },
  ]);
  assert(
    slots.length === 3 && slots[0].id === 1 && slots[1].id === 2 && slots[2].id === 3 && slots[2].isNew,
    "lobby renders occupied teams plus the first empty new-team slot",
  );
  const fullSlots = teamSlotsForLobby([
    { id: 1, teamId: 1 },
    { id: 2, teamId: 2 },
    { id: 3, teamId: 3 },
    { id: 4, teamId: 4 },
  ]);
  assert(fullSlots.length === 4 && fullSlots.every((slot) => !slot.isNew),
    "lobby omits the new-team slot when all four teams are occupied");
  const fullDuelSlots = teamSlotsForLobby([
    { id: 1, teamId: 1 },
    { id: 2, teamId: 1 },
  ], 2);
  assert(fullDuelSlots.length === 2 && fullDuelSlots[0].id === 1 && fullDuelSlots[1].id === 2 && fullDuelSlots[1].isNew,
    "full capped lobbies keep one empty team target for active-player reassignment");
  const splitDuelSlots = teamSlotsForLobby([
    { id: 1, teamId: 1 },
    { id: 2, teamId: 2 },
  ], 2);
  assert(splitDuelSlots.length === 2 && splitDuelSlots.every((slot) => !slot.isNew),
    "full capped lobbies omit extra empty team targets once occupied teams reach the cap");
  assert(
    shouldAcceptSpectatorDrop({
      draggedPlayer: { id: 2, teamId: 2 },
      isHost: true,
      countdownActive: false,
    }),
    "host can drag an active human player to spectators",
  );
  assert(
    !shouldAcceptSpectatorDrop({
      draggedPlayer: { id: 9, teamId: 2, isAi: true },
      isHost: true,
      countdownActive: false,
    }),
    "spectator drop rejects AI seats",
  );
  assert(
    !shouldAcceptSpectatorDrop({
      draggedPlayer: { id: 3, isSpectator: true },
      isHost: true,
      countdownActive: false,
    }),
    "spectator drop rejects existing spectators",
  );
  assert(
    !shouldAcceptSpectatorDrop({
      draggedPlayer: { id: 2, teamId: 2 },
      isHost: false,
      countdownActive: false,
    }),
    "spectator drop is host-only",
  );
  assert(
    shouldAcceptTeamDrop({
      draggedPlayer: { id: 3, isSpectator: true },
      isHost: true,
      countdownActive: false,
    }),
    "host can drag a spectator back into a team slot",
  );
  assert(
    !shouldAcceptTeamDrop({
      draggedPlayer: { id: 3, isSpectator: true },
      isHost: true,
      countdownActive: false,
      playerCount: 2,
      maxPlayers: 2,
    }),
    "team drop rejects spectator return when the selected map is full",
  );
  assert(
    !shouldAcceptTeamDrop({
      draggedPlayer: { id: 3, isSpectator: true },
      isHost: false,
      countdownActive: false,
    }),
    "team drop is host-only",
  );
}

{
  const sentNames = [];
  const persistedNames = [];
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    _joined: true,
    _nameUpdateTimer: undefined,
    _lastSentName: "Original",
    elName: { value: "  Renamed  " },
    net: { setName: (name) => sentNames.push(name) },
    _persistName: (name) => persistedNames.push(name),
  });

  lobby._flushNameUpdate();
  lobby._flushNameUpdate();

  assertDeepEqual(sentNames, ["Renamed"], "joined lobby name edits send one normalized update");
  assertDeepEqual(persistedNames, ["Renamed", "Renamed"], "joined lobby name edits persist locally");
}

{
  withFakeDocument(() => {
    const root = document.createElement("div");
    const view = new LobbyRosterView(root);
    view.render({
      players: [
        { id: 1, name: "Host", color: "#0072b2", ready: false, teamId: 1 },
        {
          id: 2,
          name: "AI 2.3",
          color: "#d55e00",
          ready: true,
          teamId: 2,
          isAi: true,
          aiProfileId: "ai_2_3",
        },
      ],
      myId: 1,
      hostId: 1,
      isHost: true,
      countdownActive: false,
      playerCount: 2,
      maxPlayers: 4,
    });

    const profileSelectors = findFakes(
      root,
      (el) => el.tagName === "SELECT" && el.className === "player-ai-profile-select",
    );
    assert(
      profileSelectors.length === 1 && profileSelectors[0].value === "ai_2_3",
      "host lobby exposes an AI 2.3 profile selector",
    );
    assert(textWithin(root).includes("AI 2.3"), "host lobby labels AI seats as AI 2.3");
    assert(profileSelectors[0].children.length === AI_PROFILES.length, "host lobby exposes all player-facing AI profiles");
    assert(
      !profileSelectors[0].children.some((option) => option.value === "jeffs_ai"),
      "host lobby no longer offers Jeff's AI V1.0",
    );
    assert(findFakes(root, (el) => String(el.className).includes("player-faction-select")).length === 1,
      "normal lobby seats render the local human faction selector without an environment flag");
    assert(!findFakes(root, (el) => String(el.className).includes("lobby-seat-meta")).length,
      "lobby seats omit redundant human and AI profile metadata");
    assert(!findFakes(root, (el) => String(el.className).includes("team-row-count")).length,
      "team headers omit redundant member counts");
    assert(
      profileSelectors[0].children[1].value === "jeffs_ai_v1_1" &&
        profileSelectors[0].children[1].textContent === "Jeff's AI",
      "host lobby exposes the locally developed Jeff's AI profile",
    );

    const factionRoot = document.createElement("div");
    const factionView = new LobbyRosterView(factionRoot);
    factionView.render({
      players: [
        { id: 1, name: "Host", color: "#0072b2", ready: false, teamId: 1, factionId: "kriegsia" },
        { id: 2, name: "Guest", color: "#d55e00", ready: false, teamId: 2, factionId: "ekat" },
      ],
      myId: 1,
      hostId: 1,
      isHost: true,
      countdownActive: false,
      playerCount: 2,
      maxPlayers: 4,
    });
    const factionSelectors = findFakes(
      factionRoot,
      (el) => el.tagName === "SELECT" && String(el.className).includes("player-faction-select"),
    );
    assert(
      factionSelectors.length === 1 &&
        factionSelectors[0].children.length === 2 &&
        factionSelectors[0].children[0].value === "kriegsia" &&
        factionSelectors[0].children[0].textContent === "Kriegsia" &&
        factionSelectors[0].children[1].value === "cultivators",
      "normal lobby offers Kriegsia and Cultivators and hides Ekat",
    );
    assert(
      !factionSelectors[0].disabled &&
        findFakes(
          factionRoot,
          (el) => String(el.className).includes("player-faction-label") && el.textContent === "Ekat",
        ).length === 1,
      "the local human can operate their selector while a hidden Ekat seat remains accurately labeled",
    );

    const selectedFactions = [];
    const recoveryRoot = document.createElement("div");
    const recoveryView = new LobbyRosterView(recoveryRoot);
    recoveryView.render({
      players: [
        { id: 2, name: "Guest", color: "#d55e00", ready: false, teamId: 2, factionId: "ekat" },
      ],
      myId: 2,
      hostId: 1,
      isHost: false,
      countdownActive: false,
      playerCount: 1,
      maxPlayers: 4,
      onSetFaction: (factionId) => selectedFactions.push(factionId),
    });
    const hiddenFactionSelector = findFakes(
      recoveryRoot,
      (el) => el.tagName === "SELECT" && String(el.className).includes("player-faction-select"),
    )[0];
    assert(
      hiddenFactionSelector.value === "ekat" &&
        hiddenFactionSelector.children.length === 3 &&
        hiddenFactionSelector.children[0].value === "ekat" &&
        hiddenFactionSelector.children[0].disabled &&
        hiddenFactionSelector.children[1].value === "kriegsia",
      "a local hidden-faction seat shows its current value but offers Kriegsia and Cultivators as destinations",
    );
    hiddenFactionSelector.value = "kriegsia";
    hiddenFactionSelector.listeners.change();
    assertDeepEqual(selectedFactions, ["kriegsia"], "a local Ekat seat can return to Kriegsia");

    const turtleRoot = document.createElement("div");
    const turtleView = new LobbyRosterView(turtleRoot);
    turtleView.render({
      players: [
        {
          id: 2,
          name: "AI Turtle",
          color: "#d55e00",
          ready: true,
          teamId: 2,
          isAi: true,
          aiProfileId: "ai_turtle",
        },
      ],
      myId: 1,
      hostId: 1,
      isHost: true,
      countdownActive: false,
      playerCount: 1,
      maxPlayers: 4,
    });

    const staleProfileSelectors = findFakes(
      turtleRoot,
      (el) => el.tagName === "SELECT" && el.className === "player-ai-profile-select",
    );
    assert(
      staleProfileSelectors.length === 1 &&
        staleProfileSelectors[0].value === "jeffs_ai_v1_1" &&
        staleProfileSelectors[0].children.length === AI_PROFILES.length,
      "player lobby does not expose an internal Turtle profile received from stale state",
    );
  });
}

{
  let cancelledRefreshes = 0;
  let clearedCountdown = 0;
  let hidReplayPrompt = 0;
  let renderedBrowser = null;
  let statusText = "old";
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    root: { hidden: false, classList: fakeClassList() },
    net: { playerId: 7 },
    roomBlock: { hidden: false },
    elSetupKicker: { textContent: "Host controls" },
    elSetupTitle: { textContent: "Match setup" },
    elPlayers: { innerHTML: "occupied" },
    elRoomDisplay: { textContent: "Old room" },
    btnJoin: { textContent: "Switch room" },
    btnCreateLobby: { hidden: true, disabled: true },
    btnReady: {
      textContent: "Unready",
      disabled: false,
      classList: fakeClassList(),
      setAttribute(name, value) {
        this[name] = String(value);
      },
    },
    btnStart: { disabled: false, classList: fakeClassList() },
    mapSelector: { clear() {}, render() {} },
    browserView: { rows: [{ room: "Fresh lobby" }] },
    _joined: true,
    _ready: true,
    _spectator: false,
    _hostId: 7,
    _canStart: true,
    _teamPreset: "custom",
    _selectedMap: "Chokes",
    _availableMaps: [{ name: "Chokes" }],
    _playerCount: 2,
    _browserActionPending: true,
    _browserConnected: true,
    _fetchImpl: () => Promise.resolve(),
    _pendingBrowserJoinRoom: "Old room",
    _pendingReplayRoom: "Old room",
    _promptReturnFocus: {},
    _cancelLobbyBrowserRefresh() {
      cancelledRefreshes += 1;
    },
    _clearCountdown() {
      clearedCountdown += 1;
    },
    _hideReplayPrompt() {
      hidReplayPrompt += 1;
    },
    _renderLobbyBrowser(args) {
      renderedBrowser = args;
    },
    _reflectTeamPreset() {},
    setStatus(text) {
      statusText = text;
    },
  });

  lobby.resetToBrowser();

  assert(!lobby._joined && !lobby._ready && !lobby._spectator, "lobby reset clears joined/ready/spectator state");
  assert(lobby._hostId === null && lobby._canStart === false, "lobby reset clears host/start state");
  assert(lobby._pendingBrowserJoinRoom === "" && lobby._browserActionPending === false,
    "lobby reset clears pending browser join state");
  assert(lobby._pendingReplayRoom === "" && lobby._promptReturnFocus === null,
    "lobby reset clears replay prompt state");
  assert(lobby.elPlayers.innerHTML === "", "lobby reset clears the stale roster");
  assert(lobby.roomBlock.hidden, "lobby reset hides the joined-room setup panel");
  assert(lobby.elSetupTitle.textContent === "Lobby browser", "lobby reset restores browser title");
  assert(lobby.btnCreateLobby.hidden === false && lobby.btnCreateLobby.disabled === false,
    "lobby reset re-enables create-lobby affordance");
  assert(lobby.btnReady.textContent === "Ready" && lobby.btnReady["aria-pressed"] === "false",
    "lobby reset restores the ready button to inactive state");
  assert(lobby.btnStart.disabled, "lobby reset disables stale start control");
  assert(cancelledRefreshes === 1 && clearedCountdown === 1 && hidReplayPrompt === 1,
    "lobby reset cancels in-flight refreshes and clears transient room UI");
  assert(renderedBrowser?.error === "" && statusText === "", "lobby reset redraws browser without stale errors");
}

{
  let rosterArgs = null;
  let mapSelectorArgs = null;
  let joined = 0;
  let cancelledRefreshes = 0;
  let statusText = "old";
  const root = { hidden: false, classList: fakeClassList() };
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    root,
    net: { playerId: 7 },
    roomBlock: { hidden: true },
    elSetupKicker: { textContent: "" },
    elSetupTitle: { textContent: "" },
    elPlayers: { innerHTML: "" },
    elRoomDisplay: { textContent: "" },
    btnReady: {
      hidden: false,
      textContent: "",
      disabled: false,
      classList: fakeClassList(),
      setAttribute(name, value) {
        this[name] = String(value);
      },
    },
    btnStart: { disabled: true, textContent: "", classList: fakeClassList() },
    mapSelector: { render(args) { mapSelectorArgs = args; } },
    rosterView: {
      render(args) {
        rosterArgs = args;
      },
    },
    browserView: null,
    _joined: false,
    _ready: false,
    _spectator: false,
    _countdownActive: false,
    _browserActionPending: true,
    _pendingBrowserJoinRoom: "old",
    _cancelLobbyBrowserRefresh() {
      cancelledRefreshes += 1;
    },
    _reflectTeamPreset() {},
    _reflectCreateButton() {},
    _onJoined() {
      joined += 1;
    },
    setStatus(text) {
      statusText = text;
    },
  });

  lobby._renderLobby({
    room: "__match_replay__:00000001",
    kind: "replay",
    hostId: 7,
    players: [
      { id: 7, name: "Replay Host", isSpectator: true },
      { id: 8, name: "Hidden Active Seat", isSpectator: false },
    ],
    canStart: true,
    teamPreset: "custom",
    map: "Lowlands",
    maps: [],
  });

  assert(root.classList.contains("is-replay-lobby"), "joined replay lobbies set a replay UI state class");
  assert(!lobby.roomBlock.hidden, "joined replay lobbies show the joined-room block");
  assert(lobby.elSetupKicker.textContent === "Group replay" && lobby.elSetupTitle.textContent === "Replay lobby",
    "joined replay lobbies switch the setup panel copy");
  assert(lobby.btnReady.hidden, "joined replay lobbies hide the Ready button");
  assert(!lobby.btnStart.disabled && lobby.btnStart.textContent === "Start replay",
    "replay lobby hosts can start whenever the server says canStart");
  assert(joined === 1, "server-confirmed replay lobby entry triggers renderer preparation");
  assert(mapSelectorArgs?.visible && mapSelectorArgs?.disabled && mapSelectorArgs?.readOnly,
    "joined replay lobbies show the selected map as read-only setup context");
  assert(rosterArgs?.spectatorOnly === true, "joined replay lobbies render the roster in spectator-only mode");
  assert(cancelledRefreshes === 1 && statusText === "", "joined replay lobby render clears pending browser state");
}

{
  let rosterArgs = null;
  let cancelledRefreshes = 0;
  const root = { hidden: false, classList: fakeClassList() };
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    root,
    net: { playerId: 7 },
    roomBlock: { hidden: true },
    elSetupKicker: { textContent: "" },
    elSetupTitle: { textContent: "" },
    elPlayers: { innerHTML: "" },
    elRoomDisplay: { textContent: "" },
    btnReady: {
      hidden: false,
      textContent: "",
      disabled: false,
      classList: fakeClassList(),
      setAttribute(name, value) {
        this[name] = String(value);
      },
    },
    btnStart: { disabled: true, textContent: "", classList: fakeClassList() },
    mapSelector: { render() {} },
    rosterView: {
      render(args) {
        rosterArgs = args;
      },
    },
    browserView: null,
    _joined: false,
    _ready: false,
    _spectator: false,
    _countdownActive: false,
    _browserActionPending: false,
    _pendingBrowserJoinRoom: "",
    _cancelLobbyBrowserRefresh() {
      cancelledRefreshes += 1;
    },
    _reflectTeamPreset() {},
    _reflectCreateButton() {},
    setStatus() {},
  });

  lobby._renderLobby({
    room: "duel",
    kind: "normal",
    hostId: 7,
    players: [
      { id: 7, name: "Host", color: "#0072b2", teamId: 1, ready: true, isSpectator: false },
      { id: 8, name: "Guest", color: "#d55e00", teamId: 2, ready: true, isSpectator: false },
    ],
    canStart: true,
    teamPreset: "custom",
    map: "1v1 No Terrain",
    maps: [
      {
        name: "1v1 No Terrain",
        description: "Two-player no-terrain map scaffold for 1v1 terrain editing.",
        minPlayers: 1,
        maxPlayers: 2,
      },
    ],
  });

  assert(rosterArgs?.maxPlayers === 2, "lobby roster receives selected map capacity");
  assert(cancelledRefreshes === 1, "normal lobby render cancels any pending browser refresh");
}

// Hidden-tab readiness alerts require another ready human, not just a startable room.
withFakeDocument(() => {
  document.hidden = true;
  document.title = "Bewegungskrieg";
  const lobby = Object.assign(Object.create(Lobby.prototype), {
    root: { hidden: false },
    net: { playerId: 7 },
    btnStart: { classList: fakeClassList() },
    _countdownActive: false,
    _tabTitleBeforeReady: null,
    _stopLobbyBrowserAutoRefresh() {},
    _reflectJoinedState() {},
    _reflectSummary() {},
    _renderPlayers() {},
    _reflectMap() {},
    _reflectTeamPreset() {},
    setStatus() {},
  });
  const host = { id: 7, ready: true };
  const guest = { id: 8, ready: true };
  const render = (peers, extra = {}) => lobby._renderLobby({
    hostId: 7, players: [host, ...peers], canStart: true, ...extra,
  });
  for (const peers of [[], [{ ...guest, isAi: true }],
    [{ ...guest, isSpectator: true }], [{ ...guest, ready: false }]]) {
    render(peers);
    assert(document.title === "Bewegungskrieg", "solo, AI, spectator, and unready peers do not alert");
    assert(!lobby.btnStart.disabled, "suppressing the alert preserves server-authorized starting");
  }
  render([guest]);
  assert(document.title === "Lobby ready to start", "another ready human alerts the away host");
  render([]);
  assert(document.title === "Bewegungskrieg", "a departing human clears the alert");
  render([guest]);
  render([{ ...guest, ready: false }]);
  assert(document.title === "Bewegungskrieg", "a human becoming unready clears the alert");
  render([guest], { canStart: false });
  assert(document.title === "Bewegungskrieg", "a blocked start does not alert");
  render([guest], { hostId: 8 });
  assert(document.title === "Bewegungskrieg", "a non-host does not receive the alert");
  render([guest]);
  document.hidden = false;
  lobby._updateTabTitle();
  assert(document.title === "Bewegungskrieg", "returning to the tab restores the title");
});

// ---------------------------------------------------------------------------
// Lobby browser UI helpers
// ---------------------------------------------------------------------------
{
  const now = 200_000_000;
  const lobbySource = fs.readFileSync(new URL("../../client/src/lobby.js", import.meta.url), "utf8");
  assert(LOBBY_BROWSER_REFRESH_INTERVAL_MS === 5000,
    "active lobby refreshes are capped at one request per five seconds");
  assert(LOBBY_BROWSER_ACTIVITY_WINDOW_MS === 30000,
    "lobby auto-refresh activity expires after 30 seconds");
  const eligibleRefresh = {
    lastActivityAt: now - 1000,
    now,
  };
  assert(lobbyBrowserAutoRefreshEligible(eligibleRefresh),
    "a visible recently-active lobby is eligible for auto-refresh");
  assert(!lobbyBrowserAutoRefreshEligible({ ...eligibleRefresh, documentHidden: true }),
    "a hidden tab is not eligible for lobby auto-refresh");
  assert(!lobbyBrowserAutoRefreshEligible({ ...eligibleRefresh, screenHidden: true }),
    "a hidden lobby screen is not eligible for lobby auto-refresh");
  assert(!lobbyBrowserAutoRefreshEligible({ ...eligibleRefresh, actionPending: true }),
    "a join or create action pauses lobby auto-refresh");
  assert(!lobbyBrowserAutoRefreshEligible({
    ...eligibleRefresh,
    lastActivityAt: now - LOBBY_BROWSER_ACTIVITY_WINDOW_MS - 1,
  }), "an inactive lobby is not eligible for auto-refresh");
  assert(!lobbyBrowserAutoRefreshEligible({ ...eligibleRefresh, lastActivityAt: now + 1 }),
    "a backward wall-clock adjustment does not extend lobby activity indefinitely");
  assert(formatLobbyAge(now - 5_000, now) === "just now", "lobby browser formats fresh ages");
  assert(formatLobbyAge(now - 3 * 60_000, now) === "3m ago", "lobby browser formats minute ages");
  assert(formatLobbyAge(now - 2 * 60 * 60_000, now) === "2h ago", "lobby browser formats hour ages");
  assert(lobbyStatusLabel("fullSpectatorOnly") === "Full", "full lobby rows get a distinct status label");
  assert(lobbyActionLabel("fullSpectatorOnly") === "Join as spectator",
    "full lobby rows advertise spectator joining");
  assert(lobbyActionLabel("inGame") === "Spectate",
    "in-progress lobby rows advertise live spectating");
  assert(lobbyStatusLabel({ joinState: "fullSpectatorOnly", kind: "replay" }) === "Replay",
    "replay lobby rows get a replay status label");
  assert(lobbyActionLabel({ joinState: "fullSpectatorOnly", kind: "replay" }) === "Join replay",
    "replay lobby rows advertise replay joining");
  assertDeepEqual(lobbyJoinIntent({ joinState: "open" }), { state: "open", joinable: true, spectator: false },
    "open lobby rows join as active players");
  assertDeepEqual(lobbyJoinIntent({ joinState: "fullSpectatorOnly" }),
    { state: "fullSpectatorOnly", joinable: true, spectator: true },
    "full waiting lobby rows join as spectators");
  assertDeepEqual(lobbyJoinIntent({ joinState: "inGame" }),
    { state: "inGame", joinable: true, spectator: true },
    "in-progress lobby rows join as spectators");
  assertDeepEqual(lobbyJoinIntent({ joinState: "fullSpectatorOnly", kind: "replay" }),
    { state: "fullSpectatorOnly", joinable: true, spectator: true },
    "replay lobby rows always join as spectators");
  assertDeepEqual(lobbyJoinIntent({ joinState: "inGame", kind: "replay" }),
    { state: "inGame", joinable: true, spectator: true, replayOk: true },
    "active replay rows join the current shared playback without another confirmation");
  assert(validateLobbyName(" Alpha ").ok, "lobby create accepts trimmed plain names");
  assert(!validateLobbyName("   ").ok, "lobby create rejects empty names");
  assert(!validateLobbyName("__lab__:sandbox").ok, "lobby create rejects reserved internal prefixes");
  assert(!validateLobbyName("x".repeat(65)).ok, "lobby create mirrors the server byte-length cap");
  assert(suggestLobbyName("Alex") === "Alex's lobby", "lobby create suggests a lobby from player name");
  assert(suggestLobbyName("") === "Commander's lobby", "lobby create suggestion falls back when player name is blank");
  assert(suggestLobbyName("Alex", ["Alex's lobby"]) === "Alex's lobby 2",
    "lobby create suggestion numbers a taken default name");
  assert(suggestLobbyName("Alex", [{ room: "Alex's lobby" }, { room: "Alex's lobby 2" }]) === "Alex's lobby 3",
    "lobby create suggestion skips taken numbered names from browser rows");
  assert(validateLobbyName(suggestLobbyName("x".repeat(120))).ok,
    "lobby create suggestion stays within the public lobby name limit");
  assert(validateLobbyName(suggestLobbyName("x".repeat(120), [{ room: suggestLobbyName("x".repeat(120)) }])).ok,
    "numbered lobby create suggestions stay within the public lobby name limit");
  assert(validateLobbyName(suggestLobbyName("__lab__:sandbox")).ok,
    "lobby create suggestion avoids reserved internal prefixes");

  {
    let joinOptions = null;
    const lobby = Object.assign(Object.create(Lobby.prototype), {
      _browserActionPending: false,
      async _connectForAction() { return true; },
      _beginBrowserJoin(_row, options) { joinOptions = options; },
    });
    await lobby._joinBrowserLobby(
      { room: "Active Replay", kind: "replay", joinState: "inGame" },
      { preflight: false, spectator: true },
    );
    assertDeepEqual(joinOptions, { spectator: true, replayOk: true },
      "active replay browser clicks confirm the intentional replay join");
  }

  {
    let stoppedRefresh = null;
    let started = 0;
    const lobby = Object.assign(Object.create(Lobby.prototype), {
      _joined: false,
      _browserActionPending: true,
      _pendingBrowserJoinRoom: "Active Replay",
      _startCbs: [() => { started += 1; }],
      _cancelNameUpdate() {},
      _clearCountdown() {},
      _hideReplayPrompt() {},
      _stopLobbyBrowserAutoRefresh(options) { stoppedRefresh = options; },
    });

    lobby._handleStart();

    assert(lobby._joined && !lobby._browserActionPending && !lobby._pendingBrowserJoinRoom,
      "direct replay start completes the pending browser join");
    assertDeepEqual(stoppedRefresh, { cancelRequest: true },
      "direct replay start stops hidden lobby refresh work");
    assert(started === 1, "direct replay start still notifies the app");
  }

  {
    const priorDocument = globalThis.document;
    globalThis.document = { hidden: false };
    try {
      let initialLoads = 0;
      const lobby = Object.assign(Object.create(Lobby.prototype), {
        root: { hidden: true },
        _browserActivityTracking: false,
        _browserAutoRefreshEnabled: true,
        _browserLoaded: false,
        _renderLobbyBrowser() {},
        _refreshLobbyBrowser({ loading } = {}) {
          assert(loading, "the first lobby load renders a loading state");
          initialLoads += 1;
          return Promise.resolve([]);
        },
      });
      lobby.show();
      lobby.show();
      assert(initialLoads === 1, "showing the ordinary lobby performs one initial list load");
    } finally {
      if (priorDocument === undefined) delete globalThis.document;
      else globalThis.document = priorDocument;
    }
  }

  {
    const priorWindow = globalThis.window;
    const priorDocument = globalThis.document;
    const priorDateNow = Date.now;
    let clock = 100_000;
    let intervalCallback = null;
    let clearedIntervals = 0;
    let cancelledRequests = 0;
    const refreshes = [];
    globalThis.window = {
      setInterval(callback, delay) {
        assert(delay === LOBBY_BROWSER_REFRESH_INTERVAL_MS,
          "lobby activity timer uses the bounded refresh interval");
        intervalCallback = callback;
        return 17;
      },
      clearInterval(id) {
        assert(id === 17, "lobby clears its active refresh timer");
        clearedIntervals += 1;
      },
    };
    globalThis.document = { hidden: false };
    Date.now = () => clock;
    try {
      const lobby = Object.assign(Object.create(Lobby.prototype), {
        _browserAutoRefreshEnabled: true,
        _browserActivityTracking: true,
        _browserAutoRefreshTimer: undefined,
        _lastBrowserActivityAt: clock - 1000,
        _lastBrowserRefreshAt: clock,
        _browserLoaded: true,
        _browserActionPending: false,
        _joined: false,
        root: { hidden: false },
        _cancelLobbyBrowserRefresh() {
          cancelledRequests += 1;
        },
        _refreshLobbyBrowser(options = {}) {
          this._lastBrowserRefreshAt = Date.now();
          refreshes.push(options);
          return Promise.resolve([]);
        },
      });

      lobby._noteLobbyBrowserActivity();
      assert(typeof intervalCallback === "function" && refreshes.length === 0,
        "recent activity starts polling without duplicating a fresh initial load");
      clock += LOBBY_BROWSER_REFRESH_INTERVAL_MS;
      intervalCallback();
      assert(refreshes.length === 1, "active lobby polling performs one bounded refresh");
      clock += LOBBY_BROWSER_ACTIVITY_WINDOW_MS + 1;
      intervalCallback();
      assert(refreshes.length === 1 && clearedIntervals === 1 && cancelledRequests === 1,
        "inactive lobby polling stops and cancels its in-flight request");
    } finally {
      Date.now = priorDateNow;
      if (priorWindow === undefined) delete globalThis.window;
      else globalThis.window = priorWindow;
      if (priorDocument === undefined) delete globalThis.document;
      else globalThis.document = priorDocument;
    }
  }

  {
    const requests = [];
    const renders = [];
    const lobby = Object.assign(Object.create(Lobby.prototype), {
      _joined: false,
      root: { hidden: false },
      browserView: {},
      _browserLoading: false,
      _browserLoaded: false,
      _browserAbort: null,
      _fetchImpl(_url, { signal }) {
        return new Promise((resolve, reject) => requests.push({ resolve, reject, signal }));
      },
      _renderLobbyBrowser(state = {}) {
        renders.push(state);
      },
      _reflectRefreshButton() {},
    });
    const staleRefresh = lobby._refreshLobbyBrowser({ force: true });
    const currentRefresh = lobby._refreshLobbyBrowser({ force: true });
    assert(requests[0].signal.aborted, "a forced lobby refresh aborts the older request");

    requests[1].resolve({
      ok: true,
      async json() { return [{ room: "Current lobby" }]; },
    });
    await currentRefresh;
    requests[0].reject(new Error("stale request failed after abort"));
    await staleRefresh;

    assert(renders.at(-1).rows?.[0]?.room === "Current lobby",
      "a stale lobby refresh error cannot overwrite the latest rows");
    assert(!lobby._browserLoading && lobby._browserAbort === null,
      "the latest lobby refresh owns the loading state");
  }

  {
    let connectionChecks = 0;
    let joinedRoom = "";
    const lobby = Object.assign(Object.create(Lobby.prototype), {
      _browserActionPending: false,
      _fetchImpl: async () => ({
        ok: true,
        async json() { return { room: "Created lobby 2" }; },
      }),
      async _connectForAction() {
        connectionChecks += 1;
        return true;
      },
      _beginBrowserJoin(row) {
        joinedRoom = row.room;
      },
      _renderLobbyBrowser() {},
      _reflectCreateButton() {},
    });
    const created = await lobby._submitCreateLobby("Created lobby");
    assert(created && joinedRoom === "Created lobby 2",
      "create flow joins the server-selected available lobby name");
    assert(connectionChecks === 2,
      "create flow rechecks its socket after the HTTP reservation completes");
  }

  {
    let initialValue = "";
    const lobby = Object.assign(Object.create(Lobby.prototype), {
      _joined: false,
      _browserActionPending: false,
      elName: { value: "Alex" },
      browserView: { rows: [{ room: "Alex's lobby" }, { room: "Alex's lobby 2" }] },
      createModal: {
        open(_trigger, options) { initialValue = options.initialValue; },
      },
    });

    lobby._openCreateLobby(null);

    assert(initialValue === "Alex's lobby 3",
      "opening create lobby preselects the first available default name");
  }

  const indexHtml = fs.readFileSync(new URL("../../client/index.html", import.meta.url), "utf8");
  const appSource = fs.readFileSync(new URL("../../client/src/app.js", import.meta.url), "utf8");
  assert(appSource.includes("autoRefreshLobbies: !this.requiresConnectionOnStart()"),
    "explicit launch URLs skip ordinary lobby-list auto-refresh");
  assert(indexHtml.includes('id="lobby-browser-refresh"'),
    "lobby browser retains its manual refresh button");
  assert(indexHtml.includes('class="lobby-manual-room" hidden'),
    "manual room-name join controls stay outside the normal pre-join product path");
  assert(indexHtml.includes("#lobby-room and #lobby-join remain hidden compatibility controls"),
    "DOM contract documents room-name controls as hidden compatibility only");
  assert(!indexHtml.includes('id="lobby-lab-open"') && !indexHtml.includes("Shared Lab"),
    "normal lobby omits the shared Lab shortcut");
  assert(indexHtml.includes('class="lobby-map-setup lobby-joined-only"'),
    "joined lobby places map setup in the right-side controls");
  assert(indexHtml.includes('id="lobby-chat-panel"') && indexHtml.includes('id="lobby-chat-dock"'),
    "joined lobby reserves a dedicated room-chat panel");
  assert(!indexHtml.includes('id="lobby-quickstart"'),
    "normal lobby does not render the legacy quickstart control");
  assert(!indexHtml.includes("Debug mode"),
    "normal lobby copy no longer advertises Debug mode as the experimentation path");
  const staticStepButton = indexHtml.match(/<button[^>]*class="[^"]*\broom-time-step-btn\b[^"]*"[^>]*>/)?.[0] || "";
  assert(staticStepButton.includes("data-step-room-time"),
    "static dev scenario Step button uses the neutral room-time step contract");
  assert(!staticStepButton.includes("data-step-dev-tick"),
    "static dev scenario Step button does not use stale dev-specific step markup");

  const sorted = sortLobbySummaries([
    { room: "old-open", hostName: "A", createdAtUnixMs: 100, joinState: "open" },
    { room: "in-game", hostName: "B", createdAtUnixMs: 900, joinState: "inGame" },
    { room: "full", hostName: "C", createdAtUnixMs: 800, joinState: "fullSpectatorOnly" },
    { room: "new-open", hostName: "D", createdAtUnixMs: 700, joinState: "open" },
    { room: "starting", hostName: "E", createdAtUnixMs: 950, joinState: "starting" },
  ]);
  assertDeepEqual(
    sorted.map((row) => row.room),
    ["new-open", "old-open", "full", "in-game", "starting"],
    "lobby browser sorts open, full, in-game, and starting rows by joinability then age",
  );

  withFakeDocument(() => {
    const joins = [];
    let createClicks = 0;
    const rowsRoot = {
      children: [],
      replaceChildren(...children) {
        this.children = children;
      },
    };
    const statusEl = { textContent: "" };
    const root = {
      classList: fakeClassList(),
      querySelector(selector) {
        if (selector === "#lobby-browser-rows") return rowsRoot;
        if (selector === "#lobby-browser-status") return statusEl;
        return null;
      },
    };
    const view = new LobbyBrowserView(root);
    view.render({
      rows: [],
      loaded: false,
      onCreateLobby: () => { createClicks += 1; },
    });
    assert(textWithin(rowsRoot).includes("Refresh to load lobbies"),
      "lobby browser waits for an explicit first refresh");
    assert(statusEl.textContent === "Not refreshed" && statusEl.hidden === false,
      "unrefreshed lobby browser shows its state");
    view.render({
      rows: [],
      nowMs: now,
      onCreateLobby: () => { createClicks += 1; },
      onJoinLobby: (row, options) => joins.push({ room: row.room, spectator: !!options?.spectator }),
    });
    assert(statusEl.textContent === "" && statusEl.hidden,
      "a settled lobby browser hides the redundant refresh status");
    view.render({ loading: true });
    assert(statusEl.textContent === "Refreshing" && statusEl.hidden === false,
      "refreshing shows the status again after the settled state hid it");
    view.render({ error: "Lobby list unavailable." });
    assert(statusEl.textContent === "Refresh failed" && statusEl.hidden === false,
      "refresh failures keep the refresh status visible");
    view.render();
    assert(statusEl.textContent === "" && statusEl.hidden,
      "a successful recovery hides the refresh status again");
    assert(textWithin(rowsRoot).includes("No lobbies"), "lobby browser renders compact empty state");
    findFakes(rowsRoot, (el) => el.tagName === "BUTTON" && el.textContent === "Create lobby")[0]?.click();
    assert(createClicks === 1, "empty lobby browser create action opens the create flow");
    view.render({
      rows: [
        {
          room: "Open Lobby",
          hostName: "Host A",
          map: "Chokes",
          createdAtUnixMs: now - 30_000,
          occupiedSlots: 1,
          maxSlots: 4,
          spectatorCount: 0,
          joinState: "open",
        },
        {
          room: "Alpha Long Lobby",
          hostName: "Host",
          map: "Chokes",
          createdAtUnixMs: now - 60_000,
          occupiedSlots: 4,
          maxSlots: 4,
          spectatorCount: 1,
          joinState: "fullSpectatorOnly",
        },
        {
          room: "Replay Room",
          kind: "replay",
          hostName: "Archivist",
          map: "Lowlands",
          createdAtUnixMs: now - 20_000,
          occupiedSlots: 0,
          maxSlots: 0,
          spectatorCount: 2,
          joinState: "fullSpectatorOnly",
        },
        {
          room: "Locked Match",
          hostName: "Host C",
          map: "Chokes",
          createdAtUnixMs: now - 90_000,
          occupiedSlots: 4,
          maxSlots: 4,
          spectatorCount: 0,
          joinState: "inGame",
        },
        {
          room: "Countdown Match",
          hostName: "Host D",
          map: "Chokes",
          createdAtUnixMs: now - 10_000,
          occupiedSlots: 2,
          maxSlots: 4,
          spectatorCount: 0,
          joinState: "starting",
        },
        {
          room: "Unknown State",
          hostName: "Host E",
          map: "Chokes",
          createdAtUnixMs: now - 20_000,
          occupiedSlots: 1,
          maxSlots: 4,
          spectatorCount: 0,
          joinState: "mystery",
        },
      ],
      nowMs: now,
    });
    assert(textWithin(rowsRoot).includes("Alpha Long Lobby"), "lobby browser renders lobby names");
    assert(textWithin(rowsRoot).includes("Chokes"), "lobby browser renders map names");
    assert(textWithin(rowsRoot).includes("4 / 4 +1 obs"), "lobby browser renders active slots and spectators");
    assert(textWithin(rowsRoot).includes("2 spectators"), "lobby browser renders replay spectator counts");
    assert(textWithin(rowsRoot).includes("Join as spectator"), "lobby browser renders row action state");
    assert(textWithin(rowsRoot).includes("Join replay"), "lobby browser renders replay row actions");
    const row = rowsRoot.children.find((child) => child.dataset.joinState === "fullSpectatorOnly");
    assert(row.dataset.joinState === "fullSpectatorOnly", "lobby browser pins row join-state data");
    const replayRow = rowsRoot.children.find((child) => child.dataset.kind === "replay");
    assert(replayRow?.dataset.kind === "replay", "lobby browser pins replay row kind data");
    const buttons = findFakes(rowsRoot, (el) => el.tagName === "BUTTON");
    const openButton = buttons.find((button) => button.textContent === "Join lobby");
    const spectatorButton = buttons.find((button) => button.textContent === "Join as spectator");
    const replayButton = buttons.find((button) => button.textContent === "Join replay");
    const inGameButton = buttons.find((button) => button.textContent === "Spectate");
    const startingButton = buttons.find((button) => button.textContent === "Starting");
    const staleButton = buttons.find((button) => button.textContent === "Stale");
    assert(!openButton?.disabled, "open lobby row action is enabled");
    assert(!spectatorButton?.disabled, "full lobby row action joins as spectator");
    assert(!replayButton?.disabled, "replay lobby row action joins as spectator");
    assert(!inGameButton?.disabled, "in-game lobby row action joins as spectator");
    assert(startingButton?.disabled, "countdown lobby row action stays disabled");
    assert(staleButton?.disabled, "unknown lobby row action stays disabled as stale");
    openButton.click();
    spectatorButton.click();
    replayButton.click();
    inGameButton.click();
    assertDeepEqual(joins, [
      { room: "Open Lobby", spectator: false },
      { room: "Alpha Long Lobby", spectator: true },
      { room: "Replay Room", spectator: true },
      { room: "Locked Match", spectator: true },
    ], "lobby browser row actions carry active vs spectator join intent");
    view.render({
      rows: [
        {
          room: "Refresh Failed",
          hostName: "Host F",
          map: "Chokes",
          createdAtUnixMs: now,
          occupiedSlots: 1,
          maxSlots: 4,
          spectatorCount: 0,
          joinState: "open",
        },
      ],
      error: "Lobby list unavailable.",
    });
    const disabledAfterError = findFakes(rowsRoot,
      (el) => el.tagName === "BUTTON" && el.textContent === "Join lobby")[0];
    assert(disabledAfterError?.disabled, "failed lobby-list refresh disables stale row actions");
  });

  withFakeDocument(() => {
    const root = document.createElement("div");
    const view = new LobbyRosterView(root);
    view.render({
      players: [
        { id: 7, name: "Replay Host", color: "#7aa0b5", isSpectator: true },
        { id: 8, name: "Hidden Active Seat", color: "#b57a7a", isSpectator: false },
      ],
      myId: 7,
      hostId: 7,
      isHost: true,
      countdownActive: false,
      spectatorOnly: true,
    });
    const text = textWithin(root);
    assert(text.includes("Replay viewers"),
      "replay lobby roster renders a replay spectator-only section");
    assert(text.includes("Replay Host") && !text.includes("Hidden Active Seat"),
      "replay lobby roster renders only spectator occupants");
    assert(!text.includes("Add AI") && !text.includes("Human player"),
      "replay lobby roster omits AI and active-seat controls");
  });

  await withFakeDocument(async () => {
    const host = document.createElement("section");
    const trigger = document.createElement("button");
    let submitted = "";
    const modal = new LobbyCreateModal(host, {
      onSubmit: async (room) => {
        submitted = room;
        modal.setError("Server is draining for deploy; new lobbies are disabled.");
        return false;
      },
    });
    modal.open(trigger, { initialValue: "Alex's lobby" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = findFakes(host, (el) => el.tagName === "INPUT")[0];
    const submit = findFakes(host, (el) => el.tagName === "BUTTON" && el.textContent === "Create lobby")[0];
    assert(document.activeElement === input, "create lobby modal moves focus to the name input");
    assert(input.value === "Alex's lobby", "create lobby modal prepopulates the suggested lobby name");
    assert(!submit.disabled, "create lobby modal enables submit when the suggested lobby name is valid");
    input.value = "taken";
    input.listeners.input?.({ target: input });
    assert(!submit.disabled, "create lobby modal enables submit for a valid name");
    submit.click();
    await Promise.resolve();
    assert(submitted === "taken", "create lobby modal submits the trimmed lobby name");
    assert(textWithin(host).includes("Server is draining for deploy; new lobbies are disabled."),
      "server-rejected create failures are displayed inline");
    modal.close();
    assert(document.activeElement === trigger, "create lobby modal returns focus to the trigger");
    modal.destroy();
  });
}

// ---------------------------------------------------------------------------
