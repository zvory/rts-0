mod integrity;

use super::reconstruction::contain_reconstruction;
use super::replay_resource_history::ReplayResourceHistory;
use super::replay_validation;
use super::{normalize_start_team_id, ReplayBranchSeed, MAX_PLAYERS};
use crate::protocol::{
    Event, ReplayBranchSeat, ReplayStartMetadata, RoomTimeSeekState, RoomTimeState, ServerMessage,
    VisionSelectionRequest,
};
use rts_sim::game::command::SimCommand;
use rts_sim::game::map::Map;
use rts_sim::game::replay::{ChatLogEntry, ReplayArtifactV1, ReplayValidationError};
use rts_sim::game::Game;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant as StdInstant};

pub(super) const MAX_CHAT_LOG_ENTRIES: usize = rts_protocol::MAX_REPLAY_CHAT_ENTRIES;

pub(super) fn validate_vision_selection_request(
    vision: &VisionSelectionRequest,
    valid_player_ids: &[u32],
) -> Result<(), &'static str> {
    let valid: HashSet<u32> = valid_player_ids.iter().copied().collect();
    match vision {
        VisionSelectionRequest::All | VisionSelectionRequest::Omniscient => {
            if valid.is_empty() {
                Err("no replay players")
            } else {
                Ok(())
            }
        }
        VisionSelectionRequest::Player { player_id } => {
            if valid.contains(player_id) {
                Ok(())
            } else {
                Err("unknown replay player")
            }
        }
        VisionSelectionRequest::Players { player_ids } => {
            if player_ids.is_empty() {
                return Err("empty replay player subset");
            }
            let mut seen = HashSet::new();
            for player_id in player_ids {
                if !valid.contains(player_id) {
                    return Err("unknown replay player");
                }
                if !seen.insert(*player_id) {
                    return Err("duplicate replay player");
                }
            }
            Ok(())
        }
    }
}

/// Reusable server-side replay runtime. It owns the artifact and a rebuilt simulation, and the
/// room task drives it exactly like a live game.
pub(super) struct ReplaySession {
    pub(super) artifact: ReplayArtifactV1,
    pub(super) game: Box<Game>,
    pub(super) next_command: usize,
    next_chat: usize,
    pub(super) keyframes: Vec<ReplayKeyframe>,
    pub(super) resource_history: ReplayResourceHistory,
    start_tick: u32,
    pub(super) duration_ticks: u32,
    speed: f32,
    last_controller_id: Option<u32>,
    last_seek_at: Option<StdInstant>,
    next_seek_id: u32,
    active_seek: Option<ActiveReplaySeek>,
    end_state_verification: Option<Result<Option<bool>, String>>,
}

pub(super) struct ReplayKeyframe {
    pub(super) tick: u32,
    pub(super) game: Box<Game>,
    pub(super) next_command: usize,
}

#[cfg(test)]
struct ReplayReconstructionCandidate {
    game: Box<Game>,
    next_command: usize,
    keyframes: Vec<ReplayKeyframe>,
    keyframe_tick: u32,
}

struct ActiveReplaySeek {
    id: u32,
    controller_id: u32,
    from_tick: u32,
    target_tick: u32,
    started_at: StdInstant,
    last_publish_at: StdInstant,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) struct ReplaySeekAdvance {
    pub(super) progressed: bool,
    pub(super) completed: bool,
    pub(super) keyframe_recorded: bool,
    pub(super) publish_progress: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct ReplaySeekPlan {
    pub(super) from_tick: u32,
    pub(super) target_tick: u32,
}

impl ReplaySession {
    #[allow(dead_code)]
    pub(super) const DEFAULT_SPEED: f32 = 2.0;
    pub(super) const PAUSED_SPEED: f32 = 0.0;
    const MIN_SPEED: f32 = 0.125;
    pub(super) const MAX_SPEED: f32 = 8.0;
    pub(super) const MAX_DURATION_TICKS: u32 = 30 * 60 * 60;
    const MAX_COMMAND_LOG_ENTRIES: usize = 200_000;
    const MAX_CHAT_NAME_CHARS: usize = 24;
    const SEEK_COOLDOWN: Duration = Duration::from_millis(500);
    const KEYFRAME_INTERVAL_TICKS: u32 = 1_000;

    #[allow(dead_code)]
    pub(super) fn new(artifact: ReplayArtifactV1) -> Result<Self, String> {
        Self::validate_artifact_static_limits(&artifact)?;
        let duration_ticks = artifact.duration_ticks;
        let build_start = StdInstant::now();
        let mut game = Box::new(Self::build_game_for_build(
            &artifact,
            crate::build_info::build_id(),
            true,
        )?);
        let start_tick = game.tick_count();
        Self::validate_artifact_timeline(&artifact, start_tick)?;
        artifact.apply_eliminations_at_current_tick(&mut game);
        let keyframes = vec![ReplayKeyframe {
            tick: start_tick,
            game: Box::new(game.clone_for_replay_keyframe()),
            next_command: 0,
        }];
        crate::log_info!(
            map = %artifact.map_name,
            duration_ticks,
            command_count = artifact.command_log.len(),
            player_count = artifact.players.len(),
            build_ms = build_start.elapsed().as_millis(),
            "replay session built"
        );
        let mut session = ReplaySession {
            artifact,
            game,
            next_command: 0,
            next_chat: 0,
            keyframes,
            resource_history: ReplayResourceHistory::default(),
            start_tick,
            duration_ticks,
            speed: Self::DEFAULT_SPEED,
            last_controller_id: None,
            last_seek_at: None,
            next_seek_id: 0,
            active_seek: None,
            end_state_verification: None,
        };
        session.resource_history.record(&session.game);
        session.verify_end_state_if_due();
        Ok(session)
    }

    pub(super) fn validate_artifact_for_launch(
        artifact: &ReplayArtifactV1,
        expected_build_sha: &str,
    ) -> Result<(), String> {
        Self::validate_artifact_static_limits(artifact)?;
        let game = Self::build_game_for_build(artifact, expected_build_sha, false)?;
        Self::validate_artifact_timeline(artifact, game.tick_count())
    }

    fn validate_artifact_static_limits(artifact: &ReplayArtifactV1) -> Result<(), String> {
        if artifact.players.is_empty() {
            return Err("replay artifact has no players".to_string());
        }
        if artifact.players.len() > MAX_PLAYERS {
            return Err(format!(
                "replay artifact has {} players; maximum is {MAX_PLAYERS}",
                artifact.players.len()
            ));
        }
        replay_validation::validate_faction_loadouts(artifact)?;
        if artifact.command_log.len() > Self::MAX_COMMAND_LOG_ENTRIES {
            return Err(format!(
                "replay command log has {} entries; maximum is {}",
                artifact.command_log.len(),
                Self::MAX_COMMAND_LOG_ENTRIES
            ));
        }
        if artifact.chat_log.len() > MAX_CHAT_LOG_ENTRIES {
            return Err(format!(
                "replay chat log has {} entries; maximum is {}",
                artifact.chat_log.len(),
                MAX_CHAT_LOG_ENTRIES
            ));
        }
        Ok(())
    }

    fn validate_artifact_timeline(
        artifact: &ReplayArtifactV1,
        start_tick: u32,
    ) -> Result<(), String> {
        if artifact.duration_ticks < start_tick {
            return Err(format!(
                "replay duration {} is before start tick {}",
                artifact.duration_ticks, start_tick
            ));
        }
        let recorded_ticks = artifact.duration_ticks - start_tick;
        if recorded_ticks > Self::MAX_DURATION_TICKS {
            return Err(format!(
                "replay duration {recorded_ticks} exceeds maximum {}",
                Self::MAX_DURATION_TICKS
            ));
        }
        Self::validate_eliminations(artifact, start_tick)?;
        let seen_players: HashSet<u32> = artifact.players.iter().map(|player| player.id).collect();
        let mut previous_tick = 0;
        for (index, entry) in artifact.command_log.iter().enumerate() {
            if !seen_players.contains(&entry.player_id) {
                return Err(format!(
                    "replay command {index} references unknown player {}",
                    entry.player_id
                ));
            }
            if entry.tick <= start_tick {
                return Err(format!(
                    "replay command {index} tick {} is not after start tick {}",
                    entry.tick, start_tick
                ));
            }
            if entry.tick > artifact.duration_ticks {
                return Err(format!(
                    "replay command {index} tick {} exceeds duration {}",
                    entry.tick, artifact.duration_ticks
                ));
            }
            if entry.tick < previous_tick {
                return Err(format!(
                    "replay command {index} is out of order: tick {} before {}",
                    entry.tick, previous_tick
                ));
            }
            previous_tick = entry.tick;
        }
        previous_tick = start_tick;
        for (index, entry) in artifact.chat_log.iter().enumerate() {
            if entry.tick < start_tick {
                return Err(format!(
                    "replay chat {index} tick {} is before start tick {}",
                    entry.tick, start_tick
                ));
            }
            if entry.tick > artifact.duration_ticks {
                return Err(format!(
                    "replay chat {index} tick {} exceeds duration {}",
                    entry.tick, artifact.duration_ticks
                ));
            }
            if entry.tick < previous_tick {
                return Err(format!(
                    "replay chat {index} is out of order: tick {} before {}",
                    entry.tick, previous_tick
                ));
            }
            if entry.sender_name.is_empty()
                || entry.sender_name.chars().count() > Self::MAX_CHAT_NAME_CHARS
                || entry.text.is_empty()
                || entry.text.chars().count() > crate::protocol::chat::MAX_CHAT_CHARS
            {
                return Err(format!("replay chat {index} has invalid bounded text"));
            }
            previous_tick = entry.tick;
        }
        Ok(())
    }

    fn build_game_for_build(
        artifact: &ReplayArtifactV1,
        expected_build_sha: &str,
        log_build_mismatch: bool,
    ) -> Result<Game, String> {
        let metadata = Map::metadata_for_name(&artifact.map_name)
            .map_err(|err| format!("cannot load replay map metadata: {err}"))?;
        artifact
            .validate_against(expected_build_sha, &metadata)
            .or_else(|err| match err {
                ReplayValidationError::BuildShaMismatch { artifact, running } => {
                    if log_build_mismatch {
                        crate::log_warn!(
                            replay_build_sha = %artifact,
                            server_build_sha = %running,
                            "replay build differs from current server; attempting playback"
                        );
                    }
                    Ok(())
                }
                err => Err(err),
            })
            .map_err(|err| err.to_string())?;
        let replay_start_players: Vec<_> = artifact
            .players
            .iter()
            .map(|player| {
                (
                    player.id,
                    normalize_start_team_id(player.id, player.team_id),
                )
            })
            .collect();
        let map = Map::load_for_players(&artifact.map_name, &replay_start_players, artifact.seed)
            .map_err(|err| format!("cannot load replay map: {err}"))?;
        artifact
            .restore_start_game(map, metadata)
            .map_err(|err| err.to_string())
    }

    pub(super) fn active_player_ids(&self) -> Vec<u32> {
        self.artifact.players.iter().map(|p| p.id).collect()
    }

    pub(super) fn start_metadata(&self) -> ReplayStartMetadata {
        self.artifact.start_metadata()
    }

    pub(super) fn state(&self) -> RoomTimeState {
        RoomTimeState {
            current_tick: self.current_tick(),
            duration_ticks: self.duration_ticks,
            keyframe_ticks: self
                .keyframes
                .iter()
                .map(|keyframe| keyframe.tick)
                .collect(),
            speed: self.speed,
            paused: self.speed == Self::PAUSED_SPEED,
            ended: self.current_tick() >= self.duration_ticks,
            controller_id: self.last_controller_id,
            seek: self.active_seek.as_ref().map(|seek| RoomTimeSeekState {
                id: seek.id,
                controller_id: seek.controller_id,
                from_tick: seek.from_tick,
                target_tick: seek.target_tick,
            }),
        }
    }

    pub(super) fn is_seeking(&self) -> bool {
        self.active_seek.is_some()
    }

    pub(super) fn cancel_seek(&mut self) {
        if self.active_seek.take().is_some() {
            // begin_seek positions transient chat at the requested target so reconstruction does
            // not replay historical messages. If that target is abandoned, resume from the
            // actual reconstructed tick or messages between here and the target are skipped.
            self.next_chat = self
                .artifact
                .chat_log
                .partition_point(|entry| entry.tick <= self.current_tick());
        }
    }

    pub(super) fn effective_speed(&self) -> f32 {
        // Seeking is internal reconstruction, not visible playback. Finish it at the bounded
        // fast-forward rate even when playback is paused, then leave the stored speed untouched.
        if self.is_seeking() {
            Self::MAX_SPEED
        } else {
            self.speed
        }
    }

    #[cfg(test)]
    pub(super) fn speed(&self) -> f32 {
        self.speed
    }

    pub(super) fn is_paused(&self) -> bool {
        self.speed == Self::PAUSED_SPEED
    }

    pub(super) fn has_remaining_ticks(&self) -> bool {
        self.current_tick() < self.duration_ticks
    }

    pub(super) fn current_tick(&self) -> u32 {
        self.game.tick_count()
    }

    pub(super) fn game(&self) -> &Game {
        &self.game
    }

    pub(super) fn can_create_replay_branch(&self) -> bool {
        !self.artifact.players.iter().any(|player| player.is_ai)
    }

    pub(super) fn branch_seed(&self) -> Result<ReplayBranchSeed, String> {
        if !self.can_create_replay_branch() {
            return Err("Replay branching does not support replays with AI seats yet.".to_string());
        }
        let source_tick = self.current_tick();
        let seats = self
            .artifact
            .players
            .iter()
            .map(|player| ReplayBranchSeat {
                player_id: player.id,
                team_id: normalize_start_team_id(player.id, player.team_id),
                faction_id: player.faction_id.clone(),
                name: player.name.clone(),
                color: player.color.clone(),
                claimable: true,
            })
            .collect();
        Ok(ReplayBranchSeed {
            source_replay: self.artifact.start_metadata(),
            source_tick,
            game: Box::new(self.game.clone_for_replay_keyframe()),
            seats,
            local_only: false,
        })
    }

    pub(super) fn set_speed(&mut self, controller_id: u32, speed: f32) {
        self.speed = if speed == Self::PAUSED_SPEED {
            self.cancel_seek();
            Self::PAUSED_SPEED
        } else {
            speed.clamp(Self::MIN_SPEED, Self::MAX_SPEED)
        };
        self.last_controller_id = Some(controller_id);
    }

    pub(super) fn note_step_controller(&mut self, controller_id: u32) {
        self.last_controller_id = Some(controller_id);
    }

    pub(super) fn enqueue_for_current_tick(&mut self) -> Result<(), String> {
        let tick = self.current_tick().saturating_add(1);
        while let Some(entry) = self.artifact.command_log.get(self.next_command) {
            if entry.tick < tick {
                return Err(format!(
                    "replay command {} is out of order: tick {} before {}",
                    self.next_command, entry.tick, tick
                ));
            }
            if entry.tick != tick {
                break;
            }
            self.game.enqueue(
                entry.player_id,
                SimCommand::from_protocol(entry.command.clone()),
            );
            self.next_command += 1;
        }
        Ok(())
    }

    pub(super) fn tick(
        &mut self,
        perf: Option<&mut rts_sim::perf::TickPerf>,
    ) -> HashMap<u32, Vec<Event>> {
        let events = self.game.tick_with_perf(perf).into_iter().collect();
        self.artifact
            .apply_eliminations_at_current_tick(&mut self.game);
        self.resource_history.record(&self.game);
        self.verify_end_state_if_due();
        events
    }

    pub(super) fn take_chat_through_current_tick(&mut self) -> Vec<ChatLogEntry> {
        let current_tick = self.current_tick();
        let start = self.next_chat;
        while self
            .artifact
            .chat_log
            .get(self.next_chat)
            .is_some_and(|entry| entry.tick <= current_tick)
        {
            self.next_chat += 1;
        }
        self.artifact.chat_log[start..self.next_chat].to_vec()
    }

    pub(super) fn record_keyframe_if_due(&mut self) {
        let tick = self.current_tick();
        if tick == 0 || !tick.is_multiple_of(Self::KEYFRAME_INTERVAL_TICKS) {
            return;
        }
        match self
            .keyframes
            .binary_search_by_key(&tick, |keyframe| keyframe.tick)
        {
            Ok(_) => (),
            Err(index) => self.keyframes.insert(
                index,
                ReplayKeyframe {
                    tick,
                    game: Box::new(self.game.clone_for_replay_keyframe()),
                    next_command: self.next_command,
                },
            ),
        }
    }

    /// Restore the nearest retained keyframe and begin an incremental authoritative fast-forward.
    /// The room task owns the session throughout and advances it in bounded slices.
    pub(super) fn begin_seek(
        &mut self,
        controller_id: u32,
        plan: ReplaySeekPlan,
    ) -> Result<u32, String> {
        debug_assert_eq!(self.current_tick(), plan.from_tick);
        let (keyframe_tick, game, next_command) = contain_reconstruction("replay seek", || {
            self.keyframes
                .iter()
                .rev()
                .find(|keyframe| keyframe.tick <= plan.target_tick)
                .map(|keyframe| {
                    (
                        keyframe.tick,
                        keyframe.game.clone_for_replay_keyframe(),
                        keyframe.next_command,
                    )
                })
                .ok_or_else(|| "replay has no valid keyframe".to_string())
        })
        .map_err(|failure| failure.to_string())?;

        *self.game = game;
        self.next_command = next_command;
        self.end_state_verification = None;
        self.verify_end_state_if_due();
        self.resource_history.truncate(keyframe_tick);
        // A seek presents the target state without replaying its earlier transient chat. Position
        // the independent chat cursor at the target immediately; rewinding before an entry still
        // re-arms it when ordinary playback resumes.
        self.next_chat = self
            .artifact
            .chat_log
            .partition_point(|entry| entry.tick <= plan.target_tick);
        self.last_seek_at = Some(StdInstant::now());
        self.last_controller_id = Some(controller_id);
        self.next_seek_id = self.next_seek_id.wrapping_add(1).max(1);
        let now = StdInstant::now();
        self.active_seek = (keyframe_tick < plan.target_tick).then_some(ActiveReplaySeek {
            id: self.next_seek_id,
            controller_id,
            from_tick: plan.from_tick,
            target_tick: plan.target_tick,
            started_at: now,
            last_publish_at: now,
        });
        Ok(keyframe_tick)
    }

    /// Advance an active replay seek without monopolizing the room actor. Intermediate transient
    /// events are intentionally discarded; each published seek sample is a complete snapshot.
    pub(super) fn advance_seek_slice(
        &mut self,
        max_ticks: u32,
        wall_budget: Duration,
        publish_interval: Duration,
    ) -> Result<ReplaySeekAdvance, String> {
        let Some(target_tick) = self.active_seek.as_ref().map(|seek| seek.target_tick) else {
            return Ok(ReplaySeekAdvance::default());
        };
        let slice_started = StdInstant::now();
        let keyframes_before = self.keyframes.len();
        let mut advanced = 0u32;
        while self.current_tick() < target_tick && advanced < max_ticks {
            self.enqueue_for_current_tick()?;
            let _ = self.tick(None);
            self.record_keyframe_if_due();
            advanced = advanced.saturating_add(1);
            if advanced > 0 && slice_started.elapsed() >= wall_budget {
                break;
            }
        }

        let completed = self.current_tick() >= target_tick;
        let keyframe_recorded = self.keyframes.len() > keyframes_before;
        let now = StdInstant::now();
        let publish_progress = self.active_seek.as_ref().is_some_and(|seek| {
            completed
                || keyframe_recorded
                || now.duration_since(seek.last_publish_at) >= publish_interval
        });
        if publish_progress {
            if let Some(seek) = self.active_seek.as_mut() {
                seek.last_publish_at = now;
            }
        }
        if completed {
            if let Some(seek) = self.active_seek.take() {
                crate::log_info!(
                    controller_id = seek.controller_id,
                    from_tick = seek.from_tick,
                    to_tick = seek.target_tick,
                    seek_ms = seek.started_at.elapsed().as_millis(),
                    keyframe_count = self.keyframes.len(),
                    "incremental replay seek completed"
                );
            }
        }
        Ok(ReplaySeekAdvance {
            progressed: advanced > 0,
            completed,
            keyframe_recorded,
            publish_progress,
        })
    }

    #[cfg(test)]
    pub(super) fn seek_back(
        &mut self,
        room: &str,
        viewer_count: usize,
        controller_id: u32,
        ticks_back: u32,
    ) -> Result<u32, String> {
        let plan = self.plan_seek_back(ticks_back)?;
        self.apply_seek_for_test(room, viewer_count, controller_id, plan)
    }

    #[cfg(test)]
    pub(super) fn seek_to(
        &mut self,
        room: &str,
        viewer_count: usize,
        controller_id: u32,
        target_tick: u32,
    ) -> Result<u32, String> {
        let plan = self.plan_seek_to(target_tick)?;
        self.apply_seek_for_test(room, viewer_count, controller_id, plan)
    }

    pub(super) fn plan_seek_back(&self, ticks_back: u32) -> Result<ReplaySeekPlan, String> {
        self.plan_seek_to(self.current_tick().saturating_sub(ticks_back))
    }

    pub(super) fn plan_seek_to(&self, target_tick: u32) -> Result<ReplaySeekPlan, String> {
        if self
            .last_seek_at
            .is_some_and(|last_seek| last_seek.elapsed() < Self::SEEK_COOLDOWN)
        {
            return Err("Replay seek ignored; wait before seeking again.".to_string());
        }
        Ok(ReplaySeekPlan {
            from_tick: self.current_tick(),
            target_tick: target_tick.clamp(self.start_tick, self.duration_ticks),
        })
    }

    #[cfg(test)]
    fn apply_seek_for_test(
        &mut self,
        room: &str,
        viewer_count: usize,
        controller_id: u32,
        plan: ReplaySeekPlan,
    ) -> Result<u32, String> {
        let seek_start = StdInstant::now();
        let keyframe_tick = self.begin_seek(controller_id, plan)?;
        while self.is_seeking() {
            self.advance_seek_slice(u32::MAX, Duration::MAX, Duration::ZERO)?;
        }
        crate::log_info!(
            room = %room,
            controller_id,
            viewer_count,
            from_tick = plan.from_tick,
            to_tick = self.current_tick(),
            keyframe_tick,
            duration_ticks = self.duration_ticks,
            command_count = self.artifact.command_log.len(),
            keyframe_count = self.keyframes.len(),
            rebuild_ms = seek_start.elapsed().as_millis(),
            "replay seek rebuilt"
        );
        Ok(self.current_tick())
    }

    #[cfg(test)]
    pub(super) fn rebuild_to(&mut self, target_tick: u32) -> Result<u32, String> {
        let candidate = self.reconstruct_to(target_tick)?;
        let keyframe_tick = candidate.keyframe_tick;
        self.game = candidate.game;
        self.next_command = candidate.next_command;
        self.keyframes = candidate.keyframes;
        Ok(keyframe_tick)
    }

    #[cfg(test)]
    fn reconstruct_to(&self, target_tick: u32) -> Result<ReplayReconstructionCandidate, String> {
        self.reconstruct_to_inner(target_tick, |_| Ok(()))
    }

    #[cfg(test)]
    fn reconstruct_to_with(
        &self,
        target_tick: u32,
        after_candidate_reconstruction: impl FnOnce(
            &mut ReplayReconstructionCandidate,
        ) -> Result<(), String>,
    ) -> Result<ReplayReconstructionCandidate, String> {
        self.reconstruct_to_inner(target_tick, after_candidate_reconstruction)
    }

    #[cfg(test)]
    fn reconstruct_to_inner(
        &self,
        target_tick: u32,
        after_candidate_reconstruction: impl FnOnce(
            &mut ReplayReconstructionCandidate,
        ) -> Result<(), String>,
    ) -> Result<ReplayReconstructionCandidate, String> {
        let (keyframe_tick, keyframe_game, keyframe_next_command) = self
            .keyframes
            .iter()
            .rev()
            .find(|keyframe| keyframe.tick <= target_tick)
            .map(|keyframe| {
                (
                    keyframe.tick,
                    keyframe.game.clone_for_replay_keyframe(),
                    keyframe.next_command,
                )
            })
            .ok_or_else(|| "replay has no valid keyframe".to_string())?;
        let mut candidate = ReplayReconstructionCandidate {
            game: Box::new(keyframe_game),
            next_command: keyframe_next_command,
            keyframes: self
                .keyframes
                .iter()
                .map(|keyframe| ReplayKeyframe {
                    tick: keyframe.tick,
                    game: Box::new(keyframe.game.clone_for_replay_keyframe()),
                    next_command: keyframe.next_command,
                })
                .collect(),
            keyframe_tick,
        };
        while candidate.game.tick_count() < target_tick {
            let tick = candidate.game.tick_count().saturating_add(1);
            while let Some(entry) = self.artifact.command_log.get(candidate.next_command) {
                if entry.tick < tick {
                    return Err(format!(
                        "replay command {} is out of order: tick {} before {}",
                        candidate.next_command, entry.tick, tick
                    ));
                }
                if entry.tick != tick {
                    break;
                }
                candidate.game.enqueue(
                    entry.player_id,
                    SimCommand::from_protocol(entry.command.clone()),
                );
                candidate.next_command += 1;
            }
            candidate.game.tick();
            self.artifact
                .apply_eliminations_at_current_tick(&mut candidate.game);
            let current_tick = candidate.game.tick_count();
            if current_tick != 0
                && current_tick.is_multiple_of(Self::KEYFRAME_INTERVAL_TICKS)
                && candidate
                    .keyframes
                    .binary_search_by_key(&current_tick, |keyframe| keyframe.tick)
                    .is_err()
            {
                let index = candidate
                    .keyframes
                    .binary_search_by_key(&current_tick, |keyframe| keyframe.tick)
                    .unwrap_err();
                candidate.keyframes.insert(
                    index,
                    ReplayKeyframe {
                        tick: current_tick,
                        game: Box::new(candidate.game.clone_for_replay_keyframe()),
                        next_command: candidate.next_command,
                    },
                );
            }
        }
        after_candidate_reconstruction(&mut candidate)?;
        Ok(candidate)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::Command;
    use rts_rules::faction::EMPTY_FIXTURE_FACTION_ID;
    use rts_sim::game::PlayerInit;

    pub(super) fn replay_test_players(count: usize) -> Vec<PlayerInit> {
        (1..=count as u32)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: "kriegsia".to_string(),
                name: format!("Player {id}"),
                color: crate::lobby::PLAYER_PALETTE
                    [(id as usize - 1) % crate::lobby::PLAYER_PALETTE.len()]
                .to_string(),
                is_ai: false,
            })
            .collect()
    }

    pub(super) fn replay_test_game(players: &[PlayerInit], seed: u32) -> Game {
        let metadata = Map::metadata_for_name("Chokes").unwrap();
        let start_players: Vec<_> = players
            .iter()
            .map(|player| {
                (
                    player.id,
                    normalize_start_team_id(player.id, player.team_id),
                )
            })
            .collect();
        let map = Map::load_for_players("Chokes", &start_players, seed).unwrap();
        Game::new_with_random_ai_profiles_and_map_metadata(players, seed, map, metadata)
    }

    pub(super) fn replay_test_artifact(
        players: &[PlayerInit],
        ticks: u32,
    ) -> (Game, ReplayArtifactV1) {
        let seed = 0x5150_2202;
        let mut game = replay_test_game(players, seed);
        let replay_start = rts_sim::game::replay::ReplayStartComposition::capture(
            &game,
            crate::build_info::build_id(),
        )
        .unwrap();
        for _ in 0..ticks {
            game.tick();
        }
        let artifact = replay_start.finalize(&game, None, game.scores());
        (game, artifact)
    }

    #[test]
    fn vision_selection_validation_rejects_unknown_and_empty_subsets() {
        let valid = [1, 2, 3];

        assert!(validate_vision_selection_request(&VisionSelectionRequest::All, &valid).is_ok());
        assert!(
            validate_vision_selection_request(&VisionSelectionRequest::Omniscient, &valid).is_ok()
        );
        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Player { player_id: 2 },
            &valid,
        )
        .is_ok());
        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Players {
                player_ids: vec![1, 3],
            },
            &valid,
        )
        .is_ok());

        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Player { player_id: 99 },
            &valid,
        )
        .is_err());
        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Players { player_ids: vec![] },
            &valid,
        )
        .is_err());
        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Players {
                player_ids: vec![1, 99],
            },
            &valid,
        )
        .is_err());
        assert!(validate_vision_selection_request(
            &VisionSelectionRequest::Players {
                player_ids: vec![1, 1],
            },
            &valid,
        )
        .is_err());
    }

    #[test]
    fn replay_session_reaches_live_final_snapshots() {
        let players = replay_test_players(2);
        let (live, artifact) = replay_test_artifact(&players, 5);
        let mut replay = ReplaySession::new(artifact).unwrap();

        while replay.current_tick() < replay.duration_ticks {
            replay.enqueue_for_current_tick().unwrap();
            replay.tick(None);
        }

        for player in &players {
            assert_eq!(
                replay.game.snapshot_for(player.id),
                live.snapshot_for(player.id)
            );
        }
    }

    #[test]
    fn checkpoint_backed_replay_can_start_from_nonzero_tick() {
        let players = replay_test_players(2);
        let seed = 0x5150_3301;
        let mut live = replay_test_game(&players, seed);
        live.enqueue(1, SimCommand::Stop { units: vec![1] });
        live.tick();
        let branch_start = rts_sim::game::replay::ReplayStartComposition::capture(
            &live,
            crate::build_info::build_id(),
        )
        .unwrap();
        let start_tick = live.tick_count();

        live.enqueue(1, SimCommand::Stop { units: vec![2] });
        live.tick();
        let artifact = branch_start.finalize(&live, None, live.scores());

        assert_eq!(start_tick, 1);
        assert_eq!(
            artifact
                .command_log
                .iter()
                .map(|entry| entry.tick)
                .collect::<Vec<_>>(),
            vec![2],
            "checkpoint-backed artifacts should store only commands after the start checkpoint"
        );

        let mut replay = ReplaySession::new(artifact).unwrap();
        assert_eq!(replay.current_tick(), start_tick);
        let clamped = replay.seek_to("test", 1, 42, 0).unwrap();
        assert_eq!(clamped, start_tick);
        assert_eq!(replay.current_tick(), start_tick);
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);

        assert_eq!(replay.current_tick(), live.tick_count());
        for player in &players {
            assert_eq!(
                replay.game.snapshot_for(player.id),
                live.snapshot_for(player.id)
            );
        }
    }

    #[test]
    fn replay_session_records_keyframes_and_restores_nearest_before_seek_target() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        artifact.duration_ticks = 2_001;
        let mut replay = ReplaySession::new(artifact).unwrap();

        while replay.current_tick() < replay.duration_ticks {
            replay.enqueue_for_current_tick().unwrap();
            replay.tick(None);
            replay.record_keyframe_if_due();
        }

        assert_eq!(
            replay
                .keyframes
                .iter()
                .map(|keyframe| keyframe.tick)
                .collect::<Vec<_>>(),
            vec![0, 1_000, 2_000]
        );

        let mut expected = replay
            .keyframes
            .iter()
            .find(|keyframe| keyframe.tick == 2_000)
            .expect("replay should record the first interval keyframe")
            .game
            .clone_for_replay_keyframe();
        expected.tick();

        let restored_from = replay.rebuild_to(2_001).unwrap();

        assert_eq!(restored_from, 2_000);
        assert_eq!(replay.current_tick(), 2_001);

        for player in &players {
            assert_eq!(
                replay.game.snapshot_for(player.id),
                expected.snapshot_for(player.id)
            );
        }
    }

    #[test]
    fn incremental_seek_reports_progress_records_keyframes_and_completes_exactly() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        artifact.duration_ticks = 2_001;
        let mut replay = ReplaySession::new(artifact).unwrap();
        replay.set_speed(42, 3.0);

        let plan = replay.plan_seek_to(2_001).unwrap();
        let restored = replay.begin_seek(42, plan).unwrap();

        assert_eq!(restored, 0);
        assert_eq!(replay.current_tick(), 0);
        assert_eq!(replay.effective_speed(), ReplaySession::MAX_SPEED);
        let initial = replay.state();
        assert_eq!(
            initial.seek.as_ref().map(|seek| seek.target_tick),
            Some(2_001)
        );
        assert_eq!(initial.seek.as_ref().map(|seek| seek.from_tick), Some(0));

        let first = replay
            .advance_seek_slice(1, Duration::MAX, Duration::ZERO)
            .unwrap();
        assert!(first.progressed);
        assert!(!first.completed);
        assert!(first.publish_progress);
        assert_eq!(replay.current_tick(), 1);
        assert!(replay.state().seek.is_some());

        let keyframe = replay
            .advance_seek_slice(1_999, Duration::MAX, Duration::ZERO)
            .unwrap();
        assert!(keyframe.progressed);
        assert!(!keyframe.completed);
        assert!(keyframe.keyframe_recorded);
        assert_eq!(replay.current_tick(), 2_000);
        assert_eq!(replay.state().keyframe_ticks, vec![0, 1_000, 2_000]);

        let completed = replay
            .advance_seek_slice(1, Duration::MAX, Duration::ZERO)
            .unwrap();
        assert!(completed.progressed);
        assert!(completed.completed);
        assert!(completed.publish_progress);
        assert_eq!(replay.current_tick(), 2_001);
        assert!(replay.state().seek.is_none());
        assert_eq!(replay.effective_speed(), 3.0);
    }

    #[test]
    fn replay_reconstruction_error_and_panic_preserve_session_state() {
        let players = replay_test_players(2);
        let mut replay = ReplaySession::new(replay_test_artifact(&players, 4).1).unwrap();
        replay.set_speed(77, 3.0);
        let tick_before = replay.current_tick();
        let cursor_before = replay.next_command;
        let keyframes_before = replay
            .keyframes
            .iter()
            .map(|frame| frame.tick)
            .collect::<Vec<_>>();
        let state_before = replay.state();
        let last_seek_before = replay.last_seek_at;

        let error = match contain_reconstruction("replay seek", || {
            replay.reconstruct_to_with(0, |_| Err("injected replay reconstruction error".into()))
        }) {
            Ok(_) => panic!("injected replay error should fail"),
            Err(error) => error,
        };
        assert!(error
            .to_string()
            .contains("injected replay reconstruction error"));

        let panic = match contain_reconstruction("replay seek", || {
            replay.reconstruct_to_with(0, |_| panic!("injected replay reconstruction panic"))
        }) {
            Ok(_) => panic!("injected replay panic should fail"),
            Err(error) => error,
        };
        assert!(panic.to_string().contains("internal panic"));

        assert_eq!(replay.current_tick(), tick_before);
        assert_eq!(replay.next_command, cursor_before);
        assert_eq!(
            replay
                .keyframes
                .iter()
                .map(|frame| frame.tick)
                .collect::<Vec<_>>(),
            keyframes_before
        );
        assert_eq!(replay.state(), state_before);
        assert_eq!(replay.last_seek_at, last_seek_before);

        let candidate = contain_reconstruction("replay seek", || replay.reconstruct_to(0))
            .expect("session remains usable after failures");
        assert_eq!(candidate.game.tick_count(), 0);
    }

    #[test]
    fn replay_viewer_resource_knowledge_starts_from_public_layout_with_scoped_fog() {
        let players = replay_test_players(2);
        let (_live, artifact) = replay_test_artifact(&players, 0);
        let replay = ReplaySession::new(artifact).unwrap();

        let full = replay.game.snapshot_full_for(players[0].id);
        let union = replay
            .game
            .snapshot_for_spectator(&replay.active_player_ids());

        assert!(
            union
                .visible_tiles
                .iter()
                .filter(|&&tile| tile != 0)
                .count()
                < full.visible_tiles.len()
        );
        assert_eq!(
            full.resource_deltas, union.resource_deltas,
            "initial public quantities are known while hidden subsequent changes remain private"
        );
        assert!(union.resource_reset);
    }

    #[test]
    fn single_player_replay_fog_matches_player_visibility() {
        let players = replay_test_players(1);
        let (_live, artifact) = replay_test_artifact(&players, 0);
        let replay = ReplaySession::new(artifact).unwrap();

        let player = replay.game.snapshot_for(players[0].id);
        let replay_view = replay.game.snapshot_for_spectator(&[players[0].id]);

        assert_eq!(replay_view.visible_tiles, player.visible_tiles);
        assert_eq!(
            replay_view
                .entities
                .iter()
                .map(|entity| entity.id)
                .collect::<Vec<_>>(),
            player
                .entities
                .iter()
                .map(|entity| entity.id)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn replay_speed_and_seek_are_clamped_in_state() {
        let players = replay_test_players(2);
        let (_live, artifact) = replay_test_artifact(&players, 4);
        let mut replay = ReplaySession::new(artifact).unwrap();
        for _ in 0..3 {
            replay.enqueue_for_current_tick().unwrap();
            replay.tick(None);
        }

        replay.set_speed(42, 99.0);
        assert_eq!(replay.state().speed, ReplaySession::MAX_SPEED);
        assert_eq!(replay.state().controller_id, Some(42));
        assert_eq!(replay.state().keyframe_ticks, vec![0]);

        replay.set_speed(42, 0.0);
        assert_eq!(replay.state().speed, ReplaySession::PAUSED_SPEED);
        assert!(replay.state().paused);

        let target = replay.seek_back("test", 1, 42, u32::MAX).unwrap();
        assert_eq!(target, 0);
        assert_eq!(replay.state().current_tick, 0);
    }

    #[test]
    fn pausing_during_a_seek_cancels_reconstruction_at_the_current_tick() {
        use crate::protocol::ChatChannel;
        use rts_sim::game::replay::ChatLogEntry;

        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        artifact.duration_ticks = 2_001;
        artifact.chat_log.push(ChatLogEntry {
            tick: 2,
            sender_id: 1,
            sender_name: "Player 1".to_string(),
            channel: ChatChannel::All,
            text: "after cancellation".to_string(),
        });
        let mut replay = ReplaySession::new(artifact).unwrap();
        let plan = replay.plan_seek_to(2_001).unwrap();
        replay.begin_seek(42, plan).unwrap();
        replay
            .advance_seek_slice(1, Duration::MAX, Duration::ZERO)
            .unwrap();

        assert!(replay.is_seeking());
        assert_eq!(replay.current_tick(), 1);

        replay.set_speed(42, ReplaySession::PAUSED_SPEED);

        assert!(!replay.is_seeking());
        assert!(replay.is_paused());
        assert_eq!(replay.current_tick(), 1);
        assert!(replay.state().seek.is_none());

        replay.set_speed(42, 1.0);
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
        assert_eq!(
            replay.take_chat_through_current_tick().as_slice(),
            &[ChatLogEntry {
                tick: 2,
                sender_id: 1,
                sender_name: "Player 1".to_string(),
                channel: ChatChannel::All,
                text: "after cancellation".to_string(),
            }],
            "resuming after cancellation must not skip chat before the abandoned target"
        );
    }

    #[test]
    fn replay_chat_is_emitted_once_at_its_tick_and_rearmed_after_seek() {
        use crate::protocol::ChatChannel;
        use rts_sim::game::replay::ChatLogEntry;

        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 4);
        artifact.chat_log.push(ChatLogEntry {
            tick: 2,
            sender_id: 1,
            sender_name: "Player 1".to_string(),
            channel: ChatChannel::All,
            text: "advance".to_string(),
        });
        let mut replay = ReplaySession::new(artifact).unwrap();
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
        assert!(replay.take_chat_through_current_tick().is_empty());
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
        assert_eq!(replay.take_chat_through_current_tick().len(), 1);
        assert!(replay.take_chat_through_current_tick().is_empty());

        replay.seek_back("test", 1, 42, 2).unwrap();
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
        replay.enqueue_for_current_tick().unwrap();
        replay.tick(None);
        assert_eq!(replay.take_chat_through_current_tick().len(), 1);
    }

    #[test]
    fn observer_analysis_restores_from_keyframe_after_divergent_cleanup() {
        let players = replay_test_players(2);
        let (_live, artifact) = replay_test_artifact(&players, 1);
        let mut replay = ReplaySession::new(artifact).unwrap();

        replay.game.eliminate(players[1].id);
        let expected = replay.game.observer_analysis();
        replay.keyframes[0] = ReplayKeyframe {
            tick: replay.current_tick(),
            game: Box::new(replay.game.clone_for_replay_keyframe()),
            next_command: replay.next_command,
        };

        replay.game.eliminate(players[0].id);
        replay.rebuild_to(0).unwrap();

        assert_eq!(replay.game.observer_analysis(), expected);
    }

    #[test]
    fn replay_seek_frequency_is_bounded() {
        let players = replay_test_players(2);
        let (_live, artifact) = replay_test_artifact(&players, 4);
        let mut replay = ReplaySession::new(artifact).unwrap();
        for _ in 0..3 {
            replay.enqueue_for_current_tick().unwrap();
            replay.tick(None);
        }

        assert!(replay.seek_back("test", 1, 42, 1).is_ok());
        let err = replay.seek_back("test", 1, 42, 1).unwrap_err();
        assert!(
            err.contains("wait before seeking again"),
            "unexpected seek reject: {err}"
        );
    }

    #[test]
    fn replay_session_allows_build_sha_mismatch() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 1);
        artifact.server_build_sha = "older-build".to_string();

        let replay = ReplaySession::new(artifact).unwrap();

        assert_eq!(replay.current_tick(), 0);
    }

    #[test]
    fn replay_artifact_limits_reject_malformed_command_logs() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 2);
        artifact
            .command_log
            .push(rts_sim::game::replay::CommandLogEntry {
                tick: artifact.duration_ticks + 1,
                player_id: players[0].id,
                command: Command::Stop { units: vec![1] },
            });

        let err = match ReplaySession::new(artifact) {
            Ok(_) => panic!("malformed replay artifact should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("exceeds duration"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_artifact_limits_reject_malformed_chat_logs() {
        use crate::protocol::ChatChannel;
        use rts_sim::game::replay::ChatLogEntry;

        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 2);
        artifact.chat_log.push(ChatLogEntry {
            tick: artifact.duration_ticks + 1,
            sender_id: players[0].id,
            sender_name: players[0].name.clone(),
            channel: ChatChannel::All,
            text: "late".to_string(),
        });

        let err = match ReplaySession::new(artifact) {
            Ok(_) => panic!("malformed replay chat should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("replay chat 0 tick") && err.contains("exceeds duration"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_artifact_limits_reject_duplicate_players() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        artifact.players.push(artifact.players[0].clone());

        let err = match ReplaySession::new(artifact) {
            Ok(_) => panic!("duplicate-player replay artifact should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("duplicate player id"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_artifact_limits_require_matching_player_loadouts() {
        let players = replay_test_players(2);
        let (_live, mut missing_artifact) = replay_test_artifact(&players, 0);
        missing_artifact
            .player_loadouts
            .retain(|loadout| loadout.player_id != players[0].id);

        let err = match ReplaySession::new(missing_artifact) {
            Ok(_) => panic!("missing replay loadout should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("missing a loadout"),
            "unexpected artifact reject: {err}"
        );

        let (_live, mut mismatched_artifact) = replay_test_artifact(&players, 0);
        mismatched_artifact.player_loadouts[0].faction_id = "ekat".to_string();

        let err = match ReplaySession::new(mismatched_artifact) {
            Ok(_) => panic!("mismatched replay loadout should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("loadout faction"),
            "unexpected artifact reject: {err}"
        );

        let (_live, mut unknown_loadout_artifact) = replay_test_artifact(&players, 0);
        unknown_loadout_artifact.player_loadouts[0].loadout_id = "kriegsia.missing".to_string();

        let err = match ReplaySession::new(unknown_loadout_artifact) {
            Ok(_) => panic!("unknown replay loadout should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("unknown loadout"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_artifact_limits_reject_unknown_player_loadout() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        let mut extra_loadout = artifact.player_loadouts[0].clone();
        extra_loadout.player_id = 999;
        artifact.player_loadouts.push(extra_loadout);

        let err = match ReplaySession::new(artifact) {
            Ok(_) => panic!("unknown-player replay loadout should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("unknown player 999"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_artifact_limits_reject_oversized_duration() {
        let players = replay_test_players(2);
        let (_live, mut artifact) = replay_test_artifact(&players, 0);
        artifact.duration_ticks = ReplaySession::MAX_DURATION_TICKS + 1;

        assert!(ReplaySession::validate_artifact_timeline(&artifact, 1).is_ok());
        let err = match ReplaySession::new(artifact) {
            Ok(_) => panic!("oversized replay artifact should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("exceeds maximum"),
            "unexpected artifact reject: {err}"
        );
    }

    #[test]
    fn replay_session_rejects_unknown_or_fixture_faction_ids() {
        let players = replay_test_players(2);
        let (_live, mut unknown_artifact) = replay_test_artifact(&players, 0);
        unknown_artifact.players[0].faction_id = "unknown-faction".to_string();

        let err = match ReplaySession::new(unknown_artifact) {
            Ok(_) => panic!("unsupported replay faction should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("unknown faction"),
            "unexpected artifact reject: {err}"
        );

        let (_live, mut fixture_artifact) = replay_test_artifact(&players, 0);
        fixture_artifact.players[0].faction_id = EMPTY_FIXTURE_FACTION_ID.to_string();

        let err = match ReplaySession::new(fixture_artifact) {
            Ok(_) => panic!("fixture replay faction should be rejected"),
            Err(err) => err,
        };
        assert!(
            err.contains("fixture-only"),
            "unexpected artifact reject: {err}"
        );
    }
}
