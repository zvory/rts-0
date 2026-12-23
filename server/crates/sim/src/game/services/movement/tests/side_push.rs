use super::*;

#[test]
fn moving_infantry_passes_stationary_blocker_with_small_side_push() {
    for mover_kind in [
        EntityKind::MachineGunner,
        EntityKind::Rifleman,
        EntityKind::Worker,
    ] {
        for blocker_kind in [
            EntityKind::Worker,
            EntityKind::Rifleman,
            EntityKind::MachineGunner,
        ] {
            let map = flat_map(1);
            let mut entities = EntityStore::new();
            let (x, y) = map.tile_center(20, 20);
            let mover = entities.spawn_unit(1, mover_kind, x, y).unwrap();
            let blocker = entities.spawn_unit(1, blocker_kind, x + 30.0, y).unwrap();
            if blocker_kind == EntityKind::MachineGunner {
                entities
                    .get_mut(blocker)
                    .unwrap()
                    .set_weapon_setup(WeaponSetup::Deployed);
            }
            mark_moving(&mut entities, mover, (x + 200.0, y));
            let occ = Occupancy::build(&map, &entities);
            for tick in 0..100 {
                let spatial = SpatialIndex::build(&entities, map.width, map.height);
                movement_system(&map, &mut entities, &[], &occ, &spatial, tick);
                let spatial = SpatialIndex::build(&entities, map.width, map.height);
                resolve_collisions(&mut entities, &spatial, &map, &occ);
            }
            let mover_pos = pos(&entities, mover);
            let blocker_pos = pos(&entities, blocker);
            assert!(
                mover_pos.0 > blocker_pos.0 + 20.0,
                "{mover_kind:?} failed to pass {blocker_kind:?}: {mover_pos:?}, {blocker_pos:?}"
            );
            assert!(
                (blocker_pos.1 - y).abs() > 1.0,
                "blocker should yield sideways"
            );
            assert!(
                moved_distance((x + 30.0, y), blocker_pos) < 32.0,
                "blocker should only move a small distance: {blocker_pos:?}"
            );
        }
    }
}

#[test]
fn moving_infantry_does_not_side_push_another_moving_unit() {
    let map = flat_map(1);
    let mut entities = EntityStore::new();
    let (x, y) = map.tile_center(20, 20);
    let a = entities
        .spawn_unit(1, EntityKind::MachineGunner, x, y)
        .unwrap();
    let b = entities
        .spawn_unit(1, EntityKind::Worker, x + 18.0, y)
        .unwrap();
    mark_moving(&mut entities, a, (x + 200.0, y));
    mark_moving(&mut entities, b, (x + 200.0, y));
    let occ = Occupancy::build(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    resolve_collisions(&mut entities, &spatial, &map, &occ);
    assert_eq!(pos(&entities, a).1, y);
    assert_eq!(pos(&entities, b).1, y);
    assert!(body_overlap_depth(&entities, a, b) <= COLLISION_EPS_PX);
}

#[test]
fn infantry_side_push_respects_wall_clearance() {
    let mut map = flat_map(1);
    for tx in 0..map.width {
        map.terrain[(21 * map.width + tx) as usize] = crate::protocol::terrain::WATER;
    }
    let mut entities = EntityStore::new();
    let (x, _) = map.tile_center(20, 20);
    let worker_radius = config::unit_stats(EntityKind::Worker).unwrap().radius;
    let gunner_radius = config::unit_stats(EntityKind::MachineGunner)
        .unwrap()
        .radius;
    let y = 21.0 * config::TILE_SIZE as f32 - worker_radius - 0.1;
    let mover_y = y - (gunner_radius - worker_radius);
    let mover = entities
        .spawn_unit(1, EntityKind::MachineGunner, x, mover_y)
        .unwrap();
    let blocker = entities
        .spawn_unit(1, EntityKind::Worker, x + 18.0, y)
        .unwrap();
    mark_moving(&mut entities, mover, (x + 200.0, mover_y));
    let occ = Occupancy::build(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    resolve_collisions(&mut entities, &spatial, &map, &occ);
    for id in [mover, blocker] {
        let e = entities.get(id).unwrap();
        assert!(standability::unit_static_standable(
            &map,
            &occ,
            e.kind,
            e.pos_x(),
            e.pos_y()
        ));
    }
    assert!(body_overlap_depth(&entities, mover, blocker) <= COLLISION_EPS_PX);
}

#[test]
fn light_traffic_passes_without_walking_heavy_blockers_sideways() {
    for kind in [EntityKind::Tank, EntityKind::AntiTankGun] {
        for reversed in [false, true] {
            let map = flat_map(1);
            let mut entities = EntityStore::new();
            let (x, y) = map.tile_center(20, 20);
            let spawn = |store: &mut EntityStore, kind, x| store.spawn_unit(1, kind, x, y).unwrap();
            let (mover, blocker) = if reversed {
                let blocker = spawn(&mut entities, kind, x + 40.0);
                (spawn(&mut entities, EntityKind::Panzerfaust, x), blocker)
            } else {
                (
                    spawn(&mut entities, EntityKind::Panzerfaust, x),
                    spawn(&mut entities, kind, x + 40.0),
                )
            };
            if kind == EntityKind::AntiTankGun {
                entities
                    .get_mut(blocker)
                    .unwrap()
                    .set_weapon_setup(WeaponSetup::Deployed);
            }
            let start = pos(&entities, blocker);
            mark_moving(&mut entities, mover, (x + 200.0, y));
            let occ = Occupancy::build(&map, &entities);
            for tick in 0..150 {
                let spatial = SpatialIndex::build(&entities, map.width, map.height);
                movement_system(&map, &mut entities, &[], &occ, &spatial, tick);
                let spatial = SpatialIndex::build(&entities, map.width, map.height);
                resolve_collisions(&mut entities, &spatial, &map, &occ);
                assert_eq!(pos(&entities, blocker), start, "{kind:?} at tick {tick}");
                assert!(body_overlap_depth(&entities, blocker, mover) <= COLLISION_EPS_PX);
            }
            assert!(
                pos(&entities, mover).0 > start.0 + 40.0,
                "failed to pass {kind:?}"
            );
        }
    }
}

#[test]
fn deploying_shifts_more_of_the_overlap_to_the_same_neighbor() {
    let map = flat_map(1);
    let (x, y) = map.tile_center(20, 20);
    let gun_shift = |deployed| {
        let mut entities = EntityStore::new();
        let gun = entities
            .spawn_unit(1, EntityKind::AntiTankGun, x, y)
            .unwrap();
        if deployed {
            entities
                .get_mut(gun)
                .unwrap()
                .set_weapon_setup(WeaponSetup::Deployed);
        }
        let car = entities
            .spawn_unit(1, EntityKind::ScoutCar, x + 18.0, y)
            .unwrap();
        let before = pos(&entities, gun);
        let occ = Occupancy::build(&map, &entities);
        let spatial = SpatialIndex::build(&entities, map.width, map.height);
        resolve_collisions(&mut entities, &spatial, &map, &occ);
        assert!(body_overlap_depth(&entities, gun, car) <= COLLISION_EPS_PX);
        moved_distance(before, pos(&entities, gun))
    };
    let mobile = gun_shift(false);
    let deployed = gun_shift(true);
    assert!(
        deployed > 0.0 && mobile > 2.0 * deployed,
        "{mobile} vs {deployed}"
    );
}

#[test]
fn enemy_beside_mover_blocks_only_the_passing_nudge() {
    let map = flat_map(2);
    let mut entities = EntityStore::new();
    let (x, y) = map.tile_center(20, 20);
    let mover = entities.spawn_unit(1, EntityKind::Rifleman, x, y).unwrap();
    let radius = entities.get(mover).unwrap().radius();
    let hull = unit_body_with_facing(EntityKind::Tank, x, y, 0.0).unwrap();
    let tank_x = x + (x - hull.aabb().min_x) + radius - 1.0;
    let tank = entities.spawn_unit(1, EntityKind::Tank, tank_x, y).unwrap();
    let tank_start = pos(&entities, tank);
    entities.get_mut(tank).unwrap().set_facing(0.0);
    mark_moving(&mut entities, mover, (x + 200.0, y));
    entities.get_mut(mover).unwrap().set_facing(0.0);
    // The lower-ID mover would step toward negative Y to pass the tank.
    let enemy = entities
        .spawn_unit(2, EntityKind::Rifleman, x, y - 2.0 * radius - 0.5)
        .unwrap();
    let occ = Occupancy::build(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    assert!(body_overlap_depth(&entities, mover, tank) > COLLISION_EPS_PX);
    resolve_collisions_with_teams(
        &mut entities,
        &spatial,
        &map,
        &occ,
        &crate::game::teams::TeamRelations::from_player_teams([(1, 1), (2, 2)]),
    );
    assert!(body_overlap_depth(&entities, mover, tank) <= COLLISION_EPS_PX);
    assert!(body_overlap_depth(&entities, mover, enemy) <= COLLISION_EPS_PX);
    assert_eq!(pos(&entities, mover).1, y);
    assert_eq!(pos(&entities, tank), tank_start);
}
