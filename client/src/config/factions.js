import { ABILITY, DEFAULT_FACTION_ID, KIND, UPGRADE } from "../protocol.js";
import {
  ABILITIES,
  STATS,
  CULTIVATORS_FACTION_ID,
  EKAT_FACTION_ID,
  FIXTURE_FACTION_ID,
  WORKER_BUILDABLE,
} from "./rules_mirror.js";
import { WORKER_BUILD_CARD_SLOTS } from "./presentation.js";

const CULTIVATORS_WORKER_BUILD_CARD_SLOTS = Object.freeze([
  KIND.RESOURCE_DEPOT, KIND.PUMP_JACK, KIND.PORTAL, KIND.THREE_DAO_PAVILION, KIND.TOURNAMENT_GROUNDS, KIND.TECHNIQUE_LIBRARY, KIND.SHOP, null,
]);

function freezeCatalog(catalog) {
  const trainables = {};
  for (const [building, units] of Object.entries(catalog.trainables || {})) {
    trainables[building] = Object.freeze([...units]);
  }
  const research = {};
  for (const [building, upgrades] of Object.entries(catalog.research || {})) {
    research[building] = Object.freeze([...upgrades]);
  }
  return Object.freeze({
    ...catalog,
    units: Object.freeze([...(catalog.units || [])]),
    buildings: Object.freeze([...(catalog.buildings || [])]),
    buildables: Object.freeze([...(catalog.buildables || [])]),
    trainables: Object.freeze(trainables),
    research: Object.freeze(research),
    abilities: Object.freeze([...(catalog.abilities || [])]),
  });
}

export const FACTION_CATALOGS = Object.freeze({
  [DEFAULT_FACTION_ID]: freezeCatalog({
    id: DEFAULT_FACTION_ID,
    loadoutId: "kriegsia.standard",
    units: [
      KIND.WORKER,
      KIND.RIFLEMAN,
      KIND.PANZERFAUST,
      KIND.MACHINE_GUNNER,
      KIND.ANTI_TANK_GUN,
      KIND.MORTAR_TEAM,
      KIND.ARTILLERY,
      KIND.ROCKET_LAUNCHER,
      KIND.TANK,
      KIND.SCOUT_CAR,
      KIND.SCOUT_PLANE,
      KIND.COMMAND_CAR,
    ],
    buildings: [
      KIND.RESOURCE_DEPOT,
      KIND.DEPOT,
      KIND.BARRACKS,
      KIND.TRAINING_CENTRE,
      KIND.OBSERVATION_POST,
      KIND.FACTORY,
      KIND.ENGINEERING_COMPLEX,
      KIND.STEELWORKS,
      KIND.TANK_TRAP,
  KIND.BARBED_WIRE,
      KIND.STEEL_MINE,
      KIND.PUMP_JACK,
    ],
    buildables: WORKER_BUILDABLE,
    trainables: {
      [KIND.RESOURCE_DEPOT]: [KIND.WORKER, KIND.STEEL_MINE, KIND.PUMP_JACK, KIND.OBSERVATION_POST],
      [KIND.BARRACKS]: [KIND.RIFLEMAN, KIND.MACHINE_GUNNER, KIND.PANZERFAUST],
      [KIND.FACTORY]: [KIND.SCOUT_CAR, KIND.TANK, KIND.COMMAND_CAR],
      [KIND.STEELWORKS]: [KIND.MORTAR_TEAM, KIND.ANTI_TANK_GUN, KIND.ARTILLERY, KIND.ROCKET_LAUNCHER],
    },
    research: {
      [KIND.TRAINING_CENTRE]: [
        UPGRADE.METHAMPHETAMINES,
        UPGRADE.PANZERFAUSTS,
        UPGRADE.ENTRENCHMENT,
        UPGRADE.FORTIFICATIONS,
      ],
      [KIND.ENGINEERING_COMPLEX]: [
        UPGRADE.ARTILLERY_UNLOCK,
        UPGRADE.BALLISTIC_TABLES,
        UPGRADE.TANK_UNLOCK,
        UPGRADE.MORTAR_AUTOCAST,
        UPGRADE.SMOKE_PLUS,
        UPGRADE.SCOUT_PLANE_UNLOCK,
        UPGRADE.ROCKETS,
        UPGRADE.TANK_PLUS,
      ],
    },
    abilities: [
      ABILITY.CHARGE,
      ABILITY.SMOKE,
      ABILITY.MORTAR_FIRE,
      ABILITY.POINT_FIRE,
      ABILITY.BLANKET_FIRE,
      ABILITY.BREAKTHROUGH,
      ABILITY.SCOUT_PLANE,
      ABILITY.BARRAGE,
    ],
  }),
  [FIXTURE_FACTION_ID]: freezeCatalog({
    id: FIXTURE_FACTION_ID,
    loadoutId: "phase2_empty_fixture.scout_depot",
    units: [KIND.SCOUT_CAR],
    buildings: [KIND.DEPOT],
    buildables: [],
    trainables: {},
    research: {},
    abilities: [],
  }),
  [EKAT_FACTION_ID]: freezeCatalog({
    id: EKAT_FACTION_ID,
    loadoutId: "ekat.standard",
    units: [KIND.EKAT, KIND.GOLEM],
    buildings: [KIND.ZAMOK],
    buildables: [],
    trainables: {
      [KIND.ZAMOK]: [KIND.GOLEM],
    },
    research: {},
    abilities: [
      ABILITY.EKAT_TELEPORT,
      ABILITY.EKAT_LINE_SHOT,
      ABILITY.EKAT_MAGIC_ANCHOR,
      ABILITY.EKAT_CONSUME_GOLEM,
    ],
  }),
  [CULTIVATORS_FACTION_ID]: freezeCatalog({
    id: CULTIVATORS_FACTION_ID,
    loadoutId: "cultivators.standard",
    units: [KIND.WORKER, KIND.WARRIOR, KIND.BOW_NOVICE, KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT],
    buildings: [KIND.RESOURCE_DEPOT, KIND.PORTAL, KIND.THREE_DAO_PAVILION, KIND.TECHNIQUE_LIBRARY, KIND.TOURNAMENT_GROUNDS, KIND.SHOP, KIND.HEALING_SEAL, KIND.STEEL_MINE, KIND.PUMP_JACK],
    buildables: [KIND.RESOURCE_DEPOT, KIND.PUMP_JACK, KIND.PORTAL, KIND.THREE_DAO_PAVILION, KIND.TECHNIQUE_LIBRARY, KIND.TOURNAMENT_GROUNDS, KIND.SHOP],
    trainables: {
      [KIND.RESOURCE_DEPOT]: [KIND.WORKER, KIND.STEEL_MINE, KIND.PUMP_JACK],
      [KIND.PORTAL]: [KIND.WARRIOR, KIND.BOW_NOVICE, KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT],
    },
    research: {
      [KIND.THREE_DAO_PAVILION]: [UPGRADE.DAO_WIND, UPGRADE.DAO_OF_MAGIC, UPGRADE.DAO_OF_HEAVINESS],
      [KIND.TECHNIQUE_LIBRARY]: [UPGRADE.TECHNIQUE_CHARGE, UPGRADE.TECHNIQUE_SHIELD, UPGRADE.TECHNIQUE_THROW_SWORD],
    },
    abilities: [ABILITY.EVOLVE_WIND, ABILITY.EVOLVE_WAR, ABILITY.EVOLVE_MAGIC, ABILITY.WIND_DASH, ABILITY.VECTOR_FIELD, ABILITY.DISCIPLE_SHIELD, ABILITY.THROW_SWORD, ABILITY.REGEN, ABILITY.ESCAPE_TREASURE, ABILITY.CHARGE, ABILITY.HEALING_SEAL, ABILITY.HASTE, ABILITY.DOUBLE_DAMAGE, ABILITY.ARMOR_TREASURE, ABILITY.VITALITY_TREASURE, ABILITY.DOUBLE_XP, ABILITY.BREAKTHROUGH_TREASURE],
  }),
});

const EMPTY_CLIENT_CATALOG = freezeCatalog({
  id: "unknown",
  loadoutId: "",
  units: [],
  buildings: [],
  buildables: [],
  trainables: {},
  research: {},
  abilities: [],
});

export function factionCatalog(factionId = DEFAULT_FACTION_ID) {
  return FACTION_CATALOGS[factionId] || EMPTY_CLIENT_CATALOG;
}

export function workerBuildablesForFaction(factionId) {
  return factionCatalog(factionId).buildables;
}

const ADVANCED_WORKER_BUILD_CARD_SLOTS = Object.freeze([
  KIND.ENGINEERING_COMPLEX,
  KIND.STEELWORKS,
  KIND.FACTORY,
]);

export function workerBuildCardSlotsForFaction(factionId, advanced = false) {
  if (advanced) return ADVANCED_WORKER_BUILD_CARD_SLOTS;
  return factionId === CULTIVATORS_FACTION_ID
    ? CULTIVATORS_WORKER_BUILD_CARD_SLOTS
    : WORKER_BUILD_CARD_SLOTS;
}

export function trainableUnitsForFaction(factionId, buildingKind) {
  return factionCatalog(factionId).trainables[buildingKind] || [];
}

export function researchableUpgradesForFaction(factionId, buildingKind) {
  return factionCatalog(factionId).research[buildingKind] || [];
}

export function commandCardAbilitiesForFaction(factionId) {
  return factionCatalog(factionId)
    .abilities
    .map((ability) => ABILITIES[ability])
    .filter((entry) => entry && entry.commandCard !== false);
}

// Presentation aliases preserve the shared simulation and renderer identity.
const NEXUS_STATS = Object.freeze({ ...STATS[KIND.RESOURCE_DEPOT], label: "Nexus" });
const SERF_STATS = Object.freeze({ ...STATS[KIND.WORKER], label: "Serf" });
const MASTER_STATS = Object.freeze(Object.fromEntries(
  [KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT].map(kind =>
    [kind, Object.freeze({ ...STATS[kind], label: STATS[kind].label.replace("Adept", "Master") })])));
export function statsForFaction(kind, factionId, dao = null, daoMaster = false) {
  if (daoMaster && MASTER_STATS[kind]) return MASTER_STATS[kind];
  if (factionId === CULTIVATORS_FACTION_ID) {
    if (kind === KIND.RESOURCE_DEPOT) return NEXUS_STATS;
    if (kind === KIND.WORKER) return SERF_STATS;
  }
  return STATS[kind];
}
