import { KIND, WEAPON_KIND } from "../protocol.js";

export function createWorkerPresentationState() {
  let staticMap = null;
  let visible = null;
  let explored = null;
  let generation = 0;
  const durable = [];
  let lastDurableRevision = 0;
  let decalEpoch = 0;

  return {
    reset(nextGeneration) {
      generation = nextGeneration;
      staticMap = null;
      visible = null;
      explored = null;
      durable.length = 0;
      lastDurableRevision = 0;
      decalEpoch = 0;
    },
    map(message) {
      ensureGeneration(message.generation, generation);
      const map = message.payload.map;
      staticMap = Object.freeze({
        ...map,
        generation: message.generation,
        terrain: gridSnapshot(map.terrain),
        elevation: map.elevation
          ? gridSnapshot(map.elevation)
          : emptyGridSnapshot(map.terrain),
        sun: map.sun ? Object.freeze({ ...map.sun }) : null,
        doodads: Object.freeze((map.doodads || []).map((record) => Object.freeze({ ...record }))),
        concealmentTiles: Object.freeze(
          (map.concealmentTiles || []).map((record) => Object.freeze({ ...record })),
        ),
      });
      return staticMap;
    },
    revisions(message) {
      ensureGeneration(message.generation, generation);
      if (message.payload.revisions.visible) visible = gridSnapshot(message.payload.revisions.visible);
      if (message.payload.revisions.explored) explored = gridSnapshot(message.payload.revisions.explored);
    },
    retainDecals(message) {
      ensureGeneration(message.generation, generation);
      if ((message.payload.decalEpoch ?? 0) !== decalEpoch) return false;
      const revision = message.payload.revision;
      if (revision <= lastDurableRevision) return false;
      lastDurableRevision = revision;
      durable.push({ revision, decals: message.payload.decals });
      return true;
    },
    resetDecals(message) {
      ensureGeneration(message.generation, generation);
      decalEpoch = message.payload.decalEpoch;
      durable.length = 0;
      lastDurableRevision = 0;
    },
    frame(message) {
      ensureGeneration(message.generation, generation);
      const frame = message.payload.frame;
      if (!staticMap || staticMap.revision !== frame.staticMapRevision) {
        throw new Error(`Static map revision ${frame.staticMapRevision} is unavailable in the render worker.`);
      }
      if (!visible || visible.revision !== frame.visible.revision) {
        throw new Error(`Visible-grid revision ${frame.visible.revision} is unavailable in the render worker.`);
      }
      if (!explored || explored.revision !== frame.explored.revision) {
        throw new Error(`Explored-grid revision ${frame.explored.revision} is unavailable in the render worker.`);
      }
      let next = { ...frame, visible, explored };
      if (durable.length) {
        const groundDecals = durable.flatMap((entry) => entry.decals);
        const persistent = (frame.layers?.persistentGroundMark || [])
          .filter((record) => record?.type !== "groundDecal");
        next = {
          ...next,
          groundDecalRevision: durable[durable.length - 1].revision,
          layers: {
            ...frame.layers,
            persistentGroundMark: [...persistent, ...groundDecals],
          },
        };
      }
      return next;
    },
    decalsPresented(revision) {
      const presentedRevision = Number(revision) || 0;
      let retained = 0;
      while (retained < durable.length && durable[retained].revision <= presentedRevision) retained += 1;
      if (retained > 0) durable.splice(0, retained);
    },
    get staticMap() {
      return staticMap;
    },
  };
}

// Current XY, previous XY, cannon amplitude/phase, coax amplitude/phase.
// NaN denotes an absent position or phase. Never narrow simulation values.
const STRIDE = 8;
const COMPATIBILITY_ENTITY_TYPES = new Set(["entity", "intelEntity", "shotRevealEntity"]);

export function compatibilitySnapshot(frame, state) {
  const entities = [];
  for (const records of Object.values(frame.layers || {})) {
    for (const record of records || []) {
      if (COMPATIBILITY_ENTITY_TYPES.has(record?.type)) entities.push(record);
    }
  }
  // Preserve numeric and string ids without coercion. Each row is owned by
  // this submission, so transferring it cannot detach retained frame data.
  const ids = [];
  const recoilKinds = [];
  const samples = new Float64Array(entities.length * STRIDE);
  for (const entity of entities) {
    const current = state?._curById?.get?.(entity.id);
    const previous = state?._prevById?.get?.(entity.id);
    let recoil = 0;
    let recoilPhase = 0;
    let recoilKind = null;
    let coaxRecoil = 0;
    let coaxRecoilPhase = 0;
    try {
      if (entity.kind === KIND.TANK) {
        coaxRecoil = finiteOrZero(state?.weaponRecoil?.(entity.id, entity.kind, frame.visualTimeMs, WEAPON_KIND.TANK_COAX));
        coaxRecoilPhase = state?.weaponRecoilPhase?.(entity.id, entity.kind, frame.visualTimeMs, WEAPON_KIND.TANK_COAX);
      }
      recoil = finiteOrZero(state?.weaponRecoil?.(entity.id, entity.kind, frame.visualTimeMs));
      recoilPhase = finiteOrZero(state?.weaponRecoilPhase?.(entity.id, entity.kind, frame.visualTimeMs));
      if (recoil > 0) recoilKind = state?.weaponRecoilKind?.(entity.id) || null;
    } catch {}
    const hasCurrent = Number.isFinite(current?.x) && Number.isFinite(current.y);
    const hasPrevious = Number.isFinite(previous?.x) && Number.isFinite(previous.y);
    if (!hasCurrent && !hasPrevious && !recoil && !recoilPhase && !recoilKind && !coaxRecoil) continue;
    const i = ids.length * STRIDE;
    ids.push(entity.id);
    recoilKinds.push(recoilKind);
    samples[i] = hasCurrent ? current.x : NaN;
    samples[i + 1] = hasCurrent ? current.y : NaN;
    samples[i + 2] = hasPrevious ? previous.x : NaN;
    samples[i + 3] = hasPrevious ? previous.y : NaN;
    samples[i + 4] = recoil;
    samples[i + 5] = recoilPhase;
    samples[i + 6] = coaxRecoil;
    samples[i + 7] = Number.isFinite(coaxRecoilPhase) ? coaxRecoilPhase : NaN;
  }
  return {
    oil: Number.isFinite(state?.resources?.oil) ? state.resources.oil : null,
    ids, recoilKinds, samples: samples.subarray(0, ids.length * STRIDE),
  };
}

function finiteOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

export function compatibilityState(record) {
  const currentById = new Map();
  const previousById = new Map();
  const recoilById = new Map();
  const coaxRecoilById = new Map();
  const coaxRecoilPhaseById = new Map();
  const recoilPhaseById = new Map();
  const recoilKindById = new Map();
  const { ids, recoilKinds, samples, oil } = record;
  if (!(samples instanceof Float64Array) || !Array.isArray(ids) || !Array.isArray(recoilKinds)
      || samples.length !== ids.length * STRIDE || recoilKinds.length !== ids.length) {
    throw new TypeError("Invalid worker pose samples");
  }
  for (let row = 0; row < ids.length; row++) {
    const id = ids[row];
    const i = row * STRIDE;
    if (Number.isFinite(samples[i]) && Number.isFinite(samples[i + 1])) {
      currentById.set(id, Object.freeze({ x: samples[i], y: samples[i + 1] }));
    }
    if (Number.isFinite(samples[i + 2]) && Number.isFinite(samples[i + 3])) {
      previousById.set(id, Object.freeze({ x: samples[i + 2], y: samples[i + 3] }));
    }
    recoilById.set(id, samples[i + 4]);
    recoilPhaseById.set(id, samples[i + 5]);
    coaxRecoilById.set(id, samples[i + 6]);
    if (Number.isFinite(samples[i + 7])) coaxRecoilPhaseById.set(id, samples[i + 7]);
    if (recoilKinds[row]) recoilKindById.set(id, recoilKinds[row]);
  }
  return poseFacade({ oil, currentById, previousById, recoilById, recoilPhaseById,
    coaxRecoilById, coaxRecoilPhaseById, recoilKindById });
}

export function poseFacade({ oil, currentById, previousById, recoilById, recoilPhaseById,
  coaxRecoilById, coaxRecoilPhaseById, recoilKindById }) {
  return {
    resources: { oil: Number.isFinite(oil) ? oil : null },
    _curById: currentById,
    _prevById: previousById,
    weaponRecoil: (id, kind, now, weaponKind) =>
      (weaponKind === WEAPON_KIND.TANK_COAX ? coaxRecoilById : recoilById).get(id) ?? 0,
    weaponRecoilPhase: (id, kind, now, weaponKind) => weaponKind === WEAPON_KIND.TANK_COAX
      ? coaxRecoilPhaseById.get(id) : recoilPhaseById.get(id) ?? 0,
    weaponRecoilKind: (id) => recoilKindById.get(id),
  };
}

function gridSnapshot(record) {
  const values = new Uint8Array(record.values);
  return Object.freeze({
    version: record.version,
    revision: record.revision,
    width: record.width,
    height: record.height,
    values,
    get(index) {
      return Number.isInteger(index) && index >= 0 && index < values.length ? values[index] : undefined;
    },
    copyInto(target, offset = 0) {
      target.set(values, offset);
      return values.length;
    },
  });
}

function emptyGridSnapshot(shape) {
  return gridSnapshot({
    version: shape.version,
    revision: shape.revision,
    width: shape.width,
    height: shape.height,
    values: new Uint8Array(shape.width * shape.height).buffer,
  });
}

function ensureGeneration(actual, expected) {
  if (actual !== expected) throw new Error(`Render-worker generation ${actual} does not match ${expected}.`);
}
