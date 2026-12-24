export const PRESENTATION_ENTITY_FIELDS = Object.freeze([
  "id", "kind", "observationPost", "owner", "x", "y", "facing", "weaponFacing", "commanderFacing", "state", "targetId",
  "hp", "maxHp", "vehicleHits", "insight", "dao", "daoMaster", "chosenDao", "daoReady", "daoAdvanceTicks", "remaining", "golden", "latchedNode", "occupiedTrenchId",
  "tournamentEntrants", "daoTrainingQueue", "prodKind", "buildProgress", "deconstructProgress", "prodProgress", "prodQueue", "prodWaiting", "prodRepeatKinds",
  "setupState", "setupFacing", "binocularRangeTiles", "recoilPhase", "recoilProgress",
  "panzerfaustLoaded", "panzerfaustWindupProgress", "rocketRackCount",
  "breakthroughTicks", "breakthroughAuraTicks", "chargeActive", "abilities",
  "extractorActive", "escapeTreasure", "itemRadianceTier",
  "orderPlan", "rally", "rallyPlan", "optimisticRally", "debugPath",
  "attackArcRad", "attackMinRangePx", "attackMinRangeTiles", "attackRangePx",
  "attackRangeTiles", "attackRangeProfile", "firingArcRad", "firingMinRangePx",
  "firingMinRangeTiles", "firingRangePx", "firingRangeTiles", "firingRangeProfile",
  "weaponArcRad", "weaponMinRangePx", "weaponMinRangeTiles", "weaponRangePx",
  "weaponRangeTiles", "weaponRangeProfile", "aboveFogReveal", "shotRevealCreatedAt", "shotRevealExpiresAt",
]);

// The clone already visits each key. Keep its allowlist membership private to
// the prepared entry so sparse records need not probe every optional field.
const ENTITY_FIELDS = new Map(PRESENTATION_ENTITY_FIELDS.map((field, index) => [field, index]));
const FIELD_WORDS = Math.ceil(PRESENTATION_ENTITY_FIELDS.length / 32);
const PREPARED_ENTRIES = new WeakMap();
const EMPTY_ENTITIES = Object.freeze([]);
const ADMITTED_ERROR = "Prepared entity contains unsupported admitted presentation data.";

export function prepareEntitySnapshots(entities) {
  const entries = [];
  const debug = { interactionObjects: 0, interactionArrays: 0, admittedNestedReuses: 0 };
  // One traversal scratch per call: `seen` and `ancestors` are cleared before each entity, so
  // entity graphs stay isolated exactly as if each entity had fresh scratch collections.
  const state = {
    seen: new Map(),
    presentationError: null,
    presentation: { valid: true, depth: 0, ancestors: new Set() },
    debug,
  };
  const list = Array.isArray(entities) ? entities : EMPTY_ENTITIES;
  for (let index = 0; index < list.length; index += 1) {
    const source = list[index];
    state.seen.clear();
    const fields = new Array(FIELD_WORDS).fill(0);
    state.presentationError = null;
    let interaction = null;
    try {
      interaction = cloneRoot(source, state, fields);
    } catch (error) {
      state.presentationError = error instanceof Error
        ? error.message
        : "Prepared entity could not be detached.";
    }
    const entry = Object.freeze({
      source,
      interaction,
      presentationError: state.presentationError,
    });
    PREPARED_ENTRIES.set(entry, fields);
    entries.push(entry);
  }
  state.seen.clear();
  return Object.freeze({
    entries: Object.freeze(entries),
    debug: Object.freeze({ ...debug }),
  });
}

export function preparedPresentationEntityRecord(prepared, derived) {
  return buildPreparedRecord(prepared, derived, true);
}

/**
 * Assembler fast path: identical to preparedPresentationEntityRecord, but the caller guarantees
 * `derived.visualBounds` is already a deeply frozen plain record.
 */
export function preparedPresentationEntityRecordWithFrozenDerived(prepared, derived) {
  return buildPreparedRecord(prepared, derived, false);
}

function buildPreparedRecord(prepared, derived, freezeNested) {
  const fields = PREPARED_ENTRIES.get(prepared);
  if (!fields || prepared.presentationError) {
    throw new TypeError(prepared?.presentationError || "Prepared presentation entity is invalid.");
  }
  const interaction = prepared.interaction;
  const record = { type: derived.type };
  // Clearing the lowest set bit each step preserves allowlist order, including
  // bit 31 and the transitions between consecutive 32-bit words.
  for (let word = 0; word < fields.length; word++) {
    for (let bits = fields[word]; bits; bits &= bits - 1) {
      const ordinal = 32 * word + 31 - Math.clz32(bits & -bits);
      if (ordinal >= PRESENTATION_ENTITY_FIELDS.length) break;
      const field = PRESENTATION_ENTITY_FIELDS[ordinal];
      const value = interaction[field];
      if (value !== undefined) record[field] = value;
    }
  }
  record.x = derived.x;
  record.y = derived.y;
  record.owner = derived.owner;
  record.relationship = derived.relationship;
  record.teamId = derived.teamId;
  record.teamColor = derived.teamColor;
  record.factionId = derived.factionId;
  record.selected = derived.selected;
  record.visualBounds = freezeNested ? freezeDerived(derived.visualBounds) : derived.visualBounds;
  return Object.freeze(record);
}

function cloneRoot(source, state, fields) {
  if (source == null || typeof source !== "object") {
    fields.fill(-1);
    return source;
  }
  const interaction = Array.isArray(source) ? [] : {};
  state.seen.set(source, interaction);
  if (Array.isArray(source)) state.debug.interactionArrays += 1;
  else state.debug.interactionObjects += 1;
  const keys = Object.keys(source);
  // Read every value before cloning any of them, matching Object.entries snapshot semantics.
  const values = ownValues(source, keys);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    const value = values[index];
    const ordinal = ENTITY_FIELDS.get(key);
    const admittedField = ordinal !== undefined;
    if (admittedField) fields[ordinal >>> 5] |= 1 << (ordinal & 31);
    // A legacy key can change the clone's prototype. Preserve the original
    // lookup behavior for inherited allowlisted values in this unusual case.
    else if (key === "__proto__") fields.fill(-1);
    if (value === null || typeof value !== "object") {
      // Primitive fast path: identical to cloneValue + validatePresentationValue for
      // non-object values, without resetting the nested-traversal scratch.
      interaction[key] = value;
      if (admittedField && !state.presentationError && !validPresentationPrimitive(value)) {
        state.presentationError = ADMITTED_ERROR;
      }
      continue;
    }
    const presentation = state.presentation;
    presentation.valid = true;
    presentation.depth = 1;
    presentation.ancestors.clear();
    const cloned = cloneValue(value, state, admittedField);
    interaction[key] = cloned;
    if (admittedField) {
      if (!presentation.valid && !state.presentationError) {
        state.presentationError = ADMITTED_ERROR;
      } else if (presentation.valid) {
        state.debug.admittedNestedReuses += 1;
      }
    }
  }
  return Object.freeze(interaction);
}

function ownValues(source, keys) {
  const values = new Array(keys.length);
  for (let index = 0; index < keys.length; index += 1) values[index] = source[keys[index]];
  return values;
}

function validPresentationPrimitive(value) {
  if (value == null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return false;
}

function cloneValue(value, state, validatePresentation) {
  const presentation = state.presentation;
  if (validatePresentation) validatePresentationValue(value, presentation);
  if (value == null || typeof value !== "object") return value;
  if (state.seen.has(value)) {
    if (validatePresentation && presentation.valid) validatePresentationGraph(value, presentation);
    return state.seen.get(value);
  }
  const out = Array.isArray(value) ? [] : {};
  state.seen.set(value, out);
  if (Array.isArray(value)) state.debug.interactionArrays += 1;
  else state.debug.interactionObjects += 1;
  const trackingPresentationPath = validatePresentation && presentation.valid;
  if (trackingPresentationPath) {
    presentation.ancestors.add(value);
    presentation.depth += 1;
  }
  if (Array.isArray(value)) {
    for (const item of value) out.push(cloneValue(item, state, validatePresentation));
  } else {
    const keys = Object.keys(value);
    const values = ownValues(value, keys);
    for (let index = 0; index < keys.length; index += 1) {
      out[keys[index]] = cloneValue(values[index], state, validatePresentation);
    }
  }
  if (trackingPresentationPath) {
    presentation.depth -= 1;
    presentation.ancestors.delete(value);
  }
  return Object.freeze(out);
}

function validatePresentationGraph(value, presentation) {
  validatePresentationValue(value, presentation);
  if (!presentation.valid || value == null || typeof value !== "object") return;
  presentation.ancestors.add(value);
  presentation.depth += 1;
  for (const item of Array.isArray(value) ? value : Object.values(value)) {
    validatePresentationGraph(item, presentation);
    if (!presentation.valid) break;
  }
  presentation.depth -= 1;
  presentation.ancestors.delete(value);
}

function validatePresentationValue(value, presentation) {
  if (!presentation?.valid) return;
  if (value == null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) presentation.valid = false;
    return;
  }
  if (typeof value !== "object" || presentation.depth > 16 || presentation.ancestors.has(value)) {
    presentation.valid = false;
    return;
  }
  if (ArrayBuffer.isView(value) || value instanceof Map || value instanceof Set) {
    presentation.valid = false;
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    presentation.valid = false;
  }
}

function freezeDerived(value) {
  if (value == null || typeof value !== "object") return value;
  for (const key of Object.keys(value)) freezeDerived(value[key]);
  return Object.freeze(value);
}
