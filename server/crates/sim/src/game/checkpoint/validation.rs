use std::collections::BTreeSet;

use crate::config;
use crate::game::auto_build::RESERVE_MAX as AUTO_BUILD_RESERVE_MAX;
use crate::game::commands::PendingCommand;
use crate::game::entity::{Entity, MAX_PRODUCTION_QUEUE, MAX_QUEUED_ORDERS};
use crate::game::firing_reveal::FiringRevealSource;
use crate::game::fog::LingeringSightSource;
use crate::game::map::Map;
use crate::game::panzerfaust_shot::PanzerfaustShotStore;
use crate::game::replay::CommandLogEntry;
use crate::game::SimCommand;
use crate::rules;
use rts_contract::LAB_MAX_UNITS_PER_COMMAND;

use super::{
    CheckpointPayloadError, EntityStoreV1, FogStateV1, PlayerStateV1,
    MAX_COMPLETED_UPGRADES_PER_PLAYER,
};

mod ability_charges;
mod anti_tank_gun_memory;
mod building_memory;
mod resource_memory;
pub(super) use resource_memory::validate as validate_resource_memory;
mod entities;

pub(super) fn validate_disciple_shots(
    store: &crate::game::disciple_shot::DiscipleShotStore,
    players: &BTreeSet<u32>,
    next_id: u32,
    map: &Map,
    tick: u32,
) -> Result<(), CheckpointPayloadError> {
    validate_count("discipleShots", store.shots.len(), 4096)?;
    for shot in &store.shots {
        if !players.contains(&shot.owner) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "discipleShots.owner",
                id: shot.owner,
            });
        }
        validate_allocated_entity_ref("discipleShots.attacker", shot.attacker, next_id)?;
        validate_allocated_entity_ref("discipleShots.target", shot.target, next_id)?;
        let world = (map.world_width_px(), map.world_height_px());
        if shot.impact_tick <= tick
            || shot.impact_tick > tick.saturating_add(crate::config::TICK_HZ)
            || shot.damage > 10000
            || !shot.penetration.is_finite()
            || !(0.0..=1.0).contains(&shot.penetration)
            || !in_world(shot.source[0].to_world(), shot.source[1].to_world(), world)
            || !in_world(
                shot.endpoint[0].to_world(),
                shot.endpoint[1].to_world(),
                world,
            )
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "discipleShots",
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod entities_tests;
mod firing_reveal;
pub(super) use building_memory::validate as validate_building_memory;
pub(super) use entities::normalize_completed_tank_traps;
pub(super) use firing_reveal::validate_reaction_gates_against_visibility;
use firing_reveal::{validate_firing_reveal_reaction_gates, validate_firing_reveal_visibility};

const MAX_RESOURCE_INCOME_HISTORY_PER_PLAYER: usize = (config::TICK_HZ as usize * 60) + 1;

pub(super) fn validate_supplied_map(map: &Map) -> Result<(), CheckpointPayloadError> {
    if map.width == 0 || map.height == 0 {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "map.dimensions",
        });
    }
    let cells = (map.width as usize)
        .checked_mul(map.height as usize)
        .ok_or(CheckpointPayloadError::InvalidValue {
            field: "map.dimensions",
        })?;
    if map.terrain.len() != cells {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "map.terrain",
        });
    }
    Ok(())
}

pub(super) fn validate_count(
    field: &'static str,
    count: usize,
    max: usize,
) -> Result<(), CheckpointPayloadError> {
    if count > max {
        Err(CheckpointPayloadError::CountCapExceeded { field, count, max })
    } else {
        Ok(())
    }
}

pub(super) fn validate_players(
    players: &[PlayerStateV1],
    tick: u32,
) -> Result<BTreeSet<u32>, CheckpointPayloadError> {
    let mut ids = BTreeSet::new();
    for player in players {
        if player.id == 0 || !ids.insert(player.id) {
            return Err(CheckpointPayloadError::DuplicateId {
                field: "players",
                id: player.id,
            });
        }
        if player
            .adept_respawn
            .as_ref()
            .is_some_and(|r| !r.valid_at(tick))
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "players.adeptRespawn",
            });
        }
        validate_count(
            "players.upgrades",
            player.upgrades.len(),
            MAX_COMPLETED_UPGRADES_PER_PLAYER,
        )?;
        validate_count(
            "players.score.resourceIncomeHistory",
            player.resource_income_history_len(),
            MAX_RESOURCE_INCOME_HISTORY_PER_PLAYER,
        )?;
        if player.auto_build.reserve_steel > AUTO_BUILD_RESERVE_MAX
            || player.auto_build.reserve_oil > AUTO_BUILD_RESERVE_MAX
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "players.autoBuild",
            });
        }
        let mut income_ticks = BTreeSet::new();
        for income_tick in player.resource_income_history_ticks() {
            if income_tick > tick {
                return Err(CheckpointPayloadError::InvalidValue {
                    field: "players.score.resourceIncomeHistory.tick",
                });
            }
            if !income_ticks.insert(income_tick) {
                return Err(CheckpointPayloadError::DuplicateId {
                    field: "players.score.resourceIncomeHistory",
                    id: income_tick,
                });
            }
        }
    }
    Ok(ids)
}

pub(super) fn validate_entities(
    entities: &EntityStoreV1,
    player_ids: &BTreeSet<u32>,
    map: &Map,
    tick: u32,
) -> Result<BTreeSet<u32>, CheckpointPayloadError> {
    if entities.next_id == 0 {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.nextId",
        });
    }
    let mut ids = BTreeSet::new();
    let world = (map.world_width_px(), map.world_height_px());
    for entity in &entities.entities {
        validate_entity(entity, entities.next_id, player_ids, world, tick, &mut ids)?;
    }
    for entity in &entities.entities {
        if let Some(shop) = entity.escape_treasure {
            if !entities.entities.iter().any(|source| {
                source.id == shop
                    && source.kind == crate::game::entity::EntityKind::Shop
                    && source.hp > 0
                    && !source.under_construction()
            }) {
                return Err(CheckpointPayloadError::InvalidReference {
                    field: "entities.escapeTreasure",
                    id: shop,
                });
            }
        }
    }
    entities::validate_single_builders(&entities.entities)?;
    Ok(ids)
}

pub(super) fn validate_player_supply(
    players: &[PlayerStateV1],
    entities: &EntityStoreV1,
) -> Result<(), CheckpointPayloadError> {
    for player in players {
        let catalog = rules::faction::catalog_for(&player.faction_id);
        let mut expected_used = 0u32;
        let expected_cap = config::PLAYER_SUPPLY_CAP;
        for entity in &entities.entities {
            if entity.owner != player.id {
                continue;
            }
            if entity.is_building() && !entity.under_construction() {
                for item in entity.prod_queue().iter().filter(|item| item.paid) {
                    if catalog.is_some_and(|catalog| catalog.allows_unit(item.unit)) {
                        expected_used = expected_used.saturating_add(
                            rules::economy::production_supply_cost(entity.kind, item.unit),
                        );
                    }
                }
            } else if entity.is_unit()
                && catalog.is_some_and(|catalog| catalog.allows_unit(entity.kind))
            {
                expected_used =
                    expected_used.saturating_add(rules::economy::supply_cost(entity.kind));
            }
        }
        if player.supply_used != expected_used {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "players.supplyUsed",
            });
        }
        if player.supply_cap != expected_cap {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "players.supplyCap",
            });
        }
    }
    Ok(())
}

fn validate_entity(
    entity: &Entity,
    next_id: u32,
    player_ids: &BTreeSet<u32>,
    world: (f32, f32),
    tick: u32,
    ids: &mut BTreeSet<u32>,
) -> Result<(), CheckpointPayloadError> {
    if entity.id == 0 || !ids.insert(entity.id) {
        return Err(CheckpointPayloadError::DuplicateId {
            field: "entities",
            id: entity.id,
        });
    }
    if entity.id >= next_id {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.id",
        });
    }
    if entity.owner != 0 && !player_ids.contains(&entity.owner) {
        return Err(CheckpointPayloadError::InvalidReference {
            field: "entities.owner",
            id: entity.owner,
        });
    }
    if entity
        .escape_treasure
        .is_some_and(|shop| !entity.is_unit() || entity.hp == 0 || shop == 0 || shop >= next_id)
    {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.escapeTreasure",
        });
    }
    entities::validate_ownership(entity)?;
    entities::validate_tournament_state(entity)?;
    let rallies = entity.rally_plan();
    validate_count("entities.rallyPlan", rallies.len(), 4)?;
    for rally in rallies {
        if !in_world(rally.point.x, rally.point.y, world)
            || (!rally.points.is_empty()
                && !(2..=crate::protocol::MAX_FORMATION_POINTS).contains(&rally.points.len()))
            || rally.points.iter().any(|p| !in_world(p.x, p.y, world))
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "entities.rallyPlan",
            });
        }
    }
    if entity.dao_advance_ticks > 15
        || (entity.dao_advance_ticks > 0 && entity.dao().is_none())
        || entity.shield.as_ref().is_some_and(|shield| {
            entity.dao() != Some(crate::game::upgrade::UpgradeKind::DaoOfMagic)
                || shield.id == 0
                || shield.remaining == 0
                || shield.remaining > shield.capacity
                || !matches!(
                    (shield.capacity, shield.duration_ticks),
                    (
                        config::DISCIPLE_SHIELD_CAPACITY,
                        config::DISCIPLE_SHIELD_DURATION_TICKS
                    ) | (
                        config::MAGIC_MASTER_SHIELD_CAPACITY,
                        config::MAGIC_MASTER_SHIELD_DURATION_TICKS
                    )
                )
                || (!entity.dao_master && shield.capacity != config::DISCIPLE_SHIELD_CAPACITY)
                || !in_world(shield.x.to_world(), shield.y.to_world(), world)
        })
    {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.daoEffects",
        });
    }
    if entity.chosen_dao.is_some_and(|choice| {
        !entity.kind.is_novice()
            || !matches!(
                choice,
                crate::game::upgrade::UpgradeKind::DaoWind
                    | crate::game::upgrade::UpgradeKind::DaoOfHeaviness
                    | crate::game::upgrade::UpgradeKind::DaoOfMagic
            )
    }) {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.chosenDao",
        });
    }
    let (_, insight_denominator) = config::disciple_insight_ratio(entity.kind, entity.kind);
    if entity.insight_fraction >= insight_denominator
        || (entity.insight_fraction != 0
            && (!entity.kind.is_disciple() || entity.insight >= entity.insight_cap()))
        || entity.insight > entity.insight_cap()
        || (!entity.kind.is_disciple() && entity.insight != 0)
        || (entity.dao_master && entity.dao().is_none())
    {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.dao",
        });
    }
    if !in_world(entity.pos_x(), entity.pos_y(), world) {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.position",
        });
    }
    if entity.max_hp == 0 || entity.hp > entity.max_hp {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.hp",
        });
    }
    if entity.queued_orders().len() > MAX_QUEUED_ORDERS {
        return Err(CheckpointPayloadError::CountCapExceeded {
            field: "entities.queuedOrders",
            count: entity.queued_orders().len(),
            max: MAX_QUEUED_ORDERS,
        });
    }
    validate_count(
        "entities.production.queue",
        entity.prod_queue().len(),
        MAX_PRODUCTION_QUEUE,
    )?;
    validate_count(
        "entities.production.researchQueue",
        entity.research_queue().len(),
        MAX_PRODUCTION_QUEUE,
    )?;
    if let Some(choice) = entity.movement.as_ref().and_then(|m| m.pivot_drive) {
        if !crate::game::entity::uses_pivot_vehicle_movement(entity.kind)
            || !in_world(choice.waypoint.0, choice.waypoint.1, world)
            || entity.next_waypoint() != Some(choice.waypoint)
            || entity
                .movement
                .as_ref()
                .is_some_and(|m| m.pivot_recovery.is_some())
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "entities.movement.pivotDrive",
            });
        }
    }
    if let Some(recovery) = entity.movement.as_ref().and_then(|m| m.pivot_recovery) {
        if !crate::game::entity::uses_pivot_vehicle_movement(entity.kind)
            || !in_world(recovery.goal.0, recovery.goal.1, world)
            || !recovery.facing.is_finite()
            || recovery.ticks_left > config::TICK_HZ as u16 * 3
        {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "entities.movement.pivotRecovery",
            });
        }
    }
    validate_tank_armor_reaction_lock(entity, world, tick)?;
    validate_firing_reveal_reaction_gates(entity, next_id, tick)?;
    ability_charges::validate(entity)?;
    Ok(())
}

fn validate_tank_armor_reaction_lock(
    entity: &Entity,
    world: (f32, f32),
    tick: u32,
) -> Result<(), CheckpointPayloadError> {
    let Some(combat) = entity.combat.as_ref() else {
        return Ok(());
    };
    let Some(lock) = combat.tank_armor_reaction_lock else {
        return Ok(());
    };
    if !rules::combat::unit_uses_tank_armor_reaction(entity.kind) || entity.hp == 0 {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.combat.tankArmorReactionLock",
        });
    }
    if !in_world(lock.source_x, lock.source_y, world) {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.combat.tankArmorReactionLock.source",
        });
    }
    if lock.acquired_tick > tick
        || tick.saturating_sub(lock.acquired_tick) >= rules::combat::TANK_ARMOR_REACTION_LOCK_TICKS
    {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "entities.combat.tankArmorReactionLock.acquiredTick",
        });
    }
    Ok(())
}

pub(super) fn validate_fog(
    fog: &FogStateV1,
    player_ids: &BTreeSet<u32>,
    entity_next_id: u32,
    map: &Map,
    tick: u32,
) -> Result<(), CheckpointPayloadError> {
    if fog.width != map.width || fog.height != map.height {
        return Err(CheckpointPayloadError::InvalidValue {
            field: "fog.dimensions",
        });
    }
    let cells = (map.width as usize)
        .checked_mul(map.height as usize)
        .ok_or(CheckpointPayloadError::InvalidValue {
            field: "fog.dimensions",
        })?;
    for (field, grids) in [
        ("fog.grids", &fog.grids),
        ("fog.exploredGrids", &fog.explored_grids),
    ] {
        for (&player, grid) in grids {
            if !player_ids.contains(&player) {
                return Err(CheckpointPayloadError::InvalidReference { field, id: player });
            }
            if grid.len() != cells {
                return Err(CheckpointPayloadError::InvalidValue { field });
            }
        }
    }
    validate_firing_reveal_visibility(fog, player_ids, entity_next_id, tick)?;
    for (&viewer, by_entity) in &fog.concealment_detection_until {
        if !player_ids.contains(&viewer) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "fog.concealmentDetectionUntil",
                id: viewer,
            });
        }
        for (&entity_id, &expires_at) in by_entity {
            if entity_id == 0
                || entity_id >= entity_next_id
                || expires_at <= tick
                || expires_at
                    > tick.saturating_add(rules::terrain::CONCEALMENT_DETECTION_PERSIST_TICKS)
            {
                return Err(CheckpointPayloadError::InvalidValue {
                    field: "fog.concealmentDetectionUntil",
                });
            }
        }
    }
    Ok(())
}

pub(super) use anti_tank_gun_memory::validate as validate_anti_tank_gun_memory;

pub(super) fn validate_pending_commands(
    pending: &[PendingCommand],
    player_ids: &BTreeSet<u32>,
) -> Result<(), CheckpointPayloadError> {
    for command in pending {
        if !player_ids.contains(&command.player) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "pendingCommands.player",
                id: command.player,
            });
        }
        validate_command_units(&command.command)?;
    }
    Ok(())
}

pub(super) fn validate_command_log(
    command_log: &[CommandLogEntry],
    tick: u32,
    player_ids: &BTreeSet<u32>,
) -> Result<(), CheckpointPayloadError> {
    let mut last_tick = 0;
    for entry in command_log {
        if entry.tick < last_tick || entry.tick > tick {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "commandLog.tick",
            });
        }
        if !player_ids.contains(&entry.player_id) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "commandLog.playerId",
                id: entry.player_id,
            });
        }
        last_tick = entry.tick;
    }
    Ok(())
}

pub(super) fn validate_active_sources(
    lingering_sight: &[LingeringSightSource],
    firing_reveals: &[FiringRevealSource],
    tick: u32,
    player_ids: &BTreeSet<u32>,
    entity_ids: &BTreeSet<u32>,
) -> Result<(), CheckpointPayloadError> {
    for source in lingering_sight {
        if !player_ids.contains(&source.owner()) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "lingeringSight.owner",
                id: source.owner(),
            });
        }
        if !source.is_active_at(tick) {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "lingeringSight.expiresAtTick",
            });
        }
    }
    let mut firing_reveal_entities = BTreeSet::new();
    for source in firing_reveals {
        if !player_ids.contains(&source.viewer()) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "firingReveals.viewer",
                id: source.viewer(),
            });
        }
        if !entity_ids.contains(&source.entity_id()) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "firingReveals.entityId",
                id: source.entity_id(),
            });
        }
        if source.started_at_tick() > tick || !source.is_active_at(tick) {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "firingReveals.startedAtTick",
            });
        }
        if !firing_reveal_entities.insert((source.viewer(), source.entity_id())) {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "firingReveals",
            });
        }
    }
    Ok(())
}

pub(super) fn validate_panzerfaust_shots(
    shots: &PanzerfaustShotStore,
    player_ids: &BTreeSet<u32>,
    next_entity_id: u32,
    map: &Map,
    tick: u32,
) -> Result<(), CheckpointPayloadError> {
    for (owner, attacker, target, source_x, source_y, impact_x, impact_y, impact_tick) in
        shots.checkpoint_entries()
    {
        if !player_ids.contains(&owner) {
            return Err(CheckpointPayloadError::InvalidReference {
                field: "panzerfaustShots.owner",
                id: owner,
            });
        }
        validate_allocated_entity_ref("panzerfaustShots.attacker", attacker, next_entity_id)?;
        validate_allocated_entity_ref("panzerfaustShots.target", target, next_entity_id)?;
        let world = (map.world_width_px(), map.world_height_px());
        if !in_world(source_x, source_y, world) {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "panzerfaustShots.source",
            });
        }
        if !in_world(impact_x, impact_y, world) {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "panzerfaustShots.impact",
            });
        }
        if impact_tick <= tick {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "panzerfaustShots.impactTick",
            });
        }
    }
    Ok(())
}

pub(super) fn validate_id_set(
    field: &'static str,
    ids: &BTreeSet<u32>,
    valid_ids: &BTreeSet<u32>,
) -> Result<(), CheckpointPayloadError> {
    for id in ids {
        if !valid_ids.contains(id) {
            return Err(CheckpointPayloadError::InvalidReference { field, id: *id });
        }
    }
    Ok(())
}

fn validate_allocated_entity_ref(
    field: &'static str,
    id: u32,
    next_entity_id: u32,
) -> Result<(), CheckpointPayloadError> {
    if id == 0 || id >= next_entity_id {
        Err(CheckpointPayloadError::InvalidReference { field, id })
    } else {
        Ok(())
    }
}

fn validate_command_units(command: &SimCommand) -> Result<(), CheckpointPayloadError> {
    let units = match command {
        SimCommand::Move { units, .. }
        | SimCommand::FormationMove { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::ClearObstacleArea { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::AttackTankTrapCluster { units, .. }
        | SimCommand::Repair { units, .. }
        | SimCommand::Deconstruct { units, .. }
        | SimCommand::PointTanks { units, .. }
        | SimCommand::SetupAntiTankGuns { units, .. }
        | SimCommand::TearDownAntiTankGuns { units }
        | SimCommand::VectorField { units, .. }
        | SimCommand::UseAbility { units, .. }
        | SimCommand::ArtilleryFire { units, .. }
        | SimCommand::RecastAbility { units, .. }
        | SimCommand::SetAutocast { units, .. }
        | SimCommand::Gather { units, .. }
        | SimCommand::Build { units, .. }
        | SimCommand::Stop { units }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        SimCommand::AdjustProductionRepeat { buildings, .. } => Some(buildings),
        SimCommand::Train { .. }
        | SimCommand::SetAutoBuildSettings { .. }
        | SimCommand::Research { .. }
        | SimCommand::Cancel { .. }
        | SimCommand::SetRally { .. }
        | SimCommand::Rejected { .. } => None,
    };
    if let Some(units) = units {
        validate_count("command.units", units.len(), LAB_MAX_UNITS_PER_COMMAND)?;
    }
    Ok(())
}

fn in_world(x: f32, y: f32, world: (f32, f32)) -> bool {
    x.is_finite() && y.is_finite() && x >= 0.0 && y >= 0.0 && x < world.0 && y < world.1
}

#[cfg(test)]
mod command_unit_cap_tests {
    use super::*;

    #[test]
    fn persisted_command_uses_shared_lab_cap_boundary() {
        let at_cap = SimCommand::Stop {
            units: vec![1; LAB_MAX_UNITS_PER_COMMAND],
        };
        validate_command_units(&at_cap).expect("persisted command at shared cap should validate");

        let above_cap = SimCommand::Stop {
            units: vec![1; LAB_MAX_UNITS_PER_COMMAND + 1],
        };
        assert!(matches!(
            validate_command_units(&above_cap),
            Err(CheckpointPayloadError::CountCapExceeded {
                field: "command.units",
                max: LAB_MAX_UNITS_PER_COMMAND,
                ..
            })
        ));
    }
}
