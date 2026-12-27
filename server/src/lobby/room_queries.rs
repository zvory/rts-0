//! Read-only questions the lobby asks every room task at once: the public lobby browser rows and
//! the server-wide count of connected humans. Each room answers on its own task; a dead, busy, or
//! slow room is left out rather than allowed to stall the HTTP request.

use std::time::Duration;

use serde::Serialize;
use tokio::sync::oneshot;

use super::{Lobby, LobbyJoinState, LobbySummary, RoomEvent, RoomHandle};

const ROOM_QUERY_TIMEOUT: Duration = Duration::from_millis(75);

/// Connected human sessions (players and spectators), split by whether their room's match has
/// started. Counts every room, including private and internal ones; AI seats are not counted.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerOccupancy {
    pub in_lobby: usize,
    pub in_game: usize,
}

/// A read-only question the lobby asks one room task, answered from the room's own state.
pub enum RoomQuery {
    /// Browser-safe public summary; internal rooms answer `None`.
    Summary(oneshot::Sender<Option<LobbySummary>>),
    /// Connected humans, split by whether the room's match (or replay) has started.
    Occupancy(oneshot::Sender<PlayerOccupancy>),
}

impl PlayerOccupancy {
    /// One room's connected humans: all in lobby before its match starts, all in game after.
    pub(super) fn for_room(connected: usize, match_started: bool) -> Self {
        if match_started {
            Self {
                in_lobby: 0,
                in_game: connected,
            }
        } else {
            Self {
                in_lobby: connected,
                in_game: 0,
            }
        }
    }

    fn add(self, other: Self) -> Self {
        Self {
            in_lobby: self.in_lobby + other.in_lobby,
            in_game: self.in_game + other.in_game,
        }
    }
}

impl Lobby {
    /// Collect browser rows from room tasks without inspecting room internals or waiting forever
    /// on a stuck room. Dead, busy, timed-out, and internal rooms are omitted.
    pub async fn summaries(&self) -> Vec<LobbySummary> {
        let mut summaries: Vec<LobbySummary> = self
            .ask_every_room(RoomQuery::Summary)
            .await
            .into_iter()
            .flatten()
            .flatten()
            .collect();
        summaries.sort_by(|a, b| {
            lobby_join_sort_rank(a.join_state)
                .cmp(&lobby_join_sort_rank(b.join_state))
                .then_with(|| b.created_at_unix_ms.cmp(&a.created_at_unix_ms))
                .then_with(|| a.room.cmp(&b.room))
        });
        summaries
    }

    /// Connected humans across every room, for the public server-status endpoint. Like
    /// `summaries`, a room that is busy or does not answer in time is not counted.
    pub async fn player_occupancy(&self) -> PlayerOccupancy {
        self.ask_every_room(RoomQuery::Occupancy)
            .await
            .into_iter()
            .flatten()
            .fold(PlayerOccupancy::default(), PlayerOccupancy::add)
    }

    /// Send one query to every room and gather the answers; `None` marks a room whose queue was
    /// full or closed, or that did not reply within `ROOM_QUERY_TIMEOUT`.
    async fn ask_every_room<T>(
        &self,
        query: impl Fn(oneshot::Sender<T>) -> RoomQuery,
    ) -> Vec<Option<T>> {
        let handles: Vec<RoomHandle> = {
            let rooms = self.rooms.lock().await;
            rooms.values().cloned().collect()
        };
        let requests = handles.into_iter().map(|handle| {
            let (reply, response) = oneshot::channel();
            let sent = handle
                .event_tx
                .try_send(RoomEvent::Query(query(reply)))
                .is_ok();
            async move {
                if !sent {
                    return None;
                }
                tokio::time::timeout(ROOM_QUERY_TIMEOUT, response)
                    .await
                    .ok()?
                    .ok()
            }
        });
        futures_util::future::join_all(requests).await
    }
}

fn lobby_join_sort_rank(state: LobbyJoinState) -> u8 {
    match state {
        LobbyJoinState::Open => 0,
        LobbyJoinState::FullSpectatorOnly => 1,
        LobbyJoinState::Starting => 2,
        LobbyJoinState::InGame => 3,
        LobbyJoinState::Stale => 4,
    }
}
