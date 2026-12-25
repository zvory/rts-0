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
mod tests {
    use super::*;
    use crate::game::entity::EntityKind;

    #[test]
    fn legacy_setup_moves_only_infantry_whose_grown_body_hits_terrain() {
        let mut map = Map {
            width: 20,
            height: 20,
            terrain: vec![crate::protocol::terrain::GRASS; 400],
            ..Default::default()
        };
        map.unwalkable_tiles.push((10, 10));
        let mut entities = EntityStore::new();
        let unit = entities
            .spawn_unit(1, EntityKind::Rifleman, 309.0, 336.0)
            .unwrap();
        let clear = entities
            .spawn_unit(1, EntityKind::Rifleman, 272.0, 336.0)
            .unwrap();
        restore_legacy_positions(&map, &mut entities).unwrap();

        let repaired = entities.get(unit).unwrap();
        assert_eq!((repaired.pos_x(), repaired.pos_y()), (308.0, 336.0));
        assert!(has_static_clearance(
            &map,
            &Occupancy::build(&map, &entities),
            repaired
        ));
        let untouched = entities.get(clear).unwrap();
        assert_eq!((untouched.pos_x(), untouched.pos_y()), (272.0, 336.0));
    }
}
