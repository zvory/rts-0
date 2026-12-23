import { DEFAULT_FACTION_ID, KIND } from "./protocol.js";
import { SELECTION_TAKES } from "./sound_manifest.js";
import { SELECTION_VOICE_KEY } from "./audio.js";

const GLOBAL_MS = 2500;
const KIND_MS = 6000;

// Count unvoiced artillery too so a lone rifleman cannot speak for its whole battery.
const TIE_ORDER = [
  KIND.TANK, KIND.ROCKET_LAUNCHER, KIND.SCOUT_CAR,
  KIND.ANTI_TANK_GUN, KIND.MORTAR_TEAM, KIND.MACHINE_GUNNER, KIND.PANZERFAUST,
  KIND.RIFLEMAN, KIND.ARTILLERY,
];

function speaker(entities, state, policy) {
  const counts = new Map();
  let onlyKriegsiaWorkers = true;
  for (const entity of entities) {
    if (!entity || entity.shotReveal || entity.visionOnly) continue;
    const own = policy?.kind === "lab"
      ? policy.canControlOwner(entity.owner, state)
      : state.isOwnOwner(entity.owner);
    if (!own) continue;
    // Cultivator Serfs share the Worker kind. The Lab can control multiple owners.
    if (entity.kind === KIND.WORKER) {
      const owner = state.players?.find((p) => p.id === entity.owner);
      if (owner?.factionId !== DEFAULT_FACTION_ID) onlyKriegsiaWorkers = false;
    }
    counts.set(entity.kind, (counts.get(entity.kind) || 0) + 1);
  }
  if (counts.has(KIND.COMMAND_CAR)) return KIND.COMMAND_CAR;
  let best = null;
  for (const kind of TIE_ORDER) {
    if ((counts.get(kind) || 0) > (counts.get(best) || 0)) best = kind;
  }
  if (counts.size === 1 && counts.has(KIND.WORKER) && onlyKriegsiaWorkers) return KIND.WORKER;
  return best;
}

export function bindSelectionAudio(state, audio, policy, now = () => performance.now()) {
  const bags = new Map();
  let nextAllowed = 0;
  state.onUserSelection = (entities) => {
    const time = now();
    if (state.spectator || time < nextAllowed) return;
    const kind = speaker(entities, state, policy);
    const takes = SELECTION_TAKES[kind];
    if (!takes) return;
    const bag = bags.get(kind) || { remaining: [], last: null, next: 0 };
    if (time < bag.next) return;
    // A failed decode must not strand the rotation on an unavailable take.
    const remaining = bag.remaining.length ? bag.remaining : takes.filter((take) => audio.hasBuffer(take));
    const id = audio.pickVariant(remaining.filter((take) => take !== bag.last));
    if (!id) return;
    if (!audio.play(id, { category: "unit_voice", key: SELECTION_VOICE_KEY, pitchVariance: 0 })) return;
    nextAllowed = time + GLOBAL_MS;
    bag.next = time + KIND_MS;
    bag.last = id;
    bag.remaining = remaining.filter((take) => take !== id);
    bags.set(kind, bag);
  };
  return () => {
    state.onUserSelection = null;
    audio.stopByKey(SELECTION_VOICE_KEY);
  };
}
