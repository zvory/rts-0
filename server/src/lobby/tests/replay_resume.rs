use super::*;

#[tokio::test(start_paused = true)]
async fn successive_replay_resumes_record_independent_matches_on_disconnect() {
    for local_only in [false, true] {
        let players = [1u32, 2].map(|id| PlayerInit {
            id,
            team_id: id,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: format!("Original Player {id}"),
            color: PLAYER_PALETTE[(id - 1) as usize].to_string(),
            is_ai: false,
        });
        let game = Game::new(&players, 0x5150_3003);
        let mut artifact = rts_sim::game::replay::ReplayStartComposition::capture(
            &game,
            crate::build_info::build_id(),
        )
        .unwrap()
        .finalize(&game, None, game.scores());
        let history = Arc::new(RecordingMatchHistoryWriter::default());
        let lobby = Lobby::new().with_match_history_writer_for_test(Some(history.clone()), false);
        let mut previous_run_id = None;

        for index in 0..2 {
            let replay_room = lobby
                .persisted_replay_room(index as i64 + 1, artifact.clone(), local_only)
                .await;
            let replay_handle = lobby.get_or_create_join_target(&replay_room).await.unwrap();
            let viewer =
                join_room_handle_with_replay_ok(&replay_handle, 100, "Viewer", true, true).await;
            replay_handle
                .event_tx
                .send(RoomEvent::StartRequest { player_id: 100 })
                .await
                .unwrap();
            tokio::time::timeout(Duration::from_secs(2), async {
                loop {
                    if viewer
                        .room_time_state
                        .take()
                        .is_some_and(|state| state.ended)
                    {
                        break;
                    }
                    viewer.room_time_state.notified().await;
                }
            })
            .await
            .expect("the saved replay should reach its final tick");

            let (reply, seed) = tokio::sync::oneshot::channel();
            replay_handle
                .event_tx
                .send(RoomEvent::RequestBranchFromTick {
                    player_id: 100,
                    reply,
                })
                .await
                .unwrap();
            let seed = seed.await.unwrap().unwrap();
            let resume_tick = seed.source_tick;
            assert_eq!(resume_tick, artifact.duration_ticks);
            assert_eq!(seed.game.alive_players().len(), 2);

            let branch = lobby.create_replay_branch_room(seed).await;
            let branch_handle = lobby.get_or_create_join_target(&branch).await.unwrap();
            let mut player =
                join_room_handle_with_replay_ok(&branch_handle, 100, "Player", true, true).await;
            branch_handle
                .event_tx
                .send(RoomEvent::ClaimBranchSeat {
                    player_id: 100,
                    seat_player_id: 1,
                })
                .await
                .unwrap();
            let mut partner = None;
            if index == 0 {
                partner = Some(
                    join_room_handle_with_replay_ok(&branch_handle, 101, "Partner", true, true)
                        .await,
                );
                branch_handle
                    .event_tx
                    .send(RoomEvent::ClaimBranchSeat {
                        player_id: 101,
                        seat_player_id: 2,
                    })
                    .await
                    .unwrap();
            }
            branch_handle
                .event_tx
                .send(RoomEvent::StartBranch { player_id: 100 })
                .await
                .unwrap();
            let run_id = tokio::time::timeout(Duration::from_secs(2), async {
                loop {
                    if let ServerMessage::Start(start) = player.reliable_rx.recv().await.unwrap() {
                        break start
                            .match_run_id
                            .expect("each resumed match has an identity");
                    }
                }
            })
            .await
            .expect("the resumed match should launch");
            assert_ne!(previous_run_id.as_ref(), Some(&run_id));
            previous_run_id = Some(run_id.clone());

            let live_tick = tokio::time::timeout(Duration::from_secs(15), async {
                loop {
                    if let Some(snapshot) = player.snapshots.take() {
                        if snapshot.tick > resume_tick {
                            break snapshot.tick;
                        }
                    }
                    player.snapshots.notified().await;
                }
            })
            .await
            .expect("the resumed match should advance past its checkpoint");
            branch_handle
                .event_tx
                .send(RoomEvent::Leave { player_id: 100 })
                .await
                .unwrap();

            let record = history.record_at(index).await;
            assert_eq!(record.match_run_id.as_deref(), Some(run_id.as_str()));
            assert_eq!(record.outcome, crate::db::MatchOutcome::Aborted);
            assert!(record.winner_name.is_none());
            assert!(!record.debug_mode);
            assert_eq!(record.local_only, local_only);
            artifact = serde_json::from_value(record.replay.unwrap().artifact_json).unwrap();
            assert_eq!(
                replay_session::ReplaySession::new(artifact.clone())
                    .unwrap()
                    .current_tick(),
                resume_tick,
            );
            assert!(artifact.duration_ticks >= live_tick);
            assert!(
                artifact.eliminations.is_empty(),
                "disconnect must preserve the player's army"
            );
            assert_eq!(lobby.active_match_count(), 0);
            if let Some(mut partner) = partner {
                tokio::time::timeout(Duration::from_secs(2), async {
                    loop {
                        if let ServerMessage::Start(start) =
                            partner.reliable_rx.recv().await.unwrap()
                        {
                            if start.replay.is_some() {
                                break;
                            }
                        }
                    }
                })
                .await
                .expect("the remaining player should enter the recovery replay");
            }
        }
    }
}
