use super::super::async_ai::AsyncAi;
use super::super::connection::send_or_log;
use super::super::dev_replay::match_seed;
use super::super::faction_validation::ai_seat_faction_id;
use super::super::launch::{LaunchPrediction, LaunchRecipient, StartPayloadBuilder};
use super::super::live_tick::live_ai_alive_policy;
use super::super::projection::{observer_view_or_all, selection_from_observer_view, RecipientRole};
use super::super::session_policy::SessionPhase;
use super::super::snapshots::compact_snapshot_for_wire;
use super::super::{normalize_start_team_id, PlayerInit};
use super::helpers::live_ai_controllers;
use super::types::PreparedLiveMatch;
use super::RoomTask;
use crate::protocol::{MatchPreparation, ServerMessage};
use rts_sim::game::{map::Map, Game};

impl RoomTask {
    pub(super) fn build_live_match(&mut self) -> Option<PreparedLiveMatch> {
        // Defense in depth: internal observer tooling may stage experimental profiles, but no
        // such profile may cross the authoritative launch seam into a human match.
        self.replace_internal_ai_profiles_for_player_match();
        let mut inits: Vec<PlayerInit> = self
            .active_human_ids()
            .filter_map(|id| {
                self.players.get(&id).map(|p| PlayerInit {
                    id,
                    team_id: self.team_id_for_active_seat(id),
                    faction_id: self.human_faction_for(id),
                    name: p.name.clone(),
                    color: p.color.clone(),
                    is_ai: false,
                })
            })
            .collect();
        // Seat AI opponents after the humans so colors match the lobby list and authored start
        // sites are assigned in the same order the lobby displays players.
        let ai_names = self.ai_slot_display_names();
        for ((seat, ai), name) in self.ai_players.iter().enumerate().zip(ai_names) {
            inits.push(PlayerInit {
                id: ai.id,
                team_id: ai.team_id,
                faction_id: ai_seat_faction_id(ai.profile_id),
                name,
                color: self.ai_color(seat),
                is_ai: true,
            });
        }

        let seed = match_seed();

        // Load the selected map from disk. On failure, send an error to the host and abort.
        let map_metadata = match Map::metadata_for_name(&self.selected_map) {
            Ok(metadata) => metadata,
            Err(err) => {
                let msg = format!("Cannot load map \"{}\": {err}", self.selected_map);
                crate::log_warn!(room = %self.room, error = %err, "map metadata load failed at start");
                if let Some(host_id) = self.host_id {
                    if let Some(player) = self.players.get(&host_id) {
                        send_or_log(
                            &self.room,
                            host_id,
                            &player.msg_tx,
                            ServerMessage::Error { msg },
                        );
                    }
                }
                return None;
            }
        };
        let start_players: Vec<_> = inits
            .iter()
            .map(|player| {
                (
                    player.id,
                    normalize_start_team_id(player.id, player.team_id),
                )
            })
            .collect();
        let map = match Map::load_for_players(&self.selected_map, &start_players, seed) {
            Ok(m) => m,
            Err(err) => {
                let msg = format!("Cannot load map \"{}\": {err}", self.selected_map);
                crate::log_warn!(room = %self.room, error = %err, "map load failed at start");
                if let Some(host_id) = self.host_id {
                    if let Some(player) = self.players.get(&host_id) {
                        send_or_log(
                            &self.room,
                            host_id,
                            &player.msg_tx,
                            ServerMessage::Error { msg },
                        );
                    }
                }
                return None;
            }
        };

        let game =
            Game::new_with_random_ai_profiles_and_map_metadata(&inits, seed, map, map_metadata);
        let alive_policy = live_ai_alive_policy(inits.len(), self.ai_players.len());
        let controllers = live_ai_controllers(&inits, &self.ai_players);
        let async_ai = match AsyncAi::prepare(&game, alive_policy, controllers) {
            Ok(ai) => ai,
            Err(error) => {
                crate::log_warn!(room = %self.room, %error, "async AI worker startup failed");
                self.clear_match_preparation();
                self.broadcast_lobby();
                self.broadcast(&ServerMessage::Error {
                    msg: "Could not start the AI players. Try starting the match again.".into(),
                });
                return None;
            }
        };
        Some(PreparedLiveMatch {
            game: Box::new(game),
            inits,
            seed,
            match_run_id: crate::structured_log::new_match_run_id(&self.room),
            async_ai,
        })
    }

    pub(super) fn live_launch_recipients(&self, game: Option<&Game>) -> Vec<LaunchRecipient> {
        let projection_policy = self.projection_policy_for_phase(SessionPhase::LiveMatch);
        self.order
            .iter()
            .filter_map(|&id| {
                let role = self.players.get(&id).map(|player| {
                    if player.spectator {
                        RecipientRole::Spectator
                    } else {
                        RecipientRole::ActivePlayer
                    }
                })?;
                self.players.get(&id).map(|player| LaunchRecipient {
                    connection_id: id,
                    payload_player_id: id,
                    role,
                    prediction: if player.spectator {
                        LaunchPrediction::Disabled
                    } else {
                        LaunchPrediction::Enabled
                    },
                    diagnostics: projection_policy.diagnostic_capabilities_for(role),
                    clear_pending_snapshot: false,
                    lab: None,
                    observer_view: (role == RecipientRole::Spectator).then(|| {
                        game.map_or_else(
                            || self.observer_view_selection_for(id),
                            |game| {
                                let ids = game
                                    .player_inits()
                                    .iter()
                                    .map(|player| player.id)
                                    .collect::<Vec<_>>();
                                selection_from_observer_view(self.observer_views.get(&id), &ids)
                            },
                        )
                    }),
                    msg_tx: player.msg_tx.clone(),
                })
            })
            .collect()
    }

    pub(super) fn broadcast_match_preparation(&self, duration_ms: u32, words: Vec<String>) {
        let prepared = self.prepared_match.as_ref();
        let base = prepared.map(|prepared| {
            let mut payload = prepared.game.start_payload();
            payload.match_run_id = Some(prepared.match_run_id.clone());
            payload
        });
        let policy = self.projection_policy_for_phase(SessionPhase::LiveMatch);
        for recipient in
            self.live_launch_recipients(prepared.map(|prepared| prepared.game.as_ref()))
        {
            let preparation = prepared.zip(base.as_ref()).map(|(prepared, base)| {
                let builder = StartPayloadBuilder::simulation(self.live_session_policy(), base);
                let projection = if recipient.role == RecipientRole::Spectator {
                    policy.observer_snapshot_for(
                        observer_view_or_all(
                            self.observer_views.get(&recipient.connection_id),
                            &prepared.game,
                        ),
                        false,
                    )
                } else {
                    policy.live_snapshot_for(recipient.role, recipient.connection_id, None, &[])
                };
                let mut snapshot =
                    projection.snapshot_with_events(&prepared.game, &Default::default(), &[]);
                compact_snapshot_for_wire(&mut snapshot);
                MatchPreparation {
                    start: builder.build(&recipient.start_payload_recipient()),
                    snapshot,
                }
            });
            send_or_log(
                &self.room,
                recipient.connection_id,
                &recipient.msg_tx,
                ServerMessage::MatchCountdown {
                    countdown_id: self.match_countdown_id,
                    duration_ms,
                    words: words.clone(),
                    preparation: preparation.map(Box::new),
                },
            );
        }
    }

    pub(super) fn clear_match_preparation(&mut self) {
        self.match_countdown_deadline = None;
        self.match_countdown_timeout = None;
        self.match_load_ready.clear();
        self.prepared_match = None;
    }
}
