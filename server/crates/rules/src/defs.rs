//! Data-driven rules definitions for entity kinds.
//!
//! Runtime identity still lives in [`EntityKind`]. Once an identity/protocol kind exists,
//! rule classification for a new unit such as a hypothetical `Halftrack` should require
//! appending one `UnitDef` here instead of adding category matches across rules modules.

use crate::balance;
use crate::EntityKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArmorClass {
    Small,
    Armored,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WeaponClass {
    None,
    SmallArms,
    AntiTank,
}

#[derive(Debug, Clone, Copy)]
pub struct UnitDef {
    pub kind: EntityKind,
    pub stats: balance::UnitStats,
    pub armor_class: ArmorClass,
    pub weapon: WeaponClass,
    pub trained_at: Option<EntityKind>,
    pub train_requirement: TechRequirement,
}

#[derive(Debug, Clone, Copy)]
pub struct BuildingDef {
    pub kind: EntityKind,
    pub stats: balance::BuildingStats,
    pub armor_class: ArmorClass,
    pub weapon: WeaponClass,
    pub trains: &'static [EntityKind],
    pub build_requires: &'static [EntityKind],
}

#[derive(Debug, Clone, Copy)]
pub struct NodeDef {
    pub kind: EntityKind,
    pub amount: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TechRequirement {
    All(&'static [EntityKind]),
    Any(&'static [EntityKind]),
}

impl TechRequirement {
    pub fn is_met(self, owned: &[EntityKind]) -> bool {
        match self {
            Self::All(requirements) => requirements.iter().all(|req| owned.contains(req)),
            Self::Any(requirements) => requirements.iter().any(|req| owned.contains(req)),
        }
    }
}

const RESOURCE_DEPOT_UNITS: &[EntityKind] = &[
    EntityKind::Worker,
    EntityKind::SteelMine,
    EntityKind::PumpJack,
    EntityKind::ObservationPost,
];
const GOLEM_ONLY: &[EntityKind] = &[EntityKind::Golem];
const PORTAL_UNITS: &[EntityKind] = &[EntityKind::Warrior, EntityKind::BowNovice];
const BARRACKS_UNITS: &[EntityKind] = &[
    EntityKind::Rifleman,
    EntityKind::MachineGunner,
    EntityKind::Panzerfaust,
    EntityKind::Binoculars,
];
const STEELWORKS_UNITS: &[EntityKind] = &[
    EntityKind::MortarTeam,
    EntityKind::AntiTankGun,
    EntityKind::Artillery,
    EntityKind::RocketLauncher,
];
const FACTORY_UNITS: &[EntityKind] = &[
    EntityKind::ScoutCar,
    EntityKind::Tank,
    EntityKind::CommandCar,
];
const RESOURCE_DEPOT_REQUIRED: &[EntityKind] = &[EntityKind::ResourceDepot];
const RESOURCE_DEPOT_AND_BARRACKS_REQUIRED: &[EntityKind] =
    &[EntityKind::ResourceDepot, EntityKind::Barracks];
const TRAINING_CENTRE_REQUIRED: &[EntityKind] = &[EntityKind::TrainingCentre];
const RESOURCE_DEPOT_AND_TRAINING_CENTRE_REQUIRED: &[EntityKind] =
    &[EntityKind::ResourceDepot, EntityKind::TrainingCentre];
const STEELWORKS_REQUIRED: &[EntityKind] = &[EntityKind::Steelworks];
const FACTORY_BUILDING_REQUIRED: &[EntityKind] = &[EntityKind::Factory];
const ENGINEERING_COMPLEX_REQUIRED: &[EntityKind] = &[EntityKind::EngineeringComplex];
const FACTORY_REQUIRED: &[EntityKind] = &[EntityKind::ResourceDepot, EntityKind::TrainingCentre];

// Adept footprints stay independent of the smaller base Novice.
const ADEPT_BODY_RADIUS: f32 = 26.0;

const NOVICE_DEF: UnitDef = UnitDef {
    kind: EntityKind::Warrior,
    stats: balance::UnitStats {
        hp: 58,
        dmg: 23,
        range_tiles: 0.75,
        cooldown: balance::DISCIPLE_ATTACK_COOLDOWN_TICKS,
        speed: 2.0,
        sight_tiles: 11,
        cost_steel: 50,
        cost_oil: 0,
        supply: 2,
        build_ticks: 300,
        radius: 17.0,
    },
    armor_class: ArmorClass::Small,
    weapon: WeaponClass::SmallArms,
    trained_at: Some(EntityKind::Portal),
    train_requirement: TechRequirement::All(&[]),
};

const SCOUT_CAR_DEF: UnitDef = UnitDef {
    kind: EntityKind::ScoutCar,
    stats: balance::UnitStats {
        hp: 100,
        dmg: 6,
        range_tiles: 7.0,
        cooldown: 12,
        speed: 2.35,
        sight_tiles: 15,
        cost_steel: 125,
        cost_oil: 60,
        supply: 3,
        build_ticks: 480,
        radius: 9.6,
    },
    armor_class: ArmorClass::Small,
    weapon: WeaponClass::SmallArms,
    trained_at: Some(EntityKind::Factory),
    train_requirement: TechRequirement::All(&[]),
};

pub const UNITS: &[UnitDef] = &[
    UnitDef {
        kind: EntityKind::Worker,
        stats: balance::UnitStats {
            hp: 40,
            dmg: 4,
            range_tiles: 1.0,
            cooldown: 48,
            speed: 2.0,
            sight_tiles: 10,
            cost_steel: 50,
            cost_oil: 0,
            supply: 1,
            build_ticks: balance::TICK_HZ * 5,
            radius: 9.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::ResourceDepot),
        train_requirement: TechRequirement::All(&[]),
    },
    UnitDef {
        kind: EntityKind::Golem,
        stats: balance::UnitStats {
            hp: 160,
            dmg: 16,
            range_tiles: 1.0,
            cooldown: 48,
            speed: 2.0,
            sight_tiles: 10,
            cost_steel: 0,
            cost_oil: 0,
            supply: 4,
            build_ticks: 396,
            radius: 9.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::Zamok),
        train_requirement: TechRequirement::All(&[]),
    },
    NOVICE_DEF,
    UnitDef {
        kind: EntityKind::BowNovice,
        stats: balance::UnitStats {
            hp: NOVICE_DEF.stats.hp - 10,
            dmg: 5,
            range_tiles: 5.0,
            cooldown: 32,
            ..NOVICE_DEF.stats
        },
        ..NOVICE_DEF
    },
    // Adept bodies, HP and production costs are independent of the base Novice.
    UnitDef {
        kind: EntityKind::WindAdept,
        trained_at: None,
        stats: balance::UnitStats {
            hp: balance::DAO_ADEPT_HP,
            radius: ADEPT_BODY_RADIUS,
            cooldown: (NOVICE_DEF.stats.cooldown as f32 / balance::DAO_WIND_ATTACK_RATE + 0.5)
                as u32,
            speed: SCOUT_CAR_DEF.stats.speed * balance::DAO_WIND_SPEED_MULTIPLIER,
            sight_tiles: SCOUT_CAR_DEF.stats.sight_tiles - 1,
            cost_steel: 150,
            cost_oil: 55,
            supply: 3,
            ..NOVICE_DEF.stats
        },
        ..NOVICE_DEF
    },
    UnitDef {
        kind: EntityKind::WarAdept,
        trained_at: None,
        stats: balance::UnitStats {
            hp: balance::DAO_ADEPT_HP + balance::DAO_WAR_HP_BONUS,
            dmg: (NOVICE_DEF.stats.dmg as f32 * balance::DAO_WAR_DAMAGE_MULTIPLIER + 0.5) as u32,
            range_tiles: balance::DAO_WAR_RANGE_TILES,
            speed: NOVICE_DEF.stats.speed * balance::DAO_WAR_SPEED_MULTIPLIER,
            radius: ADEPT_BODY_RADIUS * balance::DAO_WAR_BODY_SCALE,
            cost_steel: 150,
            cost_oil: 55,
            supply: 3,
            ..NOVICE_DEF.stats
        },
        ..NOVICE_DEF
    },
    UnitDef {
        kind: EntityKind::MagicAdept,
        trained_at: None,
        stats: balance::UnitStats {
            hp: balance::DAO_ADEPT_HP,
            radius: ADEPT_BODY_RADIUS,
            range_tiles: balance::DAO_RANGED_RANGE_TILES,
            speed: NOVICE_DEF.stats.speed * balance::DAO_MAGIC_SPEED_MULTIPLIER,
            cost_steel: 150,
            cost_oil: 55,
            supply: 3,
            ..NOVICE_DEF.stats
        },
        ..NOVICE_DEF
    },
    UnitDef {
        kind: EntityKind::Binoculars,
        stats: balance::UnitStats {
            hp: 45,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: 1.6,
            sight_tiles: 14,
            cost_steel: 50,
            cost_oil: 50,
            supply: 1,
            build_ticks: 300,
            radius: 9.9,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: Some(EntityKind::Barracks),
        train_requirement: TechRequirement::All(TRAINING_CENTRE_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::Rifleman,
        stats: balance::UnitStats {
            hp: 45,
            dmg: 5,
            range_tiles: 5.0,
            cooldown: 32,
            speed: 1.6,
            sight_tiles: 11,
            cost_steel: 35,
            cost_oil: 0,
            supply: 1,
            build_ticks: 300,
            radius: 9.9,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::Barracks),
        train_requirement: TechRequirement::All(&[]),
    },
    UnitDef {
        kind: EntityKind::Panzerfaust,
        stats: balance::UnitStats {
            hp: 45,
            dmg: 5,
            range_tiles: 5.0,
            cooldown: 32,
            speed: 1.6,
            sight_tiles: 11,
            cost_steel: 55,
            cost_oil: 10,
            supply: 1,
            build_ticks: 300,
            radius: 9.9,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::Barracks),
        train_requirement: TechRequirement::All(&[]),
    },
    UnitDef {
        kind: EntityKind::MachineGunner,
        stats: balance::UnitStats {
            hp: 55,
            dmg: 4,
            range_tiles: 6.1,
            cooldown: 10,
            speed: 1.28,
            sight_tiles: 11,
            cost_steel: 75,
            cost_oil: 10,
            supply: 2,
            build_ticks: 400,
            radius: 11.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::Barracks),
        train_requirement: TechRequirement::All(TRAINING_CENTRE_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::AntiTankGun,
        stats: balance::UnitStats {
            hp: 45,
            dmg: 100,
            range_tiles: 5.0,
            cooldown: 125,
            speed: 1.7556,
            sight_tiles: 9,
            cost_steel: 150,
            cost_oil: 40,
            supply: 3,
            build_ticks: 440,
            radius: 20.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::AntiTank,
        trained_at: Some(EntityKind::Steelworks),
        train_requirement: TechRequirement::All(&[
            EntityKind::Steelworks,
            EntityKind::EngineeringComplex,
        ]),
    },
    UnitDef {
        kind: EntityKind::MortarTeam,
        stats: balance::UnitStats {
            hp: 75,
            dmg: balance::MORTAR_OUTER_DAMAGE,
            range_tiles: balance::MORTAR_RANGE_TILES as f32,
            cooldown: balance::MORTAR_FIRE_COOLDOWN_TICKS,
            speed: 1.6,
            sight_tiles: 10,
            cost_steel: 150,
            cost_oil: 40,
            supply: 3,
            build_ticks: 460,
            radius: 21.6,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::SmallArms,
        trained_at: Some(EntityKind::Steelworks),
        train_requirement: TechRequirement::All(STEELWORKS_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::Artillery,
        stats: balance::UnitStats {
            hp: 200,
            dmg: 0,
            range_tiles: balance::ARTILLERY_MAX_RANGE_TILES as f32,
            cooldown: balance::ARTILLERY_RELOAD_TICKS,
            speed: 1.6,
            sight_tiles: 7,
            cost_steel: 150,
            cost_oil: 50,
            supply: 4,
            build_ticks: 600,
            radius: balance::ARTILLERY_SELECTION_RADIUS_PX,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: Some(EntityKind::Steelworks),
        train_requirement: TechRequirement::All(STEELWORKS_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::RocketLauncher,
        stats: balance::UnitStats {
            hp: 150,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: 2.0,
            sight_tiles: 8,
            cost_steel: 225,
            cost_oil: 150,
            supply: 3,
            build_ticks: balance::TICK_HZ * 20,
            radius: 21.6,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: Some(EntityKind::Steelworks),
        train_requirement: TechRequirement::All(STEELWORKS_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::Tank,
        stats: balance::UnitStats {
            hp: 292,
            dmg: 60,
            range_tiles: 5.0,
            cooldown: 144,
            speed: 2.0,
            sight_tiles: 9,
            cost_steel: 350,
            cost_oil: 145,
            supply: 5,
            build_ticks: 750,
            radius: 18.0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::AntiTank,
        trained_at: Some(EntityKind::Factory),
        train_requirement: TechRequirement::All(FACTORY_BUILDING_REQUIRED),
    },
    // Transient combat body for a flying purchase; never trained or controllable.
    UnitDef {
        kind: EntityKind::ShopDelivery,
        stats: balance::UnitStats {
            hp: 10,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: 0.0,
            sight_tiles: 0,
            cost_steel: 0,
            cost_oil: 0,
            supply: 0,
            build_ticks: 0,
            radius: 4.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: None,
        train_requirement: TechRequirement::All(&[]),
    },
    SCOUT_CAR_DEF,
    UnitDef {
        kind: EntityKind::ScoutPlane,
        stats: balance::UnitStats {
            hp: balance::SCOUT_PLANE_HP,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: balance::SCOUT_PLANE_SPEED_PX_PER_TICK,
            sight_tiles: balance::SCOUT_PLANE_SIGHT_TILES,
            cost_steel: balance::SCOUT_PLANE_COST_STEEL,
            cost_oil: balance::SCOUT_PLANE_COST_OIL,
            supply: balance::SCOUT_PLANE_SUPPLY,
            build_ticks: 0,
            radius: 0.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: None,
        train_requirement: TechRequirement::All(&[]),
    },
    UnitDef {
        kind: EntityKind::CommandCar,
        stats: balance::UnitStats {
            hp: 150,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: 2.35,
            sight_tiles: 8,
            cost_steel: 150,
            cost_oil: 85,
            supply: 4,
            build_ticks: balance::TICK_HZ * 15,
            radius: 9.6,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: Some(EntityKind::Factory),
        train_requirement: TechRequirement::All(ENGINEERING_COMPLEX_REQUIRED),
    },
    UnitDef {
        kind: EntityKind::Ekat,
        stats: balance::UnitStats {
            hp: 150,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
            speed: 1.6,
            sight_tiles: 12,
            cost_steel: 0,
            cost_oil: 0,
            supply: 0,
            build_ticks: 0,
            radius: 10.0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trained_at: None,
        train_requirement: TechRequirement::All(&[]),
    },
];

pub const BUILDINGS: &[BuildingDef] = &[
    BuildingDef {
        kind: EntityKind::HealingSeal,
        stats: balance::BuildingStats {
            hp: balance::HEALING_SEAL_CAPACITY,
            sight_tiles: 0,
            cost_steel: 0,
            cost_oil: 150,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 0,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::Shop,
        stats: balance::BuildingStats {
            hp: 200,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 100,
            foot_w: 3,
            foot_h: 4,
            build_ticks: balance::TICK_HZ * 20,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::ResourceDepot,
        stats: balance::BuildingStats {
            hp: 180,
            sight_tiles: 1,
            cost_steel: 600,
            cost_oil: 135,
            foot_w: 4,
            foot_h: 4,
            build_ticks: balance::TICK_HZ * 5,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: RESOURCE_DEPOT_UNITS,
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::Portal,
        stats: balance::BuildingStats {
            hp: 98,
            sight_tiles: 1,
            cost_steel: 150,
            cost_oil: 0,
            foot_w: 3,
            foot_h: 3,
            build_ticks: balance::TICK_HZ * 5,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: PORTAL_UNITS,
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::Zamok,
        stats: balance::BuildingStats {
            hp: 360,
            sight_tiles: 1,
            cost_steel: 0,
            cost_oil: 0,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 0,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: GOLEM_ONLY,
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::Depot,
        stats: balance::BuildingStats {
            hp: 65,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 0,
            foot_w: 2,
            foot_h: 2,
            build_ticks: 300,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::Barracks,
        stats: balance::BuildingStats {
            hp: 98,
            sight_tiles: 1,
            cost_steel: 150,
            cost_oil: 0,
            foot_w: 3,
            foot_h: 2,
            build_ticks: 200,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: BARRACKS_UNITS,
        build_requires: RESOURCE_DEPOT_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::ObservationPost,
        stats: balance::BuildingStats {
            hp: 100,
            sight_tiles: 30,
            cost_steel: 150,
            cost_oil: 0,
            foot_w: 2,
            foot_h: 2,
            build_ticks: 15 * balance::TICK_HZ,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: RESOURCE_DEPOT_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::TrainingCentre,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 25,
            foot_w: 3,
            foot_h: 2,
            build_ticks: 560,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: RESOURCE_DEPOT_AND_BARRACKS_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::TournamentGrounds,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 0,
            foot_w: 4,
            foot_h: 4,
            build_ticks: 200,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[EntityKind::Portal],
    },
    BuildingDef {
        kind: EntityKind::ProvenGrounds,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 0,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 200,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[EntityKind::Portal],
    },
    BuildingDef {
        kind: EntityKind::ThreeDaoPavilion,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 25,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 560,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[EntityKind::ResourceDepot, EntityKind::Portal],
    },
    BuildingDef {
        kind: EntityKind::TechniqueLibrary,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 25,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 560,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[EntityKind::ResourceDepot, EntityKind::Portal],
    },
    BuildingDef {
        kind: EntityKind::Factory,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 125,
            cost_oil: 125,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 749,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: FACTORY_UNITS,
        build_requires: FACTORY_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::EngineeringComplex,
        stats: balance::BuildingStats {
            hp: 98,
            sight_tiles: 1,
            cost_steel: 100,
            cost_oil: 100,
            foot_w: 3,
            foot_h: 3,
            build_ticks: balance::TICK_HZ * 15,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: RESOURCE_DEPOT_AND_TRAINING_CENTRE_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::Steelworks,
        stats: balance::BuildingStats {
            hp: 120,
            sight_tiles: 1,
            cost_steel: 150,
            cost_oil: 100,
            foot_w: 3,
            foot_h: 3,
            build_ticks: 599,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: STEELWORKS_UNITS,
        build_requires: FACTORY_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::TankTrap,
        stats: balance::BuildingStats {
            hp: 72,
            sight_tiles: 0,
            cost_steel: 5,
            cost_oil: 0,
            foot_w: 1,
            foot_h: 1,
            build_ticks: balance::TICK_HZ * 4,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Armored,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: TRAINING_CENTRE_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::BarbedWire,
        stats: balance::BuildingStats {
            hp: 72,
            sight_tiles: 0,
            cost_steel: 2,
            cost_oil: 0,
            foot_w: 1,
            foot_h: 1,
            build_ticks: balance::TICK_HZ * 3,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: TRAINING_CENTRE_REQUIRED,
    },
    BuildingDef {
        kind: EntityKind::SteelMine,
        stats: balance::BuildingStats {
            hp: 37,
            sight_tiles: 1,
            cost_steel: 0,
            cost_oil: 0,
            foot_w: 1,
            foot_h: 1,
            build_ticks: balance::TICK_HZ * 24,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[],
    },
    BuildingDef {
        kind: EntityKind::PumpJack,
        stats: balance::BuildingStats {
            hp: 56,
            sight_tiles: 1,
            cost_steel: 150,
            cost_oil: 0,
            foot_w: 1,
            foot_h: 1,
            build_ticks: balance::TICK_HZ * 10,
            dmg: 0,
            range_tiles: 0.0,
            cooldown: 0,
        },
        armor_class: ArmorClass::Small,
        weapon: WeaponClass::None,
        trains: &[],
        build_requires: &[],
    },
];

pub const NODES: &[NodeDef] = &[
    NodeDef {
        kind: EntityKind::Steel,
        amount: balance::STEEL_PATCH_AMOUNT,
    },
    NodeDef {
        kind: EntityKind::Oil,
        amount: balance::OIL_GEYSER_AMOUNT,
    },
];

pub fn unit_def(kind: EntityKind) -> Option<&'static UnitDef> {
    UNITS.iter().find(|d| d.kind == kind)
}

pub fn building_def(kind: EntityKind) -> Option<&'static BuildingDef> {
    BUILDINGS.iter().find(|d| d.kind == kind)
}

pub fn node_def(kind: EntityKind) -> Option<&'static NodeDef> {
    NODES.iter().find(|d| d.kind == kind)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entity_kind_has_exactly_one_def() {
        for kind in EntityKind::ALL {
            let def_count = [
                unit_def(kind).is_some(),
                building_def(kind).is_some(),
                node_def(kind).is_some(),
            ]
            .into_iter()
            .filter(|has_def| *has_def)
            .count();
            assert_eq!(def_count, 1, "{kind} should resolve to exactly one def");
        }
    }

    #[test]
    fn unit_training_tables_are_bidirectional() {
        for unit in UNITS {
            let Some(trainer_kind) = unit.trained_at else {
                continue;
            };
            let trainer = building_def(trainer_kind).expect("trainer must be a building def");
            assert!(
                trainer.trains.contains(&unit.kind),
                "{trainer_kind} must list {} as trainable",
                unit.kind
            );
        }

        for building in BUILDINGS {
            for unit_kind in building.trains {
                if let Some(unit) = unit_def(*unit_kind) {
                    assert_eq!(
                        unit.trained_at,
                        Some(building.kind),
                        "{} must point back to {} as trainer",
                        unit.kind,
                        building.kind
                    );
                } else {
                    assert!(
                        unit_kind.is_resource_extractor() || (*unit_kind == EntityKind::ObservationPost && building.kind == EntityKind::ResourceDepot),
                        "non-unit production item {unit_kind} must be an extractor or a depot upgrade"
                    );
                }
            }
        }
    }

    #[test]
    fn current_faction_catalog_matches_phase0_inventory() {
        let units: Vec<_> = UNITS.iter().map(|d| d.kind).collect();
        assert_eq!(
            units,
            vec![
                EntityKind::Worker,
                EntityKind::Golem,
                EntityKind::Warrior,
                EntityKind::BowNovice,
                EntityKind::WindAdept,
                EntityKind::WarAdept,
                EntityKind::MagicAdept,
                EntityKind::Binoculars,
                EntityKind::Rifleman,
                EntityKind::Panzerfaust,
                EntityKind::MachineGunner,
                EntityKind::AntiTankGun,
                EntityKind::MortarTeam,
                EntityKind::Artillery,
                EntityKind::RocketLauncher,
                EntityKind::Tank,
                EntityKind::ShopDelivery,
                EntityKind::ScoutCar,
                EntityKind::ScoutPlane,
                EntityKind::CommandCar,
                EntityKind::Ekat,
            ]
        );

        let buildings: Vec<_> = BUILDINGS.iter().map(|d| d.kind).collect();
        assert_eq!(
            buildings,
            vec![
                EntityKind::HealingSeal,
                EntityKind::Shop,
                EntityKind::ResourceDepot,
                EntityKind::Portal,
                EntityKind::Zamok,
                EntityKind::Depot,
                EntityKind::Barracks,
                EntityKind::ObservationPost,
                EntityKind::TrainingCentre,
                EntityKind::TournamentGrounds,
                EntityKind::ProvenGrounds,
                EntityKind::ThreeDaoPavilion,
                EntityKind::TechniqueLibrary,
                EntityKind::Factory,
                EntityKind::EngineeringComplex,
                EntityKind::Steelworks,
                EntityKind::TankTrap,
                EntityKind::BarbedWire,
                EntityKind::SteelMine,
                EntityKind::PumpJack,
            ]
        );

        assert_eq!(
            building_def(EntityKind::ResourceDepot).unwrap().trains,
            RESOURCE_DEPOT_UNITS
        );
        let steel_mine = building_def(EntityKind::SteelMine).expect("steel mine definition");
        assert_eq!(
            (steel_mine.stats.cost_steel, steel_mine.stats.cost_oil),
            (0, 0)
        );
        assert_eq!(steel_mine.stats.hp, 37);
        assert_eq!(steel_mine.armor_class, ArmorClass::Small);
        assert_eq!(
            building_def(EntityKind::Barracks).unwrap().trains,
            BARRACKS_UNITS
        );
        assert_eq!(
            building_def(EntityKind::Factory).unwrap().trains,
            FACTORY_UNITS
        );
        assert_eq!(
            building_def(EntityKind::Steelworks).unwrap().trains,
            STEELWORKS_UNITS
        );
        assert_eq!(
            node_def(EntityKind::Steel).unwrap().amount,
            balance::STEEL_PATCH_AMOUNT
        );
        assert_eq!(
            node_def(EntityKind::Oil).unwrap().amount,
            balance::OIL_GEYSER_AMOUNT
        );
    }

    #[test]
    fn depot_and_barracks_hp_use_reduced_rounded_values() {
        let depot_hp = building_def(EntityKind::Depot).expect("depot def").stats.hp;
        let barracks_hp = building_def(EntityKind::Barracks)
            .expect("barracks def")
            .stats
            .hp;

        assert_eq!(depot_hp, 65);
        assert_eq!(barracks_hp, 98);
    }

    #[test]
    fn workers_move_at_tank_speed() {
        let worker_speed = unit_def(EntityKind::Worker)
            .expect("worker def")
            .stats
            .speed;
        let tank_speed = unit_def(EntityKind::Tank).expect("tank def").stats.speed;

        assert_eq!(worker_speed, tank_speed);
    }

    #[test]
    fn heavy_support_weapon_movement_speeds_match_balance() {
        let artillery_speed = unit_def(EntityKind::Artillery)
            .expect("artillery def")
            .stats
            .speed;
        let anti_tank_gun_speed = unit_def(EntityKind::AntiTankGun)
            .expect("anti-tank gun def")
            .stats
            .speed;

        assert_eq!(anti_tank_gun_speed, 1.7556);
        assert_eq!(artillery_speed, 1.6);
    }

    #[test]
    fn anti_tank_gun_uses_three_supply_and_125_tick_cooldown() {
        let stats = unit_def(EntityKind::AntiTankGun)
            .expect("anti-tank gun def")
            .stats;

        assert_eq!(stats.supply, 3);
        assert_eq!(stats.cooldown, 125);
    }

    #[test]
    fn rocket_launcher_uses_final_production_cost() {
        let stats = unit_def(EntityKind::RocketLauncher)
            .expect("rocket launcher def")
            .stats;

        assert_eq!((stats.cost_steel, stats.cost_oil), (225, 150));
    }

    #[test]
    fn artillery_and_command_car_use_raw_hp_without_special_armor() {
        let artillery = unit_def(EntityKind::Artillery).expect("artillery def");
        let command_car = unit_def(EntityKind::CommandCar).expect("command car def");

        assert_eq!(artillery.stats.hp, 200);
        assert_eq!(artillery.armor_class, ArmorClass::Small);
        assert_eq!(command_car.stats.hp, 150);
        assert_eq!(command_car.armor_class, ArmorClass::Small);
    }

    #[test]
    fn gun_works_uses_square_vehicle_tech_footprint() {
        let stats = building_def(EntityKind::Steelworks)
            .expect("gun works def")
            .stats;

        assert_eq!((stats.foot_w, stats.foot_h), (3, 3));
    }

    #[test]
    fn ordinary_buildings_except_observation_posts_grant_only_local_sight() {
        for building in BUILDINGS {
            if matches!(
                building.kind,
                EntityKind::HealingSeal
                    | EntityKind::TankTrap
                    | EntityKind::BarbedWire
                    | EntityKind::ObservationPost
            ) {
                continue;
            }
            assert_eq!(
                building.stats.sight_tiles, 1,
                "{:?} should grant one-tile local sight",
                building.kind
            );
        }
    }

    #[test]
    fn tank_trap_uses_active_obstacle_stats() {
        let def = building_def(EntityKind::TankTrap).expect("tank trap def");

        assert_eq!(def.stats.hp, 72);
        assert_eq!(def.stats.sight_tiles, 0);
        assert_eq!((def.stats.cost_steel, def.stats.cost_oil), (5, 0));
        assert_eq!((def.stats.foot_w, def.stats.foot_h), (1, 1));
        assert_eq!(def.stats.build_ticks, balance::TICK_HZ * 4);
        assert_eq!(def.armor_class, ArmorClass::Armored);
        assert_eq!(def.weapon, WeaponClass::None);
        assert!(def.trains.is_empty());
        assert_eq!(def.build_requires, TRAINING_CENTRE_REQUIRED);
    }

    #[test]
    fn pump_jack_uses_manual_construction_stats() {
        let def = building_def(EntityKind::PumpJack).expect("pump jack def");

        assert_eq!(def.stats.hp, 56);
        assert_eq!(def.stats.sight_tiles, 1);
        assert_eq!((def.stats.cost_steel, def.stats.cost_oil), (150, 0));
        assert_eq!((def.stats.foot_w, def.stats.foot_h), (1, 1));
        assert_eq!(def.stats.build_ticks, balance::TICK_HZ * 10);
        assert_eq!(def.armor_class, ArmorClass::Small);
        assert_eq!(def.weapon, WeaponClass::None);
        assert!(def.trains.is_empty());
        assert!(def.build_requires.is_empty());
    }

    #[test]
    fn engineering_complex_uses_requested_independent_stats() {
        let stats = building_def(EntityKind::EngineeringComplex)
            .expect("engineering complex def")
            .stats;

        assert_eq!(stats.hp, 98);
        assert_eq!((stats.cost_steel, stats.cost_oil), (100, 100));
        assert_eq!((stats.foot_w, stats.foot_h), (3, 3));
        assert_eq!(stats.build_ticks, balance::TICK_HZ * 15);
    }
}
