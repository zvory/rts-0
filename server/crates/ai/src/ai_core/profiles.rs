use rts_sim::game::entity::EntityKind;
use rts_sim::game::upgrade::UpgradeKind;
use serde::Serialize;

mod ai_2_1_pre_third_base;
mod pressure;
pub(crate) use pressure::{PRESSURE, PRESSURE_AI_ID};
mod jeffs_ai;
mod jeffs_ai_chat_start;
mod turtle;
pub(crate) use ai_2_1_pre_third_base::{AI_2_1_PRE_THIRD_BASE, AI_2_1_PRE_THIRD_BASE_ID};

pub(crate) use self::jeffs_ai::{
    JEFFS_AI, JEFFS_AI_BETA, JEFFS_AI_BETA_ID, JEFFS_AI_ID, JEFFS_AI_PRE_DEFENSE_ENVELOPE,
    JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID, JEFFS_AI_PRE_EARLY_NATURAL, JEFFS_AI_PRE_EARLY_NATURAL_ID,
    JEFFS_AI_PRE_FAST_NATURAL, JEFFS_AI_PRE_FAST_NATURAL_ID, JEFFS_AI_PRE_GUARD_HANDOFF,
    JEFFS_AI_PRE_GUARD_HANDOFF_ID, JEFFS_AI_PRE_HELD_SITE, JEFFS_AI_PRE_HELD_SITE_ID,
    JEFFS_AI_PRE_OPENING_RUSH, JEFFS_AI_PRE_OPENING_RUSH_ID, JEFFS_AI_PRE_RIFLE_COVERAGE,
    JEFFS_AI_PRE_RIFLE_COVERAGE_ID, JEFFS_AI_PRE_SAFE_BASES, JEFFS_AI_PRE_SAFE_BASES_ID,
    JEFFS_AI_PRE_SPEND_PLAN, JEFFS_AI_PRE_SPEND_PLAN_ID, JEFFS_AI_PRE_TANK_CATCHUP,
    JEFFS_AI_PRE_TANK_CATCHUP_ID, JEFFS_AI_PRE_TANK_MICRO, JEFFS_AI_PRE_TANK_MICRO_ID,
    JEFFS_AI_PRE_THIRD_PRESSURE, JEFFS_AI_PRE_THIRD_PRESSURE_ID, JEFFS_AI_V1_1, JEFFS_AI_V1_1_ID,
};
pub(crate) use self::jeffs_ai_chat_start::{JEFFS_AI_CHAT_START, JEFFS_AI_CHAT_START_ID};
pub(crate) use self::turtle::AI_TURTLE;

/// Canonical identities are also the only accepted persisted/profile-selection ids.
pub(crate) const AI_2_1_ID: &str = "ai_2_1";
pub(crate) const AI_TURTLE_ID: &str = "ai_turtle";

const FRONTAL_COHORT_TICKS: u32 = 3_600;
const AI_2_1_TANK_PRESSURE_FLOAT_THRESHOLD: ResourceFloatThreshold = ResourceFloatThreshold {
    steel: 275,
    oil: 100,
};
const AI_2_1_SECOND_FACTORY_FLOAT_THRESHOLD: ResourceFloatThreshold = ResourceFloatThreshold {
    steel: 500,
    oil: 325,
};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct AiProfile {
    pub(crate) id: &'static str,
    pub(crate) workers: WorkerPolicy,
    pub(crate) buildings: BuildingPolicy,
    pub(crate) extra_factories: Option<ExtraFactoryPolicy>,
    pub(crate) surplus_steel_production: Option<SurplusSteelProductionPolicy>,
    pub(crate) production: ProductionPolicy,
    pub(crate) upgrade_priorities: &'static [UpgradeKind],
    pub(crate) attack: AttackPolicy,
    pub(crate) resources: ResourcePolicy,
    pub(crate) expansion: Option<ExpansionPolicy>,
    /// Expansion after its required building completes, before additional factories.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) production_expansion: Option<ExpansionPolicy>,
    pub(crate) defensive_machine_gunners: Option<DefensiveMachineGunnerPolicy>,
    pub(crate) turtle_defense: Option<TurtleDefensePolicy>,
    pub(crate) frontal_wave: FrontalWavePolicy,
    pub(crate) expansion_containment: Option<ExpansionContainmentPolicy>,
    pub(crate) home_anti_tank: Option<HomeAntiTankPolicy>,
    pub(crate) tech_transition: Option<TechTransitionPolicy>,
    pub(crate) fast_tank_timing: Option<FastTankTimingPolicy>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct FastTankTimingPolicy {
    pub(crate) workers_before_barracks: usize,
    pub(crate) pump_jacks_before_barracks: usize,
    pub(crate) tanks_before_scout_car: usize,
    pub(crate) scout_car_target: usize,
    pub(crate) tanks_before_optional_upgrades: usize,
    pub(crate) optional_upgrades: &'static [UpgradeKind],
    pub(crate) preserve_during_defensive_panic: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct WorkerPolicy {
    pub(crate) steel_saturation_fraction: Ratio,
    pub(crate) steel_worker_cap: Option<usize>,
    pub(crate) extra_oil_workers: usize,
    pub(crate) extra_builder_workers: usize,
    pub(crate) train_workers_for_oil: bool,
    pub(crate) reuse_idle_before_training: bool,
}

impl WorkerPolicy {
    pub(crate) fn target_steel_workers(self, main_base_steel_saturation: usize) -> usize {
        let mut target = self
            .steel_saturation_fraction
            .apply_ceil(main_base_steel_saturation);
        if let Some(cap) = self.steel_worker_cap {
            target = target.min(cap);
        }
        target
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Ratio {
    numerator: usize,
    denominator: usize,
}

impl Ratio {
    pub(crate) const fn new(numerator: usize, denominator: usize) -> Self {
        Self {
            numerator,
            denominator,
        }
    }

    pub(crate) fn apply_ceil(self, value: usize) -> usize {
        if self.denominator == 0 {
            return value;
        }
        value
            .saturating_mul(self.numerator)
            .saturating_add(self.denominator - 1)
            / self.denominator
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct BuildingPolicy {
    pub(crate) barracks_curve: BarracksCurve,
    pub(crate) factory_target: usize,
    pub(crate) required_tech_path: &'static [EntityKind],
    pub(crate) max_pending_per_kind: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ExtraFactoryPolicy {
    pub(crate) target_count: usize,
    pub(crate) minimum_units: usize,
    pub(crate) prerequisite_unit: EntityKind,
    pub(crate) resource_float: ResourceFloatThreshold,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct SurplusSteelProductionPolicy {
    pub(crate) reserve: u32,
    pub(crate) unit: EntityKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ExpansionPolicy {
    pub(crate) target_resource_depots: usize,
    pub(crate) required_complete_building: EntityKind,
    pub(crate) defensive_unit: EntityKind,
    pub(crate) defensive_unit_count: usize,
    pub(crate) pre_expansion_steel_worker_cap: usize,
    pub(crate) post_expansion_steel_worker_cap: Option<usize>,
    pub(crate) search_radius_tiles: i32,
    pub(crate) trigger_steel: u32,
    pub(crate) trigger_supply_used: u32,
    pub(crate) blocks_tech_path: bool,
    pub(crate) oil_before_steel_in_expansion: bool,
    pub(crate) remote_worker_assignment_fallback: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct BarracksCurve {
    pub(crate) before_steel_saturation: usize,
    pub(crate) after_steel_saturation: usize,
    pub(crate) banked_steel_threshold: u32,
    pub(crate) banked_steel_step: u32,
    pub(crate) max: usize,
}

impl BarracksCurve {
    pub(crate) fn target(
        self,
        steel: u32,
        worker_count: usize,
        target_steel_workers: usize,
    ) -> usize {
        let base = if worker_count >= target_steel_workers {
            self.after_steel_saturation
        } else {
            self.before_steel_saturation
        };
        let extra = if self.banked_steel_step == 0 {
            0
        } else {
            steel
                .checked_sub(self.banked_steel_threshold + 1)
                .map(|over| 1 + (over / self.banked_steel_step) as usize)
                .unwrap_or(0)
        };
        base.saturating_add(extra).min(self.max)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ProductionPolicy {
    pub(crate) queue_depth: usize,
    pub(crate) unit_priorities: &'static [EntityKind],
    pub(crate) save_for_first_tech_unit: Option<EntityKind>,
    pub(crate) balance_unit_priorities: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct AttackPolicy {
    pub(crate) first_attack_size: usize,
    pub(crate) wave_growth: usize,
    pub(crate) regroup_reset_ticks: u32,
    pub(crate) reissue_cadence_ticks: u32,
    pub(crate) stage_distance_tiles: f32,
    pub(crate) unit_kinds: &'static [EntityKind],
    pub(crate) required_unit: Option<EntityKind>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct DefensiveMachineGunnerPolicy {
    pub(crate) target_count: usize,
    pub(crate) perimeter_distance_tiles: f32,
    pub(crate) lateral_spacing_tiles: f32,
    pub(crate) replacement_health_percent: Option<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct TurtleDefensePolicy {
    pub(crate) max_chokes: usize,
    pub(crate) anti_tank_back_tiles: f32,
    pub(crate) opening_riflemen: usize,
    pub(crate) support_barracks_target: usize,
    pub(crate) gun_works_target: usize,
    pub(crate) gun_works_resource_float: ResourceFloatThreshold,
    pub(crate) main_machine_gunner_target: usize,
    pub(crate) machine_gunner_target_chokes: usize,
    pub(crate) machine_gunners_per_choke: usize,
    pub(crate) machine_gunner_slot_gap_tiles: f32,
    pub(crate) slot_gap_tiles: f32,
    pub(crate) anti_tank_kinds: &'static [EntityKind],
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub(crate) struct FrontalWavePolicy {
    pub(crate) exclude_launched_ticks: Option<u32>,
    pub(crate) line_staging: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct ExpansionContainmentPolicy {
    pub(crate) tank_standoff_tiles: f32,
    pub(crate) scout_trailing_tiles: f32,
    pub(crate) scout_forward_tiles: f32,
    pub(crate) flank_tiles: f32,
    pub(crate) contact_stop_tiles: f32,
    pub(crate) minimum_tanks_to_continue: usize,
    pub(crate) recovery_tanks_to_continue: usize,
    pub(crate) additional_tanks_per_repush: usize,
    pub(crate) repush_regroup_radius_tiles: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct HomeAntiTankPolicy {
    pub(crate) defensive_tanks: usize,
    pub(crate) target_guns: usize,
    pub(crate) anti_tank_position_tiles: f32,
    pub(crate) machine_gunner_screen_tiles: f32,
    pub(crate) lateral_spacing_tiles: f32,
}

impl FrontalWavePolicy {
    pub(crate) const DEFAULT: Self = Self {
        exclude_launched_ticks: None,
        line_staging: false,
    };
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct TechTransitionPolicy {
    pub(crate) resource_float: ResourceFloatThreshold,
    pub(crate) required_tech_path: &'static [EntityKind],
    pub(crate) production: ProductionPolicy,
    pub(crate) attack: AttackPolicy,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ResourceFloatThreshold {
    pub(crate) steel: u32,
    pub(crate) oil: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ResourcePolicy {
    pub(crate) oil_after_steel_workers: usize,
    pub(crate) tank_adaptive: Option<TankResourcePolicy>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct TankResourcePolicy {
    pub(crate) max_oil_workers: usize,
    pub(crate) oil_workers_per_factory: usize,
    pub(crate) deficit_response_workers: usize,
}

const RIFLE_ONLY: [EntityKind; 1] = [EntityKind::Rifleman];
const TANK_AND_RIFLE: [EntityKind; 2] = [EntityKind::Tank, EntityKind::Rifleman];
const NO_UPGRADES: [UpgradeKind; 0] = [];
const BASE_TECH_PATH: [EntityKind; 1] = [EntityKind::Barracks];
const TANK_TECH_PATH: [EntityKind; 4] = [
    EntityKind::Barracks,
    EntityKind::TrainingCentre,
    EntityKind::EngineeringComplex,
    EntityKind::Factory,
];

/// The promoted pressure profile, expanding to three bases before its second Factory.
pub(crate) static AI_2_1: AiProfile = AiProfile {
    id: AI_2_1_ID,
    workers: WorkerPolicy {
        steel_saturation_fraction: Ratio::new(1, 1),
        steel_worker_cap: None,
        extra_oil_workers: 12,
        extra_builder_workers: 0,
        train_workers_for_oil: true,
        reuse_idle_before_training: false,
    },
    buildings: BuildingPolicy {
        barracks_curve: BarracksCurve {
            before_steel_saturation: 1,
            after_steel_saturation: 1,
            banked_steel_threshold: 0,
            banked_steel_step: 0,
            max: 1,
        },
        factory_target: 1,
        required_tech_path: &BASE_TECH_PATH,
        max_pending_per_kind: 1,
    },
    extra_factories: Some(ExtraFactoryPolicy {
        target_count: 2,
        minimum_units: 0,
        prerequisite_unit: EntityKind::Tank,
        resource_float: AI_2_1_SECOND_FACTORY_FLOAT_THRESHOLD,
    }),
    surplus_steel_production: None,
    production: ProductionPolicy {
        queue_depth: 2,
        unit_priorities: &RIFLE_ONLY,
        save_for_first_tech_unit: None,
        balance_unit_priorities: false,
    },
    upgrade_priorities: &NO_UPGRADES,
    attack: AttackPolicy {
        first_attack_size: 4,
        wave_growth: 2,
        regroup_reset_ticks: 480,
        reissue_cadence_ticks: 120,
        stage_distance_tiles: 8.0,
        unit_kinds: &RIFLE_ONLY,
        required_unit: None,
    },
    resources: ResourcePolicy {
        oil_after_steel_workers: 5,
        tank_adaptive: Some(TankResourcePolicy {
            max_oil_workers: 12,
            oil_workers_per_factory: 6,
            deficit_response_workers: 2,
        }),
    },
    production_expansion: Some(ExpansionPolicy {
        target_resource_depots: 3,
        required_complete_building: EntityKind::Factory,
        defensive_unit: EntityKind::Rifleman,
        defensive_unit_count: 0,
        pre_expansion_steel_worker_cap: 18,
        post_expansion_steel_worker_cap: None,
        search_radius_tiles: 6,
        trigger_steel: 350,
        trigger_supply_used: 30,
        blocks_tech_path: false,
        oil_before_steel_in_expansion: true,
        remote_worker_assignment_fallback: true,
    }),
    expansion: Some(ExpansionPolicy {
        target_resource_depots: 2,
        required_complete_building: EntityKind::TrainingCentre,
        defensive_unit: EntityKind::Rifleman,
        defensive_unit_count: 4,
        pre_expansion_steel_worker_cap: 18,
        post_expansion_steel_worker_cap: Some(36),
        search_radius_tiles: 6,
        trigger_steel: 350,
        trigger_supply_used: 30,
        blocks_tech_path: false,
        oil_before_steel_in_expansion: true,
        remote_worker_assignment_fallback: true,
    }),
    defensive_machine_gunners: Some(DefensiveMachineGunnerPolicy {
        target_count: 4,
        perimeter_distance_tiles: 20.0,
        lateral_spacing_tiles: 1.5,
        replacement_health_percent: None,
    }),
    turtle_defense: None,
    frontal_wave: FrontalWavePolicy {
        exclude_launched_ticks: Some(FRONTAL_COHORT_TICKS),
        line_staging: true,
    },
    expansion_containment: None,
    home_anti_tank: None,
    tech_transition: Some(TechTransitionPolicy {
        resource_float: AI_2_1_TANK_PRESSURE_FLOAT_THRESHOLD,
        required_tech_path: &TANK_TECH_PATH,
        production: ProductionPolicy {
            queue_depth: 3,
            unit_priorities: &TANK_AND_RIFLE,
            save_for_first_tech_unit: None,
            balance_unit_priorities: false,
        },
        attack: AttackPolicy {
            first_attack_size: 2,
            wave_growth: 1,
            regroup_reset_ticks: 480,
            reissue_cadence_ticks: 120,
            stage_distance_tiles: 8.0,
            unit_kinds: &TANK_AND_RIFLE,
            required_unit: None,
        },
    }),
    fast_tank_timing: None,
};

/// Canonical profiles that must be complete for live play and profile manifests.
/// The frozen chat-start snapshot remains addressable by id for internal comparisons,
/// but must not weaken the completeness contract for the active Jeff profile.
pub(crate) fn required_profiles() -> [&'static AiProfile; 4] {
    [&AI_2_1, &JEFFS_AI, &AI_TURTLE, &PRESSURE]
}

pub(crate) fn profile_by_id(id: &str) -> Option<&'static AiProfile> {
    if id == AI_2_1_PRE_THIRD_BASE_ID {
        return Some(&AI_2_1_PRE_THIRD_BASE);
    }
    if id == JEFFS_AI_BETA_ID {
        return Some(&JEFFS_AI_BETA);
    }
    if id == JEFFS_AI_V1_1_ID {
        return Some(&JEFFS_AI_V1_1);
    }
    if id == JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID {
        return Some(&JEFFS_AI_PRE_DEFENSE_ENVELOPE);
    }
    if id == JEFFS_AI_PRE_RIFLE_COVERAGE_ID {
        return Some(&JEFFS_AI_PRE_RIFLE_COVERAGE);
    }
    if id == JEFFS_AI_PRE_TANK_CATCHUP_ID {
        return Some(&JEFFS_AI_PRE_TANK_CATCHUP);
    }
    if id == JEFFS_AI_PRE_OPENING_RUSH_ID {
        return Some(&JEFFS_AI_PRE_OPENING_RUSH);
    }
    if id == JEFFS_AI_PRE_TANK_MICRO_ID {
        return Some(&JEFFS_AI_PRE_TANK_MICRO);
    }
    if id == JEFFS_AI_PRE_GUARD_HANDOFF_ID {
        return Some(&JEFFS_AI_PRE_GUARD_HANDOFF);
    }
    if id == JEFFS_AI_PRE_THIRD_PRESSURE_ID {
        return Some(&JEFFS_AI_PRE_THIRD_PRESSURE);
    }
    if id == JEFFS_AI_PRE_SAFE_BASES_ID {
        return Some(&JEFFS_AI_PRE_SAFE_BASES);
    }
    if id == JEFFS_AI_PRE_HELD_SITE_ID {
        return Some(&JEFFS_AI_PRE_HELD_SITE);
    }
    if id == JEFFS_AI_PRE_EARLY_NATURAL_ID {
        return Some(&JEFFS_AI_PRE_EARLY_NATURAL);
    }
    if id == JEFFS_AI_PRE_FAST_NATURAL_ID {
        return Some(&JEFFS_AI_PRE_FAST_NATURAL);
    }
    if id == JEFFS_AI_PRE_SPEND_PLAN_ID {
        return Some(&JEFFS_AI_PRE_SPEND_PLAN);
    }
    if id == JEFFS_AI_CHAT_START_ID {
        return Some(&JEFFS_AI_CHAT_START);
    }
    required_profiles()
        .into_iter()
        .find(|profile| profile.id == id)
}

pub(crate) fn is_jeffs_ai_profile(id: &str) -> bool {
    matches!(
        id,
        JEFFS_AI_ID
            | JEFFS_AI_V1_1_ID
            | JEFFS_AI_BETA_ID
            | JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID
            | JEFFS_AI_PRE_RIFLE_COVERAGE_ID
            | JEFFS_AI_PRE_TANK_CATCHUP_ID
            | JEFFS_AI_PRE_OPENING_RUSH_ID
            | JEFFS_AI_PRE_TANK_MICRO_ID
            | JEFFS_AI_PRE_GUARD_HANDOFF_ID
            | JEFFS_AI_PRE_THIRD_PRESSURE_ID
            | JEFFS_AI_PRE_SAFE_BASES_ID
            | JEFFS_AI_PRE_HELD_SITE_ID
            | JEFFS_AI_PRE_EARLY_NATURAL_ID
            | JEFFS_AI_PRE_FAST_NATURAL_ID
            | JEFFS_AI_PRE_SPEND_PLAN_ID
    )
}

/// Profiles running the current Jeff policy. A comparison freeze taken from the current Jeff
/// belongs here so it keeps every existing current-Jeff behavior and differs only where the
/// change under test branches on its own id. Older freezes deliberately stay outside this set.
pub(crate) fn uses_current_jeffs_ai_policy(id: &str) -> bool {
    matches!(
        id,
        JEFFS_AI_ID
            | JEFFS_AI_V1_1_ID
            | JEFFS_AI_PRE_TANK_CATCHUP_ID
            | JEFFS_AI_PRE_OPENING_RUSH_ID
            | JEFFS_AI_PRE_TANK_MICRO_ID
            | JEFFS_AI_PRE_GUARD_HANDOFF_ID
            | JEFFS_AI_PRE_THIRD_PRESSURE_ID
            | JEFFS_AI_PRE_SAFE_BASES_ID
            | JEFFS_AI_PRE_HELD_SITE_ID
            | JEFFS_AI_PRE_EARLY_NATURAL_ID
            | JEFFS_AI_PRE_FAST_NATURAL_ID
            | JEFFS_AI_PRE_SPEND_PLAN_ID
    )
}

/// Profiles running every live-Jeff behavior: the live Jeff and its newest comparison freeze. The
/// change under test branches on `JEFFS_AI_ID` alone, so the freeze plays exactly as the live Jeff
/// did just before it. When a new freeze is taken, it replaces the old one here.
pub(crate) fn runs_live_jeff(id: &str) -> bool {
    matches!(
        id,
        JEFFS_AI_ID | JEFFS_AI_V1_1_ID | JEFFS_AI_PRE_SPEND_PLAN_ID
    )
}

/// The live Jeff bots, Jeff's AI V1.0 (`jeffs_ai`) and V1.1: what only the live Jeff did, both do.
pub(crate) fn is_live_jeff(id: &str) -> bool {
    matches!(id, JEFFS_AI_ID | JEFFS_AI_V1_1_ID)
}

/// The V1.1 features Jeff's AI plays with: the set behind its best fresh-seed bench on beta
/// faa132b75 (2026-11-25, 12 maps x seeds 5-9 x both sides; vs Pressure AI 65-12-41, vs Rush AI
/// 94-3-13), plus the late Panzerfaust pack (`pfpack` .. `pfpush`, `jeff_v1_1::faust_pack`) and the
/// natural's gun defense against early Machine Gunner pushes (`natguns`, `jeff_v1_1::nat_guns`),
/// the drop of repeated holds that change nothing (`dedupe`, `live::dedupe`), and the first push as
/// most of the army (`masspush`, `jeff_v1_1::mass_push`: vs Eco AI 80-19-21 -> 98-4-18, Pressure AI
/// +0.08, Rush AI -0.01 on main 77df9d1df), and the Scout Car meeting and leading the launched push
/// with care (`scoutmeet`, `scoutcare`, `meetonly`, `jeff_v1_1::scout`: it leads 53% of the launched
/// push's decisions, was 19%; vs Eco AI -0.004, Pressure AI -0.025, Rush AI +0.014, all noise, on
/// main 3a0f79060), and the base-3 escort waiting for a second Tank and taking the newer one
/// (`escort2`, `e2new`, `jeff_v1_1::third_base::escort`: Meth at 150 Oil let Pressure AI's first
/// wave take The River's natural while the only Tank escorted base 3; River vs Pressure AI
/// 0.20 -> 1.00, all opponents +0.046 uncapped / +0.021 under the 200 APM cap, on main d5a8fc9b2),
/// and a push that falls back keeping clear of the micros and facing the threat (`fbkeep`,
/// `fbface`, `jeff_v1_1::fb_face`: the micros had taken the fallen Tanks back on the same tick, so
/// they stood where they fell and were shot in the rear; vs Eco AI +0.131 and +0.100 on two
/// 80-game screens, +0.100 uncapped, Pressure AI -0.032 / +0.033, Rush AI unchanged, on main
/// 04c7568ab).
/// Schone Tage's push leaves the third-base hold once home has been quiet (`squiet`, `spassive`,
/// `jeff_v1_1::south_route`), and the enemy main counts as gone only to a unit that would see it
/// (`mainsee`, `frontal`, every map): 100 fresh Schone Tage pairs +0.050 ± 0.025 under the APM cap
/// (Rush AI +0.087, Eco AI +0.037, Pressure AI unchanged; 13 results better, 4 worse); 11 other maps
/// no result changed in 264 pairs. The main counts as gone only with its tile in view as well
/// (`mainvis`, `frontal`): a unit in range had taken it for gone past buildings that hid it.
/// The natural's gun line falls back to the main once it has lost 3 guns with no Depot down at the
/// natural (`ngfall`, `jeff_v1_1::nat_guns`): The River vs Rush AI, where the line fired, 9-7 -> 14-2
/// (+0.31 +- 0.15) on main 7014015ab; every other game where it fired played the same.
/// On Schone Tage the mass push keeps the usual home Tanks (`mpschone`, `jeff_v1_1::mass_push`):
/// Pressure AI there 19-17-4 -> 40-0-0 over s80-99 both sides; Rush AI there -0.117 +- 0.066.
/// Base 3's escort waits for a second Tank (`escort2`) only where the natural stands on the enemy's
/// way in (`e2route`, `jeff_v1_1::third_base`): on Doppelganger the escort that had waited walked
/// into Pressure AI's 4:40 raid; 164 pairs on main c87cb7ca8 +0.088 +- 0.025 (Pressure AI +0.203,
/// 14 better, none worse; Eco AI +0.029, 4 better, 2 worse; Rush AI unchanged).
/// A raid on the main is answered there: the natural's gun line comes home to a raid of 3+ on the
/// main (`ngmain`, `jeff_v1_1::nat_guns`), a gun walking at the main by 2:45 fires the line in front
/// of the main (`nghome`), and raid defense fights a raid within 14 tiles of the main whenever it
/// kills all of it (`rdmain`, `defense::raid`): Rush AI 45-22-1 -> 63-4-1 over 68 games (18 better,
/// none worse; Afrika, Chokes, Crossroads and The River main kills at 3:20-4:00), Pressure and Eco
/// AI level. On Schone Tage only (`nmschone`), a natural held by the enemy 30 s past due is given up
/// for another site (`natmove`, `expansion_security`): Schone vs Rush AI s80-89 both sides 9-6-5 ->
/// 12-4-4, fresh seeds 12-9-3 -> 16-7-1; on The River it lost 5 of 20.
/// Base 3's escort Tank walks behind its Riflemen, not alone to a far post (`esctank`,
/// `jeff_v1_1::third_base`): 80 games on the 35607bd2f beta +0.056 +- 0.042 (Pressure AI on Chokes
/// 17-2-1 -> 20-0-0, Rush AI on Chokes 8-2 -> 10-0, Tanks lost 8.1 -> 6.4 a game; Crossroads vs
/// Pressure AI 2 better, 4 worse). With no extractor in sight the Meth raid makes for the enemy
/// main's far field, where its Engineers now start (`raidrear`, `jeff_v1_1::meth_strike`): 95 games
/// +0.032 +- 0.028, Wald des Todes vs Pressure AI 5-15 -> 10-10 (5 better, none worse), Eco AI 2 worse.
/// A raid on the main with the main's Depot the last one standing is fought at once (`rdlast`,
/// `defense::raid`): Rush AI on 6 maps, 48 games +0.083 +- 0.040 (4 better, none worse). Fighters
/// seen holding the natural keep it unsecured for 60 s after they were last seen (`natquiet`,
/// `expansion_security`): The River vs Rush AI as player 2 lost 4 of 7 when the Depot went down in
/// the gap. A push holding on contact closes in on the enemy that stopped it while 2x ahead on value
/// (`pushclose`, `jeff_v1_1::push`): 13 Pressure AI losses +0.154 +- 0.104. The Meth raid's
/// Riflemen walk in on a target they have no clear shot at (`fightlos`, `meth_strike`): Wald des
/// Todes vs Pressure AI, the raid kills 4 Riflemen instead of 2. Together on the 28 games they changed
/// over 720 (beta dc7a1f19c): +0.196 +- 0.074, 6 better, none worse.
/// Once every living enemy's main is gone and the enemy army is spent (or Jeff is 4x ahead), every
/// Tank but the home guards hunts the remaining buildings across the map (`sweep`,
/// `jeff_v1_1::sweep`; `swratio=4` in `JEFF_V1_1_LINE`). With the match rule a human plays by (every
/// building must fall), 144 games on the aa3780f94 beta: 124-14-6 -> 136-2-6 (W-D-L), only draws
/// turned to wins; with the first-main rule the bench plays by, 72 games, the same results.
/// Every other V1.1 switch stays off.
const JEFF_V1_1_FEATURES: &str = "meth,earlyrifles,factoryfirst,natforward,natsupport,tankcharge,\
surplus,committed,tankraid,scout,smokecover,raidcar,raidwindow,deny,tankplus,base3,tug,tug2,mghome,\
push,rifleline,opening4,methstrike,scoutsafe,upgradebank,nomg,riflenat,depot4,facwait,tcrifles,\
nearnat,keephome,tankgroup,strikebig,goin,wideline,southroute,natsiege,marchorders,marchstrike,\
thirdguard,noschoneraid,southhold,keepspotter,natclear,resume,spareworker,keepguards,raidodds,\
ncskipguards,sitewalk,stations,pushstation,wayhalf,riflestations,natseat,siteclear,openfight,\
breakout,mainfront,rebuild,ncbreak,siteretry,mirror,skipmid,raidcamp,raidfight,fieldgate,mm,\
standfire,pumpfirst,entafter,pfpack,pfscreen,pflate,pfready,pffill,pfsafe,pfwave,pfpush,natguns,\
dedupe,masspush,scoutmeet,scoutcare,meetonly,escort2,e2new,trapdrive,fbkeep,fbface,\
mainsee,squiet,spassive,mainvis,ngfall,mpschone,e2route,ngmain,rdmain,nghome,natmove,nmschone,\
esctank,raidrear,rdlast,natquiet,pushclose,fightlos,chargeesc,chargekeep,tankexit,sweep";
/// The Tank line's numbers Jeff's AI plays with (`jeff_v1_1::front_line`), and `swratio=4`: the
/// `sweep` also starts, the enemy main gone, while Jeff's army is worth 4x the enemy army it remembers.
const JEFF_V1_1_LINE: &str = "shape=2,spacing=8,swratio=4";
/// The matchup micro's tuning Jeff's AI plays with (`jeff_v1_1::matchup`, the `mm` feature), over
/// its defaults. Local testing may replace it with `JEFF_V11_MM`. `atblind=4`: a parked Tank hit hard
/// by something it cannot answer (an AT gun or a Tank out of sight) backs off. While Jeff's army is
/// worth 12,000 and 3x the enemy army it remembers (`stallmin`, `stallr`), a unit the micro has held
/// 15 s with no fight about it is let go (`stall=450`) and a Tank wedged 20 s steps aside
/// (`unjam=600`): 22 push Tanks had stood across a lake from Machine Gunners in forest to the cap.
pub(crate) const JEFF_V1_1_MM: &str =
    "sm=0,fmin=0,fst=0,siege=12,gather=8,join=12,tb=16,jh=8,atblind=4,stall=450,stallr=3,stallmin=12000,unjam=600";

/// Whether a V1.1 feature is off: not in `JEFF_V1_1_FEATURES`. Local ablation testing may replace
/// that set with `JEFF_V11_ONLY` and turn features off with `JEFF_V11_OFF`. Unit tests check each
/// feature on its own, so under test every feature is on unless those variables say otherwise.
pub(crate) fn jeff_v1_1_feature_off(feature: &str) -> bool {
    type Lists = (Vec<String>, Option<Vec<String>>);
    static LISTS: std::sync::OnceLock<Lists> = std::sync::OnceLock::new();
    let (off, only) = LISTS.get_or_init(|| {
        let split = |value: &str| value.split(',').map(str::to_string).collect::<Vec<_>>();
        (
            std::env::var("JEFF_V11_OFF")
                .ok()
                .map(|value| split(&value))
                .unwrap_or_default(),
            std::env::var("JEFF_V11_ONLY")
                .ok()
                .or_else(|| (!cfg!(test)).then(|| JEFF_V1_1_FEATURES.to_string()))
                .map(|value| split(&value)),
        )
    });
    #[cfg(test)]
    if TEST_FEATURES_OFF.with(|off| off.borrow().contains(&feature)) {
        return true;
    }
    off.iter().any(|name| name == feature)
        || only
            .as_ref()
            .is_some_and(|only| !only.iter().any(|name| name == feature))
}

#[cfg(test)]
thread_local! {
    static TEST_FEATURES_OFF: std::cell::RefCell<Vec<&'static str>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

/// Runs `check` with the named V1.1 features off on this thread (unit tests only).
#[cfg(test)]
pub(crate) fn with_jeff_v1_1_features_off<R>(
    features: &[&'static str],
    check: impl FnOnce() -> R,
) -> R {
    TEST_FEATURES_OFF.with(|off| off.borrow_mut().extend_from_slice(features));
    let result = check();
    TEST_FEATURES_OFF.with(|off| off.borrow_mut().clear());
    result
}

/// The Tank line's numbers (`JEFF_V1_1_LINE`; local testing may set `JEFF_V11_LINE`, e.g.
/// `shape=2,spacing=8,reserve=2,cover=2`).
pub(crate) fn jeff_v1_1_param(name: &str) -> Option<f32> {
    static PARAMS: std::sync::OnceLock<Vec<(String, f32)>> = std::sync::OnceLock::new();
    PARAMS
        .get_or_init(|| {
            std::env::var("JEFF_V11_LINE")
                .unwrap_or_else(|_| JEFF_V1_1_LINE.to_string())
                .split(',')
                .filter_map(|pair| {
                    let (key, value) = pair.split_once('=')?;
                    Some((key.trim().to_string(), value.trim().parse().ok()?))
                })
                .collect()
        })
        .iter()
        .find(|(key, _)| key == name)
        .map(|(_, value)| *value)
}

/// Jeff's AI V1.1 alone: every change V1.1 makes over V1.0 branches here.
pub(crate) fn is_jeff_v1_1(id: &str) -> bool {
    id == JEFFS_AI_V1_1_ID
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_profile_ids_are_canonical_and_deterministic() {
        assert_eq!(
            required_profiles().map(|profile| profile.id),
            [AI_2_1_ID, JEFFS_AI_ID, AI_TURTLE_ID, PRESSURE_AI_ID]
        );
        assert_eq!(profile_by_id(AI_2_1_ID).unwrap().id, AI_2_1_ID);
        assert_eq!(profile_by_id(AI_TURTLE_ID).unwrap().id, AI_TURTLE_ID);
        assert_eq!(
            profile_by_id(JEFFS_AI_BETA_ID).unwrap().id,
            JEFFS_AI_BETA_ID
        );
        assert_eq!(
            profile_by_id(JEFFS_AI_CHAT_START_ID).unwrap().id,
            JEFFS_AI_CHAT_START_ID
        );
        assert_eq!(
            profile_by_id(JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID).unwrap().id,
            JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID
        );
        assert_eq!(
            profile_by_id(JEFFS_AI_PRE_RIFLE_COVERAGE_ID).unwrap().id,
            JEFFS_AI_PRE_RIFLE_COVERAGE_ID
        );
        assert_eq!(
            profile_by_id(JEFFS_AI_PRE_TANK_CATCHUP_ID).unwrap().id,
            JEFFS_AI_PRE_TANK_CATCHUP_ID
        );
        assert!(is_jeffs_ai_profile(JEFFS_AI_ID));
        assert!(is_jeffs_ai_profile(JEFFS_AI_BETA_ID));
        assert!(is_jeffs_ai_profile(JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID));
        assert!(is_jeffs_ai_profile(JEFFS_AI_PRE_RIFLE_COVERAGE_ID));
        assert!(is_jeffs_ai_profile(JEFFS_AI_PRE_TANK_CATCHUP_ID));
        assert!(uses_current_jeffs_ai_policy(JEFFS_AI_ID));
        assert!(uses_current_jeffs_ai_policy(JEFFS_AI_PRE_TANK_CATCHUP_ID));
        assert_eq!(
            profile_by_id(JEFFS_AI_PRE_OPENING_RUSH_ID).unwrap().id,
            JEFFS_AI_PRE_OPENING_RUSH_ID
        );
        assert!(is_jeffs_ai_profile(JEFFS_AI_PRE_OPENING_RUSH_ID));
        assert!(uses_current_jeffs_ai_policy(JEFFS_AI_PRE_OPENING_RUSH_ID));
        assert!(!uses_current_jeffs_ai_policy(JEFFS_AI_BETA_ID));
        assert!(!uses_current_jeffs_ai_policy(
            JEFFS_AI_PRE_DEFENSE_ENVELOPE_ID
        ));
        assert!(!uses_current_jeffs_ai_policy(
            JEFFS_AI_PRE_RIFLE_COVERAGE_ID
        ));
    }

    #[test]
    fn ai_2_1_retains_the_promoted_pressure_policy() {
        let transition = AI_2_1
            .tech_transition
            .expect("AI 2.1 has a tank transition");

        assert_eq!(AI_2_1.workers.extra_oil_workers, 12);
        assert_eq!(AI_2_1.resources.oil_after_steel_workers, 5);
        assert_eq!(
            AI_2_1.extra_factories,
            Some(ExtraFactoryPolicy {
                target_count: 2,
                minimum_units: 0,
                prerequisite_unit: EntityKind::Tank,
                resource_float: AI_2_1_SECOND_FACTORY_FLOAT_THRESHOLD,
            })
        );
        assert_eq!(
            transition.resource_float,
            AI_2_1_TANK_PRESSURE_FLOAT_THRESHOLD
        );
        assert_eq!(transition.required_tech_path, &TANK_TECH_PATH);
    }

    #[test]
    fn unsupported_profile_ids_are_not_registered() {
        assert!(profile_by_id("unsupported_profile").is_none());
    }
}
