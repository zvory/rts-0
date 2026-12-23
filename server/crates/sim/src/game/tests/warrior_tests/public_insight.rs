use super::*;

#[test]
fn adept_insight_is_public() {
    let enemy = PlayerInit {
        id: 2,
        team_id: 2,
        ..cultivator_player()
    };
    let ally = PlayerInit {
        id: 3,
        ..cultivator_player()
    };
    let mut game = empty_flat_game(&[cultivator_player(), enemy, ally]);
    let unit = game
        .state
        .entities
        .spawn_unit(1, EntityKind::MagicAdept, 400.0, 400.0)
        .unwrap();
    game.state
        .entities
        .spawn_unit(2, EntityKind::Worker, 450.0, 400.0)
        .unwrap();
    game.state
        .entities
        .spawn_unit(3, EntityKind::Worker, 480.0, 400.0)
        .unwrap();
    game.tick();
    game.state.entities.get_mut(unit).unwrap().insight = 60;

    game.state
        .fog
        .recompute(&[1, 2, 3], &game.state.entities, &game.state.map);
    for viewer in [1, 2, 3] {
        let snapshot = game.snapshot_for(viewer);
        let view = snapshot
            .entities
            .iter()
            .find(|e| e.id == unit)
            .unwrap_or_else(|| {
                panic!(
                    "missing disciple for viewer {viewer}; players {:?}",
                    game.state
                        .players
                        .iter()
                        .map(|p| (p.id, p.team_id))
                        .collect::<Vec<_>>()
                )
            });
        assert_eq!(view.insight, Some(60));
        assert_eq!(view.dao_ready, Some(false));
    }
    // Partial Adept XP is public too, while fog still hides the whole unit.
    game.state.entities.get_mut(unit).unwrap().insight = 37;
    assert_eq!(
        game.snapshot_for(2)
            .entities
            .iter()
            .find(|e| e.id == unit)
            .unwrap()
            .insight,
        Some(37)
    );
    game.state
        .entities
        .get_mut(unit)
        .unwrap()
        .set_position(1000.0, 1000.0);
    game.state
        .fog
        .recompute(&[1, 2, 3], &game.state.entities, &game.state.map);
    assert!(!game.snapshot_for(2).entities.iter().any(|e| e.id == unit));
}

#[test]
fn idle_cultivators_gain_no_insight_or_cosmic_energy_across_restore() {
    let mut game = empty_flat_game(&[cultivator_player()]);
    let kinds = [
        EntityKind::Warrior,
        EntityKind::WindAdept,
        EntityKind::WarAdept,
        EntityKind::MagicAdept,
    ];
    let mut ids = Vec::new();
    for (i, kind) in kinds.into_iter().enumerate() {
        let id = game
            .state
            .entities
            .spawn_unit(1, kind, 400.0 + i as f32 * 100.0, 400.0)
            .unwrap();
        let unit = game.state.entities.get_mut(id).unwrap();
        unit.insight = if kind == EntityKind::Warrior { 59 } else { 199 };
        unit.insight_fraction = 1;
        if kind == EntityKind::Warrior {
            unit.chosen_dao = Some(crate::game::upgrade::UpgradeKind::DaoWind);
        }
        ids.push(id);
    }
    // Cross several former five-second income boundaries before and after restore.
    for _ in 0..config::TICK_HZ * 10 {
        game.tick();
    }
    let payload = game.checkpoint_payload_text_for_test().unwrap();
    let mut restored = Game::restore_checkpoint_payload_text_for_test(
        &payload,
        game.state.map.clone(),
        game.state.map_metadata.clone(),
    )
    .unwrap();
    for _ in 0..config::TICK_HZ * 10 {
        game.tick();
        restored.tick();
    }
    for continued in [&game, &restored] {
        for (&id, kind) in ids.iter().zip(kinds) {
            let unit = continued.state.entities.get(id).unwrap();
            assert_eq!(unit.kind, kind);
            assert_eq!(
                unit.insight,
                if kind == EntityKind::Warrior { 59 } else { 199 }
            );
            assert_eq!(unit.insight_fraction, 1);
            assert!(!unit.dao_master);
        }
        assert_eq!(continued.snapshot_for(1).cosmic_energy, 0);
    }
}
