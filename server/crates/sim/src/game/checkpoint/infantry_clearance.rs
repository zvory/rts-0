use super::{CheckpointPayloadError, Entity, EntityStore, Map};
use crate::config;
use crate::game::entity::Order;
use crate::game::services::{occupancy::Occupancy, standability};

pub(super) fn restore_legacy_positions(
    map: &Map,
    entities: &mut EntityStore,
) -> Result<(), CheckpointPayloadError> {
    let blocked_ids: Vec<_> = {
        let occupancy = Occupancy::build(map, entities);
        entities
            .iter()
            .filter(|entity| {
                config::is_entrenchment_eligible_infantry(entity.kind)
                    && !has_static_clearance(map, &occupancy, entity)
            })
            .map(|entity| entity.id)
            .collect()
    };
    for id in blocked_ids {
        let Some(entity) = entities.get(id) else {
            continue;
        };
        let position = (entity.pos_x(), entity.pos_y());
        let occupancy = Occupancy::build(map, entities);
        let Some((x, y)) = standability::nearest_blink_landing(
            map,
            &occupancy,
            entities,
            entity,
            position,
            config::TILE_SIZE as f32,
        ) else {
            return Err(CheckpointPayloadError::InvalidValue {
                field: "entities.legacyInfantryPosition",
            });
        };
        if let Some(entity) = entities.get_mut(id) {
            entity.set_position(x, y);
            let order = entity.order();
            entity.replace_active_order(Order::Idle);
            entity.set_order(order);
        }
    }
    Ok(())
}

fn has_static_clearance(map: &Map, occupancy: &Occupancy, entity: &Entity) -> bool {
    standability::unit_static_standable_with_facing(
        map,
        occupancy,
        entity.kind,
        entity.pos_x(),
        entity.pos_y(),
        entity.facing(),
    )
}

#[cfg(test)]
#[path = "infantry_clearance_tests.rs"]
mod tests;
