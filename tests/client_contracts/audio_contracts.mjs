// tests/client_contracts/audio_contracts.mjs
// Domain contract assertions imported by ../client_contracts.mjs.

import {
  assert,
  assertApprox,
  assertHasMethod,
} from "./assertions.mjs";
import { GameState } from "../../client/src/state.js";
import { bindSelectionAudio } from "../../client/src/match_selection_audio.js";
import { _commitClickSelection } from "../../client/src/input/selection.js";
import { _handleControlGroupHotkey } from "../../client/src/input/control_groups.js";
import {
  Audio,
  SOUND_MANIFEST,
  noticeSoundId,
} from "../../client/src/audio.js";
import {
  PANZERFAUST_IMPACT_SOUND_ID,
  PANZERFAUST_LAUNCH_SOUND_ID,
  attackFeedbackKind,
  attackKindHasCombatSound,
  defaultWeaponKindForAttackerKind,
  machineGunnerHasAudibleTarget,
  panzerfaustFeedbackDedupKey,
  panzerfaustFeedbackSoundId,
} from "../../client/src/combat_audio.js";
import {
  MatchCombatAudio,
  worldCombatBedAllowed,
} from "../../client/src/match_combat_audio.js";
import {
  ABILITY,
  ABILITY_OBJECT_KIND,
  DEFAULT_FACTION_ID,
  EVENT,
  KIND,
  SETUP,
  STATE,
  WEAPON_KIND,
} from "../../client/src/protocol.js";

function fakeAudioParam(value = 1) {
  return {
    value,
    ramps: [],
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v, time) {
      this.value = v;
      this.ramps.push({ value: v, time });
    },
  };
}

class FakeAudioNode {
  connections = new Set();

  connect(destination) {
    this.connections.add(destination);
    return this;
  }
  disconnect() { this.connections.clear(); }
}

class FakeBufferSource extends FakeAudioNode {
  constructor() {
    super();
    this.playbackRate = fakeAudioParam(1);
    this.buffer = null;
    this.onended = null;
    this.started = false;
    this.stopped = false;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
    if (this.onended) this.onended();
  }
}

function fakeGain() {
  const node = new FakeAudioNode();
  node.gain = fakeAudioParam(1);
  return node;
}

function fakeAudioContext() {
  return {
    state: "running",
    currentTime: 0,
    createBufferSource() { return new FakeBufferSource(); },
    createStereoPanner() {
      const node = new FakeAudioNode();
      node.pan = fakeAudioParam(0);
      return node;
    },
    createBiquadFilter() {
      const node = new FakeAudioNode();
      node.type = "";
      node.frequency = fakeAudioParam(0);
      node.gain = fakeAudioParam(0);
      return node;
    },
    createGain: fakeGain,
    close() {},
  };
}

assert(noticeSoundId("alert:under_attack") === "notice_under_attack", "under-attack notice has dedicated sound id");
assert(noticeSoundId("Not enough supply") === "notice_supply", "supply notice routes to supply voice line");
assert(noticeSoundId("Build more depots") === "notice_supply", "depot notice routes to supply voice line");
assert(noticeSoundId("Not enough steel") === "notice_steel", "steel notice routes to steel voice line");
assert(noticeSoundId("Not enough oil") === "notice_oil", "oil notice routes to oil voice line");
assert(noticeSoundId("Cannot build there") === "notice_cannot_build", "cannot-build notice routes to cannot-build voice line");
assert(noticeSoundId("Requirement not met") === null, "generic invalid notices stay silent");
assert(noticeSoundId("Unknown unit") === null, "unknown-unit notices stay silent");
assert(noticeSoundId("Not enough resources") === null, "generic resource notices stay silent");
assert(
  ["countdown_drei", "countdown_zwei", "countdown_eins"].every((id) =>
    SOUND_MANIFEST.some((entry) => entry.id === id && entry.url.startsWith("/assets/sound/ui/"))
  ),
  "countdown voice cues are exposed through the shared sound manifest",
);
assert(
  [PANZERFAUST_LAUNCH_SOUND_ID, PANZERFAUST_IMPACT_SOUND_ID].every((id) =>
    SOUND_MANIFEST.some((entry) => entry.id === id && entry.url.startsWith("/assets/sound/combat/"))
  ),
  "Panzerfaust combat cues are exposed through the shared sound manifest",
);
assert(
  SOUND_MANIFEST.some((entry) => entry.id === "combat_mortar_impact_01" && entry.url.startsWith("/assets/sound/combat/")),
  "mortar impact cue is exposed through the shared sound manifest",
);
assert(
  SOUND_MANIFEST.some((entry) => entry.id === "combat_distant_bed_01"),
  "world combat activity bed is exposed through the shared sound manifest",
);
assert(worldCombatBedAllowed(true, null, null), "active live combat allows the global bed");
assert(
  !worldCombatBedAllowed(true, { paused: true }, null),
  "live pause suppresses the global bed even if a snapshot arrives",
);
assert(
  !worldCombatBedAllowed(true, null, { paused: true, speed: 1 }),
  "paused room time suppresses the global bed even if a seek snapshot arrives",
);
assert(
  worldCombatBedAllowed(true, null, { currentTick: 101, durationTicks: 100, speed: 2, ended: false }),
  "live Lab combat audio continues beyond its recorded history horizon",
);
assert(
  !worldCombatBedAllowed(true, null, { currentTick: 100, durationTicks: 100, speed: 2, ended: true }),
  "authoritatively ended room time suppresses the global bed",
);

// Audio
// ---------------------------------------------------------------------------
{
  const priorWindow = globalThis.window;
  const priorDocument = globalThis.document;
  const priorLocalStorage = globalThis.localStorage;
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.localStorage = {
    getItem() { return null; },
    setItem() {},
  };

  const audio = new Audio();
  assertHasMethod(audio, "play", "Audio");
  assertHasMethod(audio, "playUI", "Audio");
  assertHasMethod(audio, "stopByKey", "Audio");
  assertHasMethod(audio, "hasVoiceKey", "Audio");
  assertHasMethod(audio, "setVoicePosition", "Audio");
  assertHasMethod(audio, "preload", "Audio");
  assertHasMethod(audio, "setListener", "Audio");
  assertHasMethod(audio, "pickVariant", "Audio");
  audio.setListener({ x: 100, y: 100, referenceDistancePx: 400 });
  assertApprox(audio.listener.refDist, 400, 0.001, "Audio listener consumes semantic reference distance");

  const near = audio._computeSpatial(300, 100);
  assert(near !== null, "Audio spatial near emitter should play");
  assertApprox(near.gain, 1, 0.001, "Audio spatial gain is flat inside refDist");
  assertApprox(near.pan, 0.5, 0.001, "Audio spatial pan uses dx/refDist");

  const mid = audio._computeSpatial(900, 100);
  assert(mid !== null, "Audio spatial off-viewport emitter should play");
  assertApprox(mid.gain, 1 / 5, 0.001, "Audio spatial gain quadruples far-distance attenuation");

  const far = audio._computeSpatial(1300, 100);
  assert(far !== null, "Audio spatial max-distance edge should play");
  assertApprox(far.gain, 1 / 9, 0.001, "Audio spatial gain attenuates harder at maxDist");
  assertApprox(far.lpHz, 1200, 0.001, "Audio spatial lowpass reaches far cutoff");
  assert(audio._computeSpatial(1301, 100) === null, "Audio drops sounds beyond maxDist");

  const combatNear = audio._computeSpatial(260, 100, "combat_self");
  assert(combatNear !== null, "combat emitter at near boundary should play");
  assertApprox(combatNear.gain, 1, 0.001, "combat stays full gain through 0.4 reference distance");
  assertApprox(combatNear.lpHz, 20000, 0.001, "combat near region keeps the near lowpass cutoff");
  assertApprox(combatNear.distancePenalty, 0, 0.001, "combat near region has no distance priority penalty");

  const combatHalf = audio._computeSpatial(300, 100, "combat_other");
  assert(combatHalf !== null, "combat emitter at half reference distance should play");
  assertApprox(combatHalf.gain, 0.5, 0.001, "combat gain is 0.5 at half reference distance");

  const combatOneRef = audio._computeSpatial(500, 100, "combat_self");
  assert(combatOneRef !== null, "combat emitter at one reference distance should play");
  assertApprox(combatOneRef.gain, 1 / 7, 0.001, "combat gain is about 0.143 at one reference distance");
  assert(
    combatOneRef.lpHz > 1200,
    "combat lowpass remains above its far cutoff before the hard-drop boundary",
  );

  const combatEdge = audio._computeSpatial(580, 100, "combat_other");
  assert(combatEdge !== null, "combat emitter at hard-drop boundary should play");
  assertApprox(combatEdge.lpHz, 1200, 0.001, "combat lowpass reaches far cutoff at hard-drop boundary");
  assertApprox(combatEdge.distancePenalty, 30, 0.001, "combat priority penalty reaches 30 at boundary");
  assert(
    combatHalf.distancePenalty > combatNear.distancePenalty &&
      combatOneRef.distancePenalty > combatHalf.distancePenalty &&
      combatEdge.distancePenalty > combatOneRef.distancePenalty,
    "combat distance priority penalty rises monotonically outside the near region",
  );
  assert(
    audio._computeSpatial(581, 100, "combat_self") === null,
    "localized combat drops beyond 1.2 acoustic reference distances",
  );

  const defaultAtCombatDrop = audio._computeSpatial(581, 100, "ambient");
  assert(defaultAtCombatDrop !== null, "default non-combat spatial profile keeps its original reach");
  assertApprox(
    defaultAtCombatDrop.gain,
    400 / (400 + 81 * 4),
    0.001,
    "default non-combat attenuation remains unchanged",
  );

  audio.setListener({ x: 100, y: 100, referenceDistancePx: 4000 });
  const zoomedOutCombat = audio._computeSpatial(740, 100, "combat_other");
  assert(zoomedOutCombat !== null, "zoomed-out combat inside the world-bounded envelope still plays");
  assertApprox(
    zoomedOutCombat.gain,
    0.5,
    0.001,
    "extreme zoom-out cannot inflate the combat foreground distance",
  );
  const zoomedOutNonCombat = audio._computeSpatial(740, 100, "ambient");
  assertApprox(
    zoomedOutNonCombat.gain,
    1,
    0.001,
    "combat's acoustic cap does not change the renderer-neutral non-combat profile",
  );
  audio.setListener({ x: 100, y: 100, referenceDistancePx: 400 });

  const priorPerformance = globalThis.performance;
  let now = 0;
  globalThis.performance = { now: () => now };

  let stopped = 0;
  let disconnected = 0;
  const keyedVoice = (key) => ({
    key,
    node: {
      onended: () => {},
      stop() { stopped += 1; },
    },
    trail: [{ disconnect() { disconnected += 1; } }],
  });
  audio.voices = [keyedVoice("mg:1"), keyedVoice("other"), keyedVoice("mg:1")];
  assert(audio.stopByKey("mg:1") === 2, "Audio.stopByKey reports stopped voices");
  assert(stopped === 2, "Audio.stopByKey stops matching voices");
  assert(disconnected === 2, "Audio.stopByKey disconnects matching voice nodes");
  assert(
    audio.voices.length === 1 && audio.voices[0].key === "other",
    "Audio.stopByKey keeps unrelated voices active",
  );
  audio.voices = [];
  const fadingVoice = keyedVoice("fading-bed");
  fadingVoice.stopping = true;
  audio.voices = [fadingVoice];
  assert(
    audio.stopByKey("fading-bed") === 1 && audio.voices.length === 0,
    "an immediate keyed stop force-stops a voice already fading",
  );

  audio.ctx = fakeAudioContext();
  audio.master = fakeGain();
  audio.gains = {
    ui: fakeGain(),
    alert: fakeGain(),
    combat_self: fakeGain(),
    combat_other: fakeGain(),
    unit_voice: fakeGain(),
    ambient: fakeGain(),
  };
  for (const [cat, gain] of Object.entries(audio.gains)) {
    gain.gain.value = audio.getCategoryVolume(cat);
  }

  {
    const entries = SOUND_MANIFEST.filter(({ id }) => id.startsWith("select-"));
    assert(entries.length === 30 && entries.every((e) => e.category === "unit_voice"), "selection preload");
    for (const { id } of entries) audio.buffers.set(id, { duration: 1 });
    let time = 0;
    const entities = [KIND.RIFLEMAN, KIND.TANK, KIND.RIFLEMAN, KIND.COMMAND_CAR,
      KIND.WORKER, KIND.ROCKET_LAUNCHER, KIND.TANK, KIND.ARTILLERY, KIND.ARTILLERY, KIND.WORKER]
      .map((kind, id) => ({ kind, id, owner: id === 6 ? 2 : 1 }));
    const state = Object.assign(Object.create(GameState.prototype), {
      playerId: 1, players: [{ id: 1, factionId: DEFAULT_FACTION_ID }], selection: new Set(), _curById: new Map(entities.map((e) => [e.id, e])),
      entityById: (id) => entities[id], controlGroups: [[1, 0, 2, 3]],
    });
    const input = {
      state, _selectionEntityById: state.entityById, _entityAtScreen: (i) => entities[i],
      _visibleSelectionIds: (ids) => ids, _controlGroupSlotFromKey: () => 0,
    };
    const release = bindSelectionAudio(state, audio, null, () => time);
    const select = (...ids) => state.setSelection(ids, { userInitiated: true });
    const end = (kind) => {
      const voice = audio.voices[0];
      assert(audio.voices.length === 1 && voice.id.startsWith("select-" + kind + "-"), "speaker " + kind);
      assert(voice.gainNode.connections.has(audio.gains.unit_voice) && voice.gainNode.gain.value === 1 &&
        voice.node.playbackRate.value === 1 && !voice.spatial && !voice.ducking, "centered unchanged Voices gain");
      voice.node.onended();
      // The fake clock advances only for the match, not the engine’s per-ID debounce.
      audio.lastPlay.clear();
      return voice.id;
    };
    _commitClickSelection.call(input, 0, false, false);
    const rifle = [end("rifleman")];
    time = 2400;
    select(1);
    time = 3000;
    select(2);
    assert(!audio.voices.length, "global and same-kind throttles");
    time = 6000;
    select(1, 0, 2);
    rifle.push(end("rifleman"));
    time += 6000;
    select(2, 1, 0);
    _commitClickSelection.call(input, 3, true, false);
    state.setSelection([1]);
    state.players[0].factionId = "cultivators";
    select(4);
    state.players[0].factionId = DEFAULT_FACTION_ID;
    select(6);
    assert(!audio.voices.length, "same members, shift, programmatic, unvoiced and foreign selections stay silent");
    select(4, 6);
    assert(!audio.voices.length, "a Worker cannot speak for a mixed-owner selection");
    select(7, 8, 0);
    assert(!audio.voices.length, "a rifleman does not speak for an artillery majority");
    _handleControlGroupHotkey.call(input, { preventDefault() {} });
    end("command-car");
    time += 6000;
    _commitClickSelection.call(input, 4, false, false);
    end("worker");
    time += 6000;
    select(4, 9, 5);
    end("rocket-truck");
    time += 6000;
    select(5);
    end("rocket-truck");
    time += 6000;
    select(4, 9);
    end("worker");
    for (const id of [0, 2]) {
      time += 6000;
      select(id);
      rifle.push(end("rifleman"));
    }
    assert(new Set(rifle.slice(0, 3)).size === 3 && rifle[2] !== rifle[3], "shuffle bag avoids repeats");
    time += 6000;
    select(0, 1);
    assert(audio.voices[0].id.startsWith("select-tank-"), "tank wins tie");
    for (const category of ["alert", "unit_voice"]) {
      const id = "interrupt-" + category;
      audio.buffers.set(id, { duration: 1 });
      audio.play(id, { category });
      assert(audio.voices.length === 1 && audio.voices[0].id === id, "important speech interrupts selection");
      time += 6000;
      select(3);
      audio.voices[0].node.onended();
      assert(!audio.voices.length, "selection suppressed without queuing");
      select(0);
    }
    release();
    assert(!audio.voices.length && !state.onUserSelection, "selection voice teardown");
    const releasePartial = bindSelectionAudio(state, audio, null, () => time);
    audio.buffers.delete("select-rifleman-3");
    const partial = [];
    for (const id of [2, 0, 2]) {
      time += 6000;
      select(id);
      partial.push(end("rifleman"));
    }
    assert(partial[0] !== partial[1] && partial[0] === partial[2], "rotate available takes after a decode failure");
    releasePartial();
    audio.lastPlay.clear();
  }

  const originalRng = audio.rng;
  audio.rng = () => 1;
  audio.setListener({ x: 100, y: 100, referenceDistancePx: 400 });
  audio.buffers.set("varied_launch", { duration: 0.28 });
  assert(audio.play("varied_launch", {
    x: 300, y: 100, category: "combat_self",
    gain: 0.5, gainVarianceDb: 1, pitchVariance: 0.045, toneVarianceDb: 1.7,
  }), "a launch with pitch, level and tone variation starts");
  const varied = audio.voices.at(-1);
  assertApprox(varied.node.playbackRate.value, 1.045, 0.0001, "launch pitch stays within its configured range");
  assertApprox(varied.gainNode.gain.value, 0.5 * 10 ** (1 / 20), 0.0001, "launch level variation uses decibels");
  const [lowShelf, highShelf] = varied.trail;
  assert(lowShelf.type === "lowshelf" && highShelf.type === "highshelf"
    && lowShelf.gain.value === 1.7 && highShelf.gain.value === 1.7,
  "both tone filters use the configured decibel range");
  assert(varied.node.connections.has(lowShelf) && lowShelf.connections.has(highShelf)
    && highShelf.connections.has(varied.spatial.panner),
  "both tone filters sit between the source and the spatial mixer");
  varied.node.stop();
  assert(lowShelf.connections.size === 0 && highShelf.connections.size === 0,
    "both tone filters disconnect when the voice ends");
  audio.rng = originalRng;

  audio.buffers.set("moving_combat", { duration: 0.1 });
  audio.setListener({ x: 100, y: 100, referenceDistancePx: 400 });
  assert(
    audio.play("moving_combat", {
      x: 300,
      y: 100,
      category: "combat_self",
      pitchVariance: 0,
    }),
    "active combat voice starts with the combat spatial profile",
  );
  const movingCombat = audio.voices.find((voice) => voice.id === "moving_combat");
  assert(movingCombat?.category === "combat_self", "active voice remembers its combat category");
  assertApprox(
    movingCombat.spatial.distGain.gain.value,
    0.5,
    0.001,
    "new combat voices start with the combat spatial profile",
  );
  audio.setListener({ x: 140, y: 100, referenceDistancePx: 400 });
  assertApprox(
    movingCombat.spatial.distGain.gain.ramps.at(-1).value,
    1,
    0.001,
    "listener refresh recomputes the combat near-region gain",
  );
  assertApprox(
    movingCombat.spatial.lp.frequency.ramps.at(-1).value,
    20000,
    0.001,
    "listener refresh recomputes the combat lowpass with the same profile",
  );
  assertApprox(movingCombat.distancePenalty, 0, 0.001, "listener refresh recomputes combat priority");
  assertApprox(
    movingCombat.spatial.distGain.gain.ramps.at(-1).time,
    0.03,
    0.001,
    "listener refresh preserves the smooth spatial ramp",
  );
  movingCombat.node.stop();

  audio.buffers.set("world_combat_bed", { duration: 12 });
  now = 1000;
  assert(
    audio.play("world_combat_bed", {
      category: "combat_other",
      gain: 0.035,
      key: "combat:world_activity_bed",
      loop: true,
      x: 2000,
      y: 100,
      directionalOnly: true,
      fadeInMs: 750,
      pitchVariance: 0,
    }),
    "world combat bed starts as a direction-only keyed loop",
  );
  const backgroundVoice = audio.voices.find((voice) => voice.id === "world_combat_bed");
  assert(backgroundVoice.spatial?.directionalOnly === true, "world combat bed uses direction-only spatial nodes");
  assertApprox(backgroundVoice.spatial.distGain.gain.value, 1, 0.001, "world combat bed has no distance attenuation");
  assertApprox(backgroundVoice.spatial.panner.pan.value, 1, 0.001, "world combat bed pans toward combat");
  audio.buffers.set("unrelated_spatial", { duration: 1 });
  assert(
    audio.play("unrelated_spatial", {
      x: 300,
      y: 100,
      category: "ambient",
      pitchVariance: 0,
    }),
    "an unrelated spatial voice can play beside the world combat bed",
  );
  const unrelatedVoice = audio.voices.find((voice) => voice.id === "unrelated_spatial");
  const unrelatedPanRampCount = unrelatedVoice.spatial.panner.pan.ramps.length;
  assert(
    audio.setVoicePosition("combat:world_activity_bed", 0, 100) === 1,
    "world combat direction updates without restarting the loop",
  );
  assertApprox(
    backgroundVoice.spatial.panner.pan.ramps.at(-1).value,
    -1,
    0.001,
    "updated combat area repans the existing bed",
  );
  assert(
    unrelatedVoice.spatial.panner.pan.ramps.length === unrelatedPanRampCount,
    "keyed combat-bed repanning does not reschedule unrelated spatial voices",
  );
  const bedPanRampCount = backgroundVoice.spatial.panner.pan.ramps.length;
  assert(
    audio.setVoicePosition("combat:world_activity_bed", 0, 100) === 1
      && backgroundVoice.spatial.panner.pan.ramps.length === bedPanRampCount,
    "an unchanged combat point does not schedule a redundant repan",
  );
  assert(backgroundVoice.node.loop === true, "world combat bed repeats until stopped by key");
  assertApprox(
    backgroundVoice.gainNode.gain.ramps.at(-1).value,
    0.035,
    0.001,
    "world combat bed fades toward its quiet target gain",
  );
  audio.ctx.currentTime = 1;
  assertApprox(
    audio.stopByKey("combat:world_activity_bed", { fadeOutMs: 2500 }),
    1,
    0.001,
    "world combat bed is scheduled to stop by its stable key",
  );
  assertApprox(
    backgroundVoice.gainNode.gain.ramps.at(-1).value,
    0,
    0.001,
    "keyed loop fades to silence",
  );
  audio.ctx.currentTime = 0;

  for (let i = 0; i < 200; i++) audio.buffers.set(`pool_${i}`, { duration: 0.1 });
  for (let i = 0; i < 120; i++) {
    audio.play(`pool_${i}`, { category: "ambient" });
    assert(audio.voices.length <= 48, "ambient voice pool stays capped");
    now += 1;
  }
  for (let i = 120; i < 200; i++) {
    audio.play(`pool_${i}`, { category: "alert" });
    assert(audio.voices.length <= 48, "alert voice pool stays capped");
    now += 1;
  }
  assert(audio.voices.length <= 48, "Audio voice pool stays capped");
  assert(audio.voices.every((v) => v.category === "alert"), "Audio priority eviction keeps highest-priority voices");

  audio.voices.slice().forEach((v) => v.node.stop());
  audio.buffers.set("notice_under_attack", { duration: 0.5 });
  now = 10_000;
  assert(
    audio.play("notice_under_attack", {
      category: "alert",
      alertId: "under_attack",
      alertX: 100,
      alertY: 100,
      cooldownMs: 0,
      duck: true,
    }),
    "first under-attack alert plays",
  );
  now += 1000;
  assert(
    audio.play("notice_under_attack", {
      category: "alert",
      alertId: "under_attack",
      alertX: 2000,
      alertY: 100,
      cooldownMs: 0,
      duck: true,
    }),
    "presenter-admitted under-attack voices bypass generic spoken cooldown",
  );

  audio.voices.slice().forEach((v) => v.node.stop());
  audio.buffers.set("notice_supply", { duration: 2.3 });
  now = 30_000;
  assert(audio.play("notice_supply", { category: "alert" }), "first spoken alert plays");
  now += 1500;
  assert(!audio.play("notice_supply", { category: "alert" }), "spoken alert cooldown honors buffer duration");
  now += 801;
  assert(audio.play("notice_supply", { category: "alert" }), "spoken alert plays after buffer-duration cooldown");

  audio.voices.slice().forEach((v) => v.node.stop());
  audio.buffers.set("duck_notice_a", { duration: 0.1 });
  audio.buffers.set("duck_notice_b", { duration: 0.1 });
  audio.buffers.set("duck_alert", { duration: 0.1 });
  now = 40_000;
  const ambientBefore = audio.gains.ambient.gain.value;
  const combatBefore = audio.gains.combat_self.gain.value;
  assert(audio.play("duck_notice_a", { category: "ui", duck: true }), "explicit ducking notice plays");
  assertApprox(
    audio.gains.ambient.gain.value,
    ambientBefore * Math.pow(10, -12 / 20),
    0.0001,
    "ducking voice lowers ambient by 12 dB",
  );
  assertApprox(
    audio.gains.combat_self.gain.value,
    combatBefore * Math.pow(10, -10 / 20),
    0.0001,
    "ducking voice lowers combat by 10 dB",
  );
  assertApprox(
    audio.gains.combat_self.gain.ramps.at(-1).time,
    0.08,
    0.0001,
    "combat duck attacks over 80 milliseconds",
  );
  audio.setCategoryVolume("ambient", 0.6);
  audio.setCategoryVolume("combat_self", 0.7);
  assertApprox(
    audio.gains.ambient.gain.value,
    0.6 * Math.pow(10, -12 / 20),
    0.0001,
    "ambient slider changes preserve an active duck",
  );
  assertApprox(
    audio.gains.combat_self.gain.value,
    0.7 * Math.pow(10, -10 / 20),
    0.0001,
    "combat slider changes preserve an active duck",
  );
  assert(audio.play("duck_notice_b", { category: "ui", duck: true }), "overlapping ducking notice plays");
  assert(audio.alertDuckDepth === 2, "overlapping ducking voices increment duck depth");
  const firstDuck = audio.voices.find((voice) => voice.id === "duck_notice_a");
  const secondDuck = audio.voices.find((voice) => voice.id === "duck_notice_b");
  firstDuck.node.stop();
  assert(audio.alertDuckDepth === 1, "first completed voice does not restore buses early");
  audio.ctx.currentTime = 4;
  secondDuck.node.stop();
  assert(audio.alertDuckDepth === 0, "last completed voice releases duck depth");
  assertApprox(audio.gains.ambient.gain.value, audio.getCategoryVolume("ambient"), 0.0001, "ambient bus restores");
  assertApprox(audio.gains.combat_self.gain.value, audio.getCategoryVolume("combat_self"), 0.0001, "combat bus restores");
  assertApprox(
    audio.gains.combat_self.gain.ramps.at(-1).time,
    6,
    0.0001,
    "combat bus restores over two seconds",
  );
  assert(audio.play("duck_alert", { category: "alert" }), "alert category still ducks by default");
  assert(audio.alertDuckDepth === 1, "default alert duck participates in depth tracking");
  audio.voices.slice().forEach((v) => v.node.stop());

  audio.destroy();
  globalThis.window = priorWindow;
  globalThis.document = priorDocument;
  globalThis.localStorage = priorLocalStorage;
  globalThis.performance = priorPerformance;
}

// ---------------------------------------------------------------------------
// Combat audio
// ---------------------------------------------------------------------------
{
  const plays = [];
  const attacker = { id: 11, kind: KIND.WARRIOR, owner: 1, x: 120, y: 180 };
  const target = { id: 12, kind: KIND.RIFLEMAN, owner: 2, x: 150, y: 180 };
  const entities = new Map([[11, attacker], [12, target]]);
  const combatAudio = new MatchCombatAudio({
    state: { playerId: 1, entityById: (id) => entities.get(id) || null },
    audio: {
      pickVariant: (ids) => ids[0],
      play(id, opts) { plays.push({ id, opts }); return true; },
      stopByKey() {},
    },
  });
  const attack = (weaponKind = WEAPON_KIND.WARRIOR_SWORD) => {
    combatAudio.playAttackSound({ e: EVENT.ATTACK, from: 11, to: 12, weaponKind });
    return plays.at(-1);
  };
  for (const dao of [undefined, "war"]) {
    attacker.kind = dao === "war" ? KIND.WAR_ADEPT : KIND.WARRIOR;
    for (const kind of [KIND.RIFLEMAN, KIND.WORKER, KIND.WARRIOR, KIND.MACHINE_GUNNER, KIND.PANZERFAUST, KIND.EKAT]) {
      target.kind = kind;
      assert(attack().id === "combat_disciple_sword_stab_01", `${dao || "base"} Disciple stabs ${kind} without metallic impact`);
    }
    for (const kind of [KIND.TANK, KIND.SCOUT_CAR, KIND.MORTAR_TEAM, KIND.COMMAND_CAR, KIND.ANTI_TANK_GUN, KIND.ARTILLERY, KIND.ROCKET_LAUNCHER, KIND.SCOUT_PLANE]) {
      target.kind = kind;
      assert(attack().id === "combat_disciple_sword_strike_01", `${dao || "base"} Disciple uses metallic sword hit on ${kind}`);
    }
  }
  for (const kind of [KIND.RIFLEMAN, KIND.TANK, KIND.MORTAR_TEAM]) {
    target.kind = kind;
    attacker.kind = KIND.WIND_ADEPT;
    assert(attack().id === "combat_disciple_spear_01", `Wind spear cue is independent of ${kind} target material`);
    attacker.kind = KIND.MAGIC_ADEPT;
    assert(attack(WEAPON_KIND.DISCIPLE_ORB).id === "combat_disciple_orb_01", `Magic orb cue is independent of ${kind} target material`);
    combatAudio.playAttackSound({ e: EVENT.ATTACK, from: 11, to: 12 });
    assert(plays.at(-1).id === "combat_disciple_orb_01", "attacker Dao selects orb when the event omits its weapon hint");
  }
  attacker.kind = KIND.WARRIOR;
  assert(attack(WEAPON_KIND.DISCIPLE_ORB).id === "combat_disciple_orb_01", "explicit orb weapon hint wins over a stale pre-evolution snapshot");
  attacker.kind = KIND.MAGIC_ADEPT;
  target.kind = KIND.RIFLEMAN;
  assert(attack().id === "combat_disciple_sword_stab_01", "explicit sword hint keeps a pre-evolution attack from becoming an orb");
  attacker.kind = KIND.BOW_NOVICE;
  const bowRelease = attack(WEAPON_KIND.DISCIPLE_ARROW);
  assert(bowRelease.id === "combat_disciple_bow_launch_01", "Bow Novice arrow fire plays the bowstring release");
  assert(bowRelease.opts.x === 120 && bowRelease.opts.y === 180, "bow release originates at the shooter");
  assert(bowRelease.opts.category === "combat_self", "own bow uses the self combat bus");
  attacker.owner = 2;
  combatAudio.playAttackSound({ e: EVENT.ATTACK, from: 11, to: 12 });
  assert(plays.at(-1).id === bowRelease.id, "Bow Novice defaults to bow release when the weapon hint is absent");
  assert(plays.at(-1).opts.category === "combat_other", "enemy bow uses the other combat bus");
  assert(attack(WEAPON_KIND.DISCIPLE_ORB).id === "combat_disciple_orb_01", "explicit orb hint wins over a stale Bow Novice snapshot");
  attacker.owner = 1;
  attacker.kind = KIND.MAGIC_ADEPT;
  assert(attack(WEAPON_KIND.DISCIPLE_ARROW).id === bowRelease.id, "explicit arrow hint wins over a newer evolved snapshot");
  const beforeMissingShooter = plays.length;
  entities.delete(11);
  attack(WEAPON_KIND.DISCIPLE_ARROW);
  assert(plays.length === beforeMissingShooter, "bow release is silent without a visible shooter");
  entities.set(11, attacker);
  attacker.kind = KIND.WARRIOR;
  entities.delete(12);
  const missingTarget = attack();
  assert(missingTarget.id === "combat_disciple_sword_stab_01", "missing or fog-filtered target uses the non-metallic default without hidden information");
  assert(missingTarget.opts.x === 120 && missingTarget.opts.y === 180, "Disciple attack sound originates at the visible attacker");
  assert(missingTarget.opts.category === "combat_self", "own Disciple uses the self combat bus");
  attacker.owner = 2;
  assert(attack().opts.category === "combat_other", "enemy Disciple uses the other combat bus");
  const before = plays.length;
  combatAudio.playAttackSound({ e: EVENT.ATTACK, from: 11, to: 11, weaponKind: WEAPON_KIND.WARRIOR_SWORD });
  assert(plays.length === before, "self-target feedback does not play a Disciple attack");
  entities.clear();
  combatAudio.playAttackSound({ e: EVENT.ATTACK, from: 11, to: 12, weaponKind: WEAPON_KIND.DISCIPLE_ORB });
  assert(plays.length === before, "attack with no visible emitter or target stays silent");
  for (const id of ["combat_disciple_bow_launch_01", "combat_disciple_orb_01", "combat_disciple_spear_01", "combat_disciple_sword_stab_01", "combat_disciple_sword_strike_01"]) {
    assert(SOUND_MANIFEST.some((entry) => entry.id === id && entry.category === "combat_other"), `${id} is available for decoding in the sound manifest`);
  }
  assert(combatAudio.missingCombatSoundKinds.size === 0, "Disciple cues never fall back to rifle sounds");
  combatAudio.destroy();
}

{
  assert(
    machineGunnerHasAudibleTarget({
      kind: KIND.MACHINE_GUNNER,
      state: STATE.MOVE,
      setupState: SETUP.TEARING_DOWN,
      targetId: 7,
    }),
    "MG combat loop stays active while the machine gunner still has a target",
  );
  assert(
    !machineGunnerHasAudibleTarget({
      kind: KIND.MACHINE_GUNNER,
      state: STATE.ATTACK,
      setupState: SETUP.DEPLOYED,
    }),
    "MG combat loop stops once the machine gunner has no target",
  );
  assert(
    !machineGunnerHasAudibleTarget({
      kind: KIND.RIFLEMAN,
      targetId: 7,
    }),
    "non-MG targets do not hold the MG combat loop",
  );
  assert(
    !attackKindHasCombatSound(KIND.WORKER),
    "worker attacks are silent instead of falling back to rifle shots",
  );
  assert(attackKindHasCombatSound(KIND.RIFLEMAN), "rifleman attacks still play combat sounds");
  assert(
    defaultWeaponKindForAttackerKind(KIND.TANK) === WEAPON_KIND.TANK_CANNON,
    "tank default attack resolves to the tank cannon weapon id",
  );
  assert(
    attackFeedbackKind(KIND.TANK, WEAPON_KIND.TANK_CANNON) === KIND.TANK,
    "default tank cannon weapon hint preserves tank feedback",
  );
  assert(
    attackFeedbackKind(KIND.TANK, WEAPON_KIND.TANK_COAX) === KIND.MACHINE_GUNNER,
    "tank coax weapon hint maps to machine-gun feedback",
  );
  assert(
    attackKindHasCombatSound(KIND.TANK, WEAPON_KIND.TANK_COAX),
    "tank coax attack events play machine-gun combat sound",
  );
  assert(
    attackFeedbackKind(KIND.PANZERFAUST, WEAPON_KIND.PANZERFAUST_LOADED_SHOT) === KIND.RIFLEMAN,
    "Panzerfaust loaded-shot weapon hint selects Rifleman-derived feedback",
  );
  assert(
    !attackKindHasCombatSound(KIND.PANZERFAUST, WEAPON_KIND.PANZERFAUST_LOADED_SHOT),
    "generic Panzerfaust attack events stay silent instead of reusing rifle or tank sounds",
  );
  assert(
    defaultWeaponKindForAttackerKind(KIND.WARRIOR) === WEAPON_KIND.WARRIOR_SWORD &&
      attackFeedbackKind(KIND.WARRIOR, WEAPON_KIND.WARRIOR_SWORD) === KIND.WARRIOR,
    "Warrior attack feedback resolves to its sword instead of a ranged weapon",
  );
  assert(
    attackKindHasCombatSound(KIND.WARRIOR, WEAPON_KIND.WARRIOR_SWORD),
    "Disciple sword attacks now play their dedicated combat cues",
  );
  assert(
    panzerfaustFeedbackSoundId(EVENT.PANZERFAUST_LAUNCH) === PANZERFAUST_LAUNCH_SOUND_ID,
    "Panzerfaust launch events map to a dedicated launch cue",
  );
  assert(
    panzerfaustFeedbackSoundId(EVENT.PANZERFAUST_IMPACT) === PANZERFAUST_IMPACT_SOUND_ID,
    "Panzerfaust impact events map to a dedicated impact cue",
  );
  assert(
    ![
      "combat_tank_01",
      "combat_rifle_02",
      "combat_rifle_03",
      "combat_mg_burst_02",
      "combat_mg_burst_03",
      "combat_artillery_fire_05",
    ].includes(panzerfaustFeedbackSoundId(EVENT.PANZERFAUST_LAUNCH)),
    "Panzerfaust launch does not reuse tank, rifle, machine-gun, or artillery cues",
  );
  assert(
    panzerfaustFeedbackDedupKey(EVENT.PANZERFAUST_LAUNCH, 320, 384, "combat_self") ===
      "panzerfaust_launch:combat_self:1:2",
    "Panzerfaust launch dedup buckets nearby grouped shots",
  );
  assert(
    attackFeedbackKind(KIND.RIFLEMAN, "future_unknown_weapon") === KIND.RIFLEMAN,
    "unknown attack weapon hints preserve attacker-kind feedback",
  );
}

{
  const plays = [];
  const stops = [];
  const positions = [];
  let bedVoicePresent = false;
  const combatAudio = new MatchCombatAudio({
    state: {},
    audio: {
      play(id, opts) {
        plays.push({ id, opts });
        bedVoicePresent = true;
        return true;
      },
      hasVoiceKey() { return bedVoicePresent; },
      setVoicePosition(key, x, y) {
        positions.push({ key, x, y });
        return 1;
      },
      stopByKey(key, opts) {
        stops.push({ key, opts });
        if (opts == null) bedVoicePresent = false;
        return 1;
      },
    },
  });
  combatAudio.updateWorldCombatBed([1024, 2048]);
  combatAudio.updateWorldCombatBed([2048, 2048]);
  assert(plays.length === 1, "active world combat keeps exactly one background loop");
  assert(positions.at(-1).x === 2048, "active combat repans the existing bed toward the latest coarse area");
  bedVoicePresent = false;
  combatAudio.updateWorldCombatBed([2048, 2048]);
  assert(plays.length === 2, "active world combat restarts a bed evicted from the voice pool");
  assert(plays[0].id === "combat_distant_bed_01", "world combat uses the fixed generic bed");
  assert(plays[0].opts.category === "combat_other", "world combat bed uses the other-combat bus");
  assert(plays[0].opts.loop === true, "world combat bed is looped");
  assert(plays[0].opts.x === 1024 && plays[0].opts.y === 2048, "world combat bed uses the coarse combat area");
  assert(plays[0].opts.directionalOnly === true, "world combat bed pans without attenuation");
  assertApprox(plays[0].opts.gain, 0.0245, 0.0001, "world combat bed uses the quieter combat mix");
  assert(plays[0].opts.fadeInMs === 750, "world combat bed fades in gently");
  combatAudio.updateWorldCombatBed(null);
  assert(stops.at(-1).opts.fadeOutMs === 2500, "world combat bed releases slowly");
  combatAudio.updateWorldCombatBed([1024, 2048]);
  assert(plays.length === 3, "combat resuming during release starts one fresh bed loop");
  assert(stops.at(-1).opts == null, "combat resume force-stops the prior fading loop");
  combatAudio.destroy();
  assert(stops.at(-1).opts == null, "destroy force-stops the shared-Audio bed across matches");
}

{
  const plays = [];
  const entities = new Map([
    [21, { id: 21, owner: 1, kind: KIND.TANK, x: 220, y: 240 }],
    [22, { id: 22, owner: 2, kind: KIND.WORKER, x: 280, y: 240 }],
  ]);
  const combatAudio = new MatchCombatAudio({
    state: {
      playerId: 1,
      entityById: (id) => entities.get(id) || null,
    },
    audio: {
      pickVariant: (ids) => ids[0],
      play(id, opts) {
        plays.push({ id, opts });
        return true;
      },
      stopByKey() {},
    },
  });

  combatAudio.playAttackSound({
    e: EVENT.ATTACK,
    from: 21,
    to: 22,
    weaponKind: WEAPON_KIND.TANK_COAX,
  });

  assert(plays[0].id === "combat_mg_burst_02", "tank coax uses the machine-gun burst cue");
  assert(plays[0].opts.category === "combat_self", "own tank coax cue uses the self combat bus");
  assertApprox(plays[0].opts.gain, 0.49, 0.0001, "machine-gun bursts use the quieter combat mix");
  assert(!plays[0].opts.key, "tank coax bursts do not start the sustained MG loop key");
  assert(
    combatAudio.activeMachineGunSoundKeys.size === 0,
    "tank coax audio does not register as a persistent machine-gunner loop",
  );

  combatAudio.playAttackSound({
    e: EVENT.ATTACK,
    from: 21,
    to: 22,
    weaponKind: WEAPON_KIND.TANK_CANNON,
  });
  assert(plays.at(-1).id === "combat_tank_01", "tank cannons use the cannon cue");
  assertApprox(plays.at(-1).opts.gain, 1.4, 0.0001, "tank cannons use the quieter combat mix");
}

{
  const plays = [];
  const entities = new Map([
    [31, { id: 31, owner: 1, kind: KIND.RIFLEMAN, x: 300, y: 340 }],
  ]);
  const combatAudio = new MatchCombatAudio({
    state: {
      playerId: 1,
      entityById: (id) => entities.get(id) || null,
    },
    audio: {
      pickVariant: (ids) => ids[0],
      play(id, opts) {
        plays.push({ id, opts });
        return true;
      },
      stopByKey() {},
    },
  });

  combatAudio.playPointFireSound({
    e: EVENT.PANZERFAUST_LAUNCH,
    from: 31,
    fromX: 300,
    fromY: 340,
    toX: 352,
    toY: 340,
  });
  assert(plays[0].id === PANZERFAUST_LAUNCH_SOUND_ID, "match combat audio routes Panzerfaust launches");
  assert(plays[0].opts.x === 300 && plays[0].opts.y === 340, "Panzerfaust launch audio uses the projected launch point");
  assert(plays[0].opts.category === "combat_self", "own visible Panzerfaust launches use the self combat bus");
  assertApprox(plays[0].opts.gain, 0.364, 0.0001, "Panzerfaust launches use the quieter combat mix");
  assert(plays[0].opts.cooldownMs >= 120, "Panzerfaust launch audio applies an anti-spam cooldown");
  assert(
    plays[0].opts.dedupKey.startsWith("panzerfaust_launch:combat_self:"),
    "Panzerfaust launch audio uses a coarse spatial dedup bucket",
  );

  combatAudio.playPointFireSound({ e: EVENT.PANZERFAUST_IMPACT, x: 352, y: 340 });
  assert(plays.at(-1).id === PANZERFAUST_IMPACT_SOUND_ID, "match combat audio routes Panzerfaust impacts");
  assert(plays.at(-1).opts.x === 352 && plays.at(-1).opts.y === 340, "Panzerfaust impact audio uses the projected impact point");
  assert(plays.at(-1).opts.category === "combat_other", "Panzerfaust impacts without a visible source avoid claiming self ownership");
  assertApprox(plays.at(-1).opts.gain, 0.294, 0.0001, "Panzerfaust impacts use the quieter combat mix");
  assert(plays.at(-1).opts.gain < plays[0].opts.gain, "Panzerfaust impact cue is quieter than the launch cue");

  const launch = { e: EVENT.MORTAR_LAUNCH, from: 31, fromX: 304, fromY: 344 };
  combatAudio.playPointFireSound(launch);
  assert(plays.at(-1).id === "combat_mortar_launch_04", "ordinary mortar launches retain their cue");
  const beforeBarrage = plays.length;
  for (let shot = 0; shot < 18; shot += 1) {
    combatAudio.playPointFireSound({ ...launch, rocket: true });
  }
  const rocketShots = plays.slice(beforeBarrage);
  assert(rocketShots.length === 18 && rocketShots.every(({ id, opts }) =>
    id === "combat_rocket_launch_01" && opts.x === 304 && opts.y === 344 &&
    opts.category === "combat_self" && opts.cooldownMs === 0 &&
    opts.pitchVariance > 0 && opts.toneVarianceDb > 0 && opts.gainVarianceDb > 0
  ), "all 18 rocket launches use the same spatial cue with per-shot variation");
  assert(SOUND_MANIFEST.some(({ id }) => id === rocketShots[0].id), "rocket launch cue is preloaded");

}

// ---------------------------------------------------------------------------

// Sustained Throw Sword audio follows the authoritative visible object lifetime.
{
  const plays = [], stops = [], positions = [];
  const voices = new Set();
  const audio = {
    play(id, opts) { plays.push({ id, opts }); voices.add(opts.key); return true; },
    stopByKey(key) { stops.push(key); voices.delete(key); },
    hasVoiceKey(key) { return voices.has(key); },
    setVoicePosition(key, x, y) { positions.push({ key, x, y }); },
  };
  const combat = new MatchCombatAudio({ audio, state: { playerId: 1 } });
  const sword = { id: 10, owner: 1, ability: ABILITY.THROW_SWORD,
    kind: ABILITY_OBJECT_KIND.LINE_PROJECTILE, x: 100, y: 200 };
  combat.updateThrowSwordSounds([sword]);
  assert(plays.length === 1 && plays[0].id === "combat_throw_sword_01", "Throw Sword uses the selected whirl");
  assert(plays[0].opts.loop && plays[0].opts.pitchVariance === 0, "sword sustains without random timing changes");
  assert(plays[0].opts.category === "combat_self", "own sword uses the self combat mix");
  combat.updateThrowSwordSounds([{ ...sword, x: 300 }]);
  assert(plays.length === 1 && positions.at(-1).x === 300, "outbound/return motion repans without restarting");
  voices.clear();
  combat.updateThrowSwordSounds([sword]);
  assert(plays.length === 2, "an evicted sword voice can resume while the projectile exists");
  combat.updateThrowSwordSounds([]);
  assert(!voices.size && !combat.activeThrowSwordSoundKeys.size, "short casts and loss of visibility stop the sound immediately");
  combat.updateThrowSwordSounds([{ ...sword, owner: 2 }]);
  assert(plays.at(-1).opts.category === "combat_other", "visible enemy swords use other combat mix");
  combat.updateThrowSwordSounds([{ ...sword, ability: ABILITY.EKAT_LINE_SHOT }, { ...sword, x: NaN }]);
  assert(!voices.size && plays.length === 3, "other projectiles and invalid positions do not produce sword audio");
  combat.updateThrowSwordSounds([sword]);
  combat.destroy();
  assert(!voices.size && stops.includes("combat:throw_sword:10"), "teardown clears sustained sword audio");
  assert(SOUND_MANIFEST.some(s => s.id === "combat_throw_sword_01"), "Throw Sword asset is preloaded");
}
