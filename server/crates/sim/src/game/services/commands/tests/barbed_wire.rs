use super::*;
#[test]
fn barbed_wire_build_order_requires_completed_training_centre() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let worker = entities
        .spawn_unit(1, EntityKind::Worker, 160.0, 160.0)
        .expect("worker should spawn");
    let mut players = vec![player_state(1), player_state(2)];

    let locked_events = apply_with_players(
        &map,
        &mut entities,
        &mut players,
        vec![(
            1,
            SimCommand::Build {
                units: vec![worker],
                building: EntityKind::BarbedWire,
                tile_x: 6,
                tile_y: 6,
                queued: false,
            },
        )],
    );
    assert!(
        matches!(
            locked_events.get(&1).and_then(|events| events.first()),
            Some(Event::Notice { msg, .. }) if msg == "Requirement not met"
        ),
        "Barbed Wire should be locked before Training Centre"
    );
    assert!(matches!(
        entities.get(worker).map(|entity| entity.order()),
        Some(Order::Idle)
    ));

    let (tx, ty) = footprint_center(&map, EntityKind::TrainingCentre, 3, 3);
    entities
        .spawn_building(1, EntityKind::TrainingCentre, tx, ty, true)
        .expect("training centre should spawn");
    players[0].upgrades.insert(UpgradeKind::Fortifications);
    let unlocked_events = apply_with_players(
        &map,
        &mut entities,
        &mut players,
        vec![(
            1,
            SimCommand::Build {
                units: vec![worker],
                building: EntityKind::BarbedWire,
                tile_x: 6,
                tile_y: 6,
                queued: false,
            },
        )],
    );

    assert!(
        unlocked_events.get(&1).is_none_or(Vec::is_empty),
        "valid Barbed Wire command should not emit a rejection notice: {unlocked_events:?}"
    );
    assert!(matches!(
        entities.get(worker).map(|entity| entity.order()),
        Some(Order::Build(order)) if order.intent.kind == EntityKind::BarbedWire
    ));
}

#[test]
fn barbed_wire_construction_charges_on_arrival_and_uses_spec_build_time() {
    let trap_stats = config::building_stats(EntityKind::BarbedWire).expect("Barbed Wire stats");
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (x, y) = footprint_center(&map, EntityKind::BarbedWire, 6, 6);
    let worker = entities
        .spawn_unit(1, EntityKind::Worker, x, y)
        .expect("worker should spawn");
    entities
        .get_mut(worker)
        .expect("worker should exist")
        .set_order(Order::build(EntityKind::BarbedWire, 6, 6));
    let (tx, ty) = footprint_center(&map, EntityKind::TrainingCentre, 3, 3);
    entities
        .spawn_building(1, EntityKind::TrainingCentre, tx, ty, true)
        .expect("training centre should spawn");
    let mut players = vec![player_state(1), player_state(2)];
    players[0].upgrades.insert(UpgradeKind::Fortifications);
    let steel_before = players[0].steel;
    let mut events: HashMap<u32, Vec<Event>> = players
        .iter()
        .map(|player| (player.id, Vec::new()))
        .collect();
    let mut fog = Fog::new(map.width, map.height);
    fog.recompute(&[1, 2], &entities, &map);
    let mut active_sites = BTreeSet::new();

    crate::game::services::construction::construction_system(
        &map,
        &mut entities,
        &mut players,
        &mut events,
        &fog,
        &mut active_sites,
    );

    assert_eq!(
        players[0].steel,
        steel_before - trap_stats.cost_steel,
        "construction should charge the authoritative Barbed Wire steel cost"
    );
    let site = entities
        .iter()
        .find(|entity| entity.kind == EntityKind::BarbedWire)
        .expect("Barbed Wire site should spawn");
    assert!(site.under_construction());
    assert_eq!(
        site.construction.as_ref().map(|state| state.total),
        Some(trap_stats.build_ticks)
    );
}

#[test]
fn barbed_wire_does_not_authorize_dynamic_area_clear() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let tank = entities
        .spawn_unit(1, EntityKind::Tank, 160.0, 160.0)
        .expect("tank should spawn");
    let trap = entities
        .spawn_building(2, EntityKind::BarbedWire, 256.0, 160.0, true)
        .expect("Tank Trap should spawn");

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::ClearObstacleArea {
                units: vec![tank],
                target: trap,
                queued: false,
            },
        )],
    );

    assert_eq!(
        entities
            .get(tank)
            .and_then(|entity| entity.order().clear_obstacle_area())
            .map(|objective| objective.anchor),
        None
    );
}

#[test]
fn barbed_wire_cluster_attack_continues_to_nearby_wire() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let tank = entities
        .spawn_unit(1, EntityKind::Tank, 160.0, 160.0)
        .expect("tank should spawn");
    let anchor = entities
        .spawn_building(2, EntityKind::BarbedWire, 256.0, 160.0, true)
        .expect("anchor should spawn");
    let inside = entities
        .spawn_building(2, EntityKind::BarbedWire, 352.0, 160.0, true)
        .expect("inside trap should spawn");
    let edge = entities
        .spawn_building(2, EntityKind::BarbedWire, 256.0, 288.0, true)
        .expect("edge trap should spawn");
    let outside = entities
        .spawn_building(2, EntityKind::BarbedWire, 416.0, 160.0, true)
        .expect("outside trap should spawn");

    let other_kind = entities
        .spawn_building(2, EntityKind::TankTrap, 288.0, 160.0, true)
        .unwrap();
    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::AttackTankTrapCluster {
                units: vec![tank],
                target: anchor,
                queued: false,
            },
        )],
    );

    let Order::Attack(order) = entities.get(tank).expect("tank should survive").order() else {
        panic!("cluster command should become one direct attack order");
    };
    assert_eq!(
        order.intent.target, anchor,
        "clicked trap should be attacked first"
    );
    assert_eq!(order.intent.remaining_targets, vec![inside, edge]);
    assert!(!order.intent.remaining_targets.contains(&outside));
    assert!(!order.intent.remaining_targets.contains(&other_kind));

    entities
        .get_mut(anchor)
        .expect("anchor should still exist")
        .apply_damage(u32::MAX, None);
    let mut fog = Fog::new(map.width, map.height);
    fog.recompute(&[1, 2], &entities, &map);
    let teams = TeamRelations::from_player_teams([(1, 1), (2, 2)]);
    let mut players = vec![player_state(1), player_state(2)];
    players[0].upgrades.insert(UpgradeKind::Fortifications);
    let mut events = HashMap::from([(1, Vec::new()), (2, Vec::new())]);
    let mut lingering_sight = Vec::new();
    let mut ground_decals = crate::game::ground_decal::GroundDecalStore::new();
    crate::game::services::death::death_system(
        &map,
        &crate::game::ability_runtime::AbilityRuntime::new(),
        &mut entities,
        &fog,
        &SmokeCloudStore::new(),
        &teams,
        &mut players,
        &mut lingering_sight,
        &mut ground_decals,
        &mut events,
        1,
    );

    let Order::Attack(order) = entities.get(tank).expect("tank should survive").order() else {
        panic!("cluster attack should continue after the first trap dies");
    };
    assert_eq!(order.intent.target, inside);
    assert_eq!(order.intent.remaining_targets, vec![edge]);
    assert_eq!(
        entities.get(tank).and_then(|entity| entity.target_id()),
        Some(inside)
    );
}
