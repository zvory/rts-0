use super::fixtures::*;
use super::*;

use crate::game::services::dist2;

fn fixture(oil: u32) -> (Game, u32, (f32, f32)) {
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
    let launcher_pos = game.state.map.tile_center(8, 8);
    let target_pos = game.state.map.tile_center(20, 8);
    let launcher = game
        .state
        .entities
        .spawn_unit(
            1,
            EntityKind::RocketLauncher,
            launcher_pos.0,
            launcher_pos.1,
        )
        .expect("rocket launcher should spawn");
    if let Some(entity) = game.state.entities.get_mut(launcher) {
        entity.set_facing(0.0);
        entity.set_weapon_facing(0.0);
    }
    let player = game
        .state
        .players
        .iter_mut()
        .find(|player| player.id == 1)
        .unwrap();
    player.set_resources(0, oil);
    player.upgrades.insert(upgrade::UpgradeKind::Rockets);
    systems::recompute_supply(&mut game.state.players, &game.state.entities);
    game.rebuild_final_spatial();
    let ids: Vec<u32> = game.state.players.iter().map(|player| player.id).collect();
    game.state
        .fog
        .recompute(&ids, &game.state.entities, &game.state.map);
    (game, launcher, target_pos)
}

fn order_barrage(game: &mut Game, launcher: u32, target: (f32, f32)) {
    order_barrage_with_queue(game, launcher, target, false);
}

fn order_barrage_with_queue(game: &mut Game, launcher: u32, target: (f32, f32), queued: bool) {
    game.enqueue(
        1,
        Command::UseAbility {
            target_id: None,
            ability: ability::AbilityKind::Barrage,
            units: vec![launcher],
            x: Some(target.0),
            y: Some(target.1),
            queued,
        },
    );
}

#[test]
fn first_barrage_is_free_and_unloads_eighteen_rockets() {
    assert_eq!(config::ROCKET_BARRAGE_UNLOAD_TICKS, config::TICK_HZ * 4);
    assert_eq!(
        config::ROCKET_BARRAGE_RELOAD_TICKS,
        config::TICK_HZ as u16 * 30
    );
    assert_eq!(config::ROCKET_BARRAGE_DIRECT_DAMAGE, 70);
    assert_eq!(config::ROCKET_BARRAGE_INNER_DAMAGE, 53);
    assert_eq!(config::ROCKET_BARRAGE_OUTER_DAMAGE, 21);
    let (mut game, launcher, target) = fixture(0);
    assert!(
        !game.state.fog.is_visible_world(1, target.0, target.1),
        "the regression target must begin outside the Rocket Truck's sight"
    );
    order_barrage(&mut game, launcher, target);

    let mut launches = Vec::new();
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + 2 {
        for (player, events) in game.tick() {
            if player != 1 {
                continue;
            }
            launches.extend(events.into_iter().filter(|event| {
                matches!(
                    event,
                    Event::MortarLaunch { from, rocket: true, .. } if *from == launcher
                )
            }));
        }
    }

    assert_eq!(launches.len(), config::ROCKET_BARRAGE_ROCKETS as usize);
    let scatter_radius = config::ROCKET_BARRAGE_SCATTER_RADIUS_TILES * config::TILE_SIZE as f32;
    let launch_distances: Vec<f32> = launches
        .iter()
        .filter_map(|event| match event {
            Event::MortarLaunch { to_x, to_y, .. } => {
                Some(dist2(*to_x, *to_y, target.0, target.1).det_sqrt())
            }
            _ => None,
        })
        .collect();
    assert!(launch_distances
        .iter()
        .all(|distance| *distance <= 1.25 * scatter_radius + 0.01));
    assert!(
        launch_distances
            .iter()
            .any(|distance| *distance > 4.0 * config::TILE_SIZE as f32),
        "the deterministic barrage should exercise the expanded area beyond four tiles"
    );
    assert_eq!(game.state.players[0].oil, 0);
    assert_eq!(
        game.state
            .entities
            .get(launcher)
            .unwrap()
            .ability_uses_remaining(ability::AbilityKind::Barrage),
        Some(0),
    );
}

#[test]
fn hidden_rocket_truck_is_revealed_by_launch_without_hitting_an_enemy() {
    let (mut game, launcher, target) = fixture(0);
    let pos = game
        .state
        .entities
        .get(launcher)
        .map(|entity| (entity.pos_x(), entity.pos_y()))
        .unwrap();
    assert!(!game.state.fog.is_visible_world(2, pos.0, pos.1));
    order_barrage(&mut game, launcher, target);

    let mut last_launch_tick = None;
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + 2 {
        let events = game.tick();
        if events.iter().any(|(player, events)| {
            *player == 1
                && events.iter().any(|event| {
                    matches!(event, Event::MortarLaunch { from, rocket: true, .. } if *from == launcher)
                })
        }) {
            last_launch_tick = Some(game.tick_count());
        }
    }
    let last_launch_tick = last_launch_tick.expect("barrage should launch rockets");
    advance_to_fog_refresh(&mut game);
    let view = game
        .snapshot_for(2)
        .entities
        .into_iter()
        .find(|entity| entity.id == launcher)
        .expect("launching truck should be visible to the enemy without an impact");
    assert!(!view.vision_only);
    assert!(
        game.snapshot_for(2).visible_tiles[(pos.1 / config::TILE_SIZE as f32) as usize
            * game.state.map.width as usize
            + (pos.0 / config::TILE_SIZE as f32) as usize]
            == 0,
        "the reveal must not expose the underlying terrain"
    );

    while game.tick_count() < last_launch_tick + config::TICK_HZ * 13 / 2 + 2 {
        game.tick();
    }
    assert!(
        game.snapshot_for(2)
            .entities
            .iter()
            .all(|entity| entity.id != launcher),
        "the truck should disappear after 6.5 seconds from the last launch"
    );
}

#[test]
fn barrage_click_waits_for_a_truck_facing_away_then_fires_once() {
    let (mut game, launcher, target) = fixture(0);
    let entity = game.state.entities.get_mut(launcher).unwrap();
    entity.set_facing(std::f32::consts::PI);
    entity.set_weapon_facing(std::f32::consts::PI);
    order_barrage(&mut game, launcher, target);

    let mut launches = 0;
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + config::TICK_HZ * 15 + 4 {
        for (player, events) in game.tick() {
            if player == 1 {
                launches += events
                    .iter()
                    .filter(|event| matches!(event, Event::MortarLaunch { from, rocket: true, .. } if *from == launcher))
                    .count();
            }
        }
    }

    assert_eq!(launches, config::ROCKET_BARRAGE_ROCKETS as usize);
}

#[test]
fn queued_move_behind_turning_barrage_waits_for_the_unload() {
    let (mut game, launcher, target) = fixture(0);
    let start = game
        .state
        .entities
        .get(launcher)
        .map(|entity| (entity.pos_x(), entity.pos_y()))
        .unwrap();
    let entity = game.state.entities.get_mut(launcher).unwrap();
    entity.set_facing(std::f32::consts::PI);
    entity.set_weapon_facing(std::f32::consts::PI);
    order_barrage(&mut game, launcher, target);
    game.tick();
    game.enqueue(
        1,
        Command::Move {
            units: vec![launcher],
            x: start.0 + config::TILE_SIZE as f32 * 8.0,
            y: start.1,
            queued: true,
        },
    );

    let mut first_launch_tick = None;
    for elapsed in 0..=config::TICK_HZ * 15 + 2 {
        let events = game.tick();
        if events.iter().any(|(player, events)| {
            *player == 1
                && events
                    .iter()
                    .any(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
        }) {
            first_launch_tick = Some(elapsed);
            break;
        }
    }
    assert!(
        first_launch_tick.is_some(),
        "the turning barrage never launched"
    );

    let firing_position = game
        .state
        .entities
        .get(launcher)
        .map(|e| (e.pos_x(), e.pos_y()))
        .unwrap();
    assert_ne!(
        firing_position, start,
        "the truck must drive to align its hull"
    );
    for _ in 0..config::ROCKET_BARRAGE_UNLOAD_TICKS {
        let position = game
            .state
            .entities
            .get(launcher)
            .map(|entity| (entity.pos_x(), entity.pos_y()))
            .unwrap();
        assert_eq!(
            position, firing_position,
            "the pre-queued move interrupted the unload"
        );
        game.tick();
    }
}

#[test]
fn barrage_launches_do_not_leak_hidden_impact_points_to_enemies() {
    let (mut game, launcher, target) = fixture(0);
    let launcher_pos = game
        .state
        .entities
        .get(launcher)
        .map(|entity| (entity.pos_x(), entity.pos_y()))
        .unwrap();
    game.state
        .entities
        .spawn_unit(
            2,
            EntityKind::Rifleman,
            launcher_pos.0,
            launcher_pos.1 + config::TILE_SIZE as f32 * 2.0,
        )
        .expect("enemy spotter should spawn");
    game.rebuild_final_spatial();
    game.state
        .fog
        .recompute(&[1, 2], &game.state.entities, &game.state.map);
    assert!(game
        .state
        .fog
        .is_visible_world(2, launcher_pos.0, launcher_pos.1));
    assert!(!game.state.fog.is_visible_world(2, target.0, target.1));

    order_barrage(&mut game, launcher, target);
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + 2 {
        let events = game.tick();
        let enemy_events = events
            .iter()
            .find(|(player, _)| *player == 2)
            .map(|(_, events)| events.as_slice())
            .unwrap_or_default();
        assert!(enemy_events
            .iter()
            .all(|event| !matches!(event, Event::MortarLaunch { rocket: true, .. })));
    }
}

#[test]
fn destroying_launcher_during_unload_cancels_rockets_not_yet_launched() {
    let (mut game, launcher, target) = fixture(0);
    order_barrage(&mut game, launcher, target);

    let mut launches = 0;
    for _ in 0..config::ROCKET_BARRAGE_UNLOAD_TICKS + 4 {
        let tick_launches = game
            .tick()
            .into_iter()
            .filter(|(player, _)| *player == 1)
            .flat_map(|(_, events)| events)
            .filter(|event| {
                matches!(
                    event,
                    Event::MortarLaunch {
                        from,
                        rocket: true,
                        ..
                    } if *from == launcher
                )
            })
            .count();
        launches += tick_launches;
        if tick_launches > 0 {
            game.state
                .entities
                .get_mut(launcher)
                .unwrap()
                .apply_damage(u32::MAX, None);
            break;
        }
    }

    for _ in 0..config::ROCKET_BARRAGE_UNLOAD_TICKS + config::TICK_HZ * 2 {
        launches += game
            .tick()
            .into_iter()
            .filter(|(player, _)| *player == 1)
            .flat_map(|(_, events)| events)
            .filter(|event| {
                matches!(
                    event,
                    Event::MortarLaunch {
                        from,
                        rocket: true,
                        ..
                    } if *from == launcher
                )
            })
            .count();
    }

    assert_eq!(
        launches, 1,
        "only the rocket already launched should survive"
    );
}

#[test]
fn barrage_commitment_rejects_movement_until_the_final_rocket_launches() {
    let (mut game, launcher, target) = fixture(0);
    let start = game
        .state
        .entities
        .get(launcher)
        .map(|entity| (entity.pos_x(), entity.pos_y()))
        .unwrap();
    order_barrage(&mut game, launcher, target);
    game.tick();

    game.enqueue(
        1,
        Command::Move {
            units: vec![launcher],
            x: start.0 + config::TILE_SIZE as f32 * 8.0,
            y: start.1,
            queued: false,
        },
    );
    game.tick();
    assert_eq!(
        game.state
            .entities
            .get(launcher)
            .map(|entity| (entity.pos_x(), entity.pos_y()))
            .unwrap(),
        start,
        "an immediate move interrupted the committed unload"
    );

    game.enqueue(
        1,
        Command::Move {
            units: vec![launcher],
            x: start.0 + config::TILE_SIZE as f32 * 8.0,
            y: start.1,
            queued: true,
        },
    );
    for _ in 1..config::ROCKET_BARRAGE_UNLOAD_TICKS {
        game.tick();
        let position = game
            .state
            .entities
            .get(launcher)
            .map(|entity| (entity.pos_x(), entity.pos_y()))
            .unwrap();
        assert_eq!(
            position, start,
            "a queued move interrupted the committed unload"
        );
    }

    game.tick();
    let position = game
        .state
        .entities
        .get(launcher)
        .map(|entity| (entity.pos_x(), entity.pos_y()))
        .unwrap();
    assert_ne!(
        position, start,
        "the truck remained locked after its unload"
    );
}

#[test]
fn barrage_commitment_rejects_immediate_stop_and_hold_position() {
    let (mut game, launcher, target) = fixture(0);
    order_barrage(&mut game, launcher, target);
    game.tick();

    game.enqueue(
        1,
        Command::Move {
            units: vec![launcher],
            x: target.0,
            y: target.1,
            queued: true,
        },
    );
    game.tick();
    assert_eq!(
        game.state
            .entities
            .get(launcher)
            .expect("launcher should survive")
            .queued_orders()
            .len(),
        1,
        "the follow-up move should queue behind the committed unload"
    );

    game.enqueue(
        1,
        Command::Stop {
            units: vec![launcher],
        },
    );
    game.tick();
    let entity = game
        .state
        .entities
        .get(launcher)
        .expect("launcher should survive");
    assert_eq!(
        entity.queued_orders().len(),
        1,
        "a rejected stop command cleared the queued follow-up"
    );

    game.enqueue(
        1,
        Command::HoldPosition {
            units: vec![launcher],
            queued: false,
        },
    );
    game.tick();

    let entity = game
        .state
        .entities
        .get(launcher)
        .expect("launcher should survive");
    assert!(
        !matches!(entity.order(), Order::HoldPosition),
        "immediate hold position bypassed the committed-unload lock"
    );
    assert_eq!(
        entity.queued_orders().len(),
        1,
        "a rejected hold-position command cleared the queued follow-up"
    );
}

#[test]
fn later_barrage_costs_one_hundred_fifty_oil() {
    let (mut game, launcher, target) = fixture(150);
    order_barrage(&mut game, launcher, target);
    game.tick();
    assert_eq!(game.state.players[0].oil, 150, "first barrage remains free");

    for _ in 0..config::ROCKET_BARRAGE_RELOAD_TICKS as u32 + 2 {
        game.tick();
    }
    order_barrage(&mut game, launcher, target);
    game.tick();
    assert_eq!(game.state.players[0].oil, 0);
}

#[test]
fn unaffordable_queued_barrage_waits_until_oil_is_available() {
    let (mut game, launcher, target) = fixture(0);
    order_barrage(&mut game, launcher, target);
    let mut launches = game
        .tick()
        .into_iter()
        .filter(|(player, _)| *player == 1)
        .flat_map(|(_, events)| events)
        .filter(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
        .count();
    order_barrage_with_queue(&mut game, launcher, target, true);
    launches += game
        .tick()
        .into_iter()
        .filter(|(player, _)| *player == 1)
        .flat_map(|(_, events)| events)
        .filter(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
        .count();
    let queued_entity = game.state.entities.get(launcher).unwrap();
    assert!(
        matches!(queued_entity.order(), Order::Ability(_))
            || !queued_entity.queued_orders().is_empty(),
        "queued barrage should be admitted during cooldown; order={:?}, queued={:?}",
        queued_entity.order(),
        queued_entity.queued_orders(),
    );
    for _ in 0..config::ROCKET_BARRAGE_RELOAD_TICKS as u32 + 4 {
        launches += game
            .tick()
            .into_iter()
            .filter(|(player, _)| *player == 1)
            .flat_map(|(_, events)| events)
            .filter(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
            .count();
    }
    assert_eq!(launches, config::ROCKET_BARRAGE_ROCKETS as usize);
    let launcher_entity = game.state.entities.get(launcher).unwrap();
    assert!(
        matches!(launcher_entity.order(), Order::Ability(_)),
        "queued barrage should remain active while unaffordable; order={:?}, queued={:?}",
        launcher_entity.order(),
        launcher_entity.queued_orders(),
    );

    game.state.players[0].set_resources(0, config::ROCKET_BARRAGE_COST_OIL);
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + config::TICK_HZ {
        launches += game
            .tick()
            .into_iter()
            .filter(|(player, _)| *player == 1)
            .flat_map(|(_, events)| events)
            .filter(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
            .count();
    }
    assert_eq!(launches, (config::ROCKET_BARRAGE_ROCKETS * 2) as usize);
    assert_eq!(game.state.players[0].oil, 0);
}

#[test]
fn one_manual_barrage_stops_after_eighteen_rockets_and_leaves_mortar_decals() {
    let (mut game, launcher, target) = fixture(0);
    order_barrage(&mut game, launcher, target);

    let mut rocket_launches = 0;
    let observation_ticks = config::ROCKET_BARRAGE_RELOAD_TICKS as u32 * 2;
    for _ in 0..observation_ticks {
        for (player, events) in game.tick() {
            if player != 1 {
                continue;
            }
            rocket_launches += events
                .iter()
                .filter(|event| {
                    matches!(
                        event,
                        Event::MortarLaunch {
                            from,
                            rocket: true,
                            ..
                        } if *from == launcher
                    )
                })
                .count();
        }
    }

    assert_eq!(rocket_launches, config::ROCKET_BARRAGE_ROCKETS as usize);
    let (_, decals, trails) = game.ground_decals_for_observer(&ObserverView::Omniscient, 0);
    assert_eq!(decals.len(), config::ROCKET_BARRAGE_ROCKETS as usize);
    assert!(decals
        .iter()
        .all(|decal| decal.decal_class == "mortarBlast"));
    assert!(decals
        .iter()
        .any(|decal| !game.state.fog.is_visible_world(1, decal.x, decal.y)));
    assert_eq!(game.ground_decals_for_player(1, 0).1, decals);
    assert_eq!(game.ground_decals_for_player(2, 0).0, 0);
    assert!(trails.is_empty());
}

#[test]
fn visible_rack_count_matches_each_launch_and_origins_are_distinct_rear_slots() {
    let (mut game, launcher, target) = fixture(0);
    let origin = game
        .state
        .entities
        .get(launcher)
        .map(|e| (e.pos_x(), e.pos_y()))
        .unwrap();
    assert_eq!(config::rocket_rack_count(0, 0), 18);
    order_barrage(&mut game, launcher, target);
    let mut fired = 0;
    for _ in 0..=config::ROCKET_BARRAGE_UNLOAD_TICKS + 2 {
        for (player, events) in game.tick() {
            if player != 1 {
                continue;
            }
            for event in events {
                if let Event::MortarLaunch {
                    from,
                    from_x,
                    from_y,
                    rocket: true,
                    ..
                } = event
                {
                    if from != launcher {
                        continue;
                    }
                    let (slot_x, slot_y) = config::rocket_rack_slot(fired);
                    assert!((from_x - origin.0 - slot_x).abs() < 0.001);
                    assert!((from_y - origin.1 - slot_y).abs() < 0.001);
                    assert!(from_x < origin.0, "round must leave the rear rack");
                    fired += 1;
                }
            }
        }
        let cooldown = game
            .state
            .entities
            .get(launcher)
            .unwrap()
            .ability_cooldown_ticks(ability::AbilityKind::Barrage);
        assert_eq!(
            u32::from(config::rocket_rack_count(
                cooldown,
                game.state
                    .entities
                    .get(launcher)
                    .unwrap()
                    .movement
                    .as_ref()
                    .unwrap()
                    .barrage_unload_ticks
            )),
            18 - fired
        );
        let snapshot = game.snapshot_for(1);
        let view = snapshot.entities.iter().find(|e| e.id == launcher).unwrap();
        assert_eq!(view.rocket_rack_count, Some((18 - fired) as u8));
    }
    assert_eq!(fired, 18);
    assert_eq!(config::rocket_rack_count(1, 0), 0);
    assert_eq!(config::rocket_rack_count(0, 0), 18);
}

#[test]
fn rack_projection_is_public_only_when_truck_is_visible() {
    let (mut game, launcher, _) = fixture(0);
    assert!(game
        .snapshot_for(2)
        .entities
        .iter()
        .all(|e| e.id != launcher));
    let pos = game
        .state
        .entities
        .get(launcher)
        .map(|e| (e.pos_x(), e.pos_y()))
        .unwrap();
    game.state
        .entities
        .spawn_unit(2, EntityKind::Rifleman, pos.0 + 80.0, pos.1)
        .expect("spotter should spawn");
    game.rebuild_final_spatial();
    game.state
        .fog
        .recompute(&[1, 2], &game.state.entities, &game.state.map);
    let snapshot = game.snapshot_for(2);
    let view = snapshot.entities.iter().find(|e| e.id == launcher).unwrap();
    assert_eq!(view.rocket_rack_count, Some(18));
    assert!(
        view.abilities.is_empty(),
        "physical rounds must not expose private cooldowns"
    );
}

#[test]
fn barrage_drives_to_a_valid_firing_pose_from_multiple_bearings_and_ranges() {
    for degrees in [0.0_f32, 9.0, 11.0, 45.0, 90.0, 180.0, -90.0, -179.0] {
        for target_offset in [8.0_f32, 100.0, 384.0, 1500.0] {
            let (mut game, launcher, _) = fixture(0);
            let start = game.state.map.tile_center(8, 8);
            let target = (start.0 + target_offset, start.1);
            game.state
                .entities
                .get_mut(launcher)
                .unwrap()
                .set_facing(degrees.to_radians());
            order_barrage(&mut game, launcher, target);
            let mut fired = false;
            for _ in 0..config::TICK_HZ * 30 {
                let prior = game
                    .state
                    .entities
                    .get(launcher)
                    .map(|e| (e.pos_x(), e.pos_y(), e.facing()))
                    .unwrap();
                let events = game.tick();
                let after = game.state.entities.get(launcher).unwrap();
                if after.facing() != prior.2 {
                    assert!(
                        (after.pos_x() - prior.0).det_hypot(after.pos_y() - prior.1) > 0.01,
                        "truck pivoted in place"
                    );
                }
                if events.iter().any(|(player, events)| {
                    *player == 1
                        && events
                            .iter()
                            .any(|event| matches!(event, Event::MortarLaunch { rocket: true, .. }))
                }) {
                    let e = game.state.entities.get(launcher).unwrap();
                    let bearing = (target.1 - e.pos_y()).det_atan2(target.0 - e.pos_x());
                    assert!(
                        ability::barrage_facing_ready(e.facing(), bearing),
                        "fired outside ten degrees"
                    );
                    assert!(crate::game::services::ability_orders::caster_in_range(
                        &game.state.map,
                        &game.state.entities,
                        launcher,
                        ability::AbilityKind::Barrage,
                        target.0,
                        target.1
                    ));
                    if degrees.abs() > 10.0 {
                        assert_ne!((e.pos_x(), e.pos_y()), start);
                    }
                    fired = true;
                    break;
                }
            }
            assert!(
                fired,
                "never fired: angle={degrees}, distance={target_offset}, entity={:?}",
                game.state.entities.get(launcher)
            );
        }
    }
}

#[test]
fn barrage_ten_degree_tolerance_wraps_at_pi() {
    assert!(ability::barrage_facing_ready(
        179.0_f32.to_radians(),
        -179.0_f32.to_radians()
    ));
    assert!(ability::barrage_facing_ready(0.0, 9.99_f32.to_radians()));
    assert!(!ability::barrage_facing_ready(0.0, 10.01_f32.to_radians()));
}

#[test]
fn barrage_positioning_respects_uphill_movement_penalty() {
    let first_step = |uphill: bool| {
        let (mut game, launcher, target) = fixture(0);
        let start = game.state.map.tile_center(8, 8);
        if uphill {
            game.state.map.elevation.fill(2);
            let index = game.state.map.index(8, 8);
            game.state.map.elevation[index] = 0;
        }
        game.state
            .entities
            .get_mut(launcher)
            .unwrap()
            .set_facing(std::f32::consts::FRAC_PI_2);
        order_barrage(&mut game, launcher, target);
        game.tick();
        let e = game.state.entities.get(launcher).unwrap();
        (e.pos_x() - start.0).det_hypot(e.pos_y() - start.1)
    };
    let flat = first_step(false);
    let uphill = first_step(true);
    assert!(
        uphill > 0.0,
        "positioning should still make progress uphill"
    );
    assert!(
        uphill < flat * 0.9,
        "uphill barrage positioning bypassed the terrain penalty: flat={flat}, uphill={uphill}"
    );
}
