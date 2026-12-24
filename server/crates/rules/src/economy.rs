//! Economy rules: tech requirements, production chains, resource node amounts, cost/supply lookups.
//!
//! `rules::defs` owns kind-specific data; this module answers allowed/cost/supply questions.

use crate::defs;
use crate::faction::{catalog_for, UpgradeKind};
use crate::EntityKind;

/// The faction plan intentionally keeps resource costs shaped as fixed Steel/Oil fields.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResourceCost {
    pub steel: u32,
    pub oil: u32,
}

impl ResourceCost {
    pub const fn new(steel: u32, oil: u32) -> Self {
        Self { steel, oil }
    }
}

/// Which units a given building can train.
pub fn trainable_units(building_kind: EntityKind) -> &'static [EntityKind] {
    let units = defs::building_def(building_kind)
        .map(|d| d.trains)
        .unwrap_or(&[]);
    debug_assert!(
        defs::UNITS.iter().all(|d| {
            let listed = units.contains(&d.kind);
            if d.trained_at == Some(building_kind) {
                listed
            } else {
                !listed
            }
        }),
        "building train list and unit trained_at should agree for {building_kind}"
    );
    units
}

/// Which units a given building can train for a specific faction.
pub fn trainable_units_for_faction(faction_id: &str, building_kind: EntityKind) -> Vec<EntityKind> {
    catalog_for(faction_id)
        .map(|catalog| catalog.trainable_units(building_kind))
        .unwrap_or_default()
}

/// Whether `building_kind` is allowed to be placed given the set of building kinds the
/// player already owns (tech requirements).
pub fn build_requirement_met(
    building_kind: EntityKind,
    owned_building_kinds: &[EntityKind],
) -> bool {
    defs::building_def(building_kind)
        .map(|d| requirements_met(d.build_requires, owned_building_kinds))
        .unwrap_or(true)
}

/// Whether `building_kind` is in this faction's catalog and its tech requirements are met.
pub fn build_requirement_met_for_faction(
    faction_id: &str,
    building_kind: EntityKind,
    owned_building_kinds: &[EntityKind],
) -> bool {
    catalog_for(faction_id).is_some_and(|catalog| {
        catalog.allows_building(building_kind)
            && build_requirement_met(building_kind, owned_building_kinds)
    })
}

/// Completed research required for defensive construction.
pub fn required_build_upgrade(kind: EntityKind) -> Option<UpgradeKind> {
    match kind {
        EntityKind::TankTrap | EntityKind::BarbedWire | EntityKind::ObservationPost => {
            Some(UpgradeKind::Fortifications)
        }
        _ => None,
    }
}

/// Whether a unit's training tech has been unlocked by completed buildings.
pub fn train_requirement_met(
    unit_kind: EntityKind,
    owned_complete_building_kinds: &[EntityKind],
) -> bool {
    if let Some(definition) = defs::unit_def(unit_kind) {
        definition
            .train_requirement
            .is_met(owned_complete_building_kinds)
    } else if let Some(definition) = defs::building_def(unit_kind) {
        requirements_met(definition.build_requires, owned_complete_building_kinds)
    } else {
        false
    }
}

/// TEMPORARY HACK: historical Engineering Complex ownership keeps AT Guns unlocked.
/// TODO: remove this exception and its AntiTankGunUnlock marker when tech rules are revisited.
/// The live Gun Works prerequisite still applies; other units keep their normal prerequisites.
pub fn train_requirement_met_with_at_gun_history(
    unit_kind: EntityKind,
    owned_complete_building_kinds: &[EntityKind],
    at_gun_history: bool,
) -> bool {
    if unit_kind == EntityKind::AntiTankGun && at_gun_history {
        owned_complete_building_kinds.contains(&EntityKind::Steelworks)
    } else {
        train_requirement_met(unit_kind, owned_complete_building_kinds)
    }
}

/// Whether `unit_kind` is in this faction's catalog and its training tech has been unlocked.
pub fn train_requirement_met_for_faction(
    faction_id: &str,
    unit_kind: EntityKind,
    owned_complete_building_kinds: &[EntityKind],
) -> bool {
    catalog_for(faction_id).is_some_and(|catalog| {
        (catalog.allows_unit(unit_kind) || catalog.allows_building(unit_kind))
            && train_requirement_met(unit_kind, owned_complete_building_kinds)
    })
}

/// Whether `builder_kind` can place `building_kind` for this faction.
pub fn can_build_for_faction(
    faction_id: &str,
    builder_kind: EntityKind,
    building_kind: EntityKind,
) -> bool {
    catalog_for(faction_id).is_some_and(|catalog| catalog.can_build(builder_kind, building_kind))
}

/// Whether `unit_kind` can gather resources for this faction.
pub fn can_gather_for_faction(faction_id: &str, unit_kind: EntityKind) -> bool {
    catalog_for(faction_id).is_some_and(|catalog| catalog.can_gather(unit_kind))
}

/// Whether a completed building accepts production/rally commands for this faction.
pub fn can_act_as_production_anchor_for_faction(
    faction_id: &str,
    building_kind: EntityKind,
) -> bool {
    catalog_for(faction_id)
        .is_some_and(|catalog| catalog.can_act_as_production_anchor(building_kind))
}

/// Whether a building may research this upgrade for this faction.
pub fn can_research_for_faction(
    faction_id: &str,
    upgrade: UpgradeKind,
    building_kind: EntityKind,
) -> bool {
    catalog_for(faction_id).is_some_and(|catalog| catalog.allows_research(upgrade, building_kind))
}

/// Resource node starting amount for a node kind.
pub fn node_amount(kind: EntityKind) -> u32 {
    defs::node_def(kind).map(|d| d.amount).unwrap_or(0)
}

/// Cost of a unit or building kind as fixed Steel/Oil fields.
pub fn resource_cost(kind: EntityKind) -> ResourceCost {
    let (steel, oil) = cost(kind);
    ResourceCost::new(steel, oil)
}

/// Cost of a unit or building kind as `(steel, oil)`. Returns `(0, 0)` for unknown kinds.
pub fn cost(kind: EntityKind) -> (u32, u32) {
    if let Some(s) = defs::unit_def(kind).map(|d| d.stats) {
        (s.cost_steel, s.cost_oil)
    } else if let Some(s) = defs::building_def(kind).map(|d| d.stats) {
        (s.cost_steel, s.cost_oil)
    } else {
        (0, 0)
    }
}

/// Human-readable notice for a fixed Steel/Oil resource shortage.
pub fn resource_shortage_notice_for_cost(steel: u32, oil: u32, cost: ResourceCost) -> &'static str {
    resource_shortage_notice(steel, oil, cost.steel, cost.oil)
}

/// Human-readable notice for a resource shortage. Oil is reported first because
/// mixed steel/oil units are usually blocked by oil in practice.
pub fn resource_shortage_notice(
    steel: u32,
    oil: u32,
    cost_steel: u32,
    cost_oil: u32,
) -> &'static str {
    if oil < cost_oil {
        "Not enough oil"
    } else if steel < cost_steel {
        "Not enough steel"
    } else {
        "Not enough resources"
    }
}

/// Supply consumed by a unit kind. Returns 0 for non-units.
pub fn supply_cost(kind: EntityKind) -> u32 {
    defs::unit_def(kind).map(|d| d.stats.supply).unwrap_or(0)
}

fn requirements_met(requirements: &[EntityKind], owned: &[EntityKind]) -> bool {
    requirements.iter().all(|req| owned.contains(req))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::faction::DEFAULT_FACTION_ID;

    #[test]
    fn ww2_production_chain_matches_design() {
        let barracks = EntityKind::Barracks;
        let anti_tank_gun = EntityKind::AntiTankGun;

        assert_eq!(DEFAULT_FACTION_ID, "kriegsia");
        assert_eq!(
            trainable_units(EntityKind::ResourceDepot),
            &[
                EntityKind::Worker,
                EntityKind::SteelMine,
                EntityKind::PumpJack,
                EntityKind::ObservationPost,
            ]
        );
        assert_eq!(trainable_units(EntityKind::Zamok), &[EntityKind::Golem]);
        assert_eq!(
            trainable_units(barracks),
            &[
                EntityKind::Rifleman,
                EntityKind::MachineGunner,
                EntityKind::Panzerfaust,
                EntityKind::Binoculars,
            ]
        );
        assert_eq!(
            trainable_units(EntityKind::Factory),
            &[
                EntityKind::ScoutCar,
                EntityKind::Tank,
                EntityKind::CommandCar
            ]
        );
        assert_eq!(trainable_units(EntityKind::EngineeringComplex), &[]);
        assert_eq!(
            trainable_units(EntityKind::Steelworks),
            &[
                EntityKind::MortarTeam,
                anti_tank_gun,
                EntityKind::Artillery,
                EntityKind::RocketLauncher
            ]
        );

        assert!(train_requirement_met(EntityKind::Rifleman, &[]));
        assert!(!train_requirement_met(EntityKind::Binoculars, &[]));
        assert!(train_requirement_met(
            EntityKind::Binoculars,
            &[EntityKind::TrainingCentre]
        ));
        assert_eq!(cost(EntityKind::Binoculars), (50, 50));
        assert!(train_requirement_met(EntityKind::Panzerfaust, &[]));
        assert!(!train_requirement_met(EntityKind::MachineGunner, &[]));
        assert!(!train_requirement_met(EntityKind::MortarTeam, &[]));
        assert!(!train_requirement_met(anti_tank_gun, &[]));
        assert!(!train_requirement_met(EntityKind::Tank, &[]));
        assert!(!train_requirement_met(EntityKind::Artillery, &[]));
        assert!(
            train_requirement_met(EntityKind::ScoutPlane, &[]),
            "Scout Plane has no train prerequisite because it is launched by ability, not trained"
        );
        assert!(train_requirement_met(
            EntityKind::MachineGunner,
            &[EntityKind::TrainingCentre]
        ));
        assert!(train_requirement_met(
            EntityKind::MortarTeam,
            &[EntityKind::Steelworks]
        ));
        assert!(!train_requirement_met(
            anti_tank_gun,
            &[EntityKind::TrainingCentre]
        ));
        assert!(!train_requirement_met(
            anti_tank_gun,
            &[EntityKind::Steelworks]
        ));
        assert!(!train_requirement_met(
            anti_tank_gun,
            &[EntityKind::EngineeringComplex]
        ));
        assert!(train_requirement_met(
            anti_tank_gun,
            &[EntityKind::Steelworks, EntityKind::EngineeringComplex]
        ));
        assert!(train_requirement_met(
            EntityKind::Artillery,
            &[EntityKind::Steelworks]
        ));
        assert!(!train_requirement_met(
            EntityKind::Tank,
            &[EntityKind::Steelworks]
        ));
        assert!(train_requirement_met(
            EntityKind::Tank,
            &[EntityKind::Factory]
        ));
        assert_eq!(
            defs::unit_def(EntityKind::ScoutPlane).and_then(|d| d.trained_at),
            None,
            "Scout Plane is not exposed through any production building"
        );

        assert!(!build_requirement_met(barracks, &[]));
        assert!(build_requirement_met(
            barracks,
            &[EntityKind::ResourceDepot]
        ));
        assert!(!build_requirement_met(EntityKind::TrainingCentre, &[]));
        assert!(!build_requirement_met(
            EntityKind::TrainingCentre,
            &[EntityKind::ResourceDepot]
        ));
        assert!(!build_requirement_met(
            EntityKind::TrainingCentre,
            &[barracks]
        ));
        assert!(build_requirement_met(
            EntityKind::TrainingCentre,
            &[EntityKind::ResourceDepot, barracks]
        ));

        assert!(!build_requirement_met(EntityKind::Factory, &[]));
        assert!(!build_requirement_met(
            EntityKind::Factory,
            &[EntityKind::ResourceDepot]
        ));
        assert!(!build_requirement_met(
            EntityKind::Factory,
            &[EntityKind::TrainingCentre]
        ));
        assert!(build_requirement_met(
            EntityKind::Factory,
            &[EntityKind::ResourceDepot, EntityKind::TrainingCentre]
        ));
        assert!(!build_requirement_met(EntityKind::EngineeringComplex, &[]));
        assert!(!build_requirement_met(
            EntityKind::EngineeringComplex,
            &[EntityKind::TrainingCentre]
        ));
        assert!(build_requirement_met(
            EntityKind::EngineeringComplex,
            &[EntityKind::ResourceDepot, EntityKind::TrainingCentre]
        ));
        assert!(!build_requirement_met(EntityKind::Steelworks, &[]));
        assert!(build_requirement_met(
            EntityKind::Steelworks,
            &[EntityKind::ResourceDepot, EntityKind::TrainingCentre]
        ));

        assert_eq!(cost(EntityKind::Worker), (50, 0));
        assert_eq!(cost(EntityKind::Golem), (0, 0));
        assert_eq!(cost(EntityKind::Rifleman), (35, 0));
        assert_eq!(cost(EntityKind::Panzerfaust), (55, 10));
        assert_eq!(cost(EntityKind::ScoutCar), (125, 60));
        assert_eq!(cost(EntityKind::ScoutPlane), (0, 0));
        assert_eq!(cost(EntityKind::Tank), (350, 145));
        assert_eq!(cost(EntityKind::CommandCar), (150, 85));
        assert_eq!(cost(EntityKind::MortarTeam), (150, 40));
        assert_eq!(cost(EntityKind::Factory), (125, 125));
        assert_eq!(cost(EntityKind::ResourceDepot), (600, 135));
        assert_eq!(cost(EntityKind::Portal), (150, 0));
        assert_eq!(cost(EntityKind::TrainingCentre), (100, 25));
        assert_eq!(cost(EntityKind::Depot), (100, 0));
        assert_eq!(cost(anti_tank_gun), (150, 40));
        assert_eq!(supply_cost(anti_tank_gun), 3);
        assert_eq!(cost(EntityKind::Artillery), (150, 50));
        assert_eq!(cost(EntityKind::EngineeringComplex), (100, 100));
        assert_eq!(supply_cost(EntityKind::Artillery), 4);
        assert_eq!(supply_cost(EntityKind::ScoutPlane), 0);
        assert_eq!(
            defs::unit_def(EntityKind::ScoutPlane).map(|d| d.stats.radius),
            Some(0.0),
            "Scout Plane should not reserve or block ground collision"
        );
        assert_eq!(
            defs::unit_def(EntityKind::ScoutPlane).map(|d| d.stats.sight_tiles),
            Some(crate::balance::SCOUT_PLANE_SIGHT_TILES)
        );
        assert_eq!(
            defs::unit_def(EntityKind::Artillery).map(|d| d.stats.radius),
            Some(crate::balance::ARTILLERY_SELECTION_RADIUS_PX),
            "artillery selection/collision radius should match its 75% presentation scale"
        );
        assert_eq!(
            crate::balance::ARTILLERY_BODY_LENGTH_PX,
            crate::balance::TANK_BODY_LENGTH_PX * crate::balance::ARTILLERY_BODY_SCALE,
            "artillery body length should be 75% of tanks"
        );
        assert_eq!(
            crate::balance::ARTILLERY_BODY_WIDTH_PX,
            crate::balance::TANK_BODY_WIDTH_PX * crate::balance::ARTILLERY_BODY_SCALE,
            "artillery body width should be 75% of tanks"
        );
        assert_eq!(supply_cost(EntityKind::ScoutCar), 3);
        assert_eq!(supply_cost(EntityKind::MortarTeam), 3);
        assert_eq!(supply_cost(EntityKind::Golem), 4);
        assert_eq!(cost(EntityKind::Steelworks), (150, 100));
        assert_eq!(supply_cost(EntityKind::Tank), 5);
        assert_eq!(supply_cost(EntityKind::Depot), 0);
        assert_eq!(
            trainable_units_for_faction(DEFAULT_FACTION_ID, EntityKind::Factory),
            vec![
                EntityKind::ScoutCar,
                EntityKind::Tank,
                EntityKind::CommandCar
            ]
        );
        assert!(
            can_build_for_faction(DEFAULT_FACTION_ID, EntityKind::Worker, EntityKind::TankTrap),
            "default workers can build Tank Traps"
        );
        assert!(can_build_for_faction(
            DEFAULT_FACTION_ID,
            EntityKind::Worker,
            EntityKind::PumpJack
        ));
        assert!(
            !can_build_for_faction(
                DEFAULT_FACTION_ID,
                EntityKind::Rifleman,
                EntityKind::PumpJack
            ),
            "non-workers cannot build contextual Pump Jacks"
        );
        assert!(!build_requirement_met_for_faction(
            DEFAULT_FACTION_ID,
            barracks,
            &[]
        ));
        assert!(build_requirement_met_for_faction(
            DEFAULT_FACTION_ID,
            barracks,
            &[EntityKind::ResourceDepot]
        ));
        assert!(build_requirement_met_for_faction(
            DEFAULT_FACTION_ID,
            EntityKind::Factory,
            &[EntityKind::ResourceDepot, EntityKind::TrainingCentre]
        ));
        assert!(train_requirement_met_for_faction(
            DEFAULT_FACTION_ID,
            EntityKind::Tank,
            &[EntityKind::Factory]
        ));
        assert_eq!(
            trainable_units_for_faction(crate::faction::EKAT_FACTION_ID, EntityKind::Zamok),
            vec![EntityKind::Golem]
        );
        assert!(can_gather_for_faction(
            crate::faction::EKAT_FACTION_ID,
            EntityKind::Golem
        ));
    }

    #[test]
    fn unknown_faction_economy_queries_fail_closed() {
        let faction_id = "unknown_faction";

        assert!(trainable_units_for_faction(faction_id, EntityKind::ResourceDepot).is_empty());
        assert!(!build_requirement_met_for_faction(
            faction_id,
            EntityKind::Depot,
            &[EntityKind::ResourceDepot]
        ));
        assert!(!train_requirement_met_for_faction(
            faction_id,
            EntityKind::Worker,
            &[EntityKind::ResourceDepot]
        ));
        assert!(!can_build_for_faction(
            faction_id,
            EntityKind::Worker,
            EntityKind::Depot
        ));
        assert!(!can_gather_for_faction(faction_id, EntityKind::Worker));
        assert!(!can_act_as_production_anchor_for_faction(
            faction_id,
            EntityKind::ResourceDepot
        ));
        assert!(!can_research_for_faction(
            faction_id,
            UpgradeKind::TankUnlock,
            EntityKind::EngineeringComplex
        ));
    }

    #[test]
    fn resource_shortage_notice_prefers_specific_voice_lines() {
        assert_eq!(resource_shortage_notice(25, 100, 50, 0), "Not enough steel");
        assert_eq!(resource_shortage_notice(100, 5, 50, 25), "Not enough oil");
        assert_eq!(
            resource_shortage_notice(0, 0, 50, 25),
            "Not enough oil",
            "oil should win when both resources are missing"
        );
        assert_eq!(
            resource_shortage_notice(50, 25, 50, 25),
            "Not enough resources",
            "fallback should only be used when there is no shortage"
        );
    }
}

/// Conversion queues retain the Novice kind but reserve their Adept output's supply.
pub fn production_supply_cost(producer: EntityKind, unit: EntityKind) -> u32 {
    supply_cost(
        if unit == EntityKind::Warrior
            && matches!(
                producer,
                EntityKind::TournamentGrounds | EntityKind::ProvenGrounds
            )
        {
            EntityKind::WindAdept
        } else {
            unit
        },
    )
}
