use super::fixtures::*;
use super::*;

#[test]
fn artillery_shell_inside_building_footprint_deals_full_inner_ap_damage() {
    let players = human_vs_ai_players();
    let mut game = empty_flat_game(&players);
    let depot = game
        .state
        .entities
        .spawn_building(2, EntityKind::ResourceDepot, 160.0, 160.0, true)
        .expect("depot should spawn");
    let before = game.state.entities.get(depot).expect("depot exists").hp;
    assert!(before > config::ARTILLERY_INNER_DAMAGE);

    resolve_test_artillery_shell(&mut game, 160.0, 160.0);

    let after = game.state.entities.get(depot).expect("depot survives").hp;
    assert_eq!(
        before - after,
        config::ARTILLERY_INNER_DAMAGE,
        "inner artillery splash should bypass armored-building damage reduction"
    );
}

#[test]
fn artillery_shell_outside_building_uses_footprint_distance_falloff() {
    let players = human_vs_ai_players();
    let mut game = empty_flat_game(&players);
    let depot = game
        .state
        .entities
        .spawn_building(2, EntityKind::Depot, 160.0, 160.0, true)
        .expect("depot should spawn");
    let stats = config::building_stats(EntityKind::Depot).expect("depot stats");
    let ts = config::TILE_SIZE as f32;
    let half_w = stats.foot_w as f32 * ts * 0.5;
    let inner = config::ARTILLERY_INNER_RADIUS_TILES * ts;
    let outer = config::ARTILLERY_OUTER_RADIUS_TILES * ts;
    // Avoid a half-integer damage rounding tie; this test checks footprint falloff,
    // not compatibility with the old floating impact-coordinate representation.
    let gap = inner + (outer - inner) * 0.4;
    let before = game.state.entities.get(depot).expect("depot exists").hp;

    resolve_test_artillery_shell(&mut game, 160.0 + half_w + gap, 160.0);

    let after = game.state.entities.get(depot).expect("depot survives").hp;
    let expected = {
        let t = ((gap - inner) / (outer - inner)).clamp(0.0, 1.0);
        let base = (config::ARTILLERY_INNER_DAMAGE as f32
            + (config::ARTILLERY_OUTER_MIN_DAMAGE as f32 - config::ARTILLERY_INNER_DAMAGE as f32)
                * t)
            .round() as u32;
        combat::effective_damage(
            EntityKind::Rifleman,
            EntityKind::Depot,
            base,
            Some(TerrainKind::Open),
        )
    };
    assert_eq!(before - after, expected);
}

#[test]
fn artillery_shell_damages_allied_entities_without_last_damage_attribution() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 7,
            faction_id: "kriegsia".to_string(),
            name: "One".into(),
            color: "#fff".into(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 7,
            faction_id: "kriegsia".to_string(),
            name: "Two".into(),
            color: "#aaa".into(),
            is_ai: false,
        },
    ];
    let mut game = empty_flat_game(&players);
    let depot = game
        .state
        .entities
        .spawn_building(2, EntityKind::Depot, 160.0, 160.0, true)
        .expect("allied depot should spawn");
    let before = game.state.entities.get(depot).expect("depot exists").hp;

    resolve_test_artillery_shell(&mut game, 160.0, 160.0);

    let depot = game.state.entities.get(depot).expect("depot survives");
    assert!(
        depot.hp < before,
        "same-team depot should take artillery splash damage"
    );
    assert_eq!(depot.last_damage_owner(), None);
    assert_eq!(depot.last_damage_pos(), None);
    assert_eq!(depot.last_damage_tick(), None);
}

fn resolve_test_artillery_shell(game: &mut Game, x: f32, y: f32) {
    let mut events = HashMap::new();
    events.insert(1, Vec::new());
    let teams = teams::TeamRelations::from_player_teams(
        game.state
            .players
            .iter()
            .map(|player| (player.id, player.team_id)),
    );
    game.state
        .artillery_shells
        .schedule(1, 1, x, y, (0.0, 0.0), game.state.tick, false);
    game.state.artillery_shells.resolve_due(
        &game.state.map,
        &mut game.state.entities,
        &teams,
        &game.state.fog,
        &mut events,
        game.state.tick + config::ARTILLERY_SHELL_DELAY_TICKS,
        |_, _| {},
    );
}

#[test]
fn big_gun_attack_sets_up_then_fires_and_movement_tears_down() {
    for attack_move in [false, true] {
        let players = human_vs_ai_players();
        let mut game = empty_flat_game(&players);
        let pos = game.state.map.tile_center(10, 10);
        let target_pos = game.state.map.tile_center(15, 10);
        let gun = game
            .state
            .entities
            .spawn_unit(1, EntityKind::Artillery, pos.0, pos.1)
            .unwrap();
        let target = game
            .state
            .entities
            .spawn_building(
                2,
                EntityKind::ResourceDepot,
                target_pos.0,
                target_pos.1,
                true,
            )
            .unwrap();
        game.state
            .entities
            .get_mut(target)
            .unwrap()
            .set_spawn_health(1000);
        let hp = game.state.entities.get(target).unwrap().hp;
        game.enqueue(
            1,
            if attack_move {
                Command::AttackMove {
                    units: vec![gun],
                    x: pos.0 + 320.0,
                    y: pos.1,
                    queued: false,
                }
            } else {
                Command::Attack {
                    units: vec![gun],
                    target,
                    queued: false,
                }
            },
        );
        for _ in 0..3 {
            game.tick();
        }
        assert_eq!(game.state.entities.get(target).unwrap().hp, hp);
        assert!(matches!(
            game.state.entities.get(gun).unwrap().weapon_setup(),
            WeaponSetup::SettingUp { .. }
        ));
        for _ in 0..config::ANTI_TANK_GUN_SETUP_TICKS + 1 {
            game.tick();
        }
        assert_eq!(
            game.state.entities.get(target).unwrap().hp,
            hp.saturating_sub(200)
        );
        assert_eq!(game.state.artillery_shells.checkpoint_len(), 0);
        game.enqueue(
            1,
            Command::Move {
                units: vec![gun],
                x: pos.0,
                y: pos.1 + 160.0,
                queued: false,
            },
        );
        game.tick();
        assert!(matches!(
            game.state.entities.get(gun).unwrap().weapon_setup(),
            WeaponSetup::TearingDown { .. }
        ));
        for _ in 0..config::ANTI_TANK_GUN_TEARDOWN_TICKS + 1 {
            game.tick();
        }
        assert!(matches!(
            game.state.entities.get(gun).unwrap().weapon_setup(),
            WeaponSetup::Packed
        ));
    }
}
