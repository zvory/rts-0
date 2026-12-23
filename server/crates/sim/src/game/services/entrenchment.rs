//! Entrenchment trench creation, occupation, and slotting.
//!
//! This service owns unit-facing trench lifecycle state. The neutral trench terrain itself lives
//! in [`crate::game::trench::TrenchStore`].

use rts_rules::math::GameplayMath as _;
use std::collections::BTreeMap;

use crate::config;
use crate::game::entity::{
    active_trench_occupation, AttackPhase, Entity, EntityKind, EntityStore, MovePhase, Order,
    WeaponSetup,
};
use crate::game::map::Map;
use crate::game::services::geometry::{
    building_rect_for_entity, unit_bodies_intersect, unit_body_for_entity,
    unit_body_intersects_rect, unit_body_with_facing, UnitBody,
};
use crate::game::services::occupancy::Occupancy;
use crate::game::services::standability;
use crate::game::trench::{Trench, TrenchStore};

mod spatial;

use spatial::{EntrenchmentEntityIndex, EntrenchmentIndexes, TrenchSpatialIndex};

const STATIONARY_EPS_PX: f32 = 0.05;
// A new occupant gains one tile of range, covering even a full step away from its target.
const SLOT_MAX_CORRECTION_PX: f32 = config::TILE_SIZE as f32;

type OccupiedTrenchCounts = BTreeMap<u32, usize>;

#[derive(Clone, Copy)]
struct OccupationCandidate {
    trench_id: u32,
    slot: Option<(f32, f32)>,
}

#[derive(Clone, Copy)]
struct RankedOccupationCandidate {
    dist_sq: f32,
    candidate: OccupationCandidate,
}

pub(crate) fn entrenchment_system(
    map: &Map,
    entities: &mut EntityStore,
    has_entrenchment: &dyn Fn(u32) -> bool,
    pre_collision_position: &dyn Fn(u32) -> Option<(f32, f32)>,
    occ: &Occupancy<'_>,
    trenches: &mut TrenchStore,
) {
    // Keep single-occupant trench checks cheap while this system mutates occupation state.
    let mut occupied_trench_counts = build_occupied_trench_counts(entities);
    // Entrenchment runs after collision resolution, so these indexes start from the current
    // positions rather than a phase-earlier derived spatial index. Keep them in sync below as
    // units slot and new trenches are dug; subsequent ids must observe those mutations.
    let mut indexes = EntrenchmentIndexes::build(map, entities, trenches);
    for id in entities.ids() {
        let Some(snapshot) = entities.get(id) else {
            continue;
        };

        if let Some(candidate) = occupation_candidate(
            map,
            entities,
            pre_collision_position,
            occ,
            &indexes,
            &occupied_trench_counts,
            snapshot,
        ) {
            if let Some(e) = entities.get_mut(id) {
                if let Some((x, y)) = candidate.slot {
                    let old_position = (e.pos_x(), e.pos_y());
                    e.set_position(x, y);
                    indexes.entities.relocate(id, old_position, (x, y));
                }
                set_active_trench_occupation_tracked(
                    e,
                    &mut occupied_trench_counts,
                    Some(candidate.trench_id),
                );
                reset_entrenchment_dig(e);
            }
            continue;
        }

        let can_create = can_create_trench(map, has_entrenchment, snapshot);
        let should_dig = can_create
            && stationary_for_digging(pre_collision_position, snapshot)
            && !standing_in_trench(&indexes.trenches, snapshot.pos_x(), snapshot.pos_y());
        if should_dig {
            let position = (snapshot.pos_x(), snapshot.pos_y());
            let completed = entities.get_mut(id).is_some_and(|e| {
                set_active_trench_occupation_tracked(e, &mut occupied_trench_counts, None);
                increment_entrenchment_dig(e) >= config::ENTRENCHMENT_DIG_IN_TICKS
            });
            if completed {
                let created = trenches.create(map, position.0, position.1);
                if let (Some(created), Some(trench)) = (created, trenches.all().last().copied()) {
                    if trench.id == created {
                        indexes.trenches.insert(trench);
                    }
                }
                if let Some(e) = entities.get_mut(id) {
                    reset_entrenchment_dig(e);
                    set_active_trench_occupation_tracked(e, &mut occupied_trench_counts, created);
                }
            }
        } else if let Some(e) = entities.get_mut(id) {
            set_active_trench_occupation_tracked(e, &mut occupied_trench_counts, None);
            reset_entrenchment_dig(e);
        }
    }
}

fn occupation_candidate(
    map: &Map,
    entities: &EntityStore,
    pre_collision_position: &dyn Fn(u32) -> Option<(f32, f32)>,
    occ: &Occupancy<'_>,
    indexes: &EntrenchmentIndexes,
    occupied_trench_counts: &OccupiedTrenchCounts,
    entity: &Entity,
) -> Option<OccupationCandidate> {
    if !eligible_living_infantry(entity)
        || !map.world_point_allows_entrenchment(entity.pos_x(), entity.pos_y())
        || !stopped_for_occupation(pre_collision_position, entity)
    {
        return None;
    }
    best_occupation_candidate(map, entities, occ, indexes, occupied_trench_counts, entity)
}

fn can_create_trench(map: &Map, has_entrenchment: &dyn Fn(u32) -> bool, entity: &Entity) -> bool {
    eligible_living_infantry(entity)
        && has_entrenchment(entity.owner)
        && map.world_point_allows_entrenchment(entity.pos_x(), entity.pos_y())
}

fn eligible_living_infantry(entity: &Entity) -> bool {
    entity.hp > 0 && entity.is_unit() && config::is_entrenchment_eligible_infantry(entity.kind)
}

fn stopped_for_occupation(
    pre_collision_position: &dyn Fn(u32) -> Option<(f32, f32)>,
    entity: &Entity,
) -> bool {
    holds_ground(entity)
        && movement_delta_distance(entity) <= STATIONARY_EPS_PX
        && forced_movement_delta_distance(pre_collision_position, entity) <= STATIONARY_EPS_PX
}

fn stationary_for_digging(
    pre_collision_position: &dyn Fn(u32) -> Option<(f32, f32)>,
    entity: &Entity,
) -> bool {
    stopped_for_occupation(pre_collision_position, entity)
}

fn holds_ground(entity: &Entity) -> bool {
    if !entity.path_is_empty() {
        return false;
    }
    match entity.order() {
        Order::Idle | Order::HoldPosition | Order::Point { .. } => true,
        Order::Attack(order) => order.execution.phase == AttackPhase::Firing,
        Order::AttackMove(_) => {
            entity.move_phase() == Some(MovePhase::Arrived)
                || (entity.kind == EntityKind::MachineGunner
                    && active_trench_occupation(entity).is_some()
                    && entity.target_id().is_some()
                    && matches!(
                        entity.weapon_setup(),
                        WeaponSetup::SettingUp { .. } | WeaponSetup::Deployed
                    ))
        }
        Order::Move(_)
        | Order::Gather(_)
        | Order::Build(_)
        | Order::Repair(_)
        | Order::Deconstruct(_)
        | Order::Ability(_)
        | Order::ArtilleryPointFire(_)
        | Order::ArtilleryBlanketFire { .. } => false,
    }
}

fn movement_delta_distance(entity: &Entity) -> f32 {
    let (dx, dy) = entity.movement_delta();
    (dx * dx + dy * dy).det_sqrt()
}

fn forced_movement_delta_distance(
    pre_collision_position: &dyn Fn(u32) -> Option<(f32, f32)>,
    entity: &Entity,
) -> f32 {
    let Some((before_x, before_y)) = pre_collision_position(entity.id) else {
        return 0.0;
    };
    distance((before_x, before_y), (entity.pos_x(), entity.pos_y()))
}

fn best_occupation_candidate(
    map: &Map,
    entities: &EntityStore,
    occ: &Occupancy<'_>,
    indexes: &EntrenchmentIndexes,
    occupied_trench_counts: &OccupiedTrenchCounts,
    entity: &Entity,
) -> Option<OccupationCandidate> {
    let mut best: Option<RankedOccupationCandidate> = None;
    for trench in indexes.trenches.occupation_candidates(entity) {
        if trench_occupied_by_other(occupied_trench_counts, entity, trench.id) {
            continue;
        }
        let Some(dist_sq) = occupation_search_distance_sq(trench, entity) else {
            continue;
        };
        let center = (trench.x.to_world(), trench.y.to_world());
        if !slot_position_legal(
            map,
            entities,
            occ,
            &indexes.entities,
            entity,
            trench,
            center,
        ) {
            continue;
        }
        if best
            .map(|best| {
                dist_sq > best.dist_sq
                    || ((dist_sq - best.dist_sq).abs() <= f32::EPSILON
                        && trench.id > best.candidate.trench_id)
            })
            .unwrap_or(false)
        {
            continue;
        }
        best = Some(RankedOccupationCandidate {
            dist_sq,
            candidate: OccupationCandidate {
                trench_id: trench.id,
                slot: (dist_sq > 0.0).then_some(center),
            },
        });
    }
    best.map(|best| best.candidate)
}

fn occupation_search_distance_sq(trench: Trench, entity: &Entity) -> Option<f32> {
    let dx = entity.pos_x() - trench.x.to_world();
    let dy = entity.pos_y() - trench.y.to_world();
    let dist_sq = dx * dx + dy * dy;
    if !dist_sq.is_finite() {
        return None;
    }
    (dist_sq <= SLOT_MAX_CORRECTION_PX * SLOT_MAX_CORRECTION_PX).then_some(dist_sq)
}

fn standing_in_trench(trenches: &TrenchSpatialIndex, x: f32, y: f32) -> bool {
    trenches
        .containing_candidates(x, y)
        .any(|trench| trench.contains_point(x, y))
}

fn slot_position_legal(
    map: &Map,
    entities: &EntityStore,
    occ: &Occupancy<'_>,
    entity_index: &EntrenchmentEntityIndex,
    entity: &Entity,
    trench: Trench,
    candidate: (f32, f32),
) -> bool {
    if !trench.contains_point(candidate.0, candidate.1) {
        return false;
    }
    if !standability::unit_static_standable_with_facing(
        map,
        occ,
        entity.kind,
        candidate.0,
        candidate.1,
        entity.facing(),
    ) {
        return false;
    }
    if distance_sq((entity.pos_x(), entity.pos_y()), candidate)
        > STATIONARY_EPS_PX * STATIONARY_EPS_PX
        && !standability::unit_static_segment_standable(
            map,
            occ,
            entity.kind,
            (entity.pos_x(), entity.pos_y()),
            candidate,
        )
    {
        return false;
    }
    if slot_intersects_building(map, entities, entity_index, entity, candidate) {
        return false;
    }
    !slot_overlaps_other_unit(entities, entity_index, entity, candidate)
}

fn slot_intersects_building(
    map: &Map,
    entities: &EntityStore,
    entity_index: &EntrenchmentEntityIndex,
    entity: &Entity,
    candidate: (f32, f32),
) -> bool {
    let Some(candidate_body) =
        unit_body_with_facing(entity.kind, candidate.0, candidate.1, entity.facing())
    else {
        return true;
    };
    entity_index
        .ids_near(
            candidate.0,
            candidate.1,
            entity_index.building_query_radius(candidate_body),
        )
        .any(|other_id| {
            entities.get(other_id).is_some_and(|other| {
                other.hp > 0
                    && other.is_building()
                    && other.kind != EntityKind::HealingSeal
                    && building_rect_for_entity(map, other)
                        .is_some_and(|rect| unit_body_intersects_rect(candidate_body, rect))
            })
        })
}

fn slot_overlaps_other_unit(
    entities: &EntityStore,
    entity_index: &EntrenchmentEntityIndex,
    entity: &Entity,
    candidate: (f32, f32),
) -> bool {
    let Some(candidate_body) =
        unit_body_with_facing(entity.kind, candidate.0, candidate.1, entity.facing())
    else {
        return true;
    };
    entity_index
        .ids_near(
            candidate.0,
            candidate.1,
            entity_index.unit_query_radius(candidate_body),
        )
        .any(|other_id| {
            other_id != entity.id
                && entities.get(other_id).is_some_and(|other| {
                    other.hp > 0
                        && other.is_unit()
                        && unit_body_for_entity(other).is_some_and(|other_body| {
                            unit_bodies_intersect(candidate_body, other_body)
                        })
                })
        })
}

fn reset_entrenchment_dig(entity: &mut Entity) {
    if let Some(movement) = entity.movement.as_mut() {
        movement.entrenchment_dig_ticks = 0;
    }
}

fn increment_entrenchment_dig(entity: &mut Entity) -> u32 {
    let Some(movement) = entity.movement.as_mut() else {
        return 0;
    };
    movement.entrenchment_dig_ticks = movement.entrenchment_dig_ticks.saturating_add(1);
    movement.entrenchment_dig_ticks
}

fn set_active_trench_occupation(entity: &mut Entity, trench_id: Option<u32>) {
    if let Some(movement) = entity.movement.as_mut() {
        movement.occupied_trench_id = trench_id;
    }
}

fn build_occupied_trench_counts(entities: &EntityStore) -> OccupiedTrenchCounts {
    let mut counts = OccupiedTrenchCounts::new();
    for entity in entities.iter() {
        if let Some(trench_id) = active_trench_occupation(entity) {
            increment_occupied_trench_count(&mut counts, trench_id);
        }
    }
    counts
}

fn trench_occupied_by_other(
    occupied_trench_counts: &OccupiedTrenchCounts,
    entity: &Entity,
    trench_id: u32,
) -> bool {
    let count = occupied_trench_counts
        .get(&trench_id)
        .copied()
        .unwrap_or_default();
    let self_count = usize::from(active_trench_occupation(entity) == Some(trench_id));
    count > self_count
}

fn set_active_trench_occupation_tracked(
    entity: &mut Entity,
    occupied_trench_counts: &mut OccupiedTrenchCounts,
    trench_id: Option<u32>,
) {
    let previous = active_trench_occupation(entity);
    set_active_trench_occupation(entity, trench_id);
    let current = active_trench_occupation(entity);
    if previous == current {
        return;
    }
    if let Some(previous) = previous {
        decrement_occupied_trench_count(occupied_trench_counts, previous);
    }
    if let Some(current) = current {
        increment_occupied_trench_count(occupied_trench_counts, current);
    }
}

fn increment_occupied_trench_count(
    occupied_trench_counts: &mut OccupiedTrenchCounts,
    trench_id: u32,
) {
    *occupied_trench_counts.entry(trench_id).or_default() += 1;
}

fn decrement_occupied_trench_count(
    occupied_trench_counts: &mut OccupiedTrenchCounts,
    trench_id: u32,
) {
    let Some(count) = occupied_trench_counts.get_mut(&trench_id) else {
        return;
    };
    *count = count.saturating_sub(1);
    if *count == 0 {
        occupied_trench_counts.remove(&trench_id);
    }
}

fn trench_radius_px(trench: Trench) -> f32 {
    trench.radius_tiles * config::TILE_SIZE as f32
}

fn distance(a: (f32, f32), b: (f32, f32)) -> f32 {
    distance_sq(a, b).det_sqrt()
}

fn distance_sq(a: (f32, f32), b: (f32, f32)) -> f32 {
    let dx = a.0 - b.0;
    let dy = a.1 - b.1;
    dx * dx + dy * dy
}

#[cfg(test)]
mod tests;
