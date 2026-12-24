//! Shared movement rate for commanded travel and unit-relative Vector Field displacement.
use crate::config;
use crate::game::entity::{uses_oriented_vehicle_body, Entity, EntityKind, EntityStore};
use crate::game::map::Map;
use crate::game::services::geometry::{tile_rect, unit_body_for_entity, unit_body_intersects_rect};
use crate::game::services::spatial::SpatialIndex;
use crate::game::upgrade::UpgradeKind;
use crate::game::PlayerState;
use crate::rules::terrain::{movement_speed_multiplier, TerrainKind};

pub(super) fn movement_speed(
    map: &Map,
    entities: &EntityStore,
    players: &[PlayerState],
    spatial: &SpatialIndex,
    e: &Entity,
    on_wire: bool,
    trap_multiplier: f32,
) -> f32 {
    let (kind, owner, x, y) = (e.kind, e.owner, e.pos_x(), e.pos_y());
    let has_meth = players
        .iter()
        .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::Methamphetamines));
    let breakthrough_multiplier = breakthrough_speed_multiplier(
        entities,
        spatial,
        owner,
        x,
        y,
        e.breakthrough_ticks(),
        e.recent_smoke_ticks(),
    );
    let tank_plus = kind == EntityKind::Tank
        && players
            .iter()
            .any(|p| p.id == owner && p.has_upgrade(UpgradeKind::TankPlus));
    let speed_multiplier =
        if (kind == EntityKind::Binoculars || crate::rules::is_rifle_infantry(kind)) && has_meth {
            config::METHAMPHETAMINES_SPEED_MULTIPLIER
        } else if breakthrough_multiplier > 1.0 {
            breakthrough_multiplier
        } else if kind == EntityKind::MachineGunner && has_meth {
            config::METHAMPHETAMINES_SPEED_MULTIPLIER
        } else {
            1.0
        };
    let terrain_speed_multiplier = {
        let (tx, ty) = map.tile_of(x, y);
        TerrainKind::from_map_code(map.terrain_at(tx, ty))
            .map(|terrain| movement_speed_multiplier(kind, terrain))
            .unwrap_or(1.0)
    };
    e.movement_speed()
        * speed_multiplier
        * if tank_plus {
            config::TANK_PLUS_SPEED_MULTIPLIER
        } else {
            1.0
        }
        * terrain_speed_multiplier
        * map.slow_movement_multiplier_at(x, y)
        * trap_multiplier
        * if rts_rules::barbed_wire_affects(kind) && on_wire {
            0.7
        } else {
            1.0
        }
}

pub(super) fn tank_trap_multiplier(
    map: &Map,
    entities: &EntityStore,
    spatial: &SpatialIndex,
    e: &Entity,
) -> f32 {
    if overlaps_tank_trap(map, entities, spatial, e) {
        config::TANK_TRAP_SPEED_MULTIPLIER
    } else {
        1.0
    }
}

fn overlaps_tank_trap(
    map: &Map,
    entities: &EntityStore,
    spatial: &SpatialIndex,
    e: &Entity,
) -> bool {
    if !uses_oriented_vehicle_body(e.kind) {
        return false;
    }
    let Some(body) = unit_body_for_entity(e) else {
        return false;
    };
    let bounds = body.aabb();
    let (min_x, min_y) = map.tile_of(bounds.min_x, bounds.min_y);
    let (max_x, max_y) = map.tile_of(bounds.max_x, bounds.max_y);
    let overlaps_tile = |tx, ty| unit_body_intersects_rect(body, tile_rect(tx, ty));
    // A gap can be hit with neither endpoint touching the vehicle. Include the possible
    // west and north endpoints, then look east and south for each pair only once.
    spatial
        .ids_in_rect(
            min_x as i32 - 1,
            min_y as i32 - 1,
            max_x as i32,
            max_y as i32,
        )
        .filter_map(|id| entities.get(id))
        .filter(|trap| is_completed_tank_trap(trap))
        .any(|trap| {
            let (tx, ty) = map.tile_of(trap.pos_x(), trap.pos_y());
            let (tx, ty) = (tx as i32, ty as i32);
            overlaps_tile(tx, ty)
                || [(1, 0), (0, 1)].into_iter().any(|(dx, dy)| {
                    let end = (tx + 2 * dx, ty + 2 * dy);
                    map.in_bounds(end.0, end.1)
                        && overlaps_tile(tx + dx, ty + dy)
                        && spatial
                            .ids_in_rect(end.0, end.1, end.0, end.1)
                            .filter_map(|id| entities.get(id))
                            .any(is_completed_tank_trap)
                })
        })
}

fn is_completed_tank_trap(entity: &Entity) -> bool {
    entity.kind == EntityKind::TankTrap && entity.hp > 0 && !entity.under_construction()
}

/// Return the strongest current Command Car speed effect for an owned unit.
///
/// A timed Breakthrough status preserves its existing full-speed/smoke behavior. Otherwise an
/// owned, completed Command Car continuously supplies the smaller passive aura while in range.
fn breakthrough_speed_multiplier(
    entities: &EntityStore,
    spatial: &SpatialIndex,
    owner: u32,
    x: f32,
    y: f32,
    breakthrough_ticks: u16,
    recent_smoke_ticks: u16,
) -> f32 {
    if breakthrough_ticks > 0 {
        return if recent_smoke_ticks > 0 {
            config::BREAKTHROUGH_SMOKE_SPEED_MULTIPLIER
        } else {
            config::BREAKTHROUGH_BASE_SPEED_MULTIPLIER
        };
    }

    let radius_px = config::BREAKTHROUGH_RADIUS_TILES * config::TILE_SIZE as f32;
    let radius2 = radius_px * radius_px;
    let has_owned_command_car = spatial
        .ids_in_circle_bbox(x, y, radius_px)
        .any(|candidate| {
            let Some(car) = entities.get(candidate) else {
                return false;
            };
            if car.kind != EntityKind::CommandCar
                || car.owner != owner
                || car.hp == 0
                || car.under_construction()
            {
                return false;
            }
            let dx = car.pos_x() - x;
            let dy = car.pos_y() - y;
            dx * dx + dy * dy <= radius2
        });
    if has_owned_command_car {
        config::COMMAND_CAR_AURA_SPEED_MULTIPLIER
    } else {
        1.0
    }
}
