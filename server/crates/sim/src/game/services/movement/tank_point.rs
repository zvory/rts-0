use super::{
    pivot_drive::{hull_turn_rate, rotate_toward},
    standability,
};
use super::{speed, Occupancy, SpatialIndex};
use crate::game::entity::{EntityKind, EntityStore, Order};
use crate::game::map::Map;

pub(super) fn advance(
    map: &Map,
    entities: &mut EntityStore,
    occ: &Occupancy,
    spatial: &SpatialIndex,
    teams: &crate::game::teams::TeamRelations,
) {
    let mut blockers = crate::game::services::standability::UnitBlockers::new(entities);
    for id in entities.ids() {
        let Some(tank) = entities.get(id) else {
            continue;
        };
        let Order::Point { facing } = tank.order() else {
            continue;
        };
        if tank.kind != EntityKind::Tank || tank.hp == 0 || !facing.is_finite() {
            continue;
        }
        let next = rotate_toward(
            tank.facing(),
            facing,
            hull_turn_rate(
                tank,
                speed::tank_trap_multiplier(map, entities, spatial, tank),
            ),
        );
        let allowed = standability::unit_static_standable(
            occ,
            map,
            tank.kind,
            tank.pos_x(),
            tank.pos_y(),
            next,
        ) && blockers.motion_clear(tank, (tank.pos_x(), tank.pos_y()), next, teams);
        if let Some(tank) = entities.get_mut(id).filter(|_| allowed) {
            tank.set_facing(next);
            blockers.update(tank);
        }
    }
}
