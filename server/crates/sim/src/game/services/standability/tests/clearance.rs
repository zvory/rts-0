use super::*;

#[test]
fn clearance_shortcut_matches_exact_checks_across_body_shapes_and_tile_edges() {
    let mut map = flat_map(18);
    set_tile(&mut map, 4, 4, crate::protocol::terrain::WATER);
    map.no_vehicle_tiles.push((12, 5));
    map.unwalkable_tiles.push((13, 14));
    map.doodads.push(crate::protocol::MapDoodad {
        id: 1,
        type_id: "tree.alder".to_owned(),
        x: 6 * config::TILE_SIZE,
        y: 13 * config::TILE_SIZE,
        color: None,
    });
    let mut entities = EntityStore::new();
    let (bx, by) = footprint_center(&map, EntityKind::Depot, 8, 8);
    entities
        .spawn_building(1, EntityKind::Depot, bx, by, true)
        .unwrap();
    let occ = Occupancy::build(&map, &entities);
    let tile = config::TILE_SIZE as f32;
    let mut shortcuts = [0usize; 2];
    for kind in EntityKind::ALL {
        let class = movement_body_class(kind);
        for tx in 0..map.width {
            for ty in 0..map.height {
                for (offset, facing) in [
                    (-0.0001, 0.0),
                    (0.001, 0.5),
                    (tile * 0.5, std::f32::consts::FRAC_PI_2),
                    (tile - 0.001, -2.2),
                ] {
                    let x = tx as f32 * tile + offset;
                    let y = ty as f32 * tile + offset;
                    let (sx, sy) = stored_position(x, y).unwrap();
                    let Some(body) = unit_body_with_facing(kind, sx, sy, facing) else {
                        continue;
                    };
                    if occ.body_definitely_clear(sx, sy, class, body.bounding_radius()) {
                        shortcuts[usize::from(class == MovementBodyClass::VehicleBody)] += 1;
                    }
                    assert_eq!(
                        unit_static_standable_with_facing(&map, &occ, kind, x, y, facing),
                        body_standable_exact(&map, &occ, kind, body),
                        "{kind:?} at ({x}, {y}) facing {facing}",
                    );
                }
            }
        }
    }
    assert!(shortcuts.into_iter().all(|count| count > 0));
    // A trunk just across the far edge of the adjacent tile can touch a tank.
    let x = 5.0 * tile - 0.001;
    let y = 13.0 * tile;
    let facing = (config::TANK_BODY_WIDTH_PX * 0.5 + config::TANK_BODY_CLEARANCE_PX)
        .det_atan2(config::TANK_BODY_LENGTH_PX * 0.5 + config::TANK_BODY_CLEARANCE_PX);
    let tank = unit_body_with_facing(EntityKind::Tank, x, y, facing).unwrap();
    assert!(!occ.body_definitely_clear(
        x,
        y,
        MovementBodyClass::VehicleBody,
        tank.bounding_radius()
    ));
    assert!(!unit_static_standable_with_facing(
        &map,
        &occ,
        EntityKind::Tank,
        x,
        y,
        facing
    ));
    assert!(!occ.body_definitely_clear(x, y, MovementBodyClass::InfantryLike, tile));
}
