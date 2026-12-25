use super::*;

#[test]
fn unwalkable_tiles_reject_bodies_spawns_and_building_footprints() {
    let mut map = Map {
        width: 24,
        height: 24,
        terrain: vec![crate::protocol::terrain::GRASS; 24 * 24],
        elevation: vec![0; 24 * 24],
        ..Default::default()
    };
    map.unwalkable_tiles = vec![(10, 10)];
    let entities = EntityStore::new();
    let occ = Occupancy::build(&map, &entities);
    let center = map.tile_center(10, 10);
    assert!(!unit_static_standable(
        &map,
        &occ,
        EntityKind::Rifleman,
        center.0,
        center.1
    ));
    assert!(!unit_spawn_standable(
        &map,
        &occ,
        &entities,
        EntityKind::Rifleman,
        center.0,
        center.1
    ));
    assert!(!building_site_clear(
        &map,
        &entities,
        EntityKind::Depot,
        9,
        9
    ));
    // A legal center is insufficient when the body overlaps a blocked tile edge.
    let edge_x = 10.0 * config::TILE_SIZE as f32 - 1.0;
    assert!(!unit_static_standable(
        &map,
        &occ,
        EntityKind::Rifleman,
        edge_x,
        center.1
    ));
    let clear = map.tile_center(8, 10);
    assert!(unit_spawn_standable(
        &map,
        &occ,
        &entities,
        EntityKind::Rifleman,
        clear.0,
        clear.1
    ));
}

#[test]
fn kriegsia_infantry_routes_require_the_enlarged_body_clearance() {
    let map = Map {
        width: 24,
        height: 24,
        terrain: vec![crate::protocol::terrain::GRASS; 24 * 24],
        elevation: vec![0; 24 * 24],
        unwalkable_tiles: vec![(10, 10)],
        ..Default::default()
    };
    let entities = EntityStore::new();
    let occ = Occupancy::build(&map, &entities);
    let tile = config::TILE_SIZE as f32;
    let blocked_edge = 10.0 * tile;
    let start_y = 9.0 * tile;
    let end_y = 12.0 * tile;

    for (kind, radius) in [
        (EntityKind::Rifleman, 11.88),
        (EntityKind::Binoculars, 11.88),
        (EntityKind::Panzerfaust, 11.88),
        (EntityKind::MachineGunner, 13.2),
    ] {
        let tight_x = blocked_edge - radius + 0.25;
        assert!(!unit_static_segment_standable(
            &map,
            &occ,
            kind,
            (tight_x, start_y),
            (tight_x, end_y)
        ));
        let clear_x = blocked_edge - radius - 0.25;
        assert!(unit_static_segment_standable(
            &map,
            &occ,
            kind,
            (clear_x, start_y),
            (clear_x, end_y)
        ));
    }
}
