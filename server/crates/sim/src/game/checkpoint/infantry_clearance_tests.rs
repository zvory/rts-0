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
