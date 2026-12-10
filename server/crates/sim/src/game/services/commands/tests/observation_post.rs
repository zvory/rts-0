use super::*;

#[test]
fn observation_post_is_a_unique_depot_upgrade_requiring_field_fortifications() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let depot = entities
        .spawn_building(1, EntityKind::ResourceDepot, 320.0, 320.0, true)
        .unwrap();
    let worker = entities
        .spawn_unit(1, EntityKind::Worker, 160.0, 160.0)
        .unwrap();
    let mut players = vec![player_state(1), player_state(2)];
    let train = SimCommand::from_protocol(crate::protocol::Command::Train {
        building: depot,
        unit: "observation_post".to_string(),
    });

    apply_with_players(&map, &mut entities, &mut players, vec![(1, train.clone())]);
    assert!(entities.get(depot).unwrap().prod_queue().is_empty());

    for player in &mut players {
        player.upgrades.insert(UpgradeKind::Fortifications);
    }
    apply_with_players(
        &map,
        &mut entities,
        &mut players,
        vec![
            (2, train.clone()),
            (
                1,
                SimCommand::AdjustProductionRepeat {
                    buildings: vec![depot],
                    unit: EntityKind::ObservationPost,
                    delta: 1,
                },
            ),
            (
                1,
                SimCommand::Build {
                    units: vec![worker],
                    building: EntityKind::ObservationPost,
                    tile_x: 15,
                    tile_y: 15,
                    queued: false,
                },
            ),
            (
                1,
                SimCommand::Build {
                    units: vec![worker],
                    building: EntityKind::ObservationPost,
                    tile_x: 15,
                    tile_y: 15,
                    queued: true,
                },
            ),
        ],
    );
    assert!(entities.get(depot).unwrap().prod_queue().is_empty());
    assert_eq!(entities.get(depot).unwrap().repeat_production(), None);
    assert!(matches!(entities.get(worker).unwrap().order(), Order::Idle));
    assert!(entities.get(worker).unwrap().queued_orders().is_empty());

    apply_with_players(
        &map,
        &mut entities,
        &mut players,
        vec![(1, train.clone()), (1, train.clone())],
    );
    let queue = entities.get(depot).unwrap().prod_queue();
    assert_eq!(queue.len(), 1);
    assert_eq!(queue[0].total, 450);
    assert!(queue[0].paid);
    assert_eq!(players[0].steel, 900);
    assert_eq!(players[0].oil, 1000);

    let entity = entities.get_mut(depot).unwrap();
    entity.remove_front_production();
    entity.finish_observation_post();
    apply_with_players(&map, &mut entities, &mut players, vec![(1, train)]);
    assert!(entities.get(depot).unwrap().prod_queue().is_empty());
    assert_eq!(players[0].steel, 900);
}
