//! Shared room lifecycle fixtures for the server binary tests.

use super::*;

pub(super) const TEST_PLAYER_ID: u32 = 42;

pub(super) async fn start_one_player_test_match(lobby: &Lobby, room: &str) -> lobby::RoomHandle {
    let handle = lobby.get_or_create(room).await;
    let (msg_tx, mut writer) = lobby::ConnectionSink::new();
    let (ack_tx, ack_rx) = tokio::sync::oneshot::channel();
    handle
        .event_tx
        .send(RoomEvent::Join {
            player_id: TEST_PLAYER_ID,
            name: "Drain Test".to_string(),
            spectator: false,
            replay_ok: false,
            msg_tx,
            ack: ack_tx,
        })
        .await
        .expect("room task should accept join event");
    assert_eq!(ack_rx.await, Ok(true));
    handle
        .event_tx
        .send(RoomEvent::Ready {
            player_id: TEST_PLAYER_ID,
            ready: true,
        })
        .await
        .expect("room task should accept ready event");
    handle
        .event_tx
        .send(RoomEvent::StartRequest {
            player_id: TEST_PLAYER_ID,
        })
        .await
        .expect("room task should accept start event");
    let countdown_id = loop {
        if let Some(ServerMessage::MatchCountdown { countdown_id, .. }) =
            writer.reliable_rx.recv().await
        {
            break countdown_id;
        }
    };
    handle
        .event_tx
        .send(RoomEvent::MatchLoadReady {
            player_id: TEST_PLAYER_ID,
            countdown_id,
            ready: true,
        })
        .await
        .expect("prepared solo battlefield becomes ready");
    wait_for_active_match_count(lobby, 1).await;
    handle
}

pub(super) async fn wait_for_active_match_count(lobby: &Lobby, expected: usize) {
    tokio::time::timeout(Duration::from_secs(4), async {
        loop {
            if lobby.active_match_count() == expected {
                return;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("active match count did not settle");
}
