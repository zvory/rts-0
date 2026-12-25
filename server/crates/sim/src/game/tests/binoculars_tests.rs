use super::fixtures::*;
use super::*;
use crate::game::lab::{LabOp, LabSetPlayerResources};
use crate::game::upgrade::UpgradeKind;

#[test]
fn binoculars_stop_only_for_visible_contacts_and_resume_without_a_target() {
    let mut game = empty_flat_game(&human_vs_ai_players());
    let (x, y) = game.state.map.tile_center(20, 20);
    let id = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Binoculars, x, y)
        .unwrap();
    let enemy = game
        .state
        .entities
        .spawn_unit(2, EntityKind::Worker, x + 192.0, y)
        .unwrap();
    game.rebuild_final_spatial();
    game.state
        .fog
        .recompute(&[1, 2], &game.state.entities, &game.state.map);
    game.enqueue(
        1,
        Command::AttackMove {
            units: vec![id],
            x: x + 350.0,
            y,
            queued: false,
        },
    );
    for _ in 0..12 {
        game.tick();
    }
    let observer = game.state.entities.get(id).unwrap();
    assert_eq!(observer.pos_x(), x);
    assert_eq!(observer.target_id(), None);
    game.state
        .entities
        .get_mut(enemy)
        .unwrap()
        .set_position(x + 550.0, y);
    for _ in 0..12 {
        game.tick();
    }
    assert!(game.state.entities.get(id).unwrap().pos_x() > x + 10.0);
}

#[test]
fn binoculars_dig_while_focused_and_move_only_after_lowering() {
    let mut game = empty_flat_game(&human_vs_ai_players());
    let (x, y) = game.state.map.tile_center(20, 20);
    let id = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Binoculars, x, y)
        .unwrap();
    game.state
        .entities
        .spawn_unit(2, EntityKind::Worker, x + 650.0, y)
        .unwrap();
    game.rebuild_final_spatial();
    game.state.players[0]
        .upgrades
        .insert(UpgradeKind::Entrenchment);
    game.enqueue(
        1,
        Command::SetupAntiTankGuns {
            units: vec![id],
            x: x + 300.0,
            y,
            queued: false,
        },
    );
    for tick in 1..=100 {
        game.tick();
        if tick == 15 || tick == 35 {
            let snapshot = game.snapshot_for(1);
            let view = snapshot.entities.iter().find(|e| e.id == id).unwrap();
            let observer = game.state.entities.get(id).unwrap();
            assert_eq!(
                view.binocular_range_tiles,
                (tick == 15).then(|| observer.sight_tiles())
            );
            assert!(view.setup_facing.is_some());
        }
    }
    let observer = game.state.entities.get(id).unwrap();
    assert!(observer.binocular_bearing().is_some());
    assert!(crate::game::entity::active_trench_occupation(observer).is_some());
    game.enqueue(
        1,
        Command::Move {
            units: vec![id],
            x: x + 300.0,
            y,
            queued: false,
        },
    );
    for _ in 0..29 {
        game.tick();
    }
    let observer = game.state.entities.get(id).unwrap();
    assert_eq!(observer.pos_x(), x);
    assert!(observer.binocular_bearing().is_some());
    for _ in 0..4 {
        game.tick();
    }
    let observer = game.state.entities.get(id).unwrap();
    assert!(observer.pos_x() > x);
    assert!(observer.binocular_bearing().is_none());
}

#[test]
fn cancelling_raise_does_not_reopen_the_binoculars() {
    let mut game = empty_flat_game(&human_vs_ai_players());
    let (x, y) = game.state.map.tile_center(20, 20);
    let id = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Binoculars, x, y)
        .unwrap();
    game.enqueue(
        1,
        Command::SetupAntiTankGuns {
            units: vec![id],
            x: x + 300.0,
            y,
            queued: false,
        },
    );
    for _ in 0..5 {
        game.tick();
    }
    assert!(game
        .state
        .entities
        .get(id)
        .unwrap()
        .binocular_bearing()
        .is_some());

    game.enqueue(
        1,
        Command::Move {
            units: vec![id],
            x: x + 300.0,
            y,
            queued: false,
        },
    );
    for _ in 0..3 {
        game.tick();
    }
    let observer = game.state.entities.get(id).unwrap();
    assert_eq!(observer.weapon_setup(), WeaponSetup::Packed);
    assert!(observer.binocular_bearing().is_none());
}

#[test]
fn binoculars_research_unlocks_rifleman_sight_and_focus_for_the_owner() {
    let mut game = empty_flat_game(&human_vs_ai_players());
    let (x, y) = game.state.map.tile_center(20, 20);
    let id = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Rifleman, x, y)
        .unwrap();
    let enemy = game
        .state
        .entities
        .spawn_unit(2, EntityKind::Rifleman, x - 600.0, y)
        .unwrap();
    let (bx, by) = game.state.map.tile_center(10, 10);
    let centre = game
        .state
        .entities
        .spawn_building(1, EntityKind::TrainingCentre, bx, by, true)
        .unwrap();
    let (bx, by) = game.state.map.tile_center(10, 5);
    let barracks = game
        .state
        .entities
        .spawn_building(1, EntityKind::Barracks, bx, by, true)
        .unwrap();
    game.apply_lab_op(LabOp::SetPlayerResources(LabSetPlayerResources {
        player_id: 1,
        steel: 75,
        oil: 75,
    }))
    .unwrap();
    let focus = Command::SetupAntiTankGuns {
        units: vec![id],
        x: x + 500.0,
        y,
        queued: false,
    };
    game.enqueue(1, focus.clone());
    game.enqueue(
        1,
        Command::Train {
            building: barracks,
            unit: EntityKind::Binoculars,
        },
    );
    game.enqueue(
        1,
        Command::Research {
            building: centre,
            upgrade: UpgradeKind::Binoculars,
        },
    );
    for _ in 0..599 {
        game.tick();
    }
    let rifleman = game.state.entities.get(id).unwrap();
    assert_eq!(rifleman.sight_tiles(), 11);
    assert_eq!(rifleman.weapon_setup(), WeaponSetup::Packed);
    assert!(!game.state.players[0].has_upgrade(UpgradeKind::Binoculars));
    assert_eq!(
        (game.state.players[0].steel, game.state.players[0].oil),
        (0, 0)
    );
    assert!(game
        .state
        .entities
        .get(barracks)
        .unwrap()
        .prod_queue()
        .is_empty());

    game.tick();
    assert!(game.state.players[0].has_upgrade(UpgradeKind::Binoculars));
    assert_eq!(game.state.entities.get(id).unwrap().sight_tiles(), 14);
    assert_eq!(game.state.entities.get(enemy).unwrap().sight_tiles(), 11);
    assert_eq!(
        game.snapshot_for(1)
            .entities
            .iter()
            .find(|e| e.id == id)
            .unwrap()
            .setup_state
            .as_deref(),
        Some("packed")
    );
    let later = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Rifleman, x, y + 96.0)
        .unwrap();
    game.enqueue(1, focus);
    for _ in 0..30 {
        game.tick();
    }
    let rifleman = game.state.entities.get(id).unwrap();
    assert_eq!(rifleman.sight_tiles(), 28);
    assert!(rifleman.binocular_bearing().is_some());
    let later = game.state.entities.get(later).unwrap();
    assert_eq!(later.sight_tiles(), 14);
    assert!(later.can_focus_binoculars());

    game.enqueue(
        1,
        Command::Move {
            units: vec![id],
            x: x + 300.0,
            y,
            queued: false,
        },
    );
    for _ in 0..29 {
        game.tick();
    }
    assert_eq!(game.state.entities.get(id).unwrap().pos_x(), x);
    for _ in 0..5 {
        game.tick();
    }
    let rifleman = game.state.entities.get(id).unwrap();
    assert!(rifleman.pos_x() > x);
    assert_eq!(rifleman.sight_tiles(), 14);
    assert!(rifleman.binocular_bearing().is_none());
}
