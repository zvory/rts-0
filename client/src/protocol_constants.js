// Protocol constants and compact-code tables mirrored from rts_protocol.

// --- Server -> Client message tags (the `t` field) ---
export const S = Object.freeze({
  WELCOME: "welcome",
  LOBBY: "lobby",
  MATCH_COUNTDOWN: "matchCountdown",
  START: "start",
  SNAPSHOT: "snapshot",
  GROUND_DECALS: "groundDecals",
  ROOM_TIME_STATE: "roomTimeState",
  ROOM_TIME_SEEK_STARTED: "roomTimeSeekStarted",
  LIVE_PAUSE_STATE: "livePauseState",
  OBSERVER_ANALYSIS: "observerAnalysis",
  REPLAY_RESOURCE_HISTORY: "replayResourceHistory",
  JOIN_REPLAY_PROMPT: "joinReplayPrompt",
  BRANCH_FROM_TICK_CREATED: "branchFromTickCreated",
  BRANCH_STAGING: "branchStaging",
  CHAT: "chat",
  LAB_STATE: "labState",
  LAB_RESULT: "labResult",
  SHUTDOWN_WARNING: "shutdownWarning",
  ROOM_NOTICE: "roomNotice",
  OBSERVATION_READY: "observationReady",
  GAME_OVER: "gameOver",
  PONG: "pong",
  COMMAND_RECEIPT: "commandReceipt",
  ERROR: "error",
});

export const LOBBY_KIND = Object.freeze({
  NORMAL: "normal",
  REPLAY: "replay",
});

// --- Client -> Server message tags ---
export const C = Object.freeze({
  JOIN: "join",
  SET_NAME: "setName",
  SET_PREFERRED_COLOR: "setPreferredColor",
  READY: "ready",
  MATCH_LOAD_READY: "matchLoadReady",
  START: "start",
  SET_TEAM_PRESET: "setTeamPreset",
  SET_TEAM: "setTeam",
  SET_FACTION: "setFaction",
  ADD_AI: "addAi",
  SET_AI_PROFILE: "setAiProfile",
  REMOVE_AI: "removeAi",
  SET_SPECTATOR: "setSpectator",
  CHAT_SEND: "chatSend",
  COMMAND: "command",
  GIVE_UP: "giveUp",
  PAUSE_GAME: "pauseGame",
  UNPAUSE_GAME: "unpauseGame",
  RETURN_TO_LOBBY: "returnToLobby",
  PING: "ping",
  NET_REPORT: "netReport",
  ACTIVITY: "activity",
  SET_ROOM_TIME_SPEED: "setRoomTimeSpeed",
  STEP_ROOM_TIME: "stepRoomTime",
  SEEK_ROOM_TIME: "seekRoomTime",
  SEEK_ROOM_TIME_TO: "seekRoomTimeTo",
  SET_VISION_SELECTION: "setVisionSelection",
  REQUEST_GROUND_DECALS: "requestGroundDecals",
  LAB: "lab",
  REQUEST_BRANCH_FROM_TICK: "requestBranchFromTick",
  CLAIM_BRANCH_SEAT: "claimBranchSeat",
  RELEASE_BRANCH_SEAT: "releaseBranchSeat",
  START_BRANCH: "startBranch",
  SELECT_MAP: "selectMap",
});

export const LAB_CHECKPOINT_SCENARIO = Object.freeze({
  KIND: "labCheckpointScenario",
  SCHEMA_VERSION: 1,
});

export const LAB_REPLAY = Object.freeze({
  SCHEMA: "rts.labReplay",
  KIND: "labReplay",
  SCHEMA_VERSION: 1,
  TIMELINE_KEYFRAME_INTERVAL_TICKS: 2000,
  MAX_ARTIFACT_BYTES: 8 * 1024 * 1024,
  MAX_OPERATIONS: 50000,
  MAX_OPERATION_JSON_BYTES: 64 * 1024,
  MAX_CHECKPOINT_PAYLOAD_BYTES: 4 * 1024 * 1024,
});

// --- Command discriminators (the `c` field) ---
export const CMD = Object.freeze({
  MOVE: "move",
  FORMATION_MOVE: "formationMove",
  ATTACK_MOVE: "attackMove",
  CLEAR_OBSTACLE_AREA: "clearObstacleArea",
  ATTACK: "attack",
  REPAIR: "repair",
  DECONSTRUCT: "deconstruct",
  SETUP_ANTI_TANK_GUNS: "setupAntiTankGuns",
  TEAR_DOWN_ANTI_TANK_GUNS: "tearDownAntiTankGuns",
  CHARGE: "charge",
  VECTOR_FIELD: "vectorField",
  USE_ABILITY: "useAbility",
  ARTILLERY_FIRE: "artilleryFire",
  RECAST_ABILITY: "recastAbility",
  SET_AUTOCAST: "setAutocast",
  GATHER: "gather",
  BUILD: "build",
  TRAIN: "train",
  ADJUST_PRODUCTION_REPEAT: "adjustProductionRepeat",
  SET_AUTO_BUILD_SETTINGS: "setAutoBuildSettings",
  RESEARCH: "research",
  CANCEL: "cancel",
  POINT_TANKS: "pointTanks",
  STOP: "stop",
  HOLD_POSITION: "holdPosition",
  SET_RALLY: "setRally",
});

// --- Terrain codes (must match protocol::terrain) ---
export const TERRAIN = Object.freeze({
  GRASS: 0,
  ROCK: 1,
  WATER: 2,
  ROAD_BARE: 3,
  ROAD_HORIZONTAL: 4,
  ROAD_VERTICAL: 5,
  ROAD_DIAGONAL_NW_SE: 6,
  ROAD_DIAGONAL_NE_SW: 7,
  GRAVEL_A: 8,
  GRAVEL_B: 9,
  GRAVEL_C: 10,
  DIRT_A: 11,
  DIRT_B: 12,
  DIRT_C: 13,
  MUD_A: 14,
  MUD_B: 15,
  MUD_C: 16,
  FROSTED_GROUND: 17,
});
export const ROAD_TERRAIN_CODES = Object.freeze([
  TERRAIN.ROAD_BARE,
  TERRAIN.ROAD_HORIZONTAL,
  TERRAIN.ROAD_VERTICAL,
  TERRAIN.ROAD_DIAGONAL_NW_SE,
  TERRAIN.ROAD_DIAGONAL_NE_SW,
]);
export const PASSABLE = Object.freeze({
  0: true,
  1: false,
  2: false,
  3: true,
  4: true,
  5: true,
  6: true,
  7: true,
  8: true,
  9: true,
  10: true,
  11: true,
  12: true,
  13: true,
  14: true,
  15: true,
  16: true,
  17: true,
});
const ROAD_TERRAIN_CODE_SET = new Set(ROAD_TERRAIN_CODES);
export function isRoadTerrain(code) { return ROAD_TERRAIN_CODE_SET.has(code); }

// --- Entity kinds (must match protocol::kinds) ---
export const KIND = Object.freeze({
  WORKER: "worker",
  GOLEM: "golem",
  RIFLEMAN: "rifleman",
  BINOCULARS: "binoculars",
  PANZERFAUST: "panzerfaust",
  WARRIOR: "warrior",
  BOW_NOVICE: "bow_novice",
  WIND_ADEPT: "wind_adept",
  WAR_ADEPT: "war_adept",
  MAGIC_ADEPT: "magic_adept",
  MACHINE_GUNNER: "machine_gunner",
  ANTI_TANK_GUN: "anti_tank_gun",
  MORTAR_TEAM: "mortar_team",
  ARTILLERY: "artillery",
  ROCKET_LAUNCHER: "rocket_launcher",
  SCOUT_CAR: "scout_car",
  SCOUT_PLANE: "scout_plane",
  TANK: "tank",
  COMMAND_CAR: "command_car",
  EKAT: "ekat",
  RESOURCE_DEPOT: "resource_depot",
  PORTAL: "portal",
  TECHNIQUE_LIBRARY: "technique_library",
  THREE_DAO_PAVILION: "three_dao_pavilion",
  TOURNAMENT_GROUNDS: "tournament_grounds",
  PROVEN_GROUNDS: "proven_grounds",
  SHOP: "shop",
  HEALING_SEAL: "healing_seal",
  SHOP_DELIVERY: "shop_delivery",
  ZAMOK: "zamok",
  DEPOT: "depot",
  BARRACKS: "barracks",
  TRAINING_CENTRE: "training_centre",
  OBSERVATION_POST: "observation_post",
  ENGINEERING_COMPLEX: "engineering_complex",
  FACTORY: "factory",
  STEELWORKS: "steelworks",
  TANK_TRAP: "tank_trap",
  BARBED_WIRE: "barbed_wire",
  STEEL_MINE: "steel_mine",
  PUMP_JACK: "pump_jack",
  STEEL: "steel",
  OIL: "oil",
});
export const UNIT_KINDS = Object.freeze([
  KIND.WORKER,
  KIND.GOLEM,
  KIND.RIFLEMAN,
  KIND.BINOCULARS,
  KIND.PANZERFAUST,
  KIND.WARRIOR,
  KIND.BOW_NOVICE,
  KIND.WIND_ADEPT,
  KIND.WAR_ADEPT,
  KIND.MAGIC_ADEPT,
  KIND.MACHINE_GUNNER,
  KIND.ANTI_TANK_GUN,
  KIND.MORTAR_TEAM,
  KIND.ARTILLERY,
  KIND.ROCKET_LAUNCHER,
  KIND.SCOUT_CAR,
  KIND.SCOUT_PLANE,
  KIND.TANK,
  KIND.COMMAND_CAR,
  KIND.EKAT,
]);
export const BUILDING_KINDS = Object.freeze([
  KIND.RESOURCE_DEPOT,
  KIND.PORTAL,
  KIND.THREE_DAO_PAVILION,
  KIND.TECHNIQUE_LIBRARY,
  KIND.TOURNAMENT_GROUNDS,
  KIND.PROVEN_GROUNDS,
  KIND.SHOP,
  KIND.HEALING_SEAL,
  KIND.ZAMOK,
  KIND.DEPOT,
  KIND.BARRACKS,
  KIND.TRAINING_CENTRE,
  KIND.OBSERVATION_POST,
  KIND.ENGINEERING_COMPLEX,
  KIND.FACTORY,
  KIND.STEELWORKS,
  KIND.TANK_TRAP,
  KIND.BARBED_WIRE,
  KIND.STEEL_MINE,
  KIND.PUMP_JACK,
]);
export const RESOURCE_KINDS = Object.freeze([KIND.STEEL, KIND.OIL]);

const UNIT_KIND_SET = new Set(UNIT_KINDS);
const BUILDING_KIND_SET = new Set(BUILDING_KINDS);
export const isUnit = (k) => UNIT_KIND_SET.has(k);
export const isBuilding = (k) => BUILDING_KIND_SET.has(k);
export const isResource = (k) => RESOURCE_KINDS.includes(k);

// --- Entity states (must match protocol::states) ---
export const STATE = Object.freeze({
  IDLE: "idle",
  MOVE: "move",
  ATTACK: "attack",
  GATHER: "gather",
  BUILD: "build",
  TRAIN: "train",
  CONSTRUCT: "construct",
  DEAD: "dead",
});

export const SETUP = Object.freeze({
  PACKED: "packed",
  SETTING_UP: "setting_up",
  DEPLOYED: "deployed",
  TEARING_DOWN: "tearing_down",
});

// --- Event discriminators (the `e` field) ---
export const EVENT = Object.freeze({
  ATTACK: "attack",
  DEATH: "death",
  BUILD: "build",
  NOTICE: "notice",
  SMOKE_LAUNCH: "smokeLaunch",
  MORTAR_LAUNCH: "mortarLaunch",
  MORTAR_WARNING: "mortarWarning",
  MORTAR_IMPACT: "mortarImpact",
  ARTILLERY_TARGET: "artilleryTarget",
  ARTILLERY_INCOMING: "artilleryIncoming",
  ARTILLERY_IMPACT: "artilleryImpact",
  ARTILLERY_FIRING: "artilleryFiring",
  PANZERFAUST_LAUNCH: "panzerfaustLaunch",
  PANZERFAUST_IMPACT: "panzerfaustImpact",
  MISS: "miss",
});

export const ABILITY_OBJECT_KIND = Object.freeze({
  RETURN_MARKER: "returnMarker",
  VECTOR_FIELD: "vectorField",
  MAGIC_ANCHOR: "magicAnchor",
  LINE_PROJECTILE: "lineProjectile",
  SHIELD: "shield",
});

export const NOTICE_SEVERITY = Object.freeze({
  INFO: "info",
  WARN: "warn",
  ALERT: "alert",
});

export const NOTICE = Object.freeze({
  ARTILLERY_STEEL_SHORTAGE: "notice:artillery_steel_shortage",
});

export const ABILITY = Object.freeze({
  CHARGE: "charge",
  SMOKE: "smoke",
  MORTAR_FIRE: "mortarFire",
  POINT_FIRE: "pointFire",
  BLANKET_FIRE: "blanketFire",
  BREAKTHROUGH: "breakthrough",
  SCOUT_PLANE: "scoutPlane",
  WIND_DASH: "windDash",
  EKAT_TELEPORT: "ekatTeleport",
  EKAT_LINE_SHOT: "ekatLineShot",
  VECTOR_FIELD: "vectorField",
  EKAT_MAGIC_ANCHOR: "ekatMagicAnchor",
  EKAT_CONSUME_GOLEM: "ekatConsumeGolem",
  DISMISS_SCOUT_PLANE: "dismissScoutPlane",
  BARRAGE: "barrage",
  EVOLVE_WIND: "evolveWind",
  EVOLVE_WAR: "evolveWar",
  EVOLVE_MAGIC: "evolveMagic",
  DISCIPLE_SHIELD: "discipleShield",
  THROW_SWORD: "throwSword",
  REGEN: "regen",
  HEALING_SEAL: "healingSeal",
  ESCAPE_TREASURE: "escapeTreasure",
  HASTE: "haste",
  DOUBLE_XP: "doubleXp",
  DOUBLE_DAMAGE: "doubleDamage",
  ARMOR_TREASURE: "armorTreasure",
  VITALITY_TREASURE: "vitalityTreasure",
  BREAKTHROUGH_TREASURE: "breakthroughTreasure",

});

export const WEAPON_KIND = Object.freeze({
  WORKER_TOOLS: "worker_tools",
  GOLEM_FISTS: "golem_fists",
  RIFLEMAN_RIFLE: "rifleman_rifle",
  MACHINE_GUNNER_MG: "machine_gunner_mg",
  SCOUT_CAR_MG: "scout_car_mg",
  ANTI_TANK_GUN: "anti_tank_gun",
  PANZERFAUST_LOADED_SHOT: "panzerfaust_loaded_shot",
  MORTAR_TEAM_MORTAR: "mortar_team_mortar",
  ARTILLERY_GUN: "artillery_gun",
  TANK_CANNON: "tank_cannon",
  TANK_COAX: "tank_coax",
  WARRIOR_SWORD: "warrior_sword",
  DISCIPLE_ARROW: "disciple_arrow",
  DISCIPLE_ORB: "disciple_orb",
});

export const VISION_SELECTION = Object.freeze({
  ALL: "all",
  PLAYER: "player",
  PLAYERS: "players",
  OMNISCIENT: "omniscient",
});

export const LAB_ROLE = Object.freeze({ OPERATOR: "operator", READ_ONLY: "readOnly" });
export const LAB_VISION = Object.freeze({
  ALL: "all",
  TEAM: "team",
});
export const MOVEMENT_PATH_DIAGNOSTICS = Object.freeze({
  NONE: "none",
  OWNER_ONLY: "ownerOnly",
  ALL: "all",
});

// --- Compact snapshot wire schema (must match protocol.rs) ---
export const PREDICTION_PROTOCOL_VERSION = 1;
export const DEFAULT_FACTION_ID = "kriegsia";
export const COMPACT_SNAPSHOT_VERSION = 81;
export const MAX_COMPACT_GROUND_DECALS = 64;
export const SNAPSHOT_CODEC_VERSION = 1;
export const SNAPSHOT_CODEC = Object.freeze({
  COMPACT_JSON: "compact-json",
  MESSAGEPACK_COMPACT: "messagepack-compact",
});
export const SNAPSHOT_FRAME_KIND = Object.freeze({
  TEXT: "text",
  BINARY: "binary",
});

export const KIND_CODE = Object.freeze({
  [KIND.WORKER]: 1,
  [KIND.GOLEM]: 22,
  [KIND.RIFLEMAN]: 2,
  [KIND.BINOCULARS]: 43,
  [KIND.PANZERFAUST]: 24,
  [KIND.MACHINE_GUNNER]: 3,
  [KIND.ANTI_TANK_GUN]: 4,
  [KIND.MORTAR_TEAM]: 15,
  [KIND.ARTILLERY]: 16,
  [KIND.ROCKET_LAUNCHER]: 27,
  [KIND.TANK]: 5,
  [KIND.SCOUT_CAR]: 14,
  [KIND.SCOUT_PLANE]: 25,
  [KIND.RESOURCE_DEPOT]: 6,
  [KIND.PORTAL]: 28,
  [KIND.THREE_DAO_PAVILION]: 31,
  [KIND.TECHNIQUE_LIBRARY]: 40,
  [KIND.TOURNAMENT_GROUNDS]: 32,
  [KIND.PROVEN_GROUNDS]: 33,
  [KIND.SHOP]: 34,
  [KIND.HEALING_SEAL]: 38,
  [KIND.SHOP_DELIVERY]: 39,
  [KIND.WARRIOR]: 29,
  [KIND.BOW_NOVICE]: 41,
  [KIND.WIND_ADEPT]: 35,
  [KIND.WAR_ADEPT]: 36,
  [KIND.MAGIC_ADEPT]: 37,
  [KIND.DEPOT]: 7,
  [KIND.BARRACKS]: 8,
  [KIND.TRAINING_CENTRE]: 9,
  [KIND.OBSERVATION_POST]: 42,
  [KIND.ENGINEERING_COMPLEX]: 17,
  [KIND.COMMAND_CAR]: 18,
  [KIND.EKAT]: 19,
  [KIND.ZAMOK]: 20,
  [KIND.TANK_TRAP]: 21,
  [KIND.BARBED_WIRE]: 30,
  [KIND.STEEL_MINE]: 26,
  [KIND.PUMP_JACK]: 23,
  [KIND.FACTORY]: 10,
  [KIND.STEEL]: 11,
  [KIND.OIL]: 12,
  [KIND.STEELWORKS]: 13,
});

export const STATE_CODE = Object.freeze({
  [STATE.IDLE]: 1,
  [STATE.MOVE]: 2,
  [STATE.ATTACK]: 3,
  [STATE.GATHER]: 4,
  [STATE.BUILD]: 5,
  [STATE.TRAIN]: 6,
  [STATE.CONSTRUCT]: 7,
  [STATE.DEAD]: 8,
});

export const SETUP_CODE = Object.freeze({
  [SETUP.PACKED]: 1,
  [SETUP.SETTING_UP]: 2,
  [SETUP.DEPLOYED]: 3,
  [SETUP.TEARING_DOWN]: 4,
});

export const UPGRADE = Object.freeze({
  METHAMPHETAMINES: "methamphetamines",
  PANZERFAUSTS: "panzerfausts",
  BINOCULARS: "binoculars",
  ENTRENCHMENT: "entrenchment",
  FORTIFICATIONS: "fortifications",
  ANTI_TANK_GUN_UNLOCK: "anti_tank_gun_unlock",
  TANK_UNLOCK: "tank_unlock",
  ARTILLERY_UNLOCK: "artillery_unlock",
  BALLISTIC_TABLES: "ballistic_tables",
  TANK_PLUS: "tank_plus",
  MORTAR_AUTOCAST: "mortar_autocast",
  SMOKE_PLUS: "smoke_plus",
  SCOUT_PLANE_UNLOCK: "scout_plane_unlock",
  TECHNIQUE_CHARGE: "technique_charge",
  TECHNIQUE_BLINK: "technique_blink",
  TECHNIQUE_SHIELD: "technique_shield",
  TECHNIQUE_THROW_SWORD: "technique_throw_sword",
  DAO_WIND: "dao_wind",
  DAO_OF_MAGIC: "dao_of_magic",
  DAO_OF_HEAVINESS: "dao_of_heaviness",
  ROCKETS: "rockets",
});

export const UPGRADE_CODE = Object.freeze({
  [UPGRADE.METHAMPHETAMINES]: 1,
  [UPGRADE.PANZERFAUSTS]: 10,
  [UPGRADE.BINOCULARS]: 23,
  [UPGRADE.ANTI_TANK_GUN_UNLOCK]: 2,
  [UPGRADE.TANK_UNLOCK]: 3,
  [UPGRADE.ARTILLERY_UNLOCK]: 4,
  [UPGRADE.BALLISTIC_TABLES]: 7,
  [UPGRADE.ENTRENCHMENT]: 8,
  [UPGRADE.FORTIFICATIONS]: 22,
  [UPGRADE.TANK_PLUS]: 13,
  [UPGRADE.MORTAR_AUTOCAST]: 5,
  [UPGRADE.SMOKE_PLUS]: 9,
  [UPGRADE.SCOUT_PLANE_UNLOCK]: 11,
  [UPGRADE.DAO_WIND]: 14,
  [UPGRADE.TECHNIQUE_CHARGE]: 18,
  [UPGRADE.TECHNIQUE_BLINK]: 19,
  [UPGRADE.TECHNIQUE_SHIELD]: 20,
  [UPGRADE.TECHNIQUE_THROW_SWORD]: 21,

  [UPGRADE.DAO_OF_MAGIC]: 15,
  [UPGRADE.DAO_OF_HEAVINESS]: 16,
  [UPGRADE.ROCKETS]: 12,
});

export const WEAPON_KIND_CODE = Object.freeze({
  [WEAPON_KIND.WORKER_TOOLS]: 1,
  [WEAPON_KIND.GOLEM_FISTS]: 2,
  [WEAPON_KIND.RIFLEMAN_RIFLE]: 3,
  [WEAPON_KIND.MACHINE_GUNNER_MG]: 4,
  [WEAPON_KIND.SCOUT_CAR_MG]: 5,
  [WEAPON_KIND.ANTI_TANK_GUN]: 6,
  [WEAPON_KIND.PANZERFAUST_LOADED_SHOT]: 7,
  [WEAPON_KIND.MORTAR_TEAM_MORTAR]: 8,
  [WEAPON_KIND.ARTILLERY_GUN]: 9,
  [WEAPON_KIND.TANK_CANNON]: 10,
  [WEAPON_KIND.TANK_COAX]: 11,
  [WEAPON_KIND.WARRIOR_SWORD]: 12,
  [WEAPON_KIND.DISCIPLE_ARROW]: 13,
  [WEAPON_KIND.DISCIPLE_ORB]: 14,
});

export const EVENT_CODE = Object.freeze({
  [EVENT.ATTACK]: 1,
  [EVENT.DEATH]: 2,
  [EVENT.BUILD]: 3,
  [EVENT.NOTICE]: 4,
  [EVENT.SMOKE_LAUNCH]: 5,
  [EVENT.MORTAR_IMPACT]: 6,
  [EVENT.ARTILLERY_TARGET]: 7,
  [EVENT.ARTILLERY_IMPACT]: 8,
  [EVENT.MORTAR_LAUNCH]: 9,
  [EVENT.MORTAR_WARNING]: 16,
  [EVENT.ARTILLERY_FIRING]: 11,
  [EVENT.PANZERFAUST_LAUNCH]: 12,
  [EVENT.PANZERFAUST_IMPACT]: 13,
  [EVENT.ARTILLERY_INCOMING]: 14,
  [EVENT.MISS]: 15,
});

export const ORDER_STAGE = Object.freeze({
  MOVE: "move",
  ATTACK_MOVE: "attackMove",
  HOLD_POSITION: "holdPosition",
  ATTACK: "attack",
  REPAIR: "repair",
  DECONSTRUCT: "deconstruct",
  GATHER: "gather",
  BUILD: "build",
  CHARGE: "charge",
  SMOKE: "smoke",
  MORTAR_FIRE: "mortarFire",
  POINT_FIRE: "pointFire",
  BLANKET_FIRE: "blanketFire",
  BREAKTHROUGH: "breakthrough",
  SCOUT_PLANE: "scoutPlane",
  WIND_DASH: "windDash",
  EKAT_TELEPORT: "ekatTeleport",
  EKAT_LINE_SHOT: "ekatLineShot",
  VECTOR_FIELD: "vectorField",
  EKAT_MAGIC_ANCHOR: "ekatMagicAnchor",
  EKAT_CONSUME_GOLEM: "ekatConsumeGolem",
  DISMISS_SCOUT_PLANE: "dismissScoutPlane",
  BARRAGE: "barrage",
  EVOLVE_WIND: "evolveWind",
  EVOLVE_WAR: "evolveWar",
  EVOLVE_MAGIC: "evolveMagic",
  DISCIPLE_SHIELD: "discipleShield",
  THROW_SWORD: "throwSword",
  REGEN: "regen",
  HEALING_SEAL: "healingSeal",
  ESCAPE_TREASURE: "escapeTreasure",
  HASTE: "haste",
  DOUBLE_XP: "doubleXp",
  DOUBLE_DAMAGE: "doubleDamage",
  ARMOR_TREASURE: "armorTreasure",
  VITALITY_TREASURE: "vitalityTreasure",
  BREAKTHROUGH_TREASURE: "breakthroughTreasure",

  SETUP_ANTI_TANK_GUNS: "setupAntiTankGuns",
});

export const ORDER_STAGE_CODE = Object.freeze({
  [ORDER_STAGE.MOVE]: 1,
  [ORDER_STAGE.ATTACK_MOVE]: 2,
  [ORDER_STAGE.ATTACK]: 3,
  [ORDER_STAGE.GATHER]: 4,
  [ORDER_STAGE.BUILD]: 5,
  [ORDER_STAGE.SMOKE]: 6,
  [ORDER_STAGE.SETUP_ANTI_TANK_GUNS]: 7,
  [ORDER_STAGE.CHARGE]: 8,
  [ORDER_STAGE.MORTAR_FIRE]: 9,
  [ORDER_STAGE.POINT_FIRE]: 10,
  [ORDER_STAGE.BREAKTHROUGH]: 11,
  [ORDER_STAGE.WIND_DASH]: 29,
  [ORDER_STAGE.EKAT_TELEPORT]: 12,
  [ORDER_STAGE.EKAT_LINE_SHOT]: 13,
  [ORDER_STAGE.VECTOR_FIELD]: 35,
  [ORDER_STAGE.EKAT_MAGIC_ANCHOR]: 14,
  [ORDER_STAGE.REPAIR]: 36,
  [ORDER_STAGE.DECONSTRUCT]: 15,
  [ORDER_STAGE.EKAT_CONSUME_GOLEM]: 16,
  [ORDER_STAGE.BLANKET_FIRE]: 17,
  [ORDER_STAGE.DISMISS_SCOUT_PLANE]: 18,
  [ORDER_STAGE.SCOUT_PLANE]: 19,
  [ORDER_STAGE.HOLD_POSITION]: 20,
  [ORDER_STAGE.BARRAGE]: 21,
  [ORDER_STAGE.EVOLVE_WIND]: 22,
  [ORDER_STAGE.EVOLVE_WAR]: 23,
  [ORDER_STAGE.EVOLVE_MAGIC]: 24,
  [ORDER_STAGE.DISCIPLE_SHIELD]: 25,
  [ORDER_STAGE.THROW_SWORD]: 26,
  [ORDER_STAGE.REGEN]: 27,
  [ORDER_STAGE.HEALING_SEAL]: 30,
  [ORDER_STAGE.HASTE]: 31,
  [ORDER_STAGE.DOUBLE_XP]: 37,
  [ORDER_STAGE.DOUBLE_DAMAGE]: 32,
  [ORDER_STAGE.ARMOR_TREASURE]: 33,
  [ORDER_STAGE.VITALITY_TREASURE]: 34,
  [ORDER_STAGE.BREAKTHROUGH_TREASURE]: 38,
  [ORDER_STAGE.ESCAPE_TREASURE]: 28,

});

export const ABILITY_CODE = Object.freeze({
  [ABILITY.CHARGE]: 1,
  [ABILITY.SMOKE]: 2,
  [ABILITY.MORTAR_FIRE]: 3,
  [ABILITY.POINT_FIRE]: 4,
  [ABILITY.BREAKTHROUGH]: 5,
  [ABILITY.WIND_DASH]: 21,
  [ABILITY.EKAT_TELEPORT]: 6,
  [ABILITY.EKAT_LINE_SHOT]: 7,
  [ABILITY.VECTOR_FIELD]: 27,
  [ABILITY.EKAT_MAGIC_ANCHOR]: 8,
  [ABILITY.EKAT_CONSUME_GOLEM]: 9,
  [ABILITY.BLANKET_FIRE]: 10,
  [ABILITY.DISMISS_SCOUT_PLANE]: 11,
  [ABILITY.SCOUT_PLANE]: 12,
  [ABILITY.BARRAGE]: 13,
  [ABILITY.EVOLVE_WIND]: 14,
  [ABILITY.EVOLVE_WAR]: 15,
  [ABILITY.EVOLVE_MAGIC]: 16,
  [ABILITY.DISCIPLE_SHIELD]: 17,
  [ABILITY.THROW_SWORD]: 18,
  [ABILITY.REGEN]: 19,
  [ABILITY.HEALING_SEAL]: 22,
  [ABILITY.ESCAPE_TREASURE]: 20,
  [ABILITY.HASTE]: 23,
  [ABILITY.DOUBLE_XP]: 28,
  [ABILITY.DOUBLE_DAMAGE]: 24,
  [ABILITY.ARMOR_TREASURE]: 25,
  [ABILITY.VITALITY_TREASURE]: 26,
  [ABILITY.BREAKTHROUGH_TREASURE]: 29,
  [ORDER_STAGE.REPAIR]: 30,

});

export const ABILITY_OBJECT_KIND_CODE = Object.freeze({
  [ABILITY_OBJECT_KIND.RETURN_MARKER]: 1,
  [ABILITY_OBJECT_KIND.VECTOR_FIELD]: 5,
  [ABILITY_OBJECT_KIND.MAGIC_ANCHOR]: 2,
  [ABILITY_OBJECT_KIND.LINE_PROJECTILE]: 3,
  [ABILITY_OBJECT_KIND.SHIELD]: 4,
});

export const NOTICE_SEVERITY_CODE = Object.freeze({
  [NOTICE_SEVERITY.INFO]: 1,
  [NOTICE_SEVERITY.WARN]: 2,
  [NOTICE_SEVERITY.ALERT]: 3,
});

export const KIND_BY_CODE = Object.freeze(reverseCodes(KIND_CODE));
export const STATE_BY_CODE = Object.freeze(reverseCodes(STATE_CODE));
export const SETUP_BY_CODE = Object.freeze(reverseCodes(SETUP_CODE));
export const EVENT_BY_CODE = Object.freeze(reverseCodes(EVENT_CODE));
export const ORDER_STAGE_BY_CODE = Object.freeze(reverseCodes(ORDER_STAGE_CODE));
export const ABILITY_BY_CODE = Object.freeze(reverseCodes(ABILITY_CODE));
export const UPGRADE_BY_CODE = Object.freeze(reverseCodes(UPGRADE_CODE));
export const ABILITY_OBJECT_KIND_BY_CODE = Object.freeze(reverseCodes(ABILITY_OBJECT_KIND_CODE));
export const NOTICE_SEVERITY_BY_CODE = Object.freeze(reverseCodes(NOTICE_SEVERITY_CODE));
export const WEAPON_KIND_BY_CODE = Object.freeze(reverseCodes(WEAPON_KIND_CODE));

export const MAX_COMPACT_ENTITIES = 20000;
export const MAX_COMPACT_RESOURCE_DELTAS = 20000;
export const MAX_COMPACT_SMOKES = 1024;
export const MAX_COMPACT_ABILITY_OBJECTS = 1024;
export const MAX_COMPACT_TRENCHES = 20000;
export const MAX_COMPACT_EVENTS = 5000;
// One active stage plus the server's 32 queued unit orders.
export const MAX_COMPACT_ORDER_PLAN = 33;
export const MAX_COMPACT_ABILITIES = 16;
export const MAX_COMPACT_DEBUG_WAYPOINTS = 128;
export const MAX_COMPACT_VISIBLE_TILES = 65536;
export const MAX_COMPACT_REMEMBERED_BUILDINGS = 20000;
export const MAX_COMPACT_REMEMBERED_ANTI_TANK_GUNS = 20000;
export const MAX_COMPACT_BUILDING_FOOTPRINT = 64;

function reverseCodes(table) {
  const out = {};
  for (const [name, code] of Object.entries(table)) out[code] = name;
  return out;
}

export function daoForKind(kind) {
  switch (kind) {
    case KIND.WIND_ADEPT: return "wind";
    case KIND.WAR_ADEPT: return "war";
    case KIND.MAGIC_ADEPT: return "magic";
    default: return null;
  }
}

export function isDiscipleKind(kind) {
  return kind === KIND.WARRIOR || kind === KIND.BOW_NOVICE || daoForKind(kind) !== null;
}
