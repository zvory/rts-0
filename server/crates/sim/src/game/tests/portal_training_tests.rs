use super::fixtures::*;
use super::*;

fn cultivator_player() -> PlayerInit {
    PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: crate::rules::faction::CULTIVATORS_FACTION_ID.to_string(),
        name: "Cultivator".into(),
        color: "#fff".into(),
        is_ai: false,
    }
}

#[test]
fn cultivator_portal_trains_warrior_and_reserves_two_supply() {
    let mut game = empty_flat_game(&[cultivator_player()]);
    game.state.players[0].set_resources(50, 0);
    let position = game.state.map.tile_center(12, 12);
    let portal = game
        .state
        .entities
        .spawn_building(1, EntityKind::Portal, position.0, position.1, true)
        .expect("Portal should spawn");

    game.enqueue(
        1,
        Command::Train {
            building: portal,
            unit: EntityKind::Warrior,
        },
    );
    game.tick();

    assert_eq!(game.state.players[0].steel, 0);
    assert_eq!(game.state.players[0].supply_used, 2);
    assert_eq!(
        game.state
            .entities
            .get(portal)
            .map(|producer| producer.prod_queue().len()),
        Some(1)
    );

    for _ in 0..config::unit_stats(EntityKind::Warrior)
        .expect("Warrior stats should exist")
        .build_ticks
    {
        game.tick();
    }

    let warrior = game
        .state
        .entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::Warrior)
        .expect("Portal should produce a Warrior");
    assert_eq!((warrior.hp, warrior.max_hp), (58, 58));
    assert_eq!(warrior.radius(), 17.0);
    assert_eq!(warrior.movement_speed(), 2.0);
}

#[test]
fn researched_adepts_cannot_be_queued_or_repeated() {
    for kind in [
        EntityKind::WindAdept,
        EntityKind::MagicAdept,
        EntityKind::WarAdept,
    ] {
        let mut game = empty_flat_game(&[cultivator_player()]);
        game.state.players[0].set_resources(1000, 1000);
        game.state.players[0].upgrades.insert(kind.dao().unwrap());
        let portal = game
            .state
            .entities
            .spawn_building(1, EntityKind::Portal, 624., 624., true)
            .unwrap();
        game.enqueue(
            1,
            Command::Train {
                building: portal,
                unit: kind,
            },
        );
        game.enqueue(
            1,
            Command::AdjustProductionRepeat {
                buildings: vec![portal],
                unit: kind,
                delta: 1,
            },
        );
        game.tick();
        assert!(game
            .state
            .entities
            .get(portal)
            .unwrap()
            .prod_queue()
            .is_empty());
        assert_eq!(game.state.players[0].oil, 1000);
    }
}

#[test]
fn team_energy_unlocks_one_per_owner_even_if_portal_is_late() {
    let mut game = empty_flat_game(&[
        cultivator_player(),
        PlayerInit {
            id: 2,
            ..cultivator_player()
        },
        PlayerInit {
            id: 3,
            team_id: 3,
            ..cultivator_player()
        },
    ]);
    let sword = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Warrior, 160., 160.)
        .unwrap();
    let bow = game
        .state
        .entities
        .spawn_unit(2, EntityKind::BowNovice, 320., 160.)
        .unwrap();
    game.state
        .entities
        .spawn_building(1, EntityKind::Portal, 624., 624., true)
        .unwrap();
    game.state
        .entities
        .get_mut(sword)
        .unwrap()
        .gain_insight(99, EntityKind::Rifleman);
    game.tick();
    let count = |game: &Game, owner| {
        game.state
            .entities
            .iter()
            .filter(|e| e.owner == owner && e.kind.dao().is_some())
            .count()
    };
    assert_eq!(count(&game, 1), 0);
    game.state
        .entities
        .get_mut(bow)
        .unwrap()
        .gain_insight(1, EntityKind::Rifleman);
    game.tick();
    assert_eq!(game.snapshot_for(1).cosmic_energy, 100);
    assert_eq!(game.snapshot_for(2).cosmic_energy, 100);
    assert_eq!(game.snapshot_for(3).cosmic_energy, 0);
    assert_eq!(count(&game, 1), 1);
    assert_eq!(count(&game, 2), 0);
    game.state
        .entities
        .spawn_building(2, EntityKind::Portal, 944., 624., true)
        .unwrap();
    game.state
        .entities
        .get_mut(bow)
        .unwrap()
        .gain_insight(200, EntityKind::Rifleman);
    game.tick();
    assert_eq!(game.snapshot_for(2).cosmic_energy, 300);
    for id in [sword, bow] {
        let unit = game.state.entities.get(id).unwrap();
        assert!(unit.kind.is_novice());
        assert_eq!(unit.insight, 0);
    }
    for owner in [1, 2] {
        assert_eq!(count(&game, owner), 1);
    }
}

#[test]
fn fallen_specialist_waits_through_restore_then_returns_at_oldest_nexus() {
    for master in [false, true] {
        let mut game = empty_flat_game(&[cultivator_player()]);
        game.state.players[0].cosmic_energy = 100;
        for x in [320., 960.] {
            game.state
                .entities
                .spawn_building(1, EntityKind::ResourceDepot, x, 320., true)
                .unwrap();
        }
        game.state
            .entities
            .spawn_building(1, EntityKind::Portal, 624., 784., true)
            .unwrap();
        let id = game
            .state
            .entities
            .spawn_unit(1, EntityKind::WarAdept, 500., 500.)
            .unwrap();
        let unit = game.state.entities.get_mut(id).unwrap();
        unit.insight = 200;
        if master {
            unit.advance_dao_master();
        }
        game.tick();
        assert_eq!(
            game.state
                .entities
                .iter()
                .filter(|e| e.kind.dao().is_some())
                .count(),
            1
        );
        game.state
            .entities
            .get_mut(id)
            .unwrap()
            .apply_damage(u32::MAX, None);
        game.tick();
        let mut game = Game::restore_checkpoint_payload_text_for_test(
            &game.checkpoint_payload_text_for_test().unwrap(),
            game.state.map.clone(),
            game.state.map_metadata.clone(),
        )
        .unwrap();
        for _ in 1..10 * config::TICK_HZ {
            game.tick();
        }
        assert!(!game.state.entities.iter().any(|e| e.kind.dao().is_some()));
        game.tick();
        let units: Vec<_> = game
            .state
            .entities
            .iter()
            .filter(|e| e.kind.dao().is_some())
            .collect();
        assert_eq!(units.len(), 1);
        let unit = units[0];
        assert_eq!(unit.kind, EntityKind::WarAdept);
        assert_eq!(unit.dao_master, master);
        assert_eq!(unit.hp, unit.max_hp);
        assert!(unit.pos_x() < 500.);
    }
}

#[test]
fn return_waits_for_a_completed_nexus_even_with_a_portal() {
    let mut game = empty_flat_game(&[cultivator_player()]);
    game.state.players[0].cosmic_energy = 100;
    game.state
        .entities
        .spawn_building(1, EntityKind::Portal, 624., 624., true)
        .unwrap();
    game.tick();
    let id = game
        .state
        .entities
        .iter()
        .find(|e| e.kind.dao().is_some())
        .unwrap()
        .id;
    game.state
        .entities
        .get_mut(id)
        .unwrap()
        .apply_damage(u32::MAX, None);
    game.tick();
    game.state.tick += config::TICK_HZ * 10;
    game.tick();
    assert!(!game.state.entities.iter().any(|e| e.kind.dao().is_some()));
    game.state
        .entities
        .spawn_building(1, EntityKind::ResourceDepot, 320., 320., true)
        .unwrap();
    game.tick();
    assert!(game
        .state
        .entities
        .iter()
        .any(|e| e.kind.dao().is_some() && e.pos_x() < 500.));
}
