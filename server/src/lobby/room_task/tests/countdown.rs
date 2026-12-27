use super::super::super::snapshots::compact_snapshot_for_wire;
use super::lobby::two_player_countdown_task;
use super::support::*;
use crate::protocol::MatchPreparation;

fn preparation_from(writer: &mut ConnectionWriter) -> MatchPreparation {
    std::iter::from_fn(|| writer.reliable_rx.try_recv().ok())
        .find_map(|message| match message {
            ServerMessage::MatchCountdown { preparation, .. } => preparation.map(|value| *value),
            _ => None,
        })
        .expect("countdown contains the actual battlefield")
}

#[test]
fn countdown_holds_exact_tick_zero_game_until_minimum_and_every_client_ready() {
    let (mut task, mut host, _guest) = two_player_countdown_task("prepared-identity");
    task.on_start_request(1);
    let preparation = preparation_from(&mut host);
    let game_address = task.prepared_match.as_ref().unwrap().game.as_ref() as *const Game;
    assert_eq!(preparation.snapshot.tick, 0);
    assert!(preparation.start.match_run_id.is_some());
    assert!(matches!(task.phase, Phase::Lobby));
    assert!(task.match_started_at.is_none());
    assert!(
        task.match_run_id.is_none(),
        "preparation identity does not start history timing"
    );
    assert_eq!(task.drain.active_matches(), 0);

    task.match_countdown_deadline = Some(TokioInstant::now() + Duration::from_secs(3));
    let id = task.match_countdown_id;
    task.on_match_load_ready(1, id);
    task.on_match_load_ready(2, id);
    task.on_tick(TokioInstant::now());
    assert!(
        matches!(task.phase, Phase::Lobby),
        "early readiness never skips the countdown"
    );
    assert_eq!(task.prepared_match.as_ref().unwrap().game.tick_count(), 0);

    task.match_load_ready.remove(&2);
    task.match_countdown_deadline = Some(TokioInstant::now());
    task.on_tick(TokioInstant::now());
    assert!(
        task.match_countdown_deadline.is_some(),
        "slow preparation extends the frozen countdown"
    );
    assert_eq!(task.prepared_match.as_ref().unwrap().game.tick_count(), 0);
    task.on_command(1, 1, SimCommand::Stop { units: vec![1] });
    assert!(task.pending_client_command_acks.is_empty());
    assert_eq!(task.prepared_match.as_ref().unwrap().game.tick_count(), 0);

    task.on_match_load_ready(2, id);
    task.on_tick(TokioInstant::now());
    let Phase::InGame(game) = &task.phase else {
        panic!("ready clients launch");
    };
    assert_eq!(
        game.as_ref() as *const Game,
        game_address,
        "GO moves the exact prepared game"
    );
    assert_eq!(game.tick_count(), 0);
    assert!(task.prepared_match.is_none());
    assert!(task.match_started_at.is_some());
    assert_eq!(task.drain.active_matches(), 1);
    let start = std::iter::from_fn(|| host.reliable_rx.try_recv().ok())
        .find_map(|message| match message {
            ServerMessage::Start(start) => Some(start),
            _ => None,
        })
        .unwrap();
    assert_eq!(
        start, preparation.start,
        "all start metadata, map and identity survive GO unchanged"
    );
}

#[test]
fn countdown_projects_regular_private_player_and_spectator_views() {
    let (mut task, mut host, mut guest) = two_player_countdown_task("prepared-fog");
    let mut spectator = add_test_room_spectator(&mut task, 99);
    task.observer_views
        .insert(99, ObserverView::Players(vec![1]));
    task.on_start_request(1);
    let host_preparation = preparation_from(&mut host);
    let guest_preparation = preparation_from(&mut guest);
    let spectator_preparation = preparation_from(&mut spectator);
    let game = &task.prepared_match.as_ref().unwrap().game;
    let policy = task.projection_policy_for_phase(SessionPhase::LiveMatch);
    for (id, preparation) in [(1, &host_preparation), (2, &guest_preparation)] {
        let mut expected = policy
            .live_snapshot_for(
                super::super::super::projection::RecipientRole::ActivePlayer,
                id,
                None,
                &[],
            )
            .snapshot_with_events(game, &Default::default(), &[]);
        compact_snapshot_for_wire(&mut expected);
        assert_eq!(preparation.snapshot, expected);
        assert!(!preparation.start.spectator);
        assert_eq!(preparation.start.player_id, id);
        assert!(preparation
            .snapshot
            .entities
            .iter()
            .any(|entity| entity.owner == id));
        assert!(
            !preparation
                .snapshot
                .entities
                .iter()
                .any(|entity| entity.owner == 3 - id),
            "opponent starting army must remain hidden"
        );
        assert!(
            preparation.snapshot.player_resources.is_empty(),
            "no opponent balances leak"
        );
        assert!(preparation.snapshot.visible_tiles.contains(&0));
    }
    let mut expected = policy
        .observer_snapshot_for(ObserverView::Players(vec![1]), false)
        .snapshot_with_events(game, &Default::default(), &[]);
    compact_snapshot_for_wire(&mut expected);
    assert_eq!(spectator_preparation.snapshot, expected);
    assert!(spectator_preparation.start.spectator);
    assert_eq!(
        spectator_preparation.start.observer_view,
        Some(crate::protocol::VisionSelectionRequest::Player { player_id: 1 })
    );
    assert!(spectator_preparation.start.prediction_build_id.is_none());
    let encoded = serde_json::to_value(ServerMessage::MatchCountdown {
        countdown_id: task.match_countdown_id,
        duration_ms: 3000,
        words: vec![],
        preparation: Some(Box::new(host_preparation.clone())),
    })
    .unwrap();
    assert_eq!(encoded["preparation"]["snapshot"]["tick"], 0);
    let decoded: MatchPreparation = serde_json::from_value(encoded["preparation"].clone()).unwrap();
    assert_eq!(decoded, host_preparation);
    assert_eq!(
        encoded["preparation"]["start"]["matchRunId"],
        host_preparation
            .start
            .match_run_id
            .as_ref()
            .unwrap()
            .as_str()
    );
    assert!(
        host_preparation
            .snapshot
            .entities
            .iter()
            .all(|entity| entity.kind != crate::protocol::kinds::STEEL
                && entity.kind != crate::protocol::kinds::OIL),
        "nested preparation uses the same static-resource compaction as regular wire snapshots"
    );
    let without = serde_json::to_value(ServerMessage::MatchCountdown {
        countdown_id: 1,
        duration_ms: 3000,
        words: vec![],
        preparation: None,
    })
    .unwrap();
    assert!(
        without.get("preparation").is_none(),
        "branch warmup omits absent preparation"
    );
    complete_test_countdown(&mut task);
    let start = std::iter::from_fn(|| spectator.reliable_rx.try_recv().ok())
        .find_map(|message| match message {
            ServerMessage::Start(start) => Some(start),
            _ => None,
        })
        .unwrap();
    assert_eq!(
        start, spectator_preparation.start,
        "GO preserves spectator role and selected perspective"
    );
}

#[test]
fn countdown_timeout_rejects_late_ack_and_releases_prepared_world() {
    let (mut task, mut host, _guest) = two_player_countdown_task("prepared-timeout");
    task.on_start_request(1);
    let old_identity = task.prepared_match.as_ref().unwrap().match_run_id.clone();
    let old_id = task.match_countdown_id;
    task.on_match_load_ready(1, old_id);
    task.match_countdown_deadline = Some(TokioInstant::now());
    task.match_countdown_timeout = Some(TokioInstant::now());
    task.on_match_load_ready(2, old_id);
    assert!(!task.match_load_ready.contains(&2));
    task.on_match_load_ready_state(1, old_id, false);
    assert!(
        !task.match_load_ready.contains(&1),
        "late invalidation still prevents an unsafe GO"
    );
    task.on_tick(TokioInstant::now());
    assert!(task.match_countdown_deadline.is_none());
    assert!(task.prepared_match.is_none());
    assert!(task.match_load_ready.is_empty());
    assert!(task.match_started_at.is_none());
    assert_eq!(task.drain.active_matches(), 0);
    assert!(std::iter::from_fn(|| host.reliable_rx.try_recv().ok()).any(
        |message| matches!(message, ServerMessage::Error { msg } if msg.contains("failed to load"))
    ));
    task.on_start_request(1);
    assert_ne!(
        task.prepared_match.as_ref().unwrap().match_run_id,
        old_identity
    );
    task.on_match_load_ready(1, old_id);
    task.on_match_load_ready(2, old_id);
    assert!(
        task.match_load_ready.is_empty(),
        "an expired world's ACK cannot release a retry"
    );
}

#[test]
fn countdown_disconnect_drain_and_shutdown_discard_prepared_world() {
    let (mut task, _host, _guest) = two_player_countdown_task("prepared-cancel");
    task.on_start_request(1);
    task.on_leave(2);
    assert!(task.match_countdown_deadline.is_none());
    assert!(task.prepared_match.is_none());
    task.on_start_request(1);
    assert!(task.prepared_match.is_some());
    let notice = task.drain.begin_draining(Duration::from_secs(30));
    task.on_drain_started(notice);
    assert!(task.prepared_match.is_none());
    assert!(task.match_countdown_deadline.is_none());
    assert_eq!(task.drain.active_matches(), 0);

    let (mut task, _host, _guest) = two_player_countdown_task("prepared-shutdown");
    task.on_start_request(1);
    let result = task.finalize_for_shutdown();
    assert!(
        !result.had_active_match,
        "a prepared game never counts as a played match"
    );
    assert!(task.prepared_match.is_none());
    assert!(task.match_countdown_deadline.is_none());
}

#[test]
fn countdown_revocation_rearms_only_the_current_active_player_barrier() {
    let (mut task, _host, _guest) = two_player_countdown_task("prepared-revocation");
    add_test_room_spectator(&mut task, 99);
    task.on_start_request(1);
    let id = task.match_countdown_id;
    task.on_match_load_ready(1, id);
    task.on_match_load_ready(2, id);
    task.on_match_load_ready_state(1, id.wrapping_add(1), false);
    assert!(
        task.match_load_ready.contains(&1),
        "stale invalidation cannot revoke current readiness"
    );
    task.on_match_load_ready_state(99, id, true);
    assert!(
        !task.match_load_ready.contains(&99),
        "spectators cannot enter the active barrier"
    );
    task.on_match_load_ready_state(1, id, false);
    task.match_countdown_deadline = Some(TokioInstant::now());
    task.on_tick(TokioInstant::now());
    assert!(matches!(task.phase, Phase::Lobby));
    assert_eq!(task.prepared_match.as_ref().unwrap().game.tick_count(), 0);
    task.on_match_load_ready(1, id);
    task.on_tick(TokioInstant::now());
    assert!(matches!(task.phase, Phase::InGame(_)));
    task.on_match_load_ready_state(1, id, false);
    assert!(
        task.match_load_ready.is_empty(),
        "late invalidation never modifies an active match"
    );
}

#[test]
fn bots_analyze_the_map_during_the_countdown() {
    let (mut task, _host, _guest) = two_player_countdown_task("prepared-bots");
    task.selected_map = "Chokes".into();
    task.on_add_ai(1, Some(3), Some("jeffs_ai_v1_1".into()));
    task.ai_players[0].id = 10_003; // Clear of this fixture's hand-picked player ids.
    task.on_ready(1, true);
    task.on_ready(2, true);
    task.on_start_request(1);
    assert!(task.prepared_match.as_ref().unwrap().async_ai.is_some());
    wait_for_bots(&task);
    assert!(matches!(task.phase, Phase::Lobby));
}
