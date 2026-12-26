use super::*;

#[test]
fn replay_metric_history_tracks_four_players_and_rewinds() {
    use crate::lobby::replay_resource_history::ReplayResourceHistory;

    let mut players = replay_test_players(4);
    for player in &mut players {
        player.team_id = if player.id <= 2 { 1 } else { 2 };
    }
    let mut game = Game::new(&players, 0x5150_2204);
    let mut history = ReplayResourceHistory::default();
    history.record(&game);
    let before = history.samples[0].clone();
    spawn_replay_test_entity(&mut game, 4, EntityKind::Tank, tile_center(8, 8));
    for _ in 0..150 {
        game.tick();
        history.record(&game);
    }
    let after = history.samples.last().unwrap();
    assert_eq!(
        after.players.iter().map(|row| row.id).collect::<Vec<_>>(),
        vec![1, 2, 3, 4]
    );
    assert!(after.players[3].unit_steel > before.players[3].unit_steel);
    let baseline = &history.samples[0];
    for player in &game.observer_analysis().players {
        let row = after
            .players
            .iter()
            .find(|row| row.id == player.id)
            .unwrap();
        let prior = baseline
            .players
            .iter()
            .find(|row| row.id == player.id)
            .unwrap();
        assert_eq!(
            row.lifetime_steel,
            i64::from(player.resources.lifetime.steel)
        );
        assert_eq!(row.steel, row.lifetime_steel - prior.lifetime_steel);
        assert_eq!(
            row.alive_steel,
            row.lifetime_steel - i64::from(player.resources_lost.steel)
        );
        assert_eq!(
            row.unit_steel,
            player
                .units
                .iter()
                .map(|unit| i64::from(unit.steel_value))
                .sum::<i64>()
        );
    }
    history.truncate(120);
    assert_eq!(history.samples.last().unwrap().tick, 120);
    assert!(history
        .samples
        .iter()
        .all(|sample| sample.players.len() == 4));
    let wire = serde_json::to_value(crate::protocol::ServerMessage::ReplayResourceHistory {
        replace: true,
        samples: history.samples,
    })
    .unwrap();
    assert_eq!(wire["samples"][0]["players"][3]["id"], 4);
    assert!(wire["samples"][0]["players"][3]["aliveSteel"].is_i64());
}

#[test]
fn tire_history_repairs_after_reconnect_and_backward_forward_seeks() {
    use rts_sim::game::replay::ReplayStartComposition;
    let mut game = replay_test_game(&replay_test_players(2), 0x5150_2202);
    let car = spawn_replay_test_entity(&mut game, 1, EntityKind::ScoutCar, tile_center(8, 8));
    let start = ReplayStartComposition::capture(&game, server_build_sha()).unwrap();
    let (x, y) = tile_center(12, 8);
    game.enqueue(
        1,
        SimCommand::Move {
            units: vec![car],
            x,
            y,
            queued: false,
        },
    );
    for _ in 0..150 {
        game.tick();
    }
    let expected = game.ground_decals_for_player(1, 0).2;
    assert!(expected
        .iter()
        .any(|t| t.source_kind == crate::protocol::TrailKind::ScoutCar));
    let artifact = start.finalize(&game, None, game.scores());
    let mut task = RoomTask::new(
        "tire-repair".into(),
        RoomMode::Normal,
        None,
        false,
        DrainHandle::default(),
    );
    task.phase = Phase::InGame(Box::new(game));
    let mut writer = add_test_room_player(&mut task, 1, true);
    let repair = |task: &mut RoomTask, writer: &mut ConnectionWriter, request_id| {
        task.ground_decal_request_times.clear();
        task.on_request_ground_decals(1, request_id, 0);
        std::iter::from_fn(|| writer.reliable_rx.try_recv().ok())
            .find_map(|message| match message {
                ServerMessage::GroundDecals { tank_trails, .. } => Some(tank_trails),
                _ => None,
            })
            .unwrap()
    };
    assert_eq!(repair(&mut task, &mut writer, 1), expected);
    task.observer_views
        .insert(1, rts_sim::game::ObserverView::Players(vec![1]));
    let mut replay = ReplaySession::new(artifact.clone()).unwrap();
    for _ in 0..150 {
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
    }
    assert_eq!(replay.game().ground_decals_for_player(1, 0).2, expected);
    replay.seek_to("tire-repair", 1, 1, 0).unwrap();
    task.phase = Phase::ReplayViewer(Box::new(replay));
    assert!(repair(&mut task, &mut writer, 2).is_empty());

    // A fresh viewer can seek forward immediately without waiting for the seek cooldown.
    let mut forward = ReplaySession::new(artifact).unwrap();
    forward.seek_to("tire-repair", 1, 1, 150).unwrap();
    task.phase = Phase::ReplayViewer(Box::new(forward));
    assert_eq!(repair(&mut task, &mut writer, 3), expected);
}
