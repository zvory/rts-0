use super::*;

#[test]
fn point_tanks_rotate_at_normal_rate_without_translation() {
    let map = flat_map(2);
    let mut entities = EntityStore::new();
    let a = entities
        .spawn_unit(1, EntityKind::Tank, 500.0, 500.0)
        .unwrap();
    let b = entities
        .spawn_unit(1, EntityKind::Tank, 700.0, 500.0)
        .unwrap();
    let desired = std::f32::consts::FRAC_PI_2;
    for (id, start) in [(a, 0.0), (b, std::f32::consts::PI)] {
        let tank = entities.get_mut(id).unwrap();
        tank.set_facing(start);
        tank.set_order(Order::Point { facing: desired });
    }
    let occ = Occupancy::build(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    super::super::tank_point::advance(
        &map,
        &mut entities,
        &occ,
        &spatial,
        &crate::game::teams::TeamRelations::from_player_teams([]),
    );
    assert!((entities.get(a).unwrap().facing() - TANK_BODY_TURN_RATE_RAD_PER_TICK).abs() < 0.0001);
    for _ in 0..100 {
        super::super::tank_point::advance(
            &map,
            &mut entities,
            &occ,
            &spatial,
            &crate::game::teams::TeamRelations::from_player_teams([]),
        );
    }
    for (id, x) in [(a, 500.0), (b, 700.0)] {
        let tank = entities.get(id).unwrap();
        assert!((tank.facing() - desired).abs() < 0.0001);
        assert_eq!((tank.pos_x(), tank.pos_y()), (x, 500.0));
        assert!(matches!(tank.order(), Order::Point { .. }));
    }
}

#[test]
fn tank_plus_point_turn_is_fifty_percent_faster() {
    let map = flat_map(2);
    let mut entities = EntityStore::new();
    let id = entities
        .spawn_unit(1, EntityKind::Tank, 500.0, 500.0)
        .unwrap();
    let tank = entities.get_mut(id).unwrap();
    tank.combat.as_mut().unwrap().tank_plus = true;
    tank.set_order(Order::Point {
        facing: std::f32::consts::FRAC_PI_2,
    });
    let occ = Occupancy::build(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    super::super::tank_point::advance(
        &map,
        &mut entities,
        &occ,
        &spatial,
        &crate::game::teams::TeamRelations::from_player_teams([]),
    );
    assert!(
        (entities.get(id).unwrap().facing() - TANK_BODY_TURN_RATE_RAD_PER_TICK * 1.5).abs()
            < 0.0001
    );
}

#[test]
fn trap_overlap_halves_tank_hull_turns_for_move_point_and_armor_reaction() {
    let map = flat_map(1);
    let (trap_x, y) = map.tile_center(12, 12);
    let x = trap_x - config::TILE_SIZE as f32;
    let desired = std::f32::consts::FRAC_PI_3;
    let target = (x + 100.0, y + 100.0 * desired.det_sin() / desired.det_cos());
    assert_ne!(map.tile_of(x, y), map.tile_of(trap_x, y));

    for maneuver in ["move", "point", "armor reaction"] {
        for (completed, expected_scale) in [(false, 1.0), (true, 0.5)] {
            let mut entities = EntityStore::new();
            entities
                .spawn_building(2, EntityKind::TankTrap, trap_x, y, completed)
                .unwrap();
            let id = entities.spawn_unit(1, EntityKind::Tank, x, y).unwrap();
            let tank = entities.get_mut(id).unwrap();
            tank.set_facing(0.0);
            assert!(unit_body_intersects_rect(
                unit_body_for_entity(tank).unwrap(),
                tile_rect(12, 12),
            ));
            match maneuver {
                "move" => mark_moving(&mut entities, id, target),
                "point" => tank.set_order(Order::Point { facing: desired }),
                _ => {
                    tank.hold_position();
                    tank.lock_tank_armor_reaction_source(target, 0);
                }
            }

            let occ = Occupancy::build(&map, &entities);
            let spatial = SpatialIndex::build(&entities, map.width, map.height);
            movement_system(&map, &mut entities, &[], &occ, &spatial, 1);

            let facing = entities.get(id).unwrap().facing();
            let expected = TANK_BODY_TURN_RATE_RAD_PER_TICK * expected_scale;
            assert!(
                (facing - expected).abs() < 0.0001,
                "{maneuver}, completed={completed}: expected {expected}, got {facing}"
            );
        }
    }
}
