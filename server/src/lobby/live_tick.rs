use super::async_ai::AsyncAi;
use super::connection::send_or_log;
use super::connection::CommandSimAckSample;
use super::crash_replay::{dump_crash_replay, panic_reason};
use super::participants::Participants;
use super::projection::{
    observer_view_or_all, scope_observer_analysis, ObserverAnalysisAudience, ProjectionPolicy,
    RecipientRole,
};
use super::room_task::{PendingClientCommandAck, RoomPlayer};
use super::snapshot_fanout::{SnapshotFanout, SnapshotFanoutPayload};
use super::snapshots::union_events;
use crate::protocol::{
    ChatScope, Event, MatchConclusion, MatchConclusionReason, PlayerScore, ServerMessage,
};
use rts_ai::{AiAlivePolicy, AiController, CanonicalAiTickDriver};
use rts_sim::game::replay::{ChatLogEntry, ReplayStartComposition};
use rts_sim::game::Game;
use rts_sim::game::ObserverView;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant as StdInstant};
use tokio::time::Instant as TokioInstant;

pub(super) enum LiveTickResult {
    Continue(Box<Game>),
    EndMatch {
        game: Box<Game>,
        winner_id: Option<u32>,
        scores: Vec<PlayerScore>,
        conclusion: Option<MatchConclusion>,
    },
    PanicEnd {
        scores: Vec<PlayerScore>,
    },
}

pub(super) struct LiveTickDriver<'a> {
    pub(super) room: &'a str,
    pub(super) scheduled: TokioInstant,
    pub(super) tick_budget: Duration,
    pub(super) match_run_id: Option<&'a str>,
    pub(super) match_player_count: usize,
    pub(super) ai_player_count: usize,
    pub(super) players: &'a mut HashMap<u32, RoomPlayer>,
    pub(super) order: &'a [u32],
    pub(super) outcome_sent: &'a mut HashSet<u32>,
    pub(super) branch_live_seat_by_connection: &'a HashMap<u32, u32>,
    pub(super) match_chat_log: &'a mut Vec<rts_sim::game::replay::ChatLogEntry>,
    pub(super) ai_controllers: &'a mut [AiController],
    pub(super) async_ai: Option<&'a mut AsyncAi>,
    pub(super) pending_client_command_acks: &'a mut Vec<PendingClientCommandAck>,
    pub(super) pending_recipient_notices: &'a mut HashMap<u32, Vec<Event>>,
    pub(super) critical_events: &'a mut super::critical_events::CriticalEventTracker,
    pub(super) slow_tick_count: &'a mut u32,
    pub(super) observer_views: HashMap<u32, ObserverView>,
    pub(super) observer_include_private_notices: bool,
    pub(super) projection_policy: ProjectionPolicy,
    pub(super) replay_start: Option<&'a ReplayStartComposition>,
}

#[allow(clippy::too_many_arguments)]
pub(super) fn fanout_current_observer_snapshots(
    room: &str,
    players: &mut HashMap<u32, RoomPlayer>,
    observer_views: &HashMap<u32, ObserverView>,
    projection_policy: ProjectionPolicy,
    recipients: impl IntoIterator<Item = u32>,
    slow_tick_count: &mut u32,
    tick_budget: Duration,
    tick_start: StdInstant,
    game: &Game,
) {
    let per_player_events = HashMap::new();
    SnapshotFanout::new(
        room,
        Duration::ZERO,
        tick_budget,
        tick_start,
        slow_tick_count,
        None,
    )
    .send_to_recipients(players, recipients, |id, player| {
        let projection = projection_policy
            .selected_perspective_snapshot_for(observer_view_or_all(observer_views.get(&id), game));
        let snapshot = projection.snapshot_with_events(game, &per_player_events, &[]);
        Some(SnapshotFanoutPayload::new(snapshot, player.spectator))
    });
}

impl LiveTickDriver<'_> {
    pub(super) fn run(mut self, mut game: Box<Game>) -> LiveTickResult {
        let scheduler_lag = self.scheduled.elapsed();
        let tick_start = StdInstant::now();
        let mut perf = rts_sim::perf::TickPerf::maybe_new();
        let alive_before_tick = self.outcome_alive_players(&game);
        self.critical_events.seed_initial_buildings(&game);

        let tick_result = self.tick_game(&mut game, perf.as_mut());
        let per_player_events: HashMap<u32, Vec<Event>> = match tick_result {
            Ok(events) => events.into_iter().collect(),
            Err(payload) => {
                let reason = panic_reason(&payload);
                dump_crash_replay(self.room, &game, self.replay_start, &reason);
                self.finish_perf_tick(perf.as_ref(), &game, scheduler_lag, tick_start);
                return LiveTickResult::PanicEnd {
                    scores: game.scores(),
                };
            }
        };

        super::critical_events::deliver(
            self.critical_events,
            &game,
            self.room,
            self.players,
            self.order,
            self.branch_live_seat_by_connection,
        );
        self.record_consumed_client_sequences(game.tick_count());
        self.fan_out_snapshots(
            &game,
            &per_player_events,
            scheduler_lag,
            tick_start,
            perf.as_mut(),
        );
        self.broadcast_observer_analysis(&game);

        let outcome_start = StdInstant::now();
        let alive = self.outcome_alive_players(&game);
        let alive_teams = alive_team_ids_for(&game, &alive);
        if self.match_player_count >= 2 && alive_teams.len() <= 1 {
            self.send_observation_ready();
            if let Some(perf) = perf.as_mut() {
                perf.record_phase("outcome_checks", outcome_start.elapsed());
            }
            self.finish_perf_tick(perf.as_ref(), &game, scheduler_lag, tick_start);
            let winner_id = alive_teams
                .first()
                .and_then(|team_id| first_alive_player_on_team(&game, &alive, *team_id));
            let defeated_player_ids: Vec<u32> = alive_before_tick
                .into_iter()
                .filter(|id| !alive.contains(id))
                .collect();
            return LiveTickResult::EndMatch {
                scores: game.scores(),
                conclusion: automatic_match_conclusion(
                    &game,
                    winner_id,
                    defeated_player_ids,
                    ai_only_match(self.match_player_count, self.ai_player_count),
                ),
                game,
                winner_id,
            };
        }

        // A watched AI-only matchup needs a stable conclusion even when neither strategy can
        // finish its opponent. A decisive base kill on this tick still wins; otherwise the
        // horizon resolves the run as a normal draw and finalizes its replay.
        if match_tick_limit_reached(
            game.tick_count(),
            ai_observation_tick_limit(self.match_player_count, self.ai_player_count),
        ) {
            self.send_observation_ready();
            if let Some(perf) = perf.as_mut() {
                perf.record_phase("outcome_checks", outcome_start.elapsed());
            }
            self.finish_perf_tick(perf.as_ref(), &game, scheduler_lag, tick_start);
            return LiveTickResult::EndMatch {
                scores: game.scores(),
                conclusion: None,
                game,
                winner_id: None,
            };
        }

        if self.match_player_count >= 2 {
            self.send_new_defeats(&game, &alive);
        }
        if let Some(perf) = perf.as_mut() {
            perf.record_phase("outcome_checks", outcome_start.elapsed());
        }

        self.finish_perf_tick(perf.as_ref(), &game, scheduler_lag, tick_start);
        LiveTickResult::Continue(game)
    }

    fn tick_game(
        &mut self,
        game: &mut Game,
        perf: Option<&mut rts_sim::perf::TickPerf>,
    ) -> std::thread::Result<Vec<(u32, Vec<Event>)>> {
        let mut perf = perf;
        let game_tick_start = StdInstant::now();
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            self.enqueue_ai_commands(game, perf.as_deref_mut());
            let events = game.tick_with_perf(perf.as_deref_mut());
            if let Some(async_ai) = self.async_ai.as_mut() {
                let tick = game.current_tick();
                let report = perf.is_some() && tick.is_multiple_of(300);
                rts_sim::perf::timed(perf.as_deref_mut(), "ai_observe", || async_ai.observe(game));
                if report {
                    async_ai.log_summary(self.room, self.match_run_id, Some(tick));
                }
            }
            events
        }));
        if let Some(perf) = perf {
            perf.record_phase("game_tick", game_tick_start.elapsed());
        }
        result
    }

    fn enqueue_ai_commands(&mut self, game: &mut Game, perf: Option<&mut rts_sim::perf::TickPerf>) {
        if let Some(ai) = self.async_ai.as_mut() {
            let chat = rts_sim::perf::timed(perf, "ai_apply_ready", || ai.apply_ready(game));
            send_ai_chat(self.room, self.players, self.match_chat_log, chat);
            return;
        }
        rts_sim::perf::timed(perf, "ai_think", || {
            if self.ai_controllers.is_empty() {
                return;
            }
            let alive_policy = live_ai_alive_policy(self.match_player_count, self.ai_player_count);
            CanonicalAiTickDriver::run(game, self.ai_controllers, alive_policy);
            send_ai_chat(
                self.room,
                self.players,
                self.match_chat_log,
                self.ai_controllers
                    .iter_mut()
                    .flat_map(AiController::take_chat_messages),
            );
        });
    }

    fn outcome_alive_players(&self, game: &Game) -> Vec<u32> {
        if ai_only_match(self.match_player_count, self.ai_player_count) {
            game.primary_base_alive_players()
        } else {
            game.alive_players()
        }
    }

    fn send_observation_ready(&self) {
        if !ai_only_match(self.match_player_count, self.ai_player_count) {
            return;
        }
        let Some(match_run_id) = self.match_run_id else {
            return;
        };
        for id in self.order {
            let Some(player) = self.players.get(id) else {
                continue;
            };
            send_or_log(
                self.room,
                *id,
                &player.msg_tx,
                ServerMessage::ObservationReady {
                    match_run_id: match_run_id.to_string(),
                },
            );
        }
    }

    fn fan_out_snapshots(
        &mut self,
        game: &Game,
        per_player_events: &HashMap<u32, Vec<Event>>,
        scheduler_lag: Duration,
        tick_start: StdInstant,
        mut perf: Option<&mut rts_sim::perf::TickPerf>,
    ) {
        let full_vision_events = match perf.as_mut() {
            Some(perf) => rts_sim::perf::timed(Some(&mut **perf), "event_union", || {
                union_events(per_player_events.values())
            }),
            None => rts_sim::perf::timed(None, "event_union", || {
                union_events(per_player_events.values())
            }),
        };
        let recipients: Vec<u32> = self
            .order
            .iter()
            .copied()
            .filter(|id| !self.outcome_sent.contains(id))
            .collect();
        let branch_live_seat_by_connection = self.branch_live_seat_by_connection;
        let observer_views = self.observer_views.clone();
        let pending_recipient_notices = &*self.pending_recipient_notices;

        let delivered_recipients = SnapshotFanout::new(
            self.room,
            scheduler_lag,
            self.tick_budget,
            tick_start,
            self.slow_tick_count,
            perf,
        )
        .send_to_recipients(self.players, recipients, |id, player| {
            let role = if player.spectator {
                RecipientRole::Spectator
            } else {
                RecipientRole::ActivePlayer
            };
            let projection = if role == RecipientRole::Spectator {
                self.projection_policy.observer_snapshot_for(
                    observer_view_or_all(observer_views.get(&id), game),
                    self.observer_include_private_notices,
                )
            } else {
                self.projection_policy.live_snapshot_for(
                    role,
                    id,
                    branch_live_seat_by_connection.get(&id).copied(),
                    &[],
                )
            };
            let snapshot =
                projection.snapshot_with_events(game, per_player_events, &full_vision_events);
            let mut snapshot = snapshot;
            if let Some(notices) = pending_recipient_notices.get(&id) {
                snapshot.events.extend(notices.iter().cloned());
            }
            Some(SnapshotFanoutPayload::new(snapshot, player.spectator))
        });
        for id in delivered_recipients {
            self.pending_recipient_notices.remove(&id);
        }
    }

    fn broadcast_observer_analysis(&self, game: &Game) {
        if self.projection_policy.observer_analysis_audience()
            != ObserverAnalysisAudience::SpectatorRecipients
        {
            return;
        }
        let spectator_ids: Vec<u32> = self
            .order
            .iter()
            .copied()
            .filter(|id| self.players.get(id).is_some_and(|player| player.spectator))
            .collect();
        if spectator_ids.is_empty() {
            return;
        }

        let full_analysis = game.observer_analysis();
        for id in spectator_ids {
            let Some(player) = self.players.get(&id) else {
                continue;
            };
            let view = observer_view_or_all(self.observer_views.get(&id), game);
            send_or_log(
                self.room,
                id,
                &player.msg_tx,
                ServerMessage::ObserverAnalysis(scope_observer_analysis(
                    full_analysis.clone(),
                    &view,
                )),
            );
        }
    }

    fn send_new_defeats(&mut self, game: &Game, alive: &[u32]) {
        let alive: HashSet<u32> = alive.iter().copied().collect();
        let recipients: Vec<u32> = self
            .order
            .iter()
            .copied()
            .filter(|id| {
                self.live_connection_is_player(*id)
                    && self
                        .live_seat_id_for_connection(*id)
                        .map(|seat_id| {
                            !alive.contains(&seat_id) && !game.team_has_alive_player(seat_id)
                        })
                        .unwrap_or(false)
                    && !self.outcome_sent.contains(id)
            })
            .collect();
        if recipients.is_empty() {
            return;
        }

        let scores = game.scores();
        for id in recipients {
            let Some(player) = self.players.get(&id) else {
                continue;
            };
            let seat_id = self.live_seat_id_for_connection(id).unwrap_or(id);
            send_or_log(
                self.room,
                id,
                &player.msg_tx,
                ServerMessage::GameOver {
                    winner_id: None,
                    winner_team_id: None,
                    conclusion: Some(MatchConclusion {
                        defeated_player_ids: vec![seat_id],
                        reason: MatchConclusionReason::LostAllBuildings,
                    }),
                    you: "lost".to_string(),
                    scores: scores.clone(),
                },
            );
            self.outcome_sent.insert(id);
        }
    }

    fn live_seat_id_for_connection(&self, connection_id: u32) -> Option<u32> {
        self.participants()
            .live_seat_id_for_connection(connection_id)
    }

    fn live_connection_is_player(&self, connection_id: u32) -> bool {
        self.participants().live_connection_is_player(connection_id)
    }

    fn participants(&self) -> Participants<'_> {
        Participants::new(
            self.order,
            self.players,
            self.branch_live_seat_by_connection,
        )
    }

    fn record_consumed_client_sequences(&mut self, tick: u32) {
        let pending = std::mem::take(self.pending_client_command_acks);
        for ack in pending {
            let Some(player) = self.players.get_mut(&ack.connection_id) else {
                continue;
            };
            if ack.client_seq == player.last_sim_consumed_client_seq.saturating_add(1) {
                player.last_sim_consumed_client_seq = ack.client_seq;
                player.last_sim_consumed_client_tick = Some(tick);
                player.msg_tx.record_command_sim_ack(CommandSimAckSample {
                    received_unix_ms: ack.received_unix_ms,
                    client_seq: ack.client_seq,
                    family: ack.family,
                    accepted_to_sim_ack_ms: duration_ms_u32(ack.accepted_at.elapsed()),
                });
            }
        }
    }

    fn finish_perf_tick(
        &self,
        perf: Option<&rts_sim::perf::TickPerf>,
        game: &Game,
        scheduler_lag: Duration,
        tick_start: StdInstant,
    ) {
        let Some(perf) = perf else {
            return;
        };
        perf.finish(rts_sim::perf::TickContext {
            room: self.room,
            match_run_id: self.match_run_id.unwrap_or(""),
            tick: game.current_tick(),
            scheduler_lag,
            total: tick_start.elapsed(),
            players: self.players.values().filter(|p| !p.spectator).count(),
            spectators: self.players.values().filter(|p| p.spectator).count(),
            ai_players: self.ai_player_count,
            counts: game.perf_entity_counts(),
        });
    }
}

fn send_ai_chat(
    room: &str,
    players: &HashMap<u32, RoomPlayer>,
    match_chat_log: &mut Vec<ChatLogEntry>,
    entries: impl IntoIterator<Item = ChatLogEntry>,
) {
    for entry in entries {
        let message = ServerMessage::Chat {
            scope: ChatScope::Game,
            channel: entry.channel,
            tick: Some(entry.tick),
            sender_id: entry.sender_id,
            sender_name: entry.sender_name.clone(),
            text: entry.text.clone(),
        };
        for (id, player) in players {
            send_or_log(room, *id, &player.msg_tx, message.clone());
        }
        if match_chat_log.len() < rts_protocol::MAX_REPLAY_CHAT_ENTRIES {
            match_chat_log.push(entry);
        }
    }
}

fn automatic_match_conclusion(
    game: &Game,
    winner_id: Option<u32>,
    defeated_player_ids: Vec<u32>,
    primary_base_objective: bool,
) -> Option<MatchConclusion> {
    if winner_id.is_none() || defeated_player_ids.is_empty() {
        return None;
    }
    let defeated_ai = if primary_base_objective {
        false
    } else {
        let players = game.player_inits();
        defeated_player_ids.iter().any(|defeated_id| {
            players
                .iter()
                .any(|player| player.id == *defeated_id && player.is_ai)
        })
    };
    let reason = automatic_match_conclusion_reason(primary_base_objective, defeated_ai);
    Some(MatchConclusion {
        defeated_player_ids,
        reason,
    })
}

fn automatic_match_conclusion_reason(
    primary_base_objective: bool,
    defeated_ai: bool,
) -> MatchConclusionReason {
    if primary_base_objective {
        MatchConclusionReason::LostPrimaryBase
    } else if defeated_ai {
        // In ordinary mixed matches an AI is defeated by losing either all survival buildings or
        // all units. Use the truthful common description because the outcome transition alone
        // does not identify which half of that rule fired.
        MatchConclusionReason::Eliminated
    } else {
        MatchConclusionReason::LostAllBuildings
    }
}

fn duration_ms_u32(duration: Duration) -> u32 {
    duration.as_millis().min(u32::MAX as u128) as u32
}

pub(super) fn live_ai_alive_policy(
    match_player_count: usize,
    ai_player_count: usize,
) -> AiAlivePolicy {
    if ai_only_match(match_player_count, ai_player_count) {
        AiAlivePolicy::StartingPrimaryBase
    } else {
        AiAlivePolicy::Normal
    }
}

fn ai_only_match(match_player_count: usize, ai_player_count: usize) -> bool {
    match_player_count >= 2 && match_player_count == ai_player_count
}

pub(super) fn ai_observation_tick_limit(
    match_player_count: usize,
    ai_player_count: usize,
) -> Option<u32> {
    ai_only_match(match_player_count, ai_player_count).then_some(25_000)
}

fn match_tick_limit_reached(tick: u32, tick_limit: Option<u32>) -> bool {
    tick_limit.is_some_and(|limit| tick >= limit)
}

fn alive_team_ids_for(game: &Game, alive: &[u32]) -> Vec<u32> {
    let mut teams = Vec::new();
    for player_id in alive {
        let Some(team_id) = game.team_of_player(*player_id) else {
            continue;
        };
        if team_id != 0 && !teams.contains(&team_id) {
            teams.push(team_id);
        }
    }
    teams
}

fn first_alive_player_on_team(game: &Game, alive: &[u32], team_id: u32) -> Option<u32> {
    if team_id == 0 {
        return None;
    }
    alive
        .iter()
        .copied()
        .find(|player_id| game.team_of_player(*player_id) == Some(team_id))
}

#[cfg(test)]
mod tests {
    use super::{
        ai_observation_tick_limit, automatic_match_conclusion_reason, match_tick_limit_reached,
    };
    use crate::protocol::MatchConclusionReason;

    #[test]
    fn match_tick_limit_resolves_on_its_exact_tick_only() {
        assert!(!match_tick_limit_reached(24_999, Some(25_000)));
        assert!(match_tick_limit_reached(25_000, Some(25_000)));
        assert!(match_tick_limit_reached(25_001, Some(25_000)));
        assert!(!match_tick_limit_reached(25_000, None));
    }

    #[test]
    fn only_all_ai_matchups_get_the_observation_horizon() {
        assert_eq!(ai_observation_tick_limit(2, 2), Some(25_000));
        assert_eq!(ai_observation_tick_limit(2, 1), None);
        assert_eq!(ai_observation_tick_limit(1, 1), None);
    }

    #[test]
    fn automatic_conclusion_reason_matches_the_authoritative_outcome_policy() {
        assert_eq!(
            automatic_match_conclusion_reason(false, false),
            MatchConclusionReason::LostAllBuildings
        );
        assert_eq!(
            automatic_match_conclusion_reason(false, true),
            MatchConclusionReason::Eliminated
        );
        assert_eq!(
            automatic_match_conclusion_reason(true, true),
            MatchConclusionReason::LostPrimaryBase
        );
    }
}
