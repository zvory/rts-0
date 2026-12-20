use super::*;

impl Lobby {
    /// Create an unguessable, spectator-only replay room backed by a persisted artifact.
    pub async fn create_replay_room(&self, artifact: ReplayArtifactV1) -> String {
        let mut rooms = self.rooms.lock().await;
        loop {
            let id = NEXT_MATCH_REPLAY_ROOM_ID.fetch_add(1, Ordering::Relaxed);
            let room = format!("{MATCH_REPLAY_ROOM_PREFIX}:{id:08x}");
            if rooms.contains_key(&room) {
                continue;
            }
            self.create_room_locked_with_mode(
                &room,
                &mut rooms,
                RoomMode::Replay {
                    artifact: artifact.clone(),
                },
            );
            return room;
        }
    }

    /// Return the shared replay room for one persisted match, creating it when no viewer has an
    /// active room for that match. The match id stays in this private registry rather than the
    /// client-visible room name, so joining a persisted replay still requires an authorized HTTP
    /// launch. Repeated permalink launches on one server process converge on the same room and
    /// late viewers join its current tick.
    pub async fn persisted_replay_room(
        &self,
        match_id: i64,
        artifact: ReplayArtifactV1,
        local_only: bool,
    ) -> String {
        let mut rooms = self.rooms.lock().await;
        if let Some((room, _)) = rooms
            .iter()
            .find(|(_, handle)| handle.persisted_replay_match_id == Some(match_id))
        {
            return room.clone();
        }
        let room = loop {
            let candidate = format!("{MATCH_REPLAY_ROOM_PREFIX}:{:032x}", rand::random::<u128>());
            if !rooms.contains_key(&candidate) {
                break candidate;
            }
        };
        self.create_room_locked_with_mode_and_match_id(
            &room,
            &mut rooms,
            RoomMode::Replay { artifact },
            Some(match_id),
            local_only,
        );
        room
    }

    /// Create an unguessable room holding frozen state for a future replay practice branch.
    pub async fn create_replay_branch_room(&self, seed: ReplayBranchSeed) -> String {
        let mut rooms = self.rooms.lock().await;
        loop {
            let room = format!(
                "{REPLAY_BRANCH_ROOM_PREFIX}:{:032x}",
                rand::random::<u128>()
            );
            if rooms.contains_key(&room) {
                continue;
            }
            self.create_room_locked_with_mode(
                &room,
                &mut rooms,
                RoomMode::ReplayBranch { seed: seed.clone() },
            );
            return room;
        }
    }
}
