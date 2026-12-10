use super::{
    unit_body_for_entity, unit_body_overlap, unit_static_standable, CollisionSide, EntityStore,
    Map, Occupancy, TeamRelations, UnitBlockers, UnitBody, COLLISION_EPS_PX,
};
use crate::game::entity::{uses_oriented_vehicle_body, Order, WeaponSetup};
use rts_rules::math::GameplayMath as _;

/// Returns whether a vehicle was displaced when a firing ally has right of way.
pub(super) fn resolve(
    entities: &mut EntityStore,
    blockers: &mut UnitBlockers,
    map: &Map,
    occ: &Occupancy,
    teams: &TeamRelations,
    pair: (CollisionSide, UnitBody, CollisionSide, UnitBody),
    contact: (f32, f32, f32),
) -> Option<bool> {
    let (a_side, a_body, b_side, b_body) = pair;
    let (nx, ny, overlap) = contact;
    let (driver, parked, parked_body, away) = match (
        firing_vehicle(entities, a_side),
        firing_vehicle(entities, b_side),
    ) {
        (true, false) if passing_vehicle(b_side) => Some((b_side, a_side, a_body, (nx, ny))),
        (false, true) if passing_vehicle(a_side) => Some((a_side, b_side, b_body, (-nx, -ny))),
        _ => None,
    }?;
    let side = (-parked.facing.det_sin(), parked.facing.det_cos());
    let offset = (driver.x - parked.x) * side.0 + (driver.y - parked.y) * side.1;
    let sign = if offset.abs() > COLLISION_EPS_PX {
        offset.signum()
    } else if driver.id < parked.id {
        -1.0
    } else {
        1.0
    };
    let separation = overlap + 2.0 * COLLISION_EPS_PX;
    let retreat = (
        driver.x + away.0 * separation,
        driver.y + away.1 * separation,
    );
    let slide = (side.0 * sign, side.1 * sign);
    // Give the passing vehicle a small lateral step even for square rear contact.
    // Falling back to the separation step makes it queue in a narrow gap.
    let drift = separation.clamp(0.5, 2.0);
    let candidates = [
        (retreat.0 + slide.0 * drift, retreat.1 + slide.1 * drift),
        retreat,
    ];
    if let Some(entity) = entities.get_mut(driver.id) {
        for target in candidates {
            let start = (driver.x, driver.y);
            let travel = (target.0 - start.0).det_hypot(target.1 - start.1);
            let steps = (travel / 0.5).ceil().max(1.0) as u32;
            let clear = (1..=steps).all(|step| {
                let fraction = step as f32 / steps as f32;
                let x = start.0 + (target.0 - start.0) * fraction;
                let y = start.1 + (target.1 - start.1) * fraction;
                unit_static_standable(occ, map, driver, x, y, driver.facing)
            });
            if !clear || !blockers.motion_clear(entity, target, driver.facing, teams) {
                continue;
            }
            entity.set_position(target.0, target.1);
            let separated = unit_body_for_entity(entity).is_some_and(|body| {
                unit_body_overlap(body, parked_body)
                    .is_none_or(|contact| contact.depth <= COLLISION_EPS_PX)
            });
            if separated {
                blockers.update(entity);
                return Some(true);
            }
            entity.set_position(start.0, start.1);
        }
    }
    Some(false)
}

fn passing_vehicle(side: CollisionSide) -> bool {
    uses_oriented_vehicle_body(side.kind) && !side.path_empty
}

fn firing_vehicle(entities: &EntityStore, side: CollisionSide) -> bool {
    uses_oriented_vehicle_body(side.kind)
        && side.path_empty
        && entities.get(side.id).is_some_and(|entity| {
            entity.target_id().is_some()
                || entity
                    .movement
                    .as_ref()
                    .is_some_and(|movement| movement.barrage_unload_ticks > 0)
                || (entity.weapon_setup() == WeaponSetup::Deployed
                    && matches!(
                        entity.order(),
                        Order::ArtilleryPointFire(_) | Order::ArtilleryBlanketFire { .. }
                    ))
        })
}
