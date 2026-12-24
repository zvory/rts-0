import { assert } from "./assertions.mjs";
import { KIND, WEAPON_KIND } from "../../client/src/protocol.js";
import { compatibilitySnapshot, compatibilityState, createWorkerPresentationState } from "../../client/src/renderer/worker_rehydration.js";

const state = createWorkerPresentationState();
state.reset(1);
const staticMap = state.map(request("mapGeneration", {
  map: {
    version: 1,
    revision: 1,
    width: 1,
    height: 1,
    tileSize: 32,
    terrain: grid(1, [0]),
    elevation: grid(1, [3]),
    sun: { azimuthDegrees: 315, elevationDegrees: 12, warmth: 75 },
    night: true, moonDirection: 0,
  },
}));
assert(staticMap.night && staticMap.moonDirection === 0,
  "worker rehydration preserves a northern moon");
assert(staticMap.elevation.values[0] === 3 && staticMap.sun.warmth === 75,
  "worker rehydration retains elevation and sun in the static map");
state.revisions(request("revisionedGrids", {
  revisions: { visible: grid(1, [1]), explored: grid(1, [1]) },
}));
state.retainDecals(request("durableDecals", { revision: 1, decals: [decal(1)] }));
const first = state.frame(request("frame", { frame: frame(1, 1) }));
state.retainDecals(request("durableDecals", { revision: 2, decals: [decal(2)] }));
state.decalsPresented(first.groundDecalRevision);
const second = state.frame(request("frame", { frame: frame(2, 2) }));
assert(second.layers.persistentGroundMark.some((record) => record.id === 2),
  "acknowledging an older frame retains a newer independently delivered decal revision");
assert(!second.layers.persistentGroundMark.some((record) => record.id === 1),
  "acknowledging an older frame retires only the durable decals that frame included");
state.resetDecals(request("resetGroundDecals", { decalEpoch: 1 }));
assert(!state.retainDecals(request("durableDecals", { decalEpoch: 0, revision: 3, decals: [decal(3)] })),
  "a decal-only reset rejects durable updates queued for the previous viewpoint epoch");
assert(state.retainDecals(request("durableDecals", { decalEpoch: 1, revision: 1, decals: [decal(4)] })),
  "a decal-only reset accepts a lower authoritative revision for the replacement viewpoint");

function request(type, payload) {
  return { generation: 1, type, payload };
}

function grid(revision, values) {
  return { version: 1, revision, width: 1, height: 1, values: Uint8Array.from(values).buffer };
}

function decal(id) {
  return { type: "groundDecal", id };
}

function frame(frameId, revision) {
  return {
    frameId,
    staticMapRevision: 1,
    visible: { revision: 1 },
    explored: { revision: 1 },
    groundDecalRevision: revision,
    layers: { persistentGroundMark: [] },
  };
}

const poseFrame = {
  layers: {
    fogGatedWorld: [{ type: "entity", id: 5, kind: KIND.TANK }, { type: "smoke", id: 7 }],
    belowFogIntel: [{ type: "intelEntity", id: "5" }],
    aboveFogReveal: [{ type: "shotRevealEntity", id: 9 }],
  },
  visualTimeMs: 42,
};
const sampled = {
  _curById: new Map([[5, { x: Math.PI, y: -0 }], [7, { x: 1, y: 1 }], [9, { x: Infinity, y: 2 }]]),
  _prevById: new Map([["5", { x: -3, y: 1 / 3 }]]),
  resources: { oil: 20 },
  weaponRecoil: (id, kind, now, weapon) => !kind ? 0 : weapon === WEAPON_KIND.TANK_COAX ? 0.4 : 0.7,
  weaponRecoilPhase: (id, kind, now, weapon) => !kind ? 0 : weapon === WEAPON_KIND.TANK_COAX ? 0.6 : 0.2,
  weaponRecoilKind: () => WEAPON_KIND.TANK_CANNON,
};
const packed = compatibilitySnapshot(poseFrame, sampled);
const received = structuredClone(packed, { transfer: [packed.samples.buffer] });
sampled._curById.get(5).x = 20;
const recoilState = compatibilityState(received);
assert(packed.samples.buffer.byteLength === 0 && received.ids.length === 2, "only admitted pose rows cross the wire");
assert(recoilState._curById.get(5).x === Math.PI && Object.is(recoilState._curById.get(5).y, -0)
  && Object.isFrozen(recoilState._curById.get(5)), "worker poses retain full precision and stay frozen");
assert(!recoilState._curById.has("5") && !recoilState._prevById.has(5)
  && recoilState._prevById.get("5").y === 1 / 3, "string and numeric ids stay distinct with missing poses");
assert(recoilState.resources.oil === 20 && recoilState.weaponRecoilKind(5) === WEAPON_KIND.TANK_CANNON,
  "worker retains oil and weapon kind");
let malformed = false;
try { compatibilityState({ ...received, samples: received.samples.subarray(1) }); }
catch (error) { malformed = error instanceof TypeError; }
assert(malformed, "worker rejects truncated pose rows");
assert(recoilState.weaponRecoil(5, KIND.TANK, 0) === 0.7,
  "worker retains cannon recoil alongside machine gun recoil");
assert(recoilState.weaponRecoil(5, KIND.TANK, 0, WEAPON_KIND.TANK_COAX) === 0.4,
  "worker retains the independent machine gun sample");

assert(recoilState.weaponRecoilPhase(5, KIND.TANK, 0) === 0.2, "worker retains cannon phase");
assert(recoilState.weaponRecoilPhase(5, KIND.TANK, 0, WEAPON_KIND.TANK_COAX) === 0.6,
  "worker retains independent coax phase");
