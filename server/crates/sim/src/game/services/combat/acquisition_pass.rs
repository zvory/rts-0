use crate::game::entity::{EntityKind, EntityStore, MovePhase, Order};
use crate::game::fog::Fog;
use crate::game::map::Map;
use crate::game::smoke::SmokeCloudStore;
use crate::game::teams::TeamRelations;
use rts_rules::math::GameplayMath as _;

use super::acquisition::{resolve_target, CombatMode};
use super::shot_blocker_index::ShotBlockerIndex;
use super::target_legality::auto_target_legality;
use super::weapons::auto_retention_target_inside_field_of_fire;

const TANK_REACQUIRE_INTERVAL_TICKS: u32 = 5;

#[allow(clippy::too_many_arguments)]
pub(super) fn acquire(
    map: &Map,
    entities: &EntityStore,
    blockers: &ShotBlockerIndex,
    teams: &TeamRelations,
    spatial: &crate::game::services::spatial::SpatialIndex,
    los: &crate::game::services::line_of_sight::LineOfSight<'_>,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    id: u32,
    owner: u32,
    px: f32,
    py: f32,
    acquire_px: f32,
    mode: CombatMode,
    can_move_fire: bool,
) -> Option<u32> {
    if let Some(target) = clear_obstacle_area_target(map, entities, teams, fog, smokes, id, owner) {
        return Some(target);
    }
    resolve_target(
        map,
        entities,
        blockers,
        teams,
        spatial,
        los,
        fog,
        smokes,
        id,
        owner,
        px,
        py,
        acquire_px,
        mode,
        can_move_fire,
        &|_| true,
    )
}

#[allow(clippy::too_many_arguments)]
pub(super) fn select(
    map: &Map,
    entities: &EntityStore,
    blockers: &ShotBlockerIndex,
    teams: &TeamRelations,
    spatial: &crate::game::services::spatial::SpatialIndex,
    los: &crate::game::services::line_of_sight::LineOfSight<'_>,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    id: u32,
    owner: u32,
    px: f32,
    py: f32,
    acquire_px: f32,
    mode: CombatMode,
    can_move_fire: bool,
    weapon: crate::rules::combat::WeaponKind,
    range_px: f32,
    tick: u32,
) -> Option<u32> {
    if let Some(target) = clear_obstacle_area_target(map, entities, teams, fog, smokes, id, owner) {
        return Some(target);
    }
    let auto_pursuit = mode == CombatMode::Aggressive && acquire_px > range_px;
    let ready = entities
        .get(id)
        .is_some_and(|entity| entity.weapon_cooldown(weapon) == 0);
    let reload_scan_order = entities.get(id).is_some_and(|entity| {
        match entity.order() {
            // Keep the travelling-unit exception. A Tank's engagement pause has an empty
            // path, so search before resuming when its committed target disappears.
            Order::AttackMove(_) => {
                mode == CombatMode::Aggressive
                    && ((entity.target_id().is_none() && !entity.path_is_empty())
                        || (entity.kind == EntityKind::Tank
                            && entity.move_phase() != Some(MovePhase::Arrived)))
            }
            Order::Move(_) => {
                mode == CombatMode::Opportunistic && can_move_fire && entity.target_id().is_none()
            }
            _ => false,
        }
    });
    // A lethal rifle hit now lands during reload, after the post-fire scan.
    // Replace the fallen target while its ID is still available this tick.
    let rifle_target_fell = weapon == crate::rules::combat::WeaponKind::RiflemanRifle
        && entities
            .get(id)
            .and_then(|unit| unit.target_id())
            .and_then(|target| entities.get(target))
            .is_some_and(|target| target.hp == 0);
    let reload_scan_order = reload_scan_order || auto_pursuit || rifle_target_fell;
    if tank_periodic_reacquisition_due(entities, id, mode, tick) {
        return acquire(
            map,
            entities,
            blockers,
            teams,
            spatial,
            los,
            fog,
            smokes,
            id,
            owner,
            px,
            py,
            acquire_px,
            mode,
            can_move_fire,
        );
    }
    let retained = retained_target(
        map,
        entities,
        blockers,
        teams,
        los,
        fog,
        smokes,
        id,
        owner,
        px,
        py,
        acquire_px,
        mode,
        range_px,
        ready && !auto_pursuit,
        &|_| true,
    );
    // Ground attack-move must not stay locked onto a building when defenders arrive.
    // Keep movement intent intact; only melee engagement may approach a defender outside reach.
    // Explicit Attack orders retain their commanded target, including outside range.
    let attack_move_on_building = entities.get(id).is_some_and(|attacker| {
        matches!(attacker.order(), Order::AttackMove(_))
            && retained
                .and_then(|target| entities.get(target))
                .is_some_and(|target| target.is_building())
    });
    if attack_move_on_building {
        let defender = resolve_target(
            map,
            entities,
            blockers,
            teams,
            spatial,
            los,
            fog,
            smokes,
            id,
            owner,
            px,
            py,
            acquire_px,
            if auto_pursuit {
                CombatMode::Aggressive
            } else {
                CombatMode::Opportunistic
            },
            can_move_fire,
            &|target| {
                entities.get(target).is_some_and(|entity| {
                    let facts = crate::rules::target::target_facts(entity.kind);
                    facts.is_unit && !facts.is_economy_unit
                })
            },
        );
        if defender.is_some() {
            return defender;
        }
    }
    if retained.is_some() || (!ready && !reload_scan_order) {
        return retained;
    }
    acquire(
        map,
        entities,
        blockers,
        teams,
        spatial,
        los,
        fog,
        smokes,
        id,
        owner,
        px,
        py,
        acquire_px,
        mode,
        can_move_fire,
    )
}

fn clear_obstacle_area_target(
    map: &Map,
    entities: &EntityStore,
    teams: &TeamRelations,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    id: u32,
    owner: u32,
) -> Option<u32> {
    crate::game::services::world_query::unit_clear_obstacle_area_target(
        crate::game::services::world_query::ExplicitAttackQuery::new(
            map,
            entities,
            teams,
            fog,
            Some(smokes),
            owner,
        ),
        id,
    )
}

fn tank_periodic_reacquisition_due(
    entities: &EntityStore,
    id: u32,
    mode: CombatMode,
    tick: u32,
) -> bool {
    matches!(mode, CombatMode::Aggressive | CombatMode::Opportunistic)
        && entities.get(id).is_some_and(|entity| {
            crate::rules::combat::default_weapon_kind(entity.kind)
                == Some(crate::rules::combat::WeaponKind::TankCannon)
        })
        && tick
            .wrapping_add(id)
            .is_multiple_of(TANK_REACQUIRE_INTERVAL_TICKS)
}

#[allow(clippy::too_many_arguments)]
fn retained_target(
    map: &Map,
    entities: &EntityStore,
    blockers: &ShotBlockerIndex,
    teams: &TeamRelations,
    los: &crate::game::services::line_of_sight::LineOfSight<'_>,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    self_id: u32,
    owner: u32,
    px: f32,
    py: f32,
    acquire_px: f32,
    mode: CombatMode,
    weapon_range_px: f32,
    require_weapon_range: bool,
    target_filter: &dyn Fn(u32) -> bool,
) -> Option<u32> {
    let attacker = entities.get(self_id)?;
    if mode == CombatMode::Ordered {
        if let Some(target) = attacker.order().attack_target() {
            if crate::game::services::world_query::unit_explicit_attack_target_valid(
                crate::game::services::world_query::ExplicitAttackQuery {
                    map,
                    entities,
                    teams,
                    fog,
                    smokes: Some(smokes),
                    attacker_owner: owner,
                },
                self_id,
                target,
            ) {
                return Some(target);
            }
        }
        // Once the commanded target is invalid, resolve_target() falls back to normal
        // auto-acquisition. Preserve that fallback through its cooldown cycle too.
    }
    if mode == CombatMode::Passive {
        return None;
    }

    let target_id = attacker.target_id()?;
    let target = entities.get(target_id)?;
    let target_angle = (target.pos_y() - py).det_atan2(target.pos_x() - px);
    if !auto_retention_target_inside_field_of_fire(attacker, target_angle) {
        // A retained automatic target must not prevent acquisition of a new target that is still
        // inside the gun's fixed deployed field.
        return None;
    }
    let legality = auto_target_legality(
        map,
        entities,
        blockers,
        teams,
        los,
        fog,
        smokes,
        self_id,
        owner,
        px,
        py,
        acquire_px,
        weapon_range_px,
        target,
    )?;
    if ((require_weapon_range || mode == CombatMode::Opportunistic) && !legality.in_weapon_range)
        || !target_filter(target_id)
    {
        return None;
    }
    Some(target_id)
}
