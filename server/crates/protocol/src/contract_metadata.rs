//! Protocol vocabulary, compact codes, and structured contract metadata.

use serde::Serialize;
use std::collections::BTreeMap;

use rts_contract::{
    NoticeSeverity, DEFAULT_FACTION_ID, MAP_DOODAD_TYPE_IDS, MAX_GROUND_DECALS_PER_SNAPSHOT_DELTA,
};

// ---------------------------------------------------------------------------
// Shared string vocabularies (kept as constants so the simulation never sprays
// magic strings; the JS mirror has the same values).
// ---------------------------------------------------------------------------

/// Terrain codes packed into `MapInfo.terrain` (row-major).
pub mod terrain {
    pub const GRASS: u8 = 0; // passable
    pub const ROCK: u8 = 1; // impassable
    pub const WATER: u8 = 2; // impassable
    pub const ROAD_BARE: u8 = 3; // passable road terrain
    pub const ROAD_HORIZONTAL: u8 = 4; // passable road terrain
    pub const ROAD_VERTICAL: u8 = 5; // passable road terrain
    pub const ROAD_DIAGONAL_NW_SE: u8 = 6; // passable road terrain
    pub const ROAD_DIAGONAL_NE_SW: u8 = 7; // passable road terrain
    pub const GRAVEL_A: u8 = 8; // passable open terrain
    pub const GRAVEL_B: u8 = 9; // passable open terrain
    pub const GRAVEL_C: u8 = 10; // passable open terrain
    pub const DIRT_A: u8 = 11; // passable open terrain
    pub const DIRT_B: u8 = 12; // passable open terrain
    pub const DIRT_C: u8 = 13; // passable open terrain
    pub const MUD_A: u8 = 14; // passable open terrain
    pub const MUD_B: u8 = 15; // passable open terrain
    pub const MUD_C: u8 = 16; // passable open terrain
    pub const FROSTED_GROUND: u8 = 17; // passable open terrain

    pub const ALL: &[u8] = &[
        GRASS,
        ROCK,
        WATER,
        ROAD_BARE,
        ROAD_HORIZONTAL,
        ROAD_VERTICAL,
        ROAD_DIAGONAL_NW_SE,
        ROAD_DIAGONAL_NE_SW,
        GRAVEL_A,
        GRAVEL_B,
        GRAVEL_C,
        DIRT_A,
        DIRT_B,
        DIRT_C,
        MUD_A,
        MUD_B,
        MUD_C,
        FROSTED_GROUND,
    ];

    pub fn is_known(code: u8) -> bool {
        ALL.contains(&code)
    }
}

/// `EntityView.kind` values.
pub mod kinds {
    pub const WORKER: &str = "worker";
    pub const GOLEM: &str = "golem";
    pub const WARRIOR: &str = "warrior";
    pub const BOW_NOVICE: &str = "bow_novice";
    pub const WIND_ADEPT: &str = "wind_adept";
    pub const WAR_ADEPT: &str = "war_adept";
    pub const MAGIC_ADEPT: &str = "magic_adept";
    pub const RIFLEMAN: &str = "rifleman";
    pub const BINOCULARS: &str = "binoculars";
    pub const PANZERFAUST: &str = "panzerfaust";
    pub const MACHINE_GUNNER: &str = "machine_gunner";
    pub const ANTI_TANK_GUN: &str = "anti_tank_gun";
    pub const MORTAR_TEAM: &str = "mortar_team";
    pub const ARTILLERY: &str = "artillery";
    pub const ROCKET_LAUNCHER: &str = "rocket_launcher";
    pub const SCOUT_CAR: &str = "scout_car";
    pub const SCOUT_PLANE: &str = "scout_plane";
    pub const TANK: &str = "tank";
    pub const COMMAND_CAR: &str = "command_car";
    pub const EKAT: &str = "ekat";
    pub const RESOURCE_DEPOT: &str = "resource_depot";
    pub const PORTAL: &str = "portal";
    pub const TECHNIQUE_LIBRARY: &str = "technique_library";
    pub const THREE_DAO_PAVILION: &str = "three_dao_pavilion";
    pub const TOURNAMENT_GROUNDS: &str = "tournament_grounds";
    pub const PROVEN_GROUNDS: &str = "proven_grounds";
    pub const SHOP: &str = "shop";
    pub const HEALING_SEAL: &str = "healing_seal";
    pub const SHOP_DELIVERY: &str = "shop_delivery";
    pub const ZAMOK: &str = "zamok";
    pub const DEPOT: &str = "depot";
    pub const BARRACKS: &str = "barracks";
    pub const TRAINING_CENTRE: &str = "training_centre";
    pub const OBSERVATION_POST: &str = "observation_post";
    pub const ENGINEERING_COMPLEX: &str = "engineering_complex";
    pub const FACTORY: &str = "factory";
    pub const STEELWORKS: &str = "steelworks";
    pub const TANK_TRAP: &str = "tank_trap";
    pub const BARBED_WIRE: &str = "barbed_wire";
    pub const STEEL_MINE: &str = "steel_mine";
    pub const PUMP_JACK: &str = "pump_jack";
    pub const STEEL: &str = "steel";
    pub const OIL: &str = "oil";
}

/// `EntityView.state` values.
pub mod states {
    pub const IDLE: &str = "idle";
    pub const MOVE: &str = "move";
    pub const ATTACK: &str = "attack";
    pub const GATHER: &str = "gather";
    pub const BUILD: &str = "build";
    pub const TRAIN: &str = "train";
    pub const CONSTRUCT: &str = "construct";
    pub const DEAD: &str = "dead";
}

/// Ability ids used by generic ability commands and owner-only cooldown projection.
pub mod abilities {
    pub const CHARGE: &str = "charge";
    pub const SMOKE: &str = "smoke";
    pub const MORTAR_FIRE: &str = "mortarFire";
    pub const POINT_FIRE: &str = "pointFire";
    pub const BLANKET_FIRE: &str = "blanketFire";
    pub const BREAKTHROUGH: &str = "breakthrough";
    pub const SCOUT_PLANE: &str = "scoutPlane";
    pub const DISMISS_SCOUT_PLANE: &str = "dismissScoutPlane";
    pub const WIND_DASH: &str = "windDash";
    pub const EKAT_TELEPORT: &str = "ekatTeleport";
    pub const EKAT_LINE_SHOT: &str = "ekatLineShot";
    pub const VECTOR_FIELD: &str = "vectorField";
    pub const EKAT_MAGIC_ANCHOR: &str = "ekatMagicAnchor";
    pub const EKAT_CONSUME_GOLEM: &str = "ekatConsumeGolem";
    pub const BARRAGE: &str = "barrage";
    pub const EVOLVE_WIND: &str = "evolveWind";
    pub const EVOLVE_WAR: &str = "evolveWar";
    pub const EVOLVE_MAGIC: &str = "evolveMagic";
    pub const DISCIPLE_SHIELD: &str = "discipleShield";
    pub const THROW_SWORD: &str = "throwSword";
    pub const REGEN: &str = "regen";
    pub const HEALING_SEAL: &str = "healingSeal";
    pub const ESCAPE_TREASURE: &str = "escapeTreasure";
    pub const HASTE: &str = "haste";
    pub const DOUBLE_XP: &str = "doubleXp";
    pub const DOUBLE_DAMAGE: &str = "doubleDamage";
    pub const ARMOR_TREASURE: &str = "armorTreasure";
    pub const VITALITY_TREASURE: &str = "vitalityTreasure";
    pub const BREAKTHROUGH_TREASURE: &str = "breakthroughTreasure";

    pub const ALL: &[&str] = &[
        CHARGE,
        SMOKE,
        MORTAR_FIRE,
        POINT_FIRE,
        BLANKET_FIRE,
        BREAKTHROUGH,
        SCOUT_PLANE,
        DISMISS_SCOUT_PLANE,
        WIND_DASH,
        EKAT_TELEPORT,
        EKAT_LINE_SHOT,
        VECTOR_FIELD,
        EKAT_MAGIC_ANCHOR,
        EKAT_CONSUME_GOLEM,
        BARRAGE,
        EVOLVE_WIND,
        EVOLVE_WAR,
        EVOLVE_MAGIC,
        DISCIPLE_SHIELD,
        THROW_SWORD,
        REGEN,
        HEALING_SEAL,
        ESCAPE_TREASURE,
        HASTE,
        DOUBLE_XP,
        DOUBLE_DAMAGE,
        ARMOR_TREASURE,
        VITALITY_TREASURE,
        BREAKTHROUGH_TREASURE,
    ];
}

/// `AbilityObjectView.kind` values.
pub mod ability_object_kinds {
    pub const RETURN_MARKER: &str = "returnMarker";
    pub const VECTOR_FIELD: &str = "vectorField";
    pub const MAGIC_ANCHOR: &str = "magicAnchor";
    pub const LINE_PROJECTILE: &str = "lineProjectile";
    pub const SHIELD: &str = "shield";
}

/// Lobby room kinds surfaced in WebSocket lobby state and HTTP lobby-browser rows.
pub mod lobby_kinds {
    pub const NORMAL: &str = "normal";
    pub const REPLAY: &str = "replay";
}

/// Permanent upgrade ids used by production/research and snapshot projection.
pub mod upgrades {
    pub const METHAMPHETAMINES: &str = "methamphetamines";
    pub const BINOCULARS: &str = "binoculars";
    pub const PANZERFAUSTS: &str = "panzerfausts";
    pub const FORTIFICATIONS: &str = "fortifications";
    pub const ENTRENCHMENT: &str = "entrenchment";
    pub const ANTI_TANK_GUN_UNLOCK: &str = "anti_tank_gun_unlock";
    pub const TANK_UNLOCK: &str = "tank_unlock";
    pub const ARTILLERY_UNLOCK: &str = "artillery_unlock";
    pub const BALLISTIC_TABLES: &str = "ballistic_tables";
    pub const TANK_PLUS: &str = "tank_plus";
    pub const MORTAR_AUTOCAST: &str = "mortar_autocast";
    pub const SMOKE_PLUS: &str = "smoke_plus";
    pub const SCOUT_PLANE_UNLOCK: &str = "scout_plane_unlock";
    pub const TECHNIQUE_CHARGE: &str = "technique_charge";
    pub const TECHNIQUE_BLINK: &str = "technique_blink";
    pub const TECHNIQUE_SHIELD: &str = "technique_shield";
    pub const TECHNIQUE_THROW_SWORD: &str = "technique_throw_sword";
    pub const DAO_WIND: &str = "dao_wind";
    pub const DAO_OF_MAGIC: &str = "dao_of_magic";
    pub const DAO_OF_HEAVINESS: &str = "dao_of_heaviness";
    pub const ROCKETS: &str = "rockets";
    pub const ALL: &[&str] = &[
        METHAMPHETAMINES,
        PANZERFAUSTS,
        BINOCULARS,
        ENTRENCHMENT,
        FORTIFICATIONS,
        ANTI_TANK_GUN_UNLOCK,
        ARTILLERY_UNLOCK,
        BALLISTIC_TABLES,
        TANK_UNLOCK,
        TANK_PLUS,
        MORTAR_AUTOCAST,
        SMOKE_PLUS,
        SCOUT_PLANE_UNLOCK,
        TECHNIQUE_CHARGE,
        TECHNIQUE_BLINK,
        TECHNIQUE_SHIELD,
        TECHNIQUE_THROW_SWORD,
        DAO_WIND,
        DAO_OF_MAGIC,
        DAO_OF_HEAVINESS,
        ROCKETS,
    ];
}

/// Closed `Event::Attack.weaponKind` values.
pub mod weapons {
    pub const WORKER_TOOLS: &str = "worker_tools";
    pub const GOLEM_FISTS: &str = "golem_fists";
    pub const WARRIOR_SWORD: &str = "warrior_sword";
    pub const DISCIPLE_ARROW: &str = "disciple_arrow";
    pub const DISCIPLE_ORB: &str = "disciple_orb";
    pub const RIFLEMAN_RIFLE: &str = "rifleman_rifle";
    pub const MACHINE_GUNNER_MG: &str = "machine_gunner_mg";
    pub const SCOUT_CAR_MG: &str = "scout_car_mg";
    pub const ANTI_TANK_GUN: &str = "anti_tank_gun";
    pub const PANZERFAUST_LOADED_SHOT: &str = "panzerfaust_loaded_shot";
    pub const MORTAR_TEAM_MORTAR: &str = "mortar_team_mortar";
    pub const ARTILLERY_GUN: &str = "artillery_gun";
    pub const TANK_CANNON: &str = "tank_cannon";
    pub const TANK_COAX: &str = "tank_coax";
}

/// Semantic `Event::Notice.msg` identifiers that require client-side policy.
pub mod notices {
    pub const ARTILLERY_STEEL_SHORTAGE: &str = "notice:artillery_steel_shortage";
}

/// Version for the array-shaped compact snapshot representation sent over WebSocket.
///
/// [`Snapshot`] remains the semantic source of truth for game code. This format is only a
/// transport-side optimization for `ServerMessage::Snapshot`.
pub const PREDICTION_PROTOCOL_VERSION: u32 = 1;

pub const COMPACT_SNAPSHOT_VERSION: u8 = 82;

pub const SNAPSHOT_CODEC_COMPACT_JSON: &str = "compact-json";
pub const SNAPSHOT_CODEC_MESSAGEPACK_COMPACT: &str = "messagepack-compact";

pub const SNAPSHOT_CODEC_VERSION: u16 = 1;
pub const SNAPSHOT_FRAME_KIND_TEXT: &str = "text";
pub const SNAPSHOT_FRAME_KIND_BINARY: &str = "binary";

pub const COMPACT_UNKNOWN_CODE: u8 = 255;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtocolContract {
    schema_version: u8,
    compact_snapshot_version: u8,
    max_ground_decals_per_snapshot_delta: usize,
    prediction_protocol_version: u32,
    snapshot_codecs: SnapshotCodecContract,
    default_faction_id: &'static str,
    unknown_code_sentinel: u8,
    message_tags: ProtocolMessageTags,
    command_tags: BTreeMap<&'static str, &'static str>,
    vocabularies: ProtocolVocabularies,
    compact_codes: ProtocolCompactCodes,
    compact_slot_schemas: CompactSlotSchemas,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotCodecContract {
    default_codec: &'static str,
    codec_version: u16,
    default_frame_kind: &'static str,
    supported: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProtocolMessageTags {
    client: BTreeMap<&'static str, &'static str>,
    server: BTreeMap<&'static str, &'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtocolVocabularies {
    terrain: BTreeMap<&'static str, u8>,
    doodad_types: Vec<&'static str>,
    kinds: BTreeMap<&'static str, &'static str>,
    states: BTreeMap<&'static str, &'static str>,
    setup_states: BTreeMap<&'static str, &'static str>,
    events: BTreeMap<&'static str, &'static str>,
    abilities: BTreeMap<&'static str, &'static str>,
    ability_object_kinds: BTreeMap<&'static str, &'static str>,
    lobby_kinds: BTreeMap<&'static str, &'static str>,
    upgrades: BTreeMap<&'static str, &'static str>,
    weapon_kinds: BTreeMap<&'static str, &'static str>,
    notices: BTreeMap<&'static str, &'static str>,
    notice_severities: BTreeMap<&'static str, &'static str>,
    order_stages: BTreeMap<&'static str, &'static str>,
    resource_kinds: BTreeMap<&'static str, &'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtocolCompactCodes {
    terrain: BTreeMap<&'static str, u8>,
    kind: BTreeMap<&'static str, u8>,
    state: BTreeMap<&'static str, u8>,
    setup_state: BTreeMap<&'static str, u8>,
    event: BTreeMap<&'static str, u8>,
    order_stage: BTreeMap<&'static str, u8>,
    ability: BTreeMap<&'static str, u8>,
    ability_object_kind: BTreeMap<&'static str, u8>,
    upgrade: BTreeMap<&'static str, u8>,
    weapon_kind: BTreeMap<&'static str, u8>,
    notice_severity: BTreeMap<&'static str, u8>,
    resource_kind: BTreeMap<&'static str, u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactSlotSchemas {
    snapshot: Vec<SlotField>,
    entity: Vec<SlotField>,
    event: BTreeMap<&'static str, Vec<SlotField>>,
    trench: Vec<SlotField>,
    ability_object: Vec<SlotField>,
    ability_object_owner_state: Vec<SlotField>,
    ability_cooldown: Vec<SlotField>,
    order_plan_marker: Vec<SlotField>,
    net_status: Vec<SlotField>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotField {
    index: u8,
    name: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    code_map: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    optional: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    omitted_when_empty: Option<bool>,
}

fn field(index: u8, name: &'static str) -> SlotField {
    SlotField {
        index,
        name,
        code_map: None,
        optional: None,
        omitted_when_empty: None,
    }
}

fn code_field(index: u8, name: &'static str, code_map: &'static str) -> SlotField {
    SlotField {
        index,
        name,
        code_map: Some(code_map),
        optional: None,
        omitted_when_empty: None,
    }
}

fn optional_field(index: u8, name: &'static str) -> SlotField {
    SlotField {
        index,
        name,
        code_map: None,
        optional: Some(true),
        omitted_when_empty: None,
    }
}

fn optional_code_field(index: u8, name: &'static str, code_map: &'static str) -> SlotField {
    SlotField {
        index,
        name,
        code_map: Some(code_map),
        optional: Some(true),
        omitted_when_empty: None,
    }
}

fn omitted_field(index: u8, name: &'static str) -> SlotField {
    SlotField {
        index,
        name,
        code_map: None,
        optional: None,
        omitted_when_empty: Some(true),
    }
}

fn string_map(entries: &[(&'static str, &'static str)]) -> BTreeMap<&'static str, &'static str> {
    entries.iter().copied().collect()
}

fn code_map(entries: &[(&'static str, u8)]) -> BTreeMap<&'static str, u8> {
    entries.iter().copied().collect()
}

const KIND_CODES: &[(&str, u8)] = &[
    (kinds::WORKER, 1),
    (kinds::GOLEM, 22),
    (kinds::WARRIOR, 29),
    (kinds::BOW_NOVICE, 41),
    (kinds::WIND_ADEPT, 35),
    (kinds::WAR_ADEPT, 36),
    (kinds::MAGIC_ADEPT, 37),
    (kinds::RIFLEMAN, 2),
    (kinds::BINOCULARS, 43),
    (kinds::PANZERFAUST, 24),
    (kinds::MACHINE_GUNNER, 3),
    (kinds::ANTI_TANK_GUN, 4),
    (kinds::MORTAR_TEAM, 15),
    (kinds::ARTILLERY, 16),
    (kinds::ROCKET_LAUNCHER, 27),
    (kinds::TANK, 5),
    (kinds::SCOUT_CAR, 14),
    (kinds::SCOUT_PLANE, 25),
    (kinds::RESOURCE_DEPOT, 6),
    (kinds::PORTAL, 28),
    (kinds::THREE_DAO_PAVILION, 31),
    (kinds::TECHNIQUE_LIBRARY, 40),
    (kinds::TOURNAMENT_GROUNDS, 32),
    (kinds::PROVEN_GROUNDS, 33),
    (kinds::SHOP, 34),
    (kinds::HEALING_SEAL, 38),
    (kinds::SHOP_DELIVERY, 39),
    (kinds::DEPOT, 7),
    (kinds::BARRACKS, 8),
    (kinds::TRAINING_CENTRE, 9),
    (kinds::OBSERVATION_POST, 42),
    (kinds::FACTORY, 10),
    (kinds::STEEL, 11),
    (kinds::OIL, 12),
    (kinds::STEELWORKS, 13),
    (kinds::ENGINEERING_COMPLEX, 17),
    (kinds::COMMAND_CAR, 18),
    (kinds::EKAT, 19),
    (kinds::ZAMOK, 20),
    (kinds::TANK_TRAP, 21),
    (kinds::BARBED_WIRE, 30),
    (kinds::STEEL_MINE, 26),
    (kinds::PUMP_JACK, 23),
];

const STATE_CODES: &[(&str, u8)] = &[
    (states::IDLE, 1),
    (states::MOVE, 2),
    (states::ATTACK, 3),
    (states::GATHER, 4),
    (states::BUILD, 5),
    (states::TRAIN, 6),
    (states::CONSTRUCT, 7),
    (states::DEAD, 8),
];

const SETUP_STATE_CODES: &[(&str, u8)] = &[
    ("packed", 1),
    ("setting_up", 2),
    ("deployed", 3),
    ("tearing_down", 4),
];

const EVENT_CODES: &[(&str, u8)] = &[
    ("attack", 1),
    ("death", 2),
    ("build", 3),
    ("notice", 4),
    ("smokeLaunch", 5),
    ("mortarImpact", 6),
    ("artilleryTarget", 7),
    ("artilleryImpact", 8),
    ("mortarLaunch", 9),
    ("mortarWarning", 16),
    ("artilleryFiring", 11),
    ("panzerfaustLaunch", 12),
    ("panzerfaustImpact", 13),
    ("artilleryIncoming", 14),
    ("miss", 15),
];

const ORDER_STAGE_CODES: &[(&str, u8)] = &[
    ("move", 1),
    ("attackMove", 2),
    ("attack", 3),
    ("gather", 4),
    ("build", 5),
    (abilities::SMOKE, 6),
    ("setupAntiTankGuns", 7),
    (abilities::CHARGE, 8),
    (abilities::MORTAR_FIRE, 9),
    (abilities::POINT_FIRE, 10),
    (abilities::BREAKTHROUGH, 11),
    (abilities::WIND_DASH, 29),
    (abilities::EKAT_TELEPORT, 12),
    (abilities::EKAT_LINE_SHOT, 13),
    (abilities::VECTOR_FIELD, 35),
    (abilities::EKAT_MAGIC_ANCHOR, 14),
    ("repair", 36),
    ("deconstruct", 15),
    (abilities::EKAT_CONSUME_GOLEM, 16),
    (abilities::BLANKET_FIRE, 17),
    (abilities::DISMISS_SCOUT_PLANE, 18),
    (abilities::SCOUT_PLANE, 19),
    ("holdPosition", 20),
    (abilities::BARRAGE, 21),
    (abilities::EVOLVE_WIND, 22),
    (abilities::EVOLVE_WAR, 23),
    (abilities::EVOLVE_MAGIC, 24),
    (abilities::DISCIPLE_SHIELD, 25),
    (abilities::THROW_SWORD, 26),
    (abilities::REGEN, 27),
    (abilities::HEALING_SEAL, 30),
    (abilities::ESCAPE_TREASURE, 28),
    (abilities::HASTE, 31),
    (abilities::DOUBLE_XP, 37),
    (abilities::DOUBLE_DAMAGE, 32),
    (abilities::ARMOR_TREASURE, 33),
    (abilities::VITALITY_TREASURE, 34),
    (abilities::BREAKTHROUGH_TREASURE, 38),
];

const ABILITY_CODES: &[(&str, u8)] = &[
    (abilities::CHARGE, 1),
    (abilities::SMOKE, 2),
    (abilities::MORTAR_FIRE, 3),
    (abilities::POINT_FIRE, 4),
    (abilities::BREAKTHROUGH, 5),
    (abilities::WIND_DASH, 21),
    (abilities::EKAT_TELEPORT, 6),
    (abilities::EKAT_LINE_SHOT, 7),
    (abilities::VECTOR_FIELD, 27),
    (abilities::EKAT_MAGIC_ANCHOR, 8),
    (abilities::EKAT_CONSUME_GOLEM, 9),
    (abilities::BLANKET_FIRE, 10),
    (abilities::DISMISS_SCOUT_PLANE, 11),
    (abilities::SCOUT_PLANE, 12),
    (abilities::BARRAGE, 13),
    (abilities::EVOLVE_WIND, 14),
    (abilities::EVOLVE_WAR, 15),
    (abilities::EVOLVE_MAGIC, 16),
    (abilities::DISCIPLE_SHIELD, 17),
    (abilities::THROW_SWORD, 18),
    (abilities::REGEN, 19),
    (abilities::HEALING_SEAL, 22),
    (abilities::ESCAPE_TREASURE, 20),
    (abilities::HASTE, 23),
    (abilities::DOUBLE_XP, 28),
    (abilities::DOUBLE_DAMAGE, 24),
    (abilities::ARMOR_TREASURE, 25),
    (abilities::VITALITY_TREASURE, 26),
    (abilities::BREAKTHROUGH_TREASURE, 29),
    // Worker order toggle only, never a useAbility spell.
    ("repair", 30),
];

const ABILITY_OBJECT_KIND_CODES: &[(&str, u8)] = &[
    (ability_object_kinds::RETURN_MARKER, 1),
    (ability_object_kinds::VECTOR_FIELD, 5),
    (ability_object_kinds::MAGIC_ANCHOR, 2),
    (ability_object_kinds::LINE_PROJECTILE, 3),
    (ability_object_kinds::SHIELD, 4),
];

const UPGRADE_CODES: &[(&str, u8)] = &[
    (upgrades::METHAMPHETAMINES, 1),
    (upgrades::PANZERFAUSTS, 10),
    (upgrades::BINOCULARS, 23),
    (upgrades::ANTI_TANK_GUN_UNLOCK, 2),
    (upgrades::TANK_UNLOCK, 3),
    (upgrades::ARTILLERY_UNLOCK, 4),
    (upgrades::BALLISTIC_TABLES, 7),
    (upgrades::ENTRENCHMENT, 8),
    (upgrades::FORTIFICATIONS, 22),
    (upgrades::TANK_PLUS, 13),
    (upgrades::MORTAR_AUTOCAST, 5),
    (upgrades::SMOKE_PLUS, 9),
    (upgrades::SCOUT_PLANE_UNLOCK, 11),
    (upgrades::DAO_WIND, 14),
    (upgrades::TECHNIQUE_CHARGE, 18),
    (upgrades::TECHNIQUE_BLINK, 19),
    (upgrades::TECHNIQUE_SHIELD, 20),
    (upgrades::TECHNIQUE_THROW_SWORD, 21),
    (upgrades::DAO_OF_MAGIC, 15),
    (upgrades::DAO_OF_HEAVINESS, 16),
    (upgrades::ROCKETS, 12),
];

const WEAPON_KIND_CODES: &[(&str, u8)] = &[
    (weapons::WORKER_TOOLS, 1),
    (weapons::GOLEM_FISTS, 2),
    (weapons::WARRIOR_SWORD, 12),
    (weapons::DISCIPLE_ARROW, 13),
    (weapons::DISCIPLE_ORB, 14),
    (weapons::RIFLEMAN_RIFLE, 3),
    (weapons::MACHINE_GUNNER_MG, 4),
    (weapons::SCOUT_CAR_MG, 5),
    (weapons::ANTI_TANK_GUN, 6),
    (weapons::PANZERFAUST_LOADED_SHOT, 7),
    (weapons::MORTAR_TEAM_MORTAR, 8),
    (weapons::ARTILLERY_GUN, 9),
    (weapons::TANK_CANNON, 10),
    (weapons::TANK_COAX, 11),
];

fn lookup_code(entries: &[(&str, u8)], value: &str) -> u8 {
    entries
        .iter()
        .find_map(|(name, code)| (*name == value).then_some(*code))
        .unwrap_or(COMPACT_UNKNOWN_CODE)
}

pub(crate) fn event_code(event: &str) -> u8 {
    lookup_code(EVENT_CODES, event)
}

pub fn protocol_contract() -> ProtocolContract {
    ProtocolContract {
        schema_version: 1,
        compact_snapshot_version: COMPACT_SNAPSHOT_VERSION,
        max_ground_decals_per_snapshot_delta: MAX_GROUND_DECALS_PER_SNAPSHOT_DELTA,
        prediction_protocol_version: PREDICTION_PROTOCOL_VERSION,
        snapshot_codecs: SnapshotCodecContract {
            default_codec: SNAPSHOT_CODEC_MESSAGEPACK_COMPACT,
            codec_version: SNAPSHOT_CODEC_VERSION,
            default_frame_kind: SNAPSHOT_FRAME_KIND_BINARY,
            supported: vec![SNAPSHOT_CODEC_MESSAGEPACK_COMPACT],
        },
        default_faction_id: DEFAULT_FACTION_ID,
        unknown_code_sentinel: COMPACT_UNKNOWN_CODE,
        message_tags: ProtocolMessageTags {
            client: string_map(&[
                ("JOIN", "join"),
                ("SET_NAME", "setName"),
                ("SET_PREFERRED_COLOR", "setPreferredColor"),
                ("READY", "ready"),
                ("MATCH_LOAD_READY", "matchLoadReady"),
                ("START", "start"),
                ("SET_TEAM_PRESET", "setTeamPreset"),
                ("SET_TEAM", "setTeam"),
                ("SET_FACTION", "setFaction"),
                ("ADD_AI", "addAi"),
                ("SET_AI_PROFILE", "setAiProfile"),
                ("REMOVE_AI", "removeAi"),
                ("SET_SPECTATOR", "setSpectator"),
                ("CHAT_SEND", "chatSend"),
                ("COMMAND", "command"),
                ("GIVE_UP", "giveUp"),
                ("PAUSE_GAME", "pauseGame"),
                ("UNPAUSE_GAME", "unpauseGame"),
                ("RETURN_TO_LOBBY", "returnToLobby"),
                ("PING", "ping"),
                ("NET_REPORT", "netReport"),
                ("ACTIVITY", "activity"),
                ("REQUEST_GROUND_DECALS", "requestGroundDecals"),
                ("SET_ROOM_TIME_SPEED", "setRoomTimeSpeed"),
                ("STEP_ROOM_TIME", "stepRoomTime"),
                ("SEEK_ROOM_TIME", "seekRoomTime"),
                ("SEEK_ROOM_TIME_TO", "seekRoomTimeTo"),
                ("SET_VISION_SELECTION", "setVisionSelection"),
                ("LAB", "lab"),
                ("REQUEST_BRANCH_FROM_TICK", "requestBranchFromTick"),
                ("CLAIM_BRANCH_SEAT", "claimBranchSeat"),
                ("RELEASE_BRANCH_SEAT", "releaseBranchSeat"),
                ("START_BRANCH", "startBranch"),
                ("SELECT_MAP", "selectMap"),
            ]),
            server: string_map(&[
                ("WELCOME", "welcome"),
                ("LOBBY", "lobby"),
                ("MATCH_COUNTDOWN", "matchCountdown"),
                ("START", "start"),
                ("SNAPSHOT", "snapshot"),
                ("GROUND_DECALS", "groundDecals"),
                ("ROOM_TIME_STATE", "roomTimeState"),
                ("ROOM_TIME_SEEK_STARTED", "roomTimeSeekStarted"),
                ("LIVE_PAUSE_STATE", "livePauseState"),
                ("OBSERVER_ANALYSIS", "observerAnalysis"),
                ("REPLAY_RESOURCE_HISTORY", "replayResourceHistory"),
                ("JOIN_REPLAY_PROMPT", "joinReplayPrompt"),
                ("BRANCH_FROM_TICK_CREATED", "branchFromTickCreated"),
                ("BRANCH_STAGING", "branchStaging"),
                ("CHAT", "chat"),
                ("LAB_STATE", "labState"),
                ("LAB_RESULT", "labResult"),
                ("SHUTDOWN_WARNING", "shutdownWarning"),
                ("ROOM_NOTICE", "roomNotice"),
                ("OBSERVATION_READY", "observationReady"),
                ("GAME_OVER", "gameOver"),
                ("PONG", "pong"),
                ("COMMAND_RECEIPT", "commandReceipt"),
                ("ERROR", "error"),
            ]),
        },
        command_tags: string_map(&[
            ("MOVE", "move"),
            ("FORMATION_MOVE", "formationMove"),
            ("ATTACK_MOVE", "attackMove"),
            ("CLEAR_OBSTACLE_AREA", "clearObstacleArea"),
            ("ATTACK", "attack"),
            ("REPAIR", "repair"),
            ("DECONSTRUCT", "deconstruct"),
            ("SETUP_ANTI_TANK_GUNS", "setupAntiTankGuns"),
            ("TEAR_DOWN_ANTI_TANK_GUNS", "tearDownAntiTankGuns"),
            ("CHARGE", "charge"),
            ("VECTOR_FIELD", "vectorField"),
            ("USE_ABILITY", "useAbility"),
            ("ARTILLERY_FIRE", "artilleryFire"),
            ("RECAST_ABILITY", "recastAbility"),
            ("SET_AUTOCAST", "setAutocast"),
            ("GATHER", "gather"),
            ("BUILD", "build"),
            ("TRAIN", "train"),
            ("ADJUST_PRODUCTION_REPEAT", "adjustProductionRepeat"),
            ("SET_AUTO_BUILD_SETTINGS", "setAutoBuildSettings"),
            ("RESEARCH", "research"),
            ("CANCEL", "cancel"),
            ("POINT_TANKS", "pointTanks"),
            ("STOP", "stop"),
            ("HOLD_POSITION", "holdPosition"),
            ("SET_RALLY", "setRally"),
        ]),
        vocabularies: ProtocolVocabularies {
            terrain: terrain_codes(),
            doodad_types: MAP_DOODAD_TYPE_IDS.to_vec(),
            kinds: kind_vocabulary(),
            states: string_map(&[
                ("IDLE", states::IDLE),
                ("MOVE", states::MOVE),
                ("ATTACK", states::ATTACK),
                ("GATHER", states::GATHER),
                ("BUILD", states::BUILD),
                ("TRAIN", states::TRAIN),
                ("CONSTRUCT", states::CONSTRUCT),
                ("DEAD", states::DEAD),
            ]),
            setup_states: setup_state_vocabulary(),
            events: event_vocabulary(),
            abilities: ability_vocabulary(),
            ability_object_kinds: ability_object_kind_vocabulary(),
            lobby_kinds: lobby_kind_vocabulary(),
            upgrades: upgrade_vocabulary(),
            weapon_kinds: weapon_kind_vocabulary(),
            notices: notice_vocabulary(),
            notice_severities: notice_severity_vocabulary(),
            order_stages: order_stage_vocabulary(),
            resource_kinds: resource_kind_vocabulary(),
        },
        compact_codes: ProtocolCompactCodes {
            terrain: terrain_codes(),
            kind: kind_codes(),
            state: state_codes(),
            setup_state: setup_state_codes(),
            event: event_codes(),
            order_stage: order_stage_codes(),
            ability: ability_codes(),
            ability_object_kind: ability_object_kind_codes(),
            upgrade: upgrade_codes(),
            weapon_kind: weapon_kind_codes(),
            notice_severity: notice_severity_codes(),
            resource_kind: code_map(&[
                (kinds::STEEL, kind_code(kinds::STEEL)),
                (kinds::OIL, kind_code(kinds::OIL)),
            ]),
        },
        compact_slot_schemas: compact_slot_schemas(),
    }
}

fn terrain_codes() -> BTreeMap<&'static str, u8> {
    code_map(&[
        ("GRASS", terrain::GRASS),
        ("ROCK", terrain::ROCK),
        ("WATER", terrain::WATER),
        ("ROAD_BARE", terrain::ROAD_BARE),
        ("ROAD_HORIZONTAL", terrain::ROAD_HORIZONTAL),
        ("ROAD_VERTICAL", terrain::ROAD_VERTICAL),
        ("ROAD_DIAGONAL_NW_SE", terrain::ROAD_DIAGONAL_NW_SE),
        ("ROAD_DIAGONAL_NE_SW", terrain::ROAD_DIAGONAL_NE_SW),
        ("GRAVEL_A", terrain::GRAVEL_A),
        ("GRAVEL_B", terrain::GRAVEL_B),
        ("GRAVEL_C", terrain::GRAVEL_C),
        ("DIRT_A", terrain::DIRT_A),
        ("DIRT_B", terrain::DIRT_B),
        ("DIRT_C", terrain::DIRT_C),
        ("MUD_A", terrain::MUD_A),
        ("MUD_B", terrain::MUD_B),
        ("MUD_C", terrain::MUD_C),
        ("FROSTED_GROUND", terrain::FROSTED_GROUND),
    ])
}

fn kind_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("WORKER", kinds::WORKER),
        ("GOLEM", kinds::GOLEM),
        ("WARRIOR", kinds::WARRIOR),
        ("BOW_NOVICE", kinds::BOW_NOVICE),
        ("WIND_ADEPT", kinds::WIND_ADEPT),
        ("WAR_ADEPT", kinds::WAR_ADEPT),
        ("MAGIC_ADEPT", kinds::MAGIC_ADEPT),
        ("RIFLEMAN", kinds::RIFLEMAN),
        ("BINOCULARS", kinds::BINOCULARS),
        ("PANZERFAUST", kinds::PANZERFAUST),
        ("MACHINE_GUNNER", kinds::MACHINE_GUNNER),
        ("ANTI_TANK_GUN", kinds::ANTI_TANK_GUN),
        ("MORTAR_TEAM", kinds::MORTAR_TEAM),
        ("ARTILLERY", kinds::ARTILLERY),
        ("ROCKET_LAUNCHER", kinds::ROCKET_LAUNCHER),
        ("SCOUT_CAR", kinds::SCOUT_CAR),
        ("SCOUT_PLANE", kinds::SCOUT_PLANE),
        ("TANK", kinds::TANK),
        ("COMMAND_CAR", kinds::COMMAND_CAR),
        ("EKAT", kinds::EKAT),
        ("RESOURCE_DEPOT", kinds::RESOURCE_DEPOT),
        ("PORTAL", kinds::PORTAL),
        ("THREE_DAO_PAVILION", kinds::THREE_DAO_PAVILION),
        ("TECHNIQUE_LIBRARY", kinds::TECHNIQUE_LIBRARY),
        ("TOURNAMENT_GROUNDS", kinds::TOURNAMENT_GROUNDS),
        ("PROVEN_GROUNDS", kinds::PROVEN_GROUNDS),
        ("SHOP", kinds::SHOP),
        ("HEALING_SEAL", kinds::HEALING_SEAL),
        ("SHOP_DELIVERY", kinds::SHOP_DELIVERY),
        ("ZAMOK", kinds::ZAMOK),
        ("DEPOT", kinds::DEPOT),
        ("BARRACKS", kinds::BARRACKS),
        ("TRAINING_CENTRE", kinds::TRAINING_CENTRE),
        ("OBSERVATION_POST", kinds::OBSERVATION_POST),
        ("ENGINEERING_COMPLEX", kinds::ENGINEERING_COMPLEX),
        ("FACTORY", kinds::FACTORY),
        ("STEELWORKS", kinds::STEELWORKS),
        ("TANK_TRAP", kinds::TANK_TRAP),
        ("BARBED_WIRE", kinds::BARBED_WIRE),
        ("STEEL_MINE", kinds::STEEL_MINE),
        ("PUMP_JACK", kinds::PUMP_JACK),
        ("STEEL", kinds::STEEL),
        ("OIL", kinds::OIL),
    ])
}

fn setup_state_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("PACKED", "packed"),
        ("SETTING_UP", "setting_up"),
        ("DEPLOYED", "deployed"),
        ("TEARING_DOWN", "tearing_down"),
    ])
}

fn event_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("ATTACK", "attack"),
        ("DEATH", "death"),
        ("BUILD", "build"),
        ("NOTICE", "notice"),
        ("SMOKE_LAUNCH", "smokeLaunch"),
        ("MORTAR_LAUNCH", "mortarLaunch"),
        ("MORTAR_WARNING", "mortarWarning"),
        ("MORTAR_IMPACT", "mortarImpact"),
        ("ARTILLERY_TARGET", "artilleryTarget"),
        ("ARTILLERY_INCOMING", "artilleryIncoming"),
        ("ARTILLERY_IMPACT", "artilleryImpact"),
        ("ARTILLERY_FIRING", "artilleryFiring"),
        ("PANZERFAUST_LAUNCH", "panzerfaustLaunch"),
        ("PANZERFAUST_IMPACT", "panzerfaustImpact"),
        ("MISS", "miss"),
    ])
}

fn ability_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("CHARGE", abilities::CHARGE),
        ("SMOKE", abilities::SMOKE),
        ("MORTAR_FIRE", abilities::MORTAR_FIRE),
        ("POINT_FIRE", abilities::POINT_FIRE),
        ("BLANKET_FIRE", abilities::BLANKET_FIRE),
        ("BREAKTHROUGH", abilities::BREAKTHROUGH),
        ("SCOUT_PLANE", abilities::SCOUT_PLANE),
        ("DISMISS_SCOUT_PLANE", abilities::DISMISS_SCOUT_PLANE),
        ("WIND_DASH", abilities::WIND_DASH),
        ("EKAT_TELEPORT", abilities::EKAT_TELEPORT),
        ("EKAT_LINE_SHOT", abilities::EKAT_LINE_SHOT),
        ("VECTOR_FIELD", abilities::VECTOR_FIELD),
        ("EKAT_MAGIC_ANCHOR", abilities::EKAT_MAGIC_ANCHOR),
        ("EKAT_CONSUME_GOLEM", abilities::EKAT_CONSUME_GOLEM),
        ("BARRAGE", abilities::BARRAGE),
        ("EVOLVE_WIND", abilities::EVOLVE_WIND),
        ("EVOLVE_WAR", abilities::EVOLVE_WAR),
        ("EVOLVE_MAGIC", abilities::EVOLVE_MAGIC),
        ("DISCIPLE_SHIELD", abilities::DISCIPLE_SHIELD),
        ("THROW_SWORD", abilities::THROW_SWORD),
        ("REGEN", abilities::REGEN),
        ("HEALING_SEAL", abilities::HEALING_SEAL),
        ("ESCAPE_TREASURE", abilities::ESCAPE_TREASURE),
        ("HASTE", abilities::HASTE),
        ("DOUBLE_XP", abilities::DOUBLE_XP),
        ("DOUBLE_DAMAGE", abilities::DOUBLE_DAMAGE),
        ("ARMOR_TREASURE", abilities::ARMOR_TREASURE),
        ("VITALITY_TREASURE", abilities::VITALITY_TREASURE),
        ("BREAKTHROUGH_TREASURE", abilities::BREAKTHROUGH_TREASURE),
    ])
}

fn ability_object_kind_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("RETURN_MARKER", ability_object_kinds::RETURN_MARKER),
        ("VECTOR_FIELD", ability_object_kinds::VECTOR_FIELD),
        ("MAGIC_ANCHOR", ability_object_kinds::MAGIC_ANCHOR),
        ("LINE_PROJECTILE", ability_object_kinds::LINE_PROJECTILE),
        ("SHIELD", ability_object_kinds::SHIELD),
    ])
}

fn lobby_kind_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("NORMAL", lobby_kinds::NORMAL),
        ("REPLAY", lobby_kinds::REPLAY),
    ])
}

fn upgrade_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("METHAMPHETAMINES", upgrades::METHAMPHETAMINES),
        ("PANZERFAUSTS", upgrades::PANZERFAUSTS),
        ("BINOCULARS", upgrades::BINOCULARS),
        ("ENTRENCHMENT", upgrades::ENTRENCHMENT),
        ("FORTIFICATIONS", upgrades::FORTIFICATIONS),
        ("ANTI_TANK_GUN_UNLOCK", upgrades::ANTI_TANK_GUN_UNLOCK),
        ("TANK_UNLOCK", upgrades::TANK_UNLOCK),
        ("ARTILLERY_UNLOCK", upgrades::ARTILLERY_UNLOCK),
        ("BALLISTIC_TABLES", upgrades::BALLISTIC_TABLES),
        ("TANK_PLUS", upgrades::TANK_PLUS),
        ("MORTAR_AUTOCAST", upgrades::MORTAR_AUTOCAST),
        ("SMOKE_PLUS", upgrades::SMOKE_PLUS),
        ("SCOUT_PLANE_UNLOCK", upgrades::SCOUT_PLANE_UNLOCK),
        ("DAO_WIND", upgrades::DAO_WIND),
        ("TECHNIQUE_CHARGE", upgrades::TECHNIQUE_CHARGE),
        ("TECHNIQUE_BLINK", upgrades::TECHNIQUE_BLINK),
        ("TECHNIQUE_SHIELD", upgrades::TECHNIQUE_SHIELD),
        ("TECHNIQUE_THROW_SWORD", upgrades::TECHNIQUE_THROW_SWORD),
        ("DAO_OF_MAGIC", upgrades::DAO_OF_MAGIC),
        ("DAO_OF_HEAVINESS", upgrades::DAO_OF_HEAVINESS),
        ("ROCKETS", upgrades::ROCKETS),
    ])
}

fn weapon_kind_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("WORKER_TOOLS", weapons::WORKER_TOOLS),
        ("GOLEM_FISTS", weapons::GOLEM_FISTS),
        ("WARRIOR_SWORD", weapons::WARRIOR_SWORD),
        ("DISCIPLE_ARROW", weapons::DISCIPLE_ARROW),
        ("DISCIPLE_ORB", weapons::DISCIPLE_ORB),
        ("RIFLEMAN_RIFLE", weapons::RIFLEMAN_RIFLE),
        ("MACHINE_GUNNER_MG", weapons::MACHINE_GUNNER_MG),
        ("SCOUT_CAR_MG", weapons::SCOUT_CAR_MG),
        ("ANTI_TANK_GUN", weapons::ANTI_TANK_GUN),
        ("PANZERFAUST_LOADED_SHOT", weapons::PANZERFAUST_LOADED_SHOT),
        ("MORTAR_TEAM_MORTAR", weapons::MORTAR_TEAM_MORTAR),
        ("ARTILLERY_GUN", weapons::ARTILLERY_GUN),
        ("TANK_CANNON", weapons::TANK_CANNON),
        ("TANK_COAX", weapons::TANK_COAX),
    ])
}

fn notice_severity_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[("INFO", "info"), ("WARN", "warn"), ("ALERT", "alert")])
}

fn notice_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[(
        "ARTILLERY_STEEL_SHORTAGE",
        notices::ARTILLERY_STEEL_SHORTAGE,
    )])
}

fn order_stage_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[
        ("MOVE", "move"),
        ("ATTACK_MOVE", "attackMove"),
        ("HOLD_POSITION", "holdPosition"),
        ("ATTACK", "attack"),
        ("REPAIR", "repair"),
        ("DECONSTRUCT", "deconstruct"),
        ("GATHER", "gather"),
        ("BUILD", "build"),
        ("CHARGE", abilities::CHARGE),
        ("SMOKE", abilities::SMOKE),
        ("MORTAR_FIRE", abilities::MORTAR_FIRE),
        ("POINT_FIRE", abilities::POINT_FIRE),
        ("BLANKET_FIRE", abilities::BLANKET_FIRE),
        ("BREAKTHROUGH", abilities::BREAKTHROUGH),
        ("SCOUT_PLANE", abilities::SCOUT_PLANE),
        ("DISMISS_SCOUT_PLANE", abilities::DISMISS_SCOUT_PLANE),
        ("WIND_DASH", abilities::WIND_DASH),
        ("EKAT_TELEPORT", abilities::EKAT_TELEPORT),
        ("EKAT_LINE_SHOT", abilities::EKAT_LINE_SHOT),
        ("VECTOR_FIELD", abilities::VECTOR_FIELD),
        ("EKAT_MAGIC_ANCHOR", abilities::EKAT_MAGIC_ANCHOR),
        ("EKAT_CONSUME_GOLEM", abilities::EKAT_CONSUME_GOLEM),
        ("BARRAGE", abilities::BARRAGE),
        ("EVOLVE_WIND", abilities::EVOLVE_WIND),
        ("EVOLVE_WAR", abilities::EVOLVE_WAR),
        ("EVOLVE_MAGIC", abilities::EVOLVE_MAGIC),
        ("DISCIPLE_SHIELD", abilities::DISCIPLE_SHIELD),
        ("THROW_SWORD", abilities::THROW_SWORD),
        ("REGEN", abilities::REGEN),
        ("HEALING_SEAL", abilities::HEALING_SEAL),
        ("ESCAPE_TREASURE", abilities::ESCAPE_TREASURE),
        ("HASTE", abilities::HASTE),
        ("DOUBLE_XP", abilities::DOUBLE_XP),
        ("DOUBLE_DAMAGE", abilities::DOUBLE_DAMAGE),
        ("ARMOR_TREASURE", abilities::ARMOR_TREASURE),
        ("VITALITY_TREASURE", abilities::VITALITY_TREASURE),
        ("BREAKTHROUGH_TREASURE", abilities::BREAKTHROUGH_TREASURE),
        ("SETUP_ANTI_TANK_GUNS", "setupAntiTankGuns"),
    ])
}

fn resource_kind_vocabulary() -> BTreeMap<&'static str, &'static str> {
    string_map(&[("STEEL", kinds::STEEL), ("OIL", kinds::OIL)])
}

fn kind_codes() -> BTreeMap<&'static str, u8> {
    code_map(KIND_CODES)
}

fn state_codes() -> BTreeMap<&'static str, u8> {
    code_map(STATE_CODES)
}

fn setup_state_codes() -> BTreeMap<&'static str, u8> {
    code_map(SETUP_STATE_CODES)
}

fn event_codes() -> BTreeMap<&'static str, u8> {
    code_map(EVENT_CODES)
}

fn order_stage_codes() -> BTreeMap<&'static str, u8> {
    code_map(ORDER_STAGE_CODES)
}

fn ability_codes() -> BTreeMap<&'static str, u8> {
    code_map(ABILITY_CODES)
}

fn ability_object_kind_codes() -> BTreeMap<&'static str, u8> {
    code_map(ABILITY_OBJECT_KIND_CODES)
}

fn upgrade_codes() -> BTreeMap<&'static str, u8> {
    code_map(UPGRADE_CODES)
}

fn weapon_kind_codes() -> BTreeMap<&'static str, u8> {
    code_map(WEAPON_KIND_CODES)
}

fn notice_severity_codes() -> BTreeMap<&'static str, u8> {
    code_map(&[("info", 1), ("warn", 2), ("alert", 3)])
}

fn compact_slot_schemas() -> CompactSlotSchemas {
    CompactSlotSchemas {
        snapshot: vec![
            field(0, "tick"),
            field(1, "steel"),
            field(2, "oil"),
            field(3, "supplyUsed"),
            field(4, "supplyCap"),
        ],
        entity: vec![
            field(0, "id"),
            field(1, "owner"),
            code_field(2, "kind", "kind"),
            field(3, "x"),
            field(4, "y"),
            field(5, "hp"),
            field(6, "maxHp"),
            code_field(7, "state", "state"),
            optional_field(8, "facing"),
            optional_field(9, "weaponFacing"),
            optional_code_field(10, "prodKind", "kind"),
            optional_field(11, "prodProgress"),
            optional_field(12, "prodQueue"),
            optional_field(13, "buildProgress"),
            optional_field(14, "latchedNode"),
            optional_field(15, "targetId"),
            optional_code_field(16, "setupState", "setupState"),
            optional_field(17, "remaining"),
            optional_field(18, "rally"),
            optional_field(19, "reservedMovementOil"),
            optional_field(20, "setupFacing"),
            optional_field(21, "orderPlan"),
            optional_field(22, "chargeCooldownLeft"),
            optional_field(23, "abilities"),
            optional_field(24, "breakthroughTicks"),
            optional_field(25, "visionOnly"),
            optional_field(26, "debugPath"),
            optional_field(27, "rallyPlan"),
            optional_code_field(28, "prodUpgrade", "upgrade"),
            optional_field(29, "buildActive"),
            optional_field(30, "deconstructProgress"),
            optional_field(31, "weaponRangeTiles"),
            optional_field(32, "occupiedTrenchId"),
            optional_field(33, "scoutPlane"),
            optional_field(34, "prodScoutPlaneQueued"),
            optional_field(35, "panzerfaustLoaded"),
            optional_code_field(36, "prodRepeatKinds", "kind"),
            optional_field(37, "prodWaiting"),
            optional_field(38, "breakthroughAuraTicks"),
            optional_field(39, "extractorActive"),
            optional_code_field(40, "prodUpgradeQueue", "upgrade"),
            optional_field(41, "panzerfaustWindupProgress"),
            optional_field(42, "unitsKilled"),
            optional_field(43, "rocketRackCount"),
            optional_field(44, "commanderFacing"),
            optional_field(45, "insight"),
            optional_field(46, "dao"),
            optional_field(47, "daoReady"),
            optional_field(48, "daoAdvanceTicks"),
            optional_field(49, "chosenDao"),
            optional_field(50, "tournamentEntrants"),
            optional_field(51, "daoTrainingQueue"),
            optional_field(52, "daoMaster"),
            optional_field(53, "escapeTreasure"),
            optional_field(54, "itemRadianceTier"),
            optional_field(55, "chargeActive"),
            optional_field(56, "observationPost"),
            optional_field(57, "binocularRangeTiles"),
        ],
        event: event_slot_schemas(),
        trench: vec![
            field(0, "id"),
            field(1, "x"),
            field(2, "y"),
            field(3, "radiusTiles"),
        ],
        ability_object: vec![
            field(0, "id"),
            field(1, "owner"),
            code_field(2, "ability", "ability"),
            code_field(3, "kind", "abilityObjectKind"),
            field(4, "x"),
            field(5, "y"),
            optional_field(6, "expiresIn"),
            optional_field(7, "sourceCasterId"),
            optional_field(8, "ownerState"),
            optional_field(9, "vector"),
            optional_field(10, "fieldSize"),
        ],
        ability_object_owner_state: vec![
            optional_field(0, "earliestReturnTick"),
            optional_field(1, "hp"),
            optional_field(2, "radius"),
            optional_field(3, "destroyedLockoutTicks"),
            optional_field(4, "distanceTraveled"),
            optional_field(5, "ticksOut"),
            optional_field(6, "maxHp"),
            optional_field(7, "durationTicks"),
        ],
        ability_cooldown: vec![
            code_field(0, "ability", "ability"),
            field(1, "cooldownLeft"),
            optional_field(2, "remainingUses"),
            optional_field(3, "autocastEnabled"),
            optional_field(4, "activeObjectId"),
            optional_field(5, "availableTick"),
            optional_field(6, "lockoutUntilTick"),
            optional_field(7, "expiresIn"),
        ],
        order_plan_marker: vec![
            code_field(0, "kind", "orderStage"),
            field(1, "x"),
            field(2, "y"),
            optional_field(3, "buildingKind"),
            optional_field(4, "points"),
        ],
        net_status: vec![
            field(0, "serverLagMs"),
            field(1, "tickMs"),
            field(2, "flags"),
            field(3, "slowTickCount"),
            field(4, "headOfLineCount"),
            omitted_field(5, "predictionVersion"),
            omitted_field(6, "lastSimConsumedClientSeq"),
            omitted_field(7, "lastSimConsumedClientTick"),
        ],
    }
}

fn event_slot_schemas() -> BTreeMap<&'static str, Vec<SlotField>> {
    [
        (
            "attack",
            vec![
                code_field(0, "kind", "event"),
                field(1, "from"),
                field(2, "to"),
                optional_field(3, "reveal"),
                optional_field(4, "toPos"),
                optional_code_field(5, "weaponKind", "weaponKind"),
            ],
        ),
        (
            "death",
            vec![
                code_field(0, "kind", "event"),
                field(1, "id"),
                field(2, "x"),
                field(3, "y"),
                code_field(4, "kind", "kind"),
            ],
        ),
        (
            "build",
            vec![
                code_field(0, "kind", "event"),
                field(1, "id"),
                code_field(2, "kind", "kind"),
            ],
        ),
        (
            "notice",
            vec![
                code_field(0, "kind", "event"),
                field(1, "msg"),
                optional_code_field(2, "severity", "noticeSeverity"),
                optional_field(3, "x"),
                optional_field(4, "y"),
            ],
        ),
        (
            "smokeLaunch",
            vec![
                code_field(0, "kind", "event"),
                field(1, "from"),
                field(2, "to"),
                field(3, "delayTicks"),
            ],
        ),
        (
            "mortarWarning",
            vec![
                code_field(0, "kind", "event"),
                field(1, "x"),
                field(2, "y"),
                field(3, "radiusTiles"),
                field(4, "delayTicks"),
                field(5, "tentative"),
            ],
        ),
        (
            "mortarLaunch",
            vec![
                code_field(0, "kind", "event"),
                field(1, "from"),
                field(2, "fromPos"),
                field(3, "toPos"),
                field(4, "radiusTiles"),
                field(5, "delayTicks"),
            ],
        ),
        (
            "mortarImpact",
            vec![
                code_field(0, "kind", "event"),
                field(1, "x"),
                field(2, "y"),
                field(3, "radiusTiles"),
                optional_field(4, "from"),
                optional_field(5, "reveal"),
            ],
        ),
        (
            "artilleryTarget",
            vec![
                code_field(0, "kind", "event"),
                field(1, "from"),
                field(2, "target"),
                field(3, "radiusTiles"),
                field(4, "delayTicks"),
            ],
        ),
        (
            "artilleryImpact",
            vec![
                code_field(0, "kind", "event"),
                field(1, "x"),
                field(2, "y"),
                field(3, "radiusTiles"),
            ],
        ),
        (
            "artilleryIncoming",
            vec![
                code_field(0, "kind", "event"),
                field(1, "x"),
                field(2, "y"),
                field(3, "delayTicks"),
            ],
        ),
        (
            "artilleryFiring",
            vec![
                code_field(0, "kind", "event"),
                field(1, "owner"),
                field(2, "x"),
                field(3, "y"),
                field(4, "facing"),
            ],
        ),
        (
            "panzerfaustLaunch",
            vec![
                code_field(0, "kind", "event"),
                field(1, "from"),
                field(2, "fromPos"),
                field(3, "toPos"),
                field(4, "delayTicks"),
            ],
        ),
        (
            "panzerfaustImpact",
            vec![code_field(0, "kind", "event"), field(1, "x"), field(2, "y")],
        ),
    ]
    .into_iter()
    .collect()
}

pub(crate) fn kind_code(kind: &str) -> u8 {
    lookup_code(KIND_CODES, kind)
}

pub(crate) fn state_code(state: &str) -> u8 {
    lookup_code(STATE_CODES, state)
}

pub(crate) fn setup_state_code(setup_state: &str) -> u8 {
    lookup_code(SETUP_STATE_CODES, setup_state)
}

pub(crate) fn order_stage_code(kind: &str) -> u8 {
    lookup_code(ORDER_STAGE_CODES, kind)
}

pub fn ability_code(ability: &str) -> u8 {
    lookup_code(ABILITY_CODES, ability)
}

pub(crate) fn ability_object_kind_code(kind: &str) -> u8 {
    lookup_code(ABILITY_OBJECT_KIND_CODES, kind)
}

pub fn upgrade_code(upgrade: &str) -> u8 {
    lookup_code(UPGRADE_CODES, upgrade)
}

pub(crate) fn weapon_kind_code(weapon_kind: &str) -> u8 {
    lookup_code(WEAPON_KIND_CODES, weapon_kind)
}

pub(crate) fn notice_severity_code(severity: NoticeSeverity) -> u8 {
    match severity {
        NoticeSeverity::Info => 1,
        NoticeSeverity::Warn => 2,
        NoticeSeverity::Alert => 3,
    }
}
