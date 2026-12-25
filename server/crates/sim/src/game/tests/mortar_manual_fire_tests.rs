use super::fixtures::*;
use super::*;
use crate::game::entity::MovePhase;
use crate::game::upgrade::UpgradeKind;

fn manual_fire_fixture() -> (Game, u32, (f32, f32)) {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: "kriegsia".to_string(),
            name: "One".into(),
            color: "#fff".into(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: "kriegsia".to_string(),
            name: "Two".into(),
            color: "#000".into(),
            is_ai: false,
        },
    ];
    let mut game = empty_flat_game(&players);
    let mortar_pos = game.state.map.tile_center(8, 8);
    let target_pos = game.state.map.tile_center(14, 8);
    let mortar = game
        .state
        .entities
        .spawn_unit(1, EntityKind::MortarTeam, mortar_pos.0, mortar_pos.1)
        .expect("mortar should spawn");
    if let Some(mortar_entity) = game.state.entities.get_mut(mortar) {
        mortar_entity.set_facing(0.0);
        mortar_entity.set_weapon_facing(0.0);
    }
    systems::recompute_supply(&mut game.state.players, &game.state.entities);
    game.rebuild_final_spatial();
    let ids: Vec<u32> = game.state.players.iter().map(|p| p.id).collect();
    game.state
        .fog
        .recompute(&ids, &game.state.entities, &game.state.map);
    (game, mortar, target_pos)
}

fn mortar_launch_count(events: &[(u32, Vec<Event>)], player_id: u32, mortar: u32) -> usize {
    events
        .iter()
        .find(|(id, _)| *id == player_id)
        .map(|(_, player_events)| {
            player_events
                .iter()
                .filter(
                    |event| matches!(event, Event::MortarLaunch { from, .. } if *from == mortar),
                )
                .count()
        })
        .unwrap_or(0)
}

fn mortar_launch_targets(
    events: &[(u32, Vec<Event>)],
    player_id: u32,
    mortar: u32,
) -> Vec<(f32, f32)> {
    events
        .iter()
        .find(|(id, _)| *id == player_id)
        .map(|(_, player_events)| {
            player_events
                .iter()
                .filter_map(|event| match event {
                    Event::MortarLaunch {
                        from, to_x, to_y, ..
                    } if *from == mortar => Some((*to_x, *to_y)),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default()
}

fn enqueue_manual_mortar_fire(game: &mut Game, mortar: u32, target_pos: (f32, f32)) {
    game.enqueue(
        1,
        Command::UseAbility {
            target_id: None,
            ability: ability::AbilityKind::MortarFire,
            units: vec![mortar],
            x: Some(target_pos.0),
            y: Some(target_pos.1),
            queued: false,
        },
    );
}

fn enqueue_queued_manual_mortar_fire(game: &mut Game, mortar: u32, target_pos: (f32, f32)) {
    game.enqueue(
        1,
        Command::UseAbility {
            target_id: None,
            ability: ability::AbilityKind::MortarFire,
            units: vec![mortar],
            x: Some(target_pos.0),
            y: Some(target_pos.1),
            queued: true,
        },
    );
}

fn points_nearly_equal(a: (f32, f32), b: (f32, f32)) -> bool {
    (a.0 - b.0).abs() <= 0.001 && (a.1 - b.1).abs() <= 0.001
}

#[test]
fn manual_mortar_fire_launches_once() {
    let (mut game, mortar, target_pos) = manual_fire_fixture();
    game.state
        .entities
        .spawn_unit(2, EntityKind::Rifleman, target_pos.0, target_pos.1)
        .expect("target should spawn");
    game.rebuild_final_spatial();
    let ids: Vec<u32> = game.state.players.iter().map(|p| p.id).collect();
    game.state
        .fog
        .recompute(&ids, &game.state.entities, &game.state.map);

    enqueue_manual_mortar_fire(&mut game, mortar, target_pos);
    let events = game.tick();

    assert_eq!(
        mortar_launch_count(&events, 1, mortar),
        1,
        "manual mortar fire should consume exactly one weapon cycle"
    );
    assert!(
        game.state
            .entities
            .get(mortar)
            .expect("mortar should exist")
            .attack_cd()
            > 0,
        "manual mortar fire should start the shared mortar weapon cooldown"
    );
}

#[test]
fn manual_mortar_fire_lands_exactly_on_a_fogged_point() {
    let (mut game, mortar, _) = manual_fire_fixture();
    let target_pos = game.state.map.tile_center(20, 8);
    assert!(
        !game
            .state
            .fog
            .is_visible_world(1, target_pos.0, target_pos.1),
        "test target must be outside the firing player's current vision"
    );

    enqueue_manual_mortar_fire(&mut game, mortar, target_pos);
    let events = game.tick();
    let launch_targets = mortar_launch_targets(&events, 1, mortar);

    assert_eq!(launch_targets.len(), 1, "manual mortar should fire once");
    assert!(
        points_nearly_equal(launch_targets[0], target_pos),
        "manual mortar fire should preserve the clicked point even in fog"
    );

    for _ in 0..config::MORTAR_MANUAL_SHELL_DELAY_TICKS {
        game.tick();
    }
    let owner = game.snapshot_for(1);
    let target_index = 8 * game.state.map.width as usize + 20;
    assert_eq!(owner.visible_tiles[target_index], 0);
    assert_eq!(owner.explored_tiles[target_index], 0);
    let delta = owner.ground_decal_delta.expect("crater on the impact tick");
    assert_eq!(delta.decals.len(), 1);
    let crater = &delta.decals[0];
    assert_eq!(crater.decal_class, "mortarBlast");
    assert!(points_nearly_equal((crater.x, crater.y), target_pos));
    assert!(!game.state.fog.is_visible_world(1, crater.x, crater.y));
    assert_eq!(game.snapshot_for(2).ground_decal_revision, 0);
    assert_eq!(game.ground_decals_for_player(1, 0).1, delta.decals);
}

#[test]
fn manual_mortar_fire_waits_for_weapon_cooldown() {
    let (mut game, mortar, target_pos) = manual_fire_fixture();
    if let Some(mortar_entity) = game.state.entities.get_mut(mortar) {
        mortar_entity.set_attack_cd(2);
    }

    enqueue_manual_mortar_fire(&mut game, mortar, target_pos);
    let events = game.tick();

    assert_eq!(
        mortar_launch_count(&events, 1, mortar),
        0,
        "manual mortar fire should not launch while the weapon cycle is still cooling down"
    );
    assert!(
        matches!(
            game.state
                .entities
                .get(mortar)
                .expect("mortar should exist")
                .order(),
            Order::Ability(_)
        ),
        "manual mortar fire order should be retained while waiting for weapon cooldown"
    );

    let mut launched_after_reload = false;
    for _ in 0..4 {
        let events = game.tick();
        launched_after_reload |= mortar_launch_count(&events, 1, mortar) == 1;
        if launched_after_reload {
            break;
        }
    }

    assert!(
        launched_after_reload,
        "manual mortar fire should launch once the shared weapon cooldown is ready"
    );
}

#[test]
fn manual_mortar_fire_turns_while_waiting_for_weapon_cooldown() {
    let (mut game, mortar, _) = manual_fire_fixture();
    let target_pos = game.state.map.tile_center(8, 14);
    if let Some(mortar_entity) = game.state.entities.get_mut(mortar) {
        mortar_entity.set_attack_cd(4);
        mortar_entity.set_facing(0.0);
        mortar_entity.set_weapon_facing(0.0);
    }

    enqueue_manual_mortar_fire(&mut game, mortar, target_pos);
    let events = game.tick();

    assert_eq!(
        mortar_launch_count(&events, 1, mortar),
        0,
        "manual mortar fire should wait while the weapon cycle is still cooling down"
    );
    let facing_after_first_wait = game
        .state
        .entities
        .get(mortar)
        .expect("mortar should exist")
        .weapon_facing()
        .expect("mortar should have weapon facing");
    assert!(
        facing_after_first_wait > 0.0,
        "manual mortar fire should rotate toward the queued target while waiting to reload"
    );

    let mut launched_after_reload = false;
    for _ in 0..8 {
        let events = game.tick();
        launched_after_reload |= mortar_launch_count(&events, 1, mortar) == 1;
        if launched_after_reload {
            break;
        }
    }

    assert!(
        launched_after_reload,
        "manual mortar fire should launch once the mortar has both reloaded and faced the target"
    );
}

#[test]
fn manual_mortar_fire_inside_minimum_range_repositions_without_setup_transition() {
    let (mut game, mortar, _) = manual_fire_fixture();
    let target_pos = game.state.map.tile_center(8, 8);

    enqueue_manual_mortar_fire(&mut game, mortar, target_pos);
    let events = game.tick();

    assert_eq!(mortar_launch_count(&events, 1, mortar), 0);
    let mortar_entity = game
        .state
        .entities
        .get(mortar)
        .expect("mortar should exist");
    assert!(matches!(mortar_entity.order(), Order::Ability(_)));
    assert_eq!(mortar_entity.weapon_setup(), WeaponSetup::Packed);

    let mut launched = false;
    for _ in 0..240 {
        let events = game.tick();
        if mortar_launch_count(&events, 1, mortar) == 1 {
            launched = true;
            break;
        }
    }

    assert!(
        launched,
        "manual fire should launch after the mortar exits its dead zone"
    );
}

#[test]
fn queued_manual_mortar_fire_promotes_to_wait_for_weapon_cooldown() {
    let (mut game, mortar, target_pos) = manual_fire_fixture();
    if let Some(mortar_entity) = game.state.entities.get_mut(mortar) {
        mortar_entity.set_attack_cd(2);
        mortar_entity.set_order(Order::move_to(mortar_entity.pos_x(), mortar_entity.pos_y()));
        mortar_entity.mark_move_phase(MovePhase::Arrived);
        mortar_entity.append_queued_order(OrderIntent::ability(
            ability::AbilityKind::MortarFire,
            target_pos.0,
            target_pos.1,
        ));
    }

    let events = game.tick();

    assert_eq!(
        mortar_launch_count(&events, 1, mortar),
        0,
        "queued manual mortar fire should not launch while the weapon cycle is still cooling down"
    );
    let mortar_entity = game
        .state
        .entities
        .get(mortar)
        .expect("mortar should exist");
    assert!(
        matches!(mortar_entity.order(), Order::Ability(_)),
        "queued manual mortar fire should become the active waiting order instead of being skipped"
    );
    assert!(
        mortar_entity.queued_orders().is_empty(),
        "promoting the queued manual shot should consume the queued intent"
    );

    let mut launched_after_reload = false;
    for _ in 0..4 {
        let events = game.tick();
        launched_after_reload |= mortar_launch_count(&events, 1, mortar) == 1;
        if launched_after_reload {
            break;
        }
    }

    assert!(
        launched_after_reload,
        "queued manual mortar fire should launch once the shared weapon cooldown is ready"
    );
}

#[test]
fn queued_manual_mortar_fire_commands_fire_finite_shots_across_reload_cycles() {
    let (mut game, mortar, target_pos) = manual_fire_fixture();
    let enemy_pos = game.state.map.tile_center(8, 14);
    let enemy = game
        .state
        .entities
        .spawn_unit(2, EntityKind::Rifleman, enemy_pos.0, enemy_pos.1)
        .expect("enemy should spawn");
    game.state
        .entities
        .get_mut(enemy)
        .expect("enemy should exist")
        .hold_position();
    game.rebuild_final_spatial();
    let ids: Vec<u32> = game.state.players.iter().map(|p| p.id).collect();
    game.state
        .fog
        .recompute(&ids, &game.state.entities, &game.state.map);

    for _ in 0..3 {
        enqueue_queued_manual_mortar_fire(&mut game, mortar, target_pos);
    }

    let mut launched_targets = Vec::new();
    let mut expected_targets = Vec::new();
    for _ in 0..(config::MORTAR_FIRE_COOLDOWN_TICKS * 4) {
        let events = game.tick();
        let launches = mortar_launch_targets(&events, 1, mortar);
        expected_targets.extend(std::iter::repeat_n(target_pos, launches.len()));
        launched_targets.extend(launches);
        if launched_targets.len() == 3 {
            break;
        }
    }

    assert_eq!(
        launched_targets.len(),
        3,
        "queued manual mortar fire should produce three finite manual shots"
    );
    assert!(
        launched_targets
            .iter()
            .copied()
            .zip(expected_targets)
            .all(|(actual, expected)| points_nearly_equal(actual, expected)),
        "queued manual mortar fire should produce exactly the finite queued shots"
    );
}

#[test]
fn manual_mortar_fire_has_full_range_immediately_after_moving() {
    let (mut game, mortar, _) = manual_fire_fixture();
    let entity = game.state.entities.get_mut(mortar).expect("mortar");
    let origin = (entity.pos_x() + 1.0, entity.pos_y());
    entity.set_position(origin.0, origin.1);
    let target = (origin.0 + 16.5 * config::TILE_SIZE as f32, origin.1);
    enqueue_manual_mortar_fire(&mut game, mortar, target);
    let events = game.tick();
    assert_eq!(mortar_launch_count(&events, 1, mortar), 1);
    let entity = game.state.entities.get(mortar).expect("mortar");
    assert_eq!((entity.pos_x(), entity.pos_y()), origin);
}

fn autocast_fixture() -> (Game, u32, u32, (f32, f32)) {
    let (mut game, mortar, point) = manual_fire_fixture();
    game.state
        .players
        .iter_mut()
        .find(|p| p.id == 1)
        .unwrap()
        .upgrades
        .insert(UpgradeKind::MortarAutocast);
    let enemy = game
        .state
        .entities
        .spawn_unit(2, EntityKind::Rifleman, point.0, point.1)
        .unwrap();
    game.state.entities.get_mut(enemy).unwrap().hold_position();
    game.rebuild_final_spatial();
    game.state
        .fog
        .recompute(&[1, 2], &game.state.entities, &game.state.map);
    (game, mortar, enemy, point)
}

#[test]
fn mortar_autocast_locks_point_and_waits_one_second_without_scatter() {
    let (mut game, mortar, enemy, point) = autocast_fixture();
    let first = game.tick();
    assert_eq!(mortar_launch_count(&first, 1, mortar), 0);
    assert!(first
        .iter()
        .filter(|(p, _)| *p == 1)
        .flat_map(|(_, e)| e)
        .any(|e| matches!(e, Event::MortarWarning { tentative: true, x,y,.. } if (*x,*y)==point)));
    game.state
        .entities
        .get_mut(enemy)
        .unwrap()
        .set_position(point.0 + 96.0, point.1);
    for _ in 1..config::TICK_HZ {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
    let events = game.tick();
    assert_eq!(mortar_launch_targets(&events, 1, mortar), vec![point]);
    assert!(game.state.entities.get(mortar).unwrap().attack_cd() > 0);
}

#[test]
fn mortar_autocast_movement_cancels_pending_shot() {
    let (mut game, mortar, _, point) = autocast_fixture();
    game.tick();
    game.enqueue(
        1,
        Command::Move {
            units: vec![mortar],
            x: point.0,
            y: point.1 + 200.0,
            queued: false,
        },
    );
    for _ in 0..config::TICK_HZ {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
}

#[test]
fn mortar_autocast_holds_fire_when_friend_enters_locked_impact() {
    let (mut game, mortar, _, point) = autocast_fixture();
    game.tick();
    let friend = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Rifleman, point.0, point.1 + 16.0)
        .unwrap();
    game.state.entities.get_mut(friend).unwrap().hold_position();
    for _ in 0..config::TICK_HZ + 2 {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
}

#[test]
fn mortar_autocast_requires_research() {
    let (mut game, mortar, _, _) = autocast_fixture();
    game.state
        .players
        .iter_mut()
        .find(|p| p.id == 1)
        .unwrap()
        .upgrades
        .clear();
    for _ in 0..config::TICK_HZ + 2 {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
}

#[test]
fn mortar_autocast_attack_move_engages_with_future_orders_queued() {
    let (mut game, mortar, enemy, _) = autocast_fixture();
    let destination = game.state.map.tile_center(20, 8);
    game.enqueue(
        1,
        Command::AttackMove {
            units: vec![mortar],
            x: destination.0,
            y: destination.1,
            queued: false,
        },
    );
    game.enqueue(
        1,
        Command::Move {
            units: vec![mortar],
            x: destination.0,
            y: destination.1 + 96.0,
            queued: true,
        },
    );
    let origin = {
        let e = game.state.entities.get(mortar).unwrap();
        (e.pos_x(), e.pos_y())
    };
    game.tick();
    let e = game.state.entities.get(mortar).unwrap();
    assert!(e.combat.as_ref().unwrap().mortar_aim.is_some());
    assert_eq!((e.pos_x(), e.pos_y()), origin);
    assert_eq!(e.queued_orders().len(), 1);
    for _ in 1..config::TICK_HZ {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
    assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 1);
    game.state.entities.remove(enemy);
    for _ in 0..5 {
        game.tick();
    }
    let e = game.state.entities.get(mortar).unwrap();
    assert_ne!((e.pos_x(), e.pos_y()), origin);
    assert_eq!(e.queued_orders().len(), 1);
}

#[test]
fn mortar_autocast_research_uses_requested_building_cost_and_duration() {
    let def = crate::game::upgrade::definition(UpgradeKind::MortarAutocast);
    assert_eq!(def.researched_at, EntityKind::EngineeringComplex);
    assert_eq!(
        (def.cost_steel, def.cost_oil, def.research_ticks),
        (150, 200, 40 * config::TICK_HZ)
    );
}

#[test]
fn mortar_autocast_toggle_cancels_aim_and_blocks_automatic_fire() {
    let (mut game, mortar, _, _) = autocast_fixture();
    game.tick();
    game.enqueue(
        1,
        Command::SetAutocast {
            ability: ability::AbilityKind::MortarFire,
            units: vec![mortar],
            enabled: false,
        },
    );
    for _ in 0..config::TICK_HZ + 2 {
        assert_eq!(mortar_launch_count(&game.tick(), 1, mortar), 0);
    }
    assert!(game
        .state
        .entities
        .get(mortar)
        .unwrap()
        .combat
        .as_ref()
        .unwrap()
        .mortar_aim
        .is_none());
}

#[test]
fn mortar_autocast_checkpoint_preserves_locked_point_and_remaining_delay() {
    let (mut game, mortar, _, point) = autocast_fixture();
    game.tick();
    let payload = game.checkpoint_payload_text_for_test().unwrap();
    let mut restored = Game::restore_checkpoint_payload_text_for_test(
        &payload,
        game.state.map.clone(),
        game.map_metadata().clone(),
    )
    .unwrap();
    assert_eq!(
        restored
            .state
            .entities
            .get(mortar)
            .unwrap()
            .combat
            .as_ref()
            .unwrap()
            .mortar_aim,
        game.state
            .entities
            .get(mortar)
            .unwrap()
            .combat
            .as_ref()
            .unwrap()
            .mortar_aim
    );
    for _ in 1..config::TICK_HZ {
        assert_eq!(mortar_launch_count(&restored.tick(), 1, mortar), 0);
    }
    assert_eq!(
        mortar_launch_targets(&restored.tick(), 1, mortar),
        vec![point]
    );
}
