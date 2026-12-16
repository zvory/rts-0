use super::connection::send_or_log;
use super::lab_timeline::LabTimeline;
use super::live_pause::LivePauseControl;
use super::projection::{selection_from_observer_view, ProjectionPolicy};
use super::session_policy::{RoomTimeSource, SessionPhase, SessionPolicy, SessionPolicyContext};
use super::tick_control::{RoomTimeClock, TickControl};
use super::*;
use crate::protocol::VisionSelectionRequest;
#[cfg(test)]
use crate::protocol::{
    Command, LabClientOp, LabResult, LabStartRole, LabVisionMode, MovementPathDiagnosticScope,
    RoomTimeState, SnapshotNetStatus, StartPayload, PREDICTION_PROTOCOL_VERSION,
};
use rts_ai::AiController;
#[cfg(test)]
use rts_sim::game::entity::EntityKind;
#[cfg(test)]
use rts_sim::game::lab::{LabOp, LabSetPlayerResources};
use rts_sim::game::replay::ReplayStartComposition;
use rts_sim::game::ObserverView;
use tokio::time::Instant as TokioInstant;

mod branch;
mod chat;
mod colors;
mod dev;
mod ground_decals;
pub(super) mod helpers;
mod lab;
mod lifecycle;
mod live;
mod lobby;
mod match_history;
mod observer;
mod preparation;
mod replay;
mod replay_artifact;
mod summary;
mod types;

#[cfg(test)]
pub(super) use super::dev_scenario_id::DevScenarioId;
use super::lab_scenario_driver::LabScenarioDriver;
#[cfg(test)]
use super::replay_session::ReplaySession;
use dev::DevDriver;
#[cfg(test)]
use helpers::match_countdown_duration;
#[cfg(test)]
use helpers::server_build_sha;
pub(super) use helpers::{
    is_automated_match_history_room, match_history_participants_are_automated,
};
#[cfg(test)]
use helpers::{LAB_PLAYER_ONE_ID, LAB_PLAYER_TWO_ID};
use lab::LabSession;
use types::{AiSlot, Phase};
pub(super) use types::{
    DevScenarioConfig, LabRoomConfig, PendingClientCommandAck, RoomMode, RoomPlayer,
};

pub(super) struct RoomTask {
    pub(in crate::lobby) room: String,
    mode: RoomMode,
    pub(in crate::lobby) order: Vec<u32>,
    /// Wall-clock creation/reset time for the public lobby browser age column.
    created_at_unix_ms: u64,
    pub(super) players: HashMap<u32, RoomPlayer>,
    /// Computer opponents the host has added, in add order. Persist across rematches; cleared
    /// only when the room empties of humans.
    ai_players: Vec<AiSlot>,
    /// Team ids are freeform host-managed slots in the range `1..=MAX_LOBBY_TEAMS`.
    /// Per-human active-seat team assignment. Spectators are omitted and broadcast as team 0.
    human_team_assignments: HashMap<u32, TeamId>,
    /// Per-human active-seat faction selection. Spectators are omitted.
    human_faction_assignments: HashMap<u32, String>,
    /// Palette preference and stable random conflict priority, scoped to each connection.
    color_preferences: HashMap<u32, (Option<String>, u64)>,
    /// Name of the map the host has selected (display name from JSON `name` field).
    selected_map: String,
    /// Current host (first joiner; reassigned to the next in `order` when the host leaves).
    host_id: Option<u32>,
    phase: Phase,
    /// Number of players (humans + AI) the in-progress match started with. Used so a lone-player
    /// sandbox never ends while a 2+ player match (including human-vs-AI) resolves to a winner.
    /// `0` outside a match.
    match_player_count: usize,
    /// Number of human (non-AI) players the in-progress match started with. `0` outside a match.
    match_human_count: usize,
    /// Connections that already received the terminal score screen for the active match or replay.
    outcome_sent: HashSet<u32>,
    /// In replay branch live matches, connected ids differ from original replay player ids.
    branch_live_seat_by_connection: HashMap<u32, u32>,
    live_pause: LivePauseControl,
    lab_session: Option<LabSession>,
    lab_timeline: Option<LabTimeline>,
    dev_driver: Option<DevDriver>,
    dev_view_player_id: Option<u32>,
    lab_driver: Option<LabScenarioDriver>,
    ai_controllers: Vec<AiController>,
    async_ai: Option<super::async_ai::AsyncAi>,
    room_time_speed: f32,
    /// Room-time pause flag. Kept separate from room_time_speed so interval creation never divides
    /// by zero and resume can restore the previous non-zero multiplier.
    room_time_paused: bool,
    lab_room_time_controller_id: Option<u32>,
    slow_tick_count: u32,
    pending_client_command_acks: Vec<PendingClientCommandAck>,
    /// Room membership notices appended to each recipient’s next live snapshot.
    pending_recipient_notices: HashMap<u32, Vec<Event>>,
    /// Accepted live chat and public game announcements retained for replay.
    match_chat_log: Vec<rts_sim::game::replay::ChatLogEntry>,
    critical_events: super::critical_events::CriticalEventTracker,
    /// Short rolling windows used to bound chat spam per connected human.
    recent_chat_times: HashMap<u32, std::collections::VecDeque<std::time::Instant>>,
    /// Read-only observer perspective per connection.
    pub(in crate::lobby) observer_views: HashMap<u32, ObserverView>,
    /// Last accepted durable-decal repair request per connection; bounds reliable response spam.
    ground_decal_request_times: HashMap<u32, std::time::Instant>,
    /// Optional persistence sink for resolved matches. `None` disables match-history writes.
    match_history_writer: Option<match_history_writes::SharedMatchHistoryWriter>,
    /// When true, rows written by this room are hidden from non-localhost match-history reads.
    match_history_local_only: bool,
    /// Match start time; `None` outside live matches.
    match_started_at: Option<chrono::DateTime<chrono::Utc>>,
    match_run_id: Option<String>,
    /// Map name the active match was started on. Empty outside `Phase::InGame`.
    match_map_name: String,
    /// Display names of every participant (humans + AI) in seat order, for match-history rows.
    match_participants: Vec<String>,
    /// Tick-zero checkpoint-backed replay start captured at match launch and consumed when any
    /// replay artifact is finalized. This stays outside `Game` so final state cannot be mistaken
    /// for replay start state.
    replay_start: Option<ReplayStartComposition>,
    /// Pre-match countdown deadline. While set, lobby membership/settings are frozen. At the
    /// minimum deadline, wait for active clients to present the frozen game (bounded separately).
    match_countdown_deadline: Option<TokioInstant>,
    /// Absolute loading limit; an unready client aborts without ever ticking the prepared game.
    match_countdown_timeout: Option<TokioInstant>,
    /// Room-owned tick-zero state; stays outside the active phase until GO.
    prepared_match: Option<types::PreparedLiveMatch>,
    /// Monotonic nonzero identity for rejecting readiness from an earlier countdown attempt.
    match_countdown_id: u32,
    /// Active human connections whose renderer warmup completed for `match_countdown_id`.
    match_load_ready: HashSet<u32>,
    drain: DrainHandle,
    match_tracked_for_drain: bool,
    lifecycle: Option<RoomLifecycle>,
}

impl RoomTask {
    pub(super) fn new(
        room: String,
        mode: RoomMode,
        match_history_writer: Option<match_history_writes::SharedMatchHistoryWriter>,
        match_history_local_only: bool,
        drain: DrainHandle,
    ) -> Self {
        RoomTask {
            room,
            mode,
            order: Vec::new(),
            created_at_unix_ms: current_unix_ms(),
            players: HashMap::new(),
            ai_players: Vec::new(),
            human_team_assignments: HashMap::new(),
            human_faction_assignments: HashMap::new(),
            color_preferences: HashMap::new(),
            selected_map: "Classic".to_string(),
            host_id: None,
            phase: Phase::Lobby,
            match_player_count: 0,
            match_human_count: 0,
            outcome_sent: HashSet::new(),
            branch_live_seat_by_connection: HashMap::new(),
            live_pause: LivePauseControl::default(),
            lab_session: None,
            lab_timeline: None,
            dev_driver: None,
            dev_view_player_id: None,
            lab_driver: None,
            ai_controllers: Vec::new(),
            async_ai: None,
            room_time_speed: 1.0,
            room_time_paused: false,
            lab_room_time_controller_id: None,
            slow_tick_count: 0,
            pending_client_command_acks: Vec::new(),
            pending_recipient_notices: HashMap::new(),
            match_chat_log: Vec::new(),
            critical_events: Default::default(),
            recent_chat_times: HashMap::new(),
            observer_views: HashMap::new(),
            ground_decal_request_times: HashMap::new(),
            match_history_writer,
            match_history_local_only,
            match_started_at: None,
            match_run_id: None,
            match_map_name: String::new(),
            match_participants: Vec::new(),
            replay_start: None,
            match_countdown_deadline: None,
            match_countdown_timeout: None,
            prepared_match: None,
            match_countdown_id: 0,
            match_load_ready: HashSet::new(),
            drain,
            match_tracked_for_drain: false,
            lifecycle: None,
        }
    }

    pub(super) fn new_with_lifecycle(
        room: String,
        mode: RoomMode,
        match_history_writer: Option<match_history_writes::SharedMatchHistoryWriter>,
        match_history_local_only: bool,
        drain: DrainHandle,
        lifecycle: RoomLifecycle,
    ) -> Self {
        let mut task = Self::new(
            room,
            mode,
            match_history_writer,
            match_history_local_only,
            drain,
        );
        task.lifecycle = Some(lifecycle);
        task
    }

    /// Main loop: multiplex the fixed-rate tick against the inbound event stream. Returns (and
    /// the task ends) when the event channel closes or the registry explicitly disposes this room.
    pub(super) async fn run(
        &mut self,
        mut event_rx: mpsc::Receiver<RoomEvent>,
        mut shutdown_rx: watch::Receiver<bool>,
    ) {
        let mut ticker = self.make_ticker();

        loop {
            if *shutdown_rx.borrow_and_update() {
                return;
            }
            let old_speed = self.current_speed_multiplier();
            tokio::select! {
                // Bias is irrelevant for correctness: events are timestamped only by arrival
                // order, and a tick handles whatever has been applied so far.
                scheduled = ticker.tick() => {
                    self.on_tick(scheduled);
                }
                changed = shutdown_rx.changed() => {
                    match changed {
                        Ok(()) if *shutdown_rx.borrow_and_update() => return,
                        Ok(()) => {}
                        Err(_) => return,
                    }
                }
                maybe_event = event_rx.recv() => {
                    match maybe_event {
                        Some(event) => {
                            self.handle_event(event);
                        }
                        None => return, // registry dropped; shut the room down.
                    }
                }
            }
            if self.current_speed_multiplier() != old_speed {
                ticker = self.make_ticker();
            }
        }
    }

    fn make_ticker(&self) -> tokio::time::Interval {
        let dur = self.current_tick_interval();
        let mut t = interval(dur);
        // If the loop ever falls behind (e.g. a long GC pause), skip missed ticks rather than
        // bursting to catch up — the simulation stays close to real time.
        t.set_missed_tick_behavior(MissedTickBehavior::Skip);
        t
    }

    pub(super) fn current_tick_interval(&self) -> Duration {
        let base =
            test_tick_interval_override().unwrap_or_else(|| Duration::from_millis(config::TICK_MS));
        self.tick_control().tick_interval(base)
    }

    fn current_speed_multiplier(&self) -> f32 {
        self.tick_control().speed_multiplier()
    }

    fn tick_control(&self) -> TickControl {
        let policy = self.session_policy();
        let room_time = match (&self.phase, policy.clock.room_time_source()) {
            (Phase::ReplayViewer(session), Some(RoomTimeSource::ReplayPlayback)) => {
                Some(RoomTimeClock {
                    speed: session.effective_speed(),
                    // A paused replay still schedules internal reconstruction. Once seeking
                    // finishes, the unchanged stored pause state stops ordinary playback again.
                    paused: session.is_paused() && !session.is_seeking(),
                })
            }
            (_, Some(RoomTimeSource::DevScenario)) => Some(RoomTimeClock {
                speed: self.room_time_speed,
                paused: self.room_time_paused,
            }),
            (_, Some(RoomTimeSource::Lab)) => Some(RoomTimeClock {
                speed: self.room_time_speed,
                paused: self.room_time_paused,
            }),
            (_, Some(RoomTimeSource::LiveGame)) => Some(RoomTimeClock {
                speed: self.room_time_speed,
                paused: self.room_time_paused,
            }),
            _ => None,
        };
        TickControl::new(
            policy.clock,
            room_time,
            self.room_time_speed,
            self.match_countdown_deadline.is_some(),
        )
    }

    fn session_phase(&self) -> SessionPhase {
        match &self.phase {
            Phase::Lobby => SessionPhase::Lobby,
            Phase::InGame(_) => SessionPhase::LiveMatch,
            Phase::ReplayViewer(_) => SessionPhase::ReplayViewer,
            Phase::BranchStaging(_) => SessionPhase::BranchStaging,
        }
    }

    fn session_policy(&self) -> SessionPolicy {
        self.session_policy_for_phase(self.session_phase())
    }

    fn session_policy_for_phase(&self, phase: SessionPhase) -> SessionPolicy {
        SessionPolicy::for_room_with_context(
            &self.mode,
            phase,
            self.session_policy_context_for_phase(phase),
        )
    }

    fn session_policy_context_for_phase(&self, phase: SessionPhase) -> SessionPolicyContext {
        SessionPolicyContext {
            ai_only_live_match: phase == SessionPhase::LiveMatch
                && matches!(self.mode, RoomMode::Normal)
                && self.match_player_count > 0
                && self.match_human_count == 0,
        }
    }

    fn projection_policy(&self) -> ProjectionPolicy {
        self.projection_policy_for_phase(self.session_phase())
    }

    fn projection_policy_for_phase(&self, phase: SessionPhase) -> ProjectionPolicy {
        let policy = self.session_policy_for_phase(phase);
        ProjectionPolicy::new(policy.visibility, policy.diagnostics)
    }

    fn observer_view_selection_for(&self, connection_id: u32) -> VisionSelectionRequest {
        let valid_player_ids = match &self.phase {
            Phase::InGame(game) => game.player_inits().iter().map(|player| player.id).collect(),
            Phase::ReplayViewer(session) => session.active_player_ids(),
            Phase::Lobby | Phase::BranchStaging(_) => Vec::new(),
        };
        selection_from_observer_view(self.observer_views.get(&connection_id), &valid_player_ids)
    }

    fn is_dev_watch(&self) -> bool {
        self.session_policy().is_dev_watch()
    }

    fn live_session_policy(&self) -> SessionPolicy {
        self.session_policy_for_phase(SessionPhase::LiveMatch)
    }

    // -- Event handling ------------------------------------------------------

    fn handle_event(&mut self, event: RoomEvent) {
        match event {
            RoomEvent::Summary { reply } => {
                let _ = reply.send(self.lobby_summary());
            }
            RoomEvent::Join {
                player_id,
                name,
                spectator,
                replay_ok,
                msg_tx,
                ack,
            } => self.on_join(player_id, name, spectator, replay_ok, msg_tx, ack),
            RoomEvent::SetName { player_id, name } => self.on_set_name(player_id, name),
            RoomEvent::SetPreferredColor { player_id, color } => {
                self.on_set_preferred_color(player_id, color)
            }
            RoomEvent::Leave { player_id } => self.on_leave(player_id),
            RoomEvent::Ready { player_id, ready } => self.on_ready(player_id, ready),
            RoomEvent::MatchLoadReady {
                player_id,
                countdown_id,
                ready,
            } => self.on_match_load_ready_state(player_id, countdown_id, ready),
            RoomEvent::StartRequest { player_id } => self.on_start_request(player_id),
            RoomEvent::SetTeamPreset { player_id, preset } => {
                self.on_set_team_preset(player_id, preset)
            }
            RoomEvent::SetTeam {
                player_id,
                target,
                team_id,
            } => self.on_set_team(player_id, target, team_id),
            RoomEvent::SetFaction {
                player_id,
                faction_id,
            } => self.on_set_faction(player_id, faction_id),
            RoomEvent::AddAi {
                player_id,
                team_id,
                ai_profile_id,
            } => self.on_add_ai(player_id, team_id, ai_profile_id),
            RoomEvent::SetAiProfile {
                player_id,
                target,
                ai_profile_id,
            } => self.on_set_ai_profile(player_id, target, ai_profile_id),
            RoomEvent::RemoveAi { player_id, target } => self.on_remove_ai(player_id, target),
            RoomEvent::SetSpectator {
                player_id,
                target,
                spectator,
            } => self.on_set_spectator(player_id, target, spectator),
            RoomEvent::ChatSend {
                player_id,
                channel,
                text,
            } => self.on_chat_send(player_id, channel, text),
            RoomEvent::Command {
                player_id,
                client_seq,
                cmd,
                lifecycle,
            } => self.on_command_with_lifecycle(player_id, client_seq, cmd, lifecycle),
            RoomEvent::GiveUp { player_id } => self.on_give_up(player_id),
            RoomEvent::PauseGame { player_id } => self.on_pause_game(player_id),
            RoomEvent::UnpauseGame { player_id } => self.on_unpause_game(player_id),
            RoomEvent::ReturnToLobby { player_id } => self.on_return_to_lobby(player_id),
            RoomEvent::SetRoomTimeSpeed { player_id, speed } => {
                self.on_set_room_time_speed(player_id, speed)
            }
            RoomEvent::StepRoomTime { player_id } => self.on_step_room_time(player_id),
            RoomEvent::SeekRoomTime {
                player_id,
                ticks_back,
            } => self.on_seek_room_time(player_id, ticks_back),
            RoomEvent::SeekRoomTimeTo { player_id, tick } => {
                self.on_seek_room_time_to(player_id, tick)
            }
            RoomEvent::SetVisionSelection {
                player_id,
                selection,
            } => self.on_set_vision_selection(player_id, selection),
            RoomEvent::RequestGroundDecals {
                player_id,
                request_id,
                after_revision,
            } => self.on_request_ground_decals(player_id, request_id, after_revision),
            RoomEvent::Lab {
                player_id,
                request_id,
                op,
            } => self.on_lab_request(player_id, request_id, op),
            RoomEvent::LabReplayExport { name, reply } => {
                let result = self
                    .lab_session
                    .as_ref()
                    .map(|session| session.operator_id)
                    .ok_or_else(|| "lab session is not running".to_string())
                    .and_then(|operator_id| {
                        self.export_lab_replay_artifact(operator_id, name.as_deref())
                    });
                let _ = reply.send(result);
            }
            RoomEvent::LabReplayImport {
                artifact,
                deadline,
                reply,
            } => {
                let result = self
                    .lab_session
                    .as_ref()
                    .map(|session| session.operator_id)
                    .ok_or_else(|| "lab session is not running".to_string())
                    .and_then(|operator_id| {
                        self.load_lab_replay_artifact_before(operator_id, *artifact, deadline)
                    });
                if result.is_ok() {
                    self.broadcast_lab_state();
                }
                let _ = reply.send(result);
            }
            RoomEvent::RequestBranchFromTick { player_id, reply } => {
                let _ = reply.send(self.on_request_branch_from_tick(player_id));
            }
            RoomEvent::ClaimBranchSeat {
                player_id,
                seat_player_id,
            } => self.on_claim_branch_seat(player_id, seat_player_id),
            RoomEvent::ReleaseBranchSeat {
                player_id,
                seat_player_id,
            } => self.on_release_branch_seat(player_id, seat_player_id),
            RoomEvent::StartBranch { player_id } => self.on_start_branch(player_id),
            RoomEvent::AnnounceBranchFromTick {
                branch_room,
                source_tick,
                seats,
            } => self.on_announce_branch_from_tick(branch_room, source_tick, seats),
            RoomEvent::SelectMap { player_id, map } => self.on_select_map(player_id, map),
            RoomEvent::ReportDisposableIfEmpty => self.report_disposable_if_empty(),
            RoomEvent::DrainStarted(notice) => self.on_drain_started(notice),
            RoomEvent::FinalizeForShutdown { ack } => {
                let _ = ack.send(self.finalize_for_shutdown());
            }
        }
    }

    // -- Sending helpers -----------------------------------------------------

    /// Send one message to every connected player. Closed sinks are logged and skipped; the
    /// owning connection task is responsible for emitting the eventual `Leave`.
    fn broadcast(&self, msg: &ServerMessage) {
        for &id in &self.order {
            if let Some(player) = self.players.get(&id) {
                send_or_log(&self.room, id, &player.msg_tx, msg.clone());
            }
        }
    }

    fn send_error_to(&self, player_id: u32, msg: &str) {
        let Some(player) = self.players.get(&player_id) else {
            return;
        };
        send_or_log(
            &self.room,
            player_id,
            &player.msg_tx,
            ServerMessage::Error {
                msg: msg.to_string(),
            },
        );
    }
}

fn test_tick_interval_override() -> Option<Duration> {
    #[cfg(test)]
    {
        None
    }
    #[cfg(not(test))]
    {
        std::env::var("RTS_TEST_TICK_MS")
            .ok()
            .and_then(|value| value.parse::<u64>().ok())
            .filter(|&millis| millis > 0)
            .map(Duration::from_millis)
    }
}

#[cfg(test)]
mod tests;
