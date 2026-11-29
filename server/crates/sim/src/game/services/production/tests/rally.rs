use super::*;

#[test]
fn produced_unit_rallies_to_nearest_free_tile() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let resource_depot = spawn_building_training(
        &map,
        &mut entities,
        10,
        10,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let blocked = map.tile_center(18, 10);
    let blocker = entities
        .spawn_unit(1, EntityKind::Worker, blocked.0, blocked.1)
        .expect("rally destination blocker should spawn");
    let rally = (blocked.0 + 14.0, blocked.1);
    entities
        .get_mut(resource_depot)
        .expect("resource depot")
        .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    let mut players = vec![player(1)];

    tick_production(&map, &mut entities, &mut players);

    let worker = entities
        .iter()
        .find(|entity| {
            entity.id != blocker
                && entity.owner == 1
                && entity.kind == EntityKind::Worker
                && entity.hp > 0
        })
        .expect("worker should spawn");
    assert_eq!(worker.path_goal(), Some(map.tile_center(19, 10)));
    assert_eq!(
        entities
            .get(resource_depot)
            .expect("resource depot")
            .rally_point(),
        Some(rally),
        "resolving this unit's destination must not move the producer's rally marker"
    );
}

#[test]
fn simultaneous_production_reserves_distinct_rally_tiles() {
    let map = flat_map(40);
    let mut entities = EntityStore::new();
    let left = spawn_building_training(
        &map,
        &mut entities,
        5,
        5,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let right = spawn_building_training(
        &map,
        &mut entities,
        28,
        5,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let rally = map.tile_center(20, 20);
    for producer in [left, right] {
        entities
            .get_mut(producer)
            .expect("resource depot")
            .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    }
    let mut players = vec![player(1)];

    tick_production(&map, &mut entities, &mut players);

    let goals = entities
        .iter()
        .filter(|entity| entity.owner == 1 && entity.kind == EntityKind::Worker)
        .filter_map(|entity| entity.path_goal())
        .collect::<Vec<_>>();
    assert_eq!(goals.len(), 2, "both workers should receive rally orders");
    assert_ne!(
        goals[0], goals[1],
        "an earlier produced unit's pending destination should reserve its tile"
    );
    assert!(
        goals.contains(&rally),
        "the first produced worker should keep the exact free rally tile"
    );
}

#[test]
fn produced_unit_uses_nearest_reachable_free_rally_tile() {
    let mut map = flat_map(32);
    for ty in 0..map.height {
        let index = map.index(16, ty);
        map.terrain[index] = terrain::ROCK;
    }
    let mut entities = EntityStore::new();
    let resource_depot = spawn_building_training(
        &map,
        &mut entities,
        6,
        10,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let rally = map.tile_center(24, 10);
    entities
        .get_mut(resource_depot)
        .expect("resource depot")
        .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    let mut players = vec![player(1)];

    tick_production(&map, &mut entities, &mut players);

    let goal = entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::Worker)
        .and_then(|entity| entity.path_goal())
        .expect("worker should receive a reachable rally goal");
    assert!(
        goal.0 < 16.0 * crate::config::TILE_SIZE as f32,
        "the rally goal must stay on the worker's side of the impassable wall, got {goal:?}"
    );
}

#[test]
fn hidden_enemy_does_not_change_produced_unit_rally_goal() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let resource_depot = spawn_building_training(
        &map,
        &mut entities,
        10,
        10,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let rally = map.tile_center(24, 24);
    let enemy = entities
        .spawn_unit(2, EntityKind::Worker, rally.0, rally.1)
        .expect("hidden enemy should spawn");
    entities
        .get_mut(resource_depot)
        .expect("resource depot")
        .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    let mut players = vec![player(1), player(2)];

    tick_production(&map, &mut entities, &mut players);

    let produced = entities
        .iter()
        .find(|entity| entity.id != enemy && entity.owner == 1 && entity.kind == EntityKind::Worker)
        .expect("worker should be produced");
    assert_eq!(
        produced.path_goal(),
        Some(rally),
        "hidden enemy occupancy must not leak through the produced unit's rally order"
    );
}

#[test]
fn visible_enemy_blocks_produced_unit_rally_goal() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let resource_depot = spawn_building_training(
        &map,
        &mut entities,
        10,
        10,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let rally = map.tile_center(24, 24);
    entities
        .spawn_unit(2, EntityKind::Worker, rally.0, rally.1)
        .expect("visible enemy should spawn");
    let observer = map.tile_center(24, 20);
    entities
        .spawn_unit(1, EntityKind::Rifleman, observer.0, observer.1)
        .expect("friendly observer should spawn");
    entities
        .get_mut(resource_depot)
        .expect("resource depot")
        .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    let mut players = vec![player(1), player(2)];
    let mut fog = Fog::new(map.width, map.height);
    fog.recompute(&[1, 2], &entities, &map);

    tick_production_with_fog(&map, &mut entities, &mut players, &fog);

    let produced = entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::Worker)
        .expect("worker should be produced");
    assert_ne!(
        produced.path_goal(),
        Some(rally),
        "visible enemy occupancy should reserve the selected rally tile"
    );
}

#[test]
fn enemy_future_goal_does_not_reserve_rally_tile() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let resource_depot = spawn_building_training(
        &map,
        &mut entities,
        10,
        10,
        EntityKind::ResourceDepot,
        EntityKind::Worker,
    );
    let rally = map.tile_center(24, 24);
    let enemy_pos = map.tile_center(22, 24);
    let enemy = entities
        .spawn_unit(2, EntityKind::Worker, enemy_pos.0, enemy_pos.1)
        .expect("enemy should spawn");
    {
        let enemy = entities.get_mut(enemy).expect("enemy");
        enemy.replace_active_order(Order::move_to(rally.0, rally.1));
        enemy.set_path_goal(Some(rally));
        enemy.mark_move_phase(crate::game::entity::MovePhase::AwaitingPath);
    }
    let observer = map.tile_center(22, 20);
    entities
        .spawn_unit(1, EntityKind::Rifleman, observer.0, observer.1)
        .expect("friendly observer should spawn");
    entities
        .get_mut(resource_depot)
        .expect("resource depot")
        .set_rally_point(Some(RallyIntent::new(RallyKind::Move, rally.0, rally.1)));
    let mut players = vec![player(1), player(2)];
    let mut fog = Fog::new(map.width, map.height);
    fog.recompute(&[1, 2], &entities, &map);

    tick_production_with_fog(&map, &mut entities, &mut players, &fog);

    let produced = entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::Worker)
        .expect("worker should be produced");
    assert_eq!(
        produced.path_goal(),
        Some(rally),
        "an enemy's private future destination must not influence the rally order"
    );
}

#[test]
fn line_rally_samples_arc_length_independently_and_reproducibly() {
    use crate::game::entity::PointIntent;
    let mut rally = RallyIntent::new(RallyKind::Move, 100.0, 100.0);
    rally.points = vec![
        PointIntent { x: 100.0, y: 100.0 },
        PointIntent { x: 200.0, y: 100.0 },
        PointIntent {
            x: 200.0,
            y: 1000.0,
        },
    ];
    let mut short_segment = 0;
    let mut buckets = [0; 10];
    for unit in 1..=10000 {
        let p = rally.sample_point(7, unit as u64);
        assert_eq!(
            p,
            rally.sample_point(7, unit as u64),
            "checkpoint/replay samples must repeat"
        );
        let distance = if p.y == 100.0 {
            short_segment += 1;
            p.x - 100.0
        } else {
            assert_eq!(p.x, 200.0);
            100.0 + p.y - 100.0
        };
        assert!((0.0..1000.0).contains(&distance));
        buckets[(distance / 100.0) as usize] += 1;
    }
    assert!(
        (850..1150).contains(&short_segment),
        "sampling must weight segment length, not vertex count"
    );
    assert!(
        buckets.iter().all(|n| (850..1150).contains(n)),
        "samples should span the whole line: {buckets:?}"
    );
    assert_ne!(rally.sample_point(1, 0), rally.sample_point(2, 0));
}

#[test]
fn produced_line_rally_ignores_occupied_sample_and_resolves_queued_line() {
    use crate::game::entity::PointIntent;
    let map = flat_map(40);
    let mut entities = EntityStore::new();
    let barracks = spawn_building_training(
        &map,
        &mut entities,
        5,
        5,
        EntityKind::Barracks,
        EntityKind::Rifleman,
    );
    let mut rally = RallyIntent::new(RallyKind::Move, 600.0, 600.0);
    rally.points = vec![
        PointIntent { x: 600.0, y: 600.0 },
        PointIntent {
            x: 1000.0,
            y: 600.0,
        },
    ];
    // Reserve the next id with a blocker; the produced unit immediately after it must retain
    // its exact sampled point even when that point is occupied by a friendly body.
    let blocker = entities
        .spawn_unit(1, EntityKind::Rifleman, 800.0, 600.0)
        .unwrap();
    let expected = rally.sample_point(barracks, 0);
    entities
        .get_mut(blocker)
        .unwrap()
        .set_position(expected.x, expected.y);
    let mut queued = rally.clone();
    for p in &mut queued.points {
        p.y += 100.0;
    }
    queued.point.y += 100.0;
    let expected_queued = queued.sample_point(barracks, 0);
    entities
        .get_mut(barracks)
        .unwrap()
        .set_rally_point(Some(rally.clone()));
    entities
        .get_mut(barracks)
        .unwrap()
        .append_rally_stage(queued, 4);
    tick_production(&map, &mut entities, &mut [player(1)]);
    let produced = entities.get(blocker + 1).expect("rifleman produced");
    assert_eq!(produced.path_goal(), Some((expected.x, expected.y)));
    assert!(
        matches!(produced.queued_orders().first(), Some(OrderIntent::AttackMove(p)) if *p == expected_queued)
    );
    assert_eq!(
        entities.get(barracks).unwrap().rally_plan()[0],
        rally,
        "producer retains original line"
    );
}

#[test]
fn line_rally_power_of_two_prefixes_are_evenly_spaced() {
    use crate::game::entity::PointIntent;
    let mut rally = RallyIntent::new(RallyKind::Move, 0.0, 0.0);
    rally.points = vec![
        PointIntent { x: 0.0, y: 0.0 },
        PointIntent { x: 1024.0, y: 0.0 },
    ];
    for count in [2, 4, 8, 16, 32, 64] {
        let mut goals: Vec<_> = (0..count).map(|n| rally.sample_point(10, n).x).collect();
        goals.sort_by(f32::total_cmp);
        let spacing = 1024.0 / count as f32;
        for (index, x) in goals.iter().enumerate() {
            assert_eq!(*x, index as f32 * spacing);
        }
    }
    let boundary = rally.sample_point(u32::MAX, u64::MAX);
    assert!(boundary.x.is_finite() && (0.0..1024.0).contains(&boundary.x));
    for n in 0..32 {
        let a = rally.sample_point(17, n).x;
        let b = rally.sample_point(18, n).x;
        assert_eq!(
            rally.sample_point(17, n),
            rally.sample_point(27, n),
            "modulo ten repeats the building phase"
        );
        assert!(
            ((b - a).rem_euclid(1024.0) - 102.4).abs() < 0.0002,
            "building phases shift the same pattern by a tenth"
        );
    }
}

#[test]
fn blocked_line_rally_production_does_not_skip_sequence_entries() {
    use crate::game::entity::PointIntent;
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let factory = spawn_factory(&map, &mut entities, 8, 8);
    let mut rally = RallyIntent::new(RallyKind::Move, 600.0, 600.0);
    rally.points = vec![
        PointIntent { x: 600.0, y: 600.0 },
        PointIntent { x: 900.0, y: 600.0 },
    ];
    entities
        .get_mut(factory)
        .unwrap()
        .set_rally_point(Some(rally.clone()));
    let blockers = block_all_spawn_points(&map, &mut entities, factory);
    let mut players = [player(1)];
    tick_production(&map, &mut entities, &mut players);
    assert_eq!(
        entities
            .get(factory)
            .unwrap()
            .production
            .as_ref()
            .unwrap()
            .line_rally_sequence,
        0
    );
    for blocker in blockers {
        entities.remove(blocker);
    }
    tick_production(&map, &mut entities, &mut players);
    let produced = entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Tank)
        .unwrap();
    let expected = rally.sample_point(factory, 0);
    assert_eq!(produced.path_goal(), Some((expected.x, expected.y)));
    assert_eq!(
        entities
            .get(factory)
            .unwrap()
            .production
            .as_ref()
            .unwrap()
            .line_rally_sequence,
        1
    );
    entities
        .get_mut(factory)
        .unwrap()
        .append_rally_stage(rally.clone(), 4);
    assert_eq!(
        entities
            .get_mut(factory)
            .unwrap()
            .take_line_rally_sequence(),
        1,
        "appending retains the next ordinal"
    );
    entities
        .get_mut(factory)
        .unwrap()
        .set_rally_point(Some(rally));
    assert_eq!(
        entities
            .get_mut(factory)
            .unwrap()
            .take_line_rally_sequence(),
        0,
        "a new first rally restarts the pattern"
    );
}
