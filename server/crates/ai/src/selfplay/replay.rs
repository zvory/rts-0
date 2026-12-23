use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::OnceLock;

use serde::Serialize;

use super::SELFPLAY_ARTIFACT_DIR;
use crate::ai_core::profiles::{profile_by_id, required_profiles};
use crate::live::{
    live_profile_faction_id, AiAlivePolicy, AiController, AiControllerTickInvocation,
    CanonicalAiTickDriver, DEFAULT_LIVE_PROFILE_ID,
};
use rts_sim::game::entity::EntityKind;
use rts_sim::game::map::Map;
use rts_sim::game::replay::{
    replay_commands, CommandLogEntry, EventLogEntry, PlayerSnapshot, ReplayOutcome,
    ReplayStartComposition,
};
use rts_sim::game::{Game, PlayerInit};
use rts_sim::protocol::{kinds, Command as WireCommand, Event, Snapshot, StartPayload};

const PROFILE_MATCHUP_TRACE_TAIL: usize = 24;

#[derive(Debug)]
pub struct SelfPlayFailure {
    pub reason: String,
}

impl SelfPlayFailure {
    pub fn new(reason: impl Into<String>) -> Self {
        SelfPlayFailure {
            reason: reason.into(),
        }
    }

    pub fn reason(&self) -> &str {
        &self.reason
    }
}

pub fn server_build_sha() -> &'static str {
    static BUILD_ID: OnceLock<String> = OnceLock::new();
    BUILD_ID.get_or_init(resolve_build_id).as_str()
}

fn resolve_build_id() -> String {
    if let Some(id) = env_build_id() {
        return id;
    }
    git_output(
        env!("CARGO_MANIFEST_DIR"),
        &["rev-parse", "--short=12", "HEAD"],
    )
    .unwrap_or_else(|| "unknown".to_string())
}

fn env_build_id() -> Option<String> {
    ["COMMIT_HASH", "RTS_BUILD_SHA", "RTS_BUILD_ID"]
        .iter()
        .filter_map(|key| env::var(key).ok())
        .map(|value| value.trim().to_string())
        .find(|value| !value.is_empty())
}

fn git_output(current_dir: &str, args: &[&str]) -> Option<String> {
    let output = Command::new("git")
        .current_dir(current_dir)
        .args(args)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

#[derive(Debug, Clone)]
pub struct ProfileMatchupOptions {
    pub profile_a: String,
    pub profile_b: String,
    pub seed: u32,
    pub max_ticks: u32,
    pub verify_replay: bool,
    pub save_replay_name: Option<String>,
    pub replay_dir: Option<PathBuf>,
    pub map_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMatchupResult {
    pub map_name: String,
    pub profile_a: String,
    pub profile_b: String,
    pub seed: u32,
    pub max_ticks: u32,
    pub ticks: u32,
    pub end_reason: ProfileMatchupEndReason,
    pub winner: Option<ProfileMatchupWinner>,
    pub starting_resource_depots: Vec<ProfileMatchupStartingResourceDepotResult>,
    pub players: Vec<ProfileMatchupPlayerResult>,
    pub first_damage_tick: Option<u32>,
    pub attack_events: usize,
    pub death_events: usize,
    pub event_count: usize,
    pub replay_verified: bool,
    pub replay_artifact: Option<String>,
    pub ai_trace_tail: Vec<ProfileMatchupTraceEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProfileMatchupEndReason {
    StartingResourceDepotKilled,
    StartingResourceDepotsDestroyed,
    TickCap,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMatchupWinner {
    pub player_id: u32,
    pub profile: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMatchupStartingResourceDepotResult {
    pub player_id: u32,
    pub profile: String,
    pub entity_id: u32,
    pub alive: bool,
    pub death_tick: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMatchupPlayerResult {
    pub player_id: u32,
    pub profile: String,
    pub alive: bool,
    pub army_value: u32,
    pub building_value: u32,
    pub worker_count: u32,
    pub command_count: usize,
    pub attack_command_count: usize,
    pub damage_dealt_events: usize,
    pub death_count: usize,
    pub first_attack_command_tick: Option<u32>,
    pub first_rifleman_attack_command_tick: Option<u32>,
    pub first_scout_car_tick: Option<u32>,
    pub first_scout_car_harass_command_tick: Option<u32>,
    pub first_expansion_resource_depot_planned_tick: Option<u32>,
    pub first_expansion_resource_depot_completed_tick: Option<u32>,
    pub first_tank_tick: Option<u32>,
    pub final_counts: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMatchupTraceEntry {
    pub tick: u32,
    pub player_id: u32,
    pub profile: String,
    pub lines: Vec<String>,
}

#[derive(Debug, Clone)]
struct StartingResourceDepotObjective {
    centres: Vec<StartingResourceDepotState>,
}

#[derive(Debug, Clone)]
struct StartingResourceDepotState {
    player_id: u32,
    profile: String,
    entity_id: u32,
    death_tick: Option<u32>,
}

impl StartingResourceDepotObjective {
    fn capture(game: &Game, start: &StartPayload, players: &[PlayerInit]) -> Result<Self, String> {
        let viewer = players
            .first()
            .map(|player| player.id)
            .ok_or_else(|| "profile matchup requires at least one player".to_string())?;
        let snapshot = game.snapshot_full_for(viewer);
        let mut centres = Vec::with_capacity(players.len());
        for player in players {
            let start_player = start
                .players
                .iter()
                .find(|start_player| start_player.id == player.id)
                .ok_or_else(|| format!("missing start payload row for player {}", player.id))?;
            let tile_size = start.map.tile_size as f32;
            let start_x = start_player.start_tile_x as f32 * tile_size + tile_size * 0.5;
            let start_y = start_player.start_tile_y as f32 * tile_size + tile_size * 0.5;
            let centre = snapshot
                .entities
                .iter()
                .filter(|entity| {
                    entity.owner == player.id
                        && entity.kind == kinds::RESOURCE_DEPOT
                        && entity.build_progress.is_none()
                        && entity.hp > 0
                })
                .min_by(|a, b| {
                    distance_sq(a.x, a.y, start_x, start_y)
                        .total_cmp(&distance_sq(b.x, b.y, start_x, start_y))
                })
                .ok_or_else(|| {
                    format!(
                        "missing completed starting Resource Depot for player {}",
                        player.id
                    )
                })?;
            centres.push(StartingResourceDepotState {
                player_id: player.id,
                profile: player.name.clone(),
                entity_id: centre.id,
                death_tick: None,
            });
        }
        Ok(Self { centres })
    }

    fn alive_player_ids(&self) -> Vec<u32> {
        self.centres
            .iter()
            .filter(|centre| centre.death_tick.is_none())
            .map(|centre| centre.player_id)
            .collect()
    }

    fn observe_snapshot(&mut self, tick: u32, snapshot: &Snapshot) -> bool {
        let mut changed = false;
        for centre in self
            .centres
            .iter_mut()
            .filter(|centre| centre.death_tick.is_none())
        {
            let alive = snapshot.entities.iter().any(|entity| {
                entity.id == centre.entity_id
                    && entity.owner == centre.player_id
                    && entity.kind == kinds::RESOURCE_DEPOT
                    && entity.hp > 0
            });
            if !alive {
                centre.death_tick = Some(tick);
                changed = true;
            }
        }
        changed
    }

    fn winner(&self) -> Option<ProfileMatchupWinner> {
        let alive = self
            .centres
            .iter()
            .filter(|centre| centre.death_tick.is_none())
            .collect::<Vec<_>>();
        let destroyed = self
            .centres
            .iter()
            .filter(|centre| centre.death_tick.is_some())
            .count();
        if alive.len() == 1 && destroyed == self.centres.len().saturating_sub(1) {
            let centre = alive[0];
            Some(ProfileMatchupWinner {
                player_id: centre.player_id,
                profile: centre.profile.clone(),
            })
        } else {
            None
        }
    }

    fn end_reason(&self) -> ProfileMatchupEndReason {
        let destroyed = self
            .centres
            .iter()
            .filter(|centre| centre.death_tick.is_some())
            .count();
        if destroyed == 0 {
            ProfileMatchupEndReason::TickCap
        } else if destroyed == self.centres.len() {
            ProfileMatchupEndReason::StartingResourceDepotsDestroyed
        } else {
            ProfileMatchupEndReason::StartingResourceDepotKilled
        }
    }

    fn results(&self) -> Vec<ProfileMatchupStartingResourceDepotResult> {
        self.centres
            .iter()
            .map(|centre| ProfileMatchupStartingResourceDepotResult {
                player_id: centre.player_id,
                profile: centre.profile.clone(),
                entity_id: centre.entity_id,
                alive: centre.death_tick.is_none(),
                death_tick: centre.death_tick,
            })
            .collect()
    }
}

fn distance_sq(ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let dx = ax - bx;
    let dy = ay - by;
    dx * dx + dy * dy
}

pub fn available_profile_ids() -> Vec<&'static str> {
    required_profiles()
        .into_iter()
        .map(|profile| profile.id)
        .chain([
            crate::rush::RUSH_AI_ID,
            crate::eco::ECO_AI_ID,
            crate::jeffs_cult::JEFFS_CULT_ID,
        ])
        .chain(crate::compositions::COMPOSITIONS.iter().map(|c| c.id))
        .collect()
}

pub fn canonical_profile_id(input: &str) -> Option<&'static str> {
    match input {
        "ai" | "default" => Some(DEFAULT_LIVE_PROFILE_ID),
        crate::rush::RUSH_AI_ID => Some(crate::rush::RUSH_AI_ID),
        crate::eco::ECO_AI_ID => Some(crate::eco::ECO_AI_ID),
        crate::jeffs_cult::JEFFS_CULT_ID => Some(crate::jeffs_cult::JEFFS_CULT_ID),
        id => crate::compositions::composition_by_id(id)
            .map(|c| c.id)
            .or_else(|| profile_by_id(id).map(|profile| profile.id)),
    }
}

pub fn run_profile_matchup_result(
    options: ProfileMatchupOptions,
) -> Result<ProfileMatchupResult, String> {
    let profile_a = canonical_profile_id(&options.profile_a)
        .ok_or_else(|| format!("unknown profile: {}", options.profile_a))?;
    let profile_b = canonical_profile_id(&options.profile_b)
        .ok_or_else(|| format!("unknown profile: {}", options.profile_b))?;
    if options.max_ticks == 0 {
        return Err("max ticks must be greater than zero".to_string());
    }
    if let Some(name) = &options.save_replay_name {
        if !is_safe_artifact_name(name) {
            return Err(format!("unsafe replay artifact name: {name}"));
        }
    }

    // Each side plays its profile's faction: Kriegsia unless the profile is locked.
    let players = vec![
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: live_profile_faction_id(profile_a).to_string(),
            name: profile_a.to_string(),
            color: "#4cc9f0".to_string(),
            is_ai: true,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: live_profile_faction_id(profile_b).to_string(),
            name: profile_b.to_string(),
            color: "#f72585".to_string(),
            is_ai: true,
        },
    ];
    let map_name = options.map_name.unwrap_or_else(|| "Chokes".to_string());
    let player_slots: Vec<(u32, u32)> = players
        .iter()
        .map(|player| (player.id, player.team_id))
        .collect();
    let map = Map::load_for_players(&map_name, &player_slots, options.seed)?;
    let map_metadata = Map::metadata_for_name(&map_name)?;
    let mut game = Game::new_with_random_ai_profiles_and_map_metadata(
        &players,
        options.seed,
        map,
        map_metadata,
    );
    let replay_start = ReplayStartComposition::capture(&game, server_build_sha())?;
    let start = game.start_payload();
    let mut objective = StartingResourceDepotObjective::capture(&game, &start, &players)?;
    let mut controllers = vec![
        AiController::with_profile_id(1, profile_a),
        AiController::with_profile_id(2, profile_b),
    ];
    let mut event_log = Vec::new();
    let mut first_damage_tick = None;
    let mut attack_events = 0usize;
    let mut death_events = 0usize;
    let mut scorecard = ScorecardCollector::default();
    let mut ai_trace_tail = Vec::new();
    let mut chat_log = Vec::new();
    let mut recorded_rules: Vec<crate::RecordedRuleState> = Vec::new();

    while game.tick_count() < options.max_ticks {
        let tick = game.tick_count();
        let report = CanonicalAiTickDriver::run_with_report(
            &mut game,
            &mut controllers,
            AiAlivePolicy::StartingPrimaryBase,
        );
        for controller in &mut controllers {
            append_matchup_chat(&mut chat_log, controller.take_chat_messages());
        }
        if options.save_replay_name.is_some() {
            for controller in &controllers {
                if let Some(state) = controller.recorded_rule_state(tick) {
                    let changed = recorded_rules
                        .iter()
                        .rev()
                        .find(|old| old.player_id == state.player_id)
                        .is_none_or(|old| {
                            let mut current = state.clone();
                            current.tick = old.tick;
                            current != *old
                        });
                    if changed {
                        if recorded_rules.len() >= 100_000 {
                            return Err(
                                "AI diagnostics timeline exceeded 100000 state changes".into()
                            );
                        }
                        recorded_rules.push(state);
                    }
                }
            }
        }

        for controller in report.controllers {
            let AiControllerTickInvocation::Invoked {
                snapshot,
                emitted_commands,
                decision_trace,
                ..
            } = controller.invocation
            else {
                continue;
            };
            scorecard.observe_snapshot(tick, controller.player_id, &snapshot);
            for command in &emitted_commands {
                scorecard.observe_command(tick, controller.player_id, command, &snapshot);
            }
            if let Some(trace) = decision_trace {
                ai_trace_tail.push(ProfileMatchupTraceEntry {
                    tick,
                    player_id: controller.player_id,
                    profile: controller.profile_id.to_string(),
                    lines: trace.lines,
                });
                if ai_trace_tail.len() > PROFILE_MATCHUP_TRACE_TAIL {
                    ai_trace_tail.remove(0);
                }
            }
        }

        scorecard.observe_full_snapshot(&game.snapshot_full_for(players[0].id));
        let tick_events = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| game.tick()))
            .map_err(|payload| {
                format!(
                    "Game::tick panicked during profile matchup: {}",
                    panic_payload_to_string(&payload)
                )
            })?;
        let event_tick = game.tick_count();
        for player in &players {
            let snapshot = game.snapshot_for(player.id);
            scorecard.observe_snapshot(event_tick, player.id, &snapshot);
        }
        let full_snapshot = game.snapshot_full_for(players[0].id);
        for (player_id, events) in tick_events {
            for event in events {
                match &event {
                    Event::Attack { .. } => {
                        first_damage_tick.get_or_insert(event_tick);
                        attack_events += 1;
                    }
                    Event::Death { .. } => {
                        death_events += 1;
                    }
                    _ => {}
                }
                scorecard.observe_event(&event, &full_snapshot);
                event_log.push(EventLogEntry {
                    tick: event_tick,
                    player_id,
                    event,
                });
            }
        }
        if objective.observe_snapshot(event_tick, &full_snapshot) {
            break;
        }
    }

    let replay_verified = if options.verify_replay {
        // Verify the actual captured map/checkpoint, not replay_commands' default map.
        let artifact = replay_start.finalize(&game, None, game.scores());
        let map = Map::load_for_players(&map_name, &player_slots, options.seed)?;
        let metadata = Map::metadata_for_name(&map_name)?;
        let mut replay = artifact
            .restore_start_game(map, metadata)
            .map_err(|e| e.to_string())?;
        let mut commands = artifact.command_log.iter().peekable();
        let mut replay_events = Vec::new();
        for tick in 1..=game.tick_count() {
            while commands.peek().is_some_and(|entry| entry.tick == tick) {
                if let Some(entry) = commands.next() {
                    replay.enqueue(
                        entry.player_id,
                        rts_sim::game::command::SimCommand::from_protocol(entry.command.clone()),
                    );
                }
            }
            for (player_id, events) in replay.tick() {
                replay_events.extend(events.into_iter().map(|event| EventLogEntry {
                    tick,
                    player_id,
                    event,
                }));
            }
        }
        let live = live_outcome_for(&game, &players, &event_log);
        let replay = live_outcome_for(&replay, &players, &replay_events);
        if replay != live {
            return Err(format!(
                "checkpoint replay determinism failed: {}",
                first_replay_diff(&live, &replay)
            ));
        }
        true
    } else {
        false
    };

    let winner = objective.winner();
    let replay_artifact = match &options.save_replay_name {
        Some(name) => Some(
            write_replay_artifact(
                name,
                options.replay_dir.as_ref(),
                &replay_start,
                &game,
                winner.as_ref().map(|w| w.player_id),
                &chat_log,
            )?
            .display()
            .to_string(),
        ),
        None => None,
    };

    if let (Some(name), Some(directory)) = (&options.save_replay_name, &replay_artifact) {
        let mut profiles = Vec::new();
        for (player_id, profile) in [(1, profile_a), (2, profile_b)] {
            if profile == crate::eco::ECO_AI_ID {
                profiles.push(crate::recorded_diagnostics::eco_profile(player_id)?);
            }
        }
        let sidecar = crate::recorded_diagnostics::RecordedRuleTimeline {
            schema_version: 1,
            replay_artifact: name,
            seed: options.seed,
            final_tick: game.tick_count(),
            profiles,
            timeline: &recorded_rules,
        };
        let json = serde_json::to_vec(&sidecar).map_err(|error| error.to_string())?;
        if json.len() > 16 * 1024 * 1024 {
            return Err("AI diagnostics sidecar exceeded 16 MiB".into());
        }
        fs::write(PathBuf::from(directory).join("ai-diagnostics.json"), json)
            .map_err(|error| error.to_string())?;
    }

    let alive = objective.alive_player_ids();
    let end_reason = objective.end_reason();
    let starting_resource_depots = objective.results();
    let final_counts = final_unit_counts(&game, &players);
    let final_values = final_material_values(&game, &players);
    let command_stats = command_stats_by_player(game.command_log());
    let final_worker_counts = final_counts
        .iter()
        .map(|(player_id, counts)| {
            (
                *player_id,
                counts.get(kinds::WORKER).copied().unwrap_or_default(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let players = players
        .iter()
        .map(|player| {
            let stats = command_stats.get(&player.id);
            let values = final_values.get(&player.id).copied().unwrap_or_default();
            let score = scorecard
                .players
                .get(&player.id)
                .cloned()
                .unwrap_or_default();
            ProfileMatchupPlayerResult {
                player_id: player.id,
                profile: if player.id == 1 {
                    profile_a.to_string()
                } else {
                    profile_b.to_string()
                },
                alive: alive.contains(&player.id),
                army_value: values.army,
                building_value: values.buildings,
                worker_count: final_worker_counts
                    .get(&player.id)
                    .copied()
                    .unwrap_or_default(),
                command_count: stats.map(|s| s.command_count).unwrap_or_default(),
                attack_command_count: stats.map(|s| s.attack_command_count).unwrap_or_default(),
                damage_dealt_events: score.damage_dealt_events,
                death_count: score.death_count,
                first_attack_command_tick: stats.and_then(|s| s.first_attack_command_tick),
                first_rifleman_attack_command_tick: score.first_rifleman_attack_command_tick,
                first_scout_car_tick: score.first_scout_car_tick,
                first_scout_car_harass_command_tick: score.first_scout_car_harass_command_tick,
                first_expansion_resource_depot_planned_tick: score
                    .first_expansion_resource_depot_planned_tick,
                first_expansion_resource_depot_completed_tick: score
                    .first_expansion_resource_depot_completed_tick,
                first_tank_tick: score.first_tank_tick,
                final_counts: final_counts.get(&player.id).cloned().unwrap_or_default(),
            }
        })
        .collect();

    Ok(ProfileMatchupResult {
        map_name,
        profile_a: profile_a.to_string(),
        profile_b: profile_b.to_string(),
        seed: options.seed,
        max_ticks: options.max_ticks,
        ticks: game.tick_count(),
        end_reason,
        winner,
        starting_resource_depots,
        players,
        first_damage_tick,
        attack_events,
        death_events,
        event_count: event_log.len(),
        replay_verified,
        replay_artifact,
        ai_trace_tail,
    })
}

#[derive(Default)]
struct CommandStats {
    command_count: usize,
    attack_command_count: usize,
    first_attack_command_tick: Option<u32>,
}

fn command_stats_by_player(commands: &[CommandLogEntry]) -> BTreeMap<u32, CommandStats> {
    let mut stats: BTreeMap<u32, CommandStats> = BTreeMap::new();
    for entry in commands {
        let player = stats.entry(entry.player_id).or_default();
        player.command_count += 1;
        match &entry.command {
            WireCommand::AttackMove { .. }
            | WireCommand::ClearObstacleArea { .. }
            | WireCommand::Attack { .. }
            | WireCommand::FormationMove {
                attack_move: true, ..
            } => {
                player.attack_command_count += 1;
                player.first_attack_command_tick.get_or_insert(entry.tick);
            }
            WireCommand::Move { .. }
            | WireCommand::FormationMove {
                attack_move: false, ..
            }
            | WireCommand::PointTanks { .. }
            | WireCommand::SetupAntiTankGuns { .. }
            | WireCommand::TearDownAntiTankGuns { .. }
            | WireCommand::Charge { .. }
            | WireCommand::VectorField { .. }
            | WireCommand::UseAbility { .. }
            | WireCommand::ArtilleryFire { .. }
            | WireCommand::RecastAbility { .. }
            | WireCommand::SetAutocast { .. }
            | WireCommand::Gather { .. }
            | WireCommand::Build { .. }
            | WireCommand::Repair { .. }
            | WireCommand::Deconstruct { .. }
            | WireCommand::Train { .. }
            | WireCommand::AdjustProductionRepeat { .. }
            | WireCommand::SetAutoBuildSettings { .. }
            | WireCommand::Research { .. }
            | WireCommand::Cancel { .. }
            | WireCommand::Stop { .. }
            | WireCommand::HoldPosition { .. }
            | WireCommand::SetRally { .. } => {}
        }
    }
    stats
}

#[derive(Clone, Default)]
struct PlayerScorecard {
    first_rifleman_attack_command_tick: Option<u32>,
    first_scout_car_tick: Option<u32>,
    first_scout_car_harass_command_tick: Option<u32>,
    first_expansion_resource_depot_planned_tick: Option<u32>,
    first_expansion_resource_depot_completed_tick: Option<u32>,
    first_tank_tick: Option<u32>,
    damage_dealt_events: usize,
    death_count: usize,
}

#[derive(Default)]
struct ScorecardCollector {
    players: BTreeMap<u32, PlayerScorecard>,
    entity_owners: BTreeMap<u32, u32>,
    counted_deaths: BTreeSet<u32>,
}

impl ScorecardCollector {
    fn observe_full_snapshot(&mut self, snapshot: &Snapshot) {
        for entity in &snapshot.entities {
            self.entity_owners.insert(entity.id, entity.owner);
        }
    }

    fn observe_snapshot(&mut self, tick: u32, player_id: u32, snapshot: &Snapshot) {
        let score = self.players.entry(player_id).or_default();
        let complete_resource_depots = snapshot
            .entities
            .iter()
            .filter(|entity| {
                entity.owner == player_id
                    && entity.kind == kinds::RESOURCE_DEPOT
                    && entity.build_progress.is_none()
            })
            .count();
        if complete_resource_depots >= 2 {
            score
                .first_expansion_resource_depot_completed_tick
                .get_or_insert(tick);
        }
        if snapshot
            .entities
            .iter()
            .any(|entity| entity.owner == player_id && entity.kind == kinds::SCOUT_CAR)
        {
            score.first_scout_car_tick.get_or_insert(tick);
        }
        if snapshot
            .entities
            .iter()
            .any(|entity| entity.owner == player_id && entity.kind == kinds::TANK)
        {
            score.first_tank_tick.get_or_insert(tick);
        }
    }

    fn observe_command(
        &mut self,
        tick: u32,
        player_id: u32,
        command: &rts_sim::game::command::SimCommand,
        snapshot: &Snapshot,
    ) {
        let score = self.players.entry(player_id).or_default();
        if matches!(
            command,
            rts_sim::game::command::SimCommand::Build {
                building: EntityKind::ResourceDepot,
                ..
            }
        ) && snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == player_id && entity.kind == kinds::RESOURCE_DEPOT)
            .count()
            >= 1
        {
            score
                .first_expansion_resource_depot_planned_tick
                .get_or_insert(tick);
        }

        let Some(units) = command_units(command) else {
            return;
        };
        let unit_kinds = units
            .iter()
            .filter_map(|unit_id| {
                snapshot
                    .entities
                    .iter()
                    .find(|entity| entity.id == *unit_id && entity.owner == player_id)
                    .and_then(|entity| entity.kind.parse::<EntityKind>().ok())
            })
            .collect::<Vec<_>>();
        if is_attack_command(command) && unit_kinds.contains(&EntityKind::Rifleman) {
            score.first_rifleman_attack_command_tick.get_or_insert(tick);
        }
        if is_harass_command(command) && unit_kinds.contains(&EntityKind::ScoutCar) {
            score
                .first_scout_car_harass_command_tick
                .get_or_insert(tick);
        }
    }

    fn observe_event(&mut self, event: &Event, full_snapshot: &Snapshot) {
        match event {
            Event::Attack { from, .. } => {
                if let Some(attacker) = full_snapshot
                    .entities
                    .iter()
                    .find(|entity| entity.id == *from)
                {
                    self.players
                        .entry(attacker.owner)
                        .or_default()
                        .damage_dealt_events += 1;
                }
            }
            Event::Death { id, .. } if self.counted_deaths.insert(*id) => {
                if let Some(owner) = self.entity_owners.get(id).copied() {
                    self.players.entry(owner).or_default().death_count += 1;
                }
            }
            _ => {}
        }
    }
}

fn command_units(command: &rts_sim::game::command::SimCommand) -> Option<&[u32]> {
    match command {
        rts_sim::game::command::SimCommand::Move { units, .. }
        | rts_sim::game::command::SimCommand::FormationMove { units, .. }
        | rts_sim::game::command::SimCommand::AttackMove { units, .. }
        | rts_sim::game::command::SimCommand::ClearObstacleArea { units, .. }
        | rts_sim::game::command::SimCommand::Attack { units, .. }
        | rts_sim::game::command::SimCommand::AttackTankTrapCluster { units, .. }
        | rts_sim::game::command::SimCommand::PointTanks { units, .. }
        | rts_sim::game::command::SimCommand::SetupAntiTankGuns { units, .. }
        | rts_sim::game::command::SimCommand::TearDownAntiTankGuns { units }
        | rts_sim::game::command::SimCommand::VectorField { units, .. }
        | rts_sim::game::command::SimCommand::UseAbility { units, .. }
        | rts_sim::game::command::SimCommand::ArtilleryFire { units, .. }
        | rts_sim::game::command::SimCommand::RecastAbility { units, .. }
        | rts_sim::game::command::SimCommand::SetAutoRepair { units, .. }
        | rts_sim::game::command::SimCommand::SetAutocast { units, .. }
        | rts_sim::game::command::SimCommand::Gather { units, .. }
        | rts_sim::game::command::SimCommand::Stop { units }
        | rts_sim::game::command::SimCommand::HoldPosition { units, .. } => Some(units),
        rts_sim::game::command::SimCommand::Build { units, .. }
        | rts_sim::game::command::SimCommand::Repair { units, .. }
        | rts_sim::game::command::SimCommand::Deconstruct { units, .. } => Some(units),
        rts_sim::game::command::SimCommand::Train { .. }
        | rts_sim::game::command::SimCommand::AdjustProductionRepeat { .. }
        | rts_sim::game::command::SimCommand::SetAutoBuildSettings { .. }
        | rts_sim::game::command::SimCommand::Research { .. }
        | rts_sim::game::command::SimCommand::Cancel { .. }
        | rts_sim::game::command::SimCommand::SetRally { .. }
        | rts_sim::game::command::SimCommand::Rejected { .. } => None,
    }
}

fn is_attack_command(command: &rts_sim::game::command::SimCommand) -> bool {
    matches!(
        command,
        rts_sim::game::command::SimCommand::AttackMove { .. }
            | rts_sim::game::command::SimCommand::ClearObstacleArea { .. }
            | rts_sim::game::command::SimCommand::Attack { .. }
            | rts_sim::game::command::SimCommand::AttackTankTrapCluster { .. }
            | rts_sim::game::command::SimCommand::FormationMove {
                attack_move: true,
                ..
            }
    )
}

fn is_harass_command(command: &rts_sim::game::command::SimCommand) -> bool {
    matches!(
        command,
        rts_sim::game::command::SimCommand::Move { .. }
            | rts_sim::game::command::SimCommand::FormationMove {
                attack_move: false,
                ..
            }
    )
}

fn append_matchup_chat(
    log: &mut Vec<rts_sim::game::replay::ChatLogEntry>,
    entries: impl IntoIterator<Item = rts_sim::game::replay::ChatLogEntry>,
) {
    let remaining = rts_protocol::MAX_REPLAY_CHAT_ENTRIES.saturating_sub(log.len());
    log.extend(entries.into_iter().take(remaining));
}

fn write_replay_artifact(
    name: &str,
    replay_dir: Option<&PathBuf>,
    replay_start: &ReplayStartComposition,
    game: &Game,
    winner_id: Option<u32>,
    chat_log: &[rts_sim::game::replay::ChatLogEntry],
) -> Result<PathBuf, String> {
    let dir = replay_dir
        .cloned()
        .unwrap_or_else(|| {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("target")
                .join(SELFPLAY_ARTIFACT_DIR)
        })
        .join(name);
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let mut artifact = replay_start.finalize(game, winner_id, game.scores());
    append_matchup_chat(&mut artifact.chat_log, chat_log.iter().cloned());
    let json = serde_json::to_vec_pretty(&artifact).map_err(|err| err.to_string())?;
    fs::write(dir.join("replay.json"), json).map_err(|err| err.to_string())?;
    Ok(dir)
}

fn panic_payload_to_string(payload: &Box<dyn std::any::Any + Send>) -> String {
    if let Some(s) = payload.downcast_ref::<&'static str>() {
        s.to_string()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "panic without string payload".to_string()
    }
}

pub fn is_safe_artifact_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn replay_outcome_for(
    game: &Game,
    players: &[PlayerInit],
) -> Result<ReplayOutcome, SelfPlayFailure> {
    replay_commands(
        players,
        game.command_log(),
        game.tick_count(),
        game.seed(),
        game.starting_loadouts(),
    )
    .map_err(|e| SelfPlayFailure::new(format!("replay failed: {e}")))
}

fn live_outcome_for(
    game: &Game,
    players: &[PlayerInit],
    events: &[EventLogEntry],
) -> ReplayOutcome {
    ReplayOutcome {
        ticks: game.tick_count(),
        events: events.to_vec(),
        final_snapshots: players
            .iter()
            .map(|p| PlayerSnapshot {
                player_id: p.id,
                snapshot: game.snapshot_for(p.id),
            })
            .collect(),
    }
}

pub fn assert_replay_matches_live(
    game: &Game,
    players: &[PlayerInit],
    events: &[EventLogEntry],
) -> Result<(), SelfPlayFailure> {
    let live = live_outcome_for(game, players, events);
    let replay = replay_outcome_for(game, players)?;
    if replay != live {
        return Err(SelfPlayFailure::new(format!(
            "deterministic replay diverged from the live command-log run: {}",
            first_replay_diff(&live, &replay)
        )));
    }
    Ok(())
}

fn first_replay_diff(live: &ReplayOutcome, replay: &ReplayOutcome) -> String {
    if live.ticks != replay.ticks {
        return format!("ticks live={} replay={}", live.ticks, replay.ticks);
    }
    if live.events != replay.events {
        for (idx, (live_event, replay_event)) in live.events.iter().zip(&replay.events).enumerate()
        {
            if live_event != replay_event {
                return format!("event {idx} differs: live={live_event:?} replay={replay_event:?}");
            }
        }
        return format!(
            "events live={} replay={}",
            live.events.len(),
            replay.events.len()
        );
    }
    for (live_view, replay_view) in live.final_snapshots.iter().zip(&replay.final_snapshots) {
        if live_view.player_id != replay_view.player_id {
            return format!(
                "snapshot player order live={} replay={}",
                live_view.player_id, replay_view.player_id
            );
        }
        if live_view.snapshot != replay_view.snapshot {
            return format!(
                "snapshot mismatch for player {}: live_entities={} replay_entities={} live_resources={}/{} replay_resources={}/{} live_supply={}/{} replay_supply={}/{}",
                live_view.player_id,
                live_view.snapshot.entities.len(),
                replay_view.snapshot.entities.len(),
                live_view.snapshot.steel,
                live_view.snapshot.oil,
                replay_view.snapshot.steel,
                replay_view.snapshot.oil,
                live_view.snapshot.supply_used,
                live_view.snapshot.supply_cap,
                replay_view.snapshot.supply_used,
                replay_view.snapshot.supply_cap
            );
        }
    }
    format!(
        "snapshot counts live={} replay={}",
        live.final_snapshots.len(),
        replay.final_snapshots.len()
    )
}

fn final_unit_counts(game: &Game, players: &[PlayerInit]) -> BTreeMap<u32, BTreeMap<String, u32>> {
    let viewer = players.first().map(|p| p.id).unwrap_or(0);
    let snapshot = game.snapshot_full_for(viewer);
    let player_ids: BTreeSet<u32> = players.iter().map(|p| p.id).collect();
    let mut counts: BTreeMap<u32, BTreeMap<String, u32>> = BTreeMap::new();
    for entity in snapshot
        .entities
        .iter()
        .filter(|entity| player_ids.contains(&entity.owner))
    {
        *counts
            .entry(entity.owner)
            .or_default()
            .entry(entity.kind.clone())
            .or_default() += 1;
    }
    counts
}

#[derive(Clone, Copy, Default)]
struct MaterialValues {
    army: u32,
    buildings: u32,
}

fn final_material_values(game: &Game, players: &[PlayerInit]) -> BTreeMap<u32, MaterialValues> {
    let viewer = players.first().map(|p| p.id).unwrap_or(0);
    let snapshot = game.snapshot_full_for(viewer);
    let player_ids: BTreeSet<u32> = players.iter().map(|p| p.id).collect();
    let mut values: BTreeMap<u32, MaterialValues> = BTreeMap::new();
    for entity in snapshot
        .entities
        .iter()
        .filter(|entity| player_ids.contains(&entity.owner))
    {
        let Ok(kind) = entity.kind.parse() else {
            continue;
        };
        let (steel, oil) = rts_rules::economy::cost(kind);
        let value = steel.saturating_add(oil);
        let entry = values.entry(entity.owner).or_default();
        if kind.is_unit() {
            entry.army = entry.army.saturating_add(value);
        } else if kind.is_building() {
            entry.buildings = entry.buildings.saturating_add(value);
        }
    }
    values
}

#[cfg(test)]
mod tests {
    use super::{
        available_profile_ids, canonical_profile_id, command_stats_by_player,
        run_profile_matchup_result, ProfileMatchupOptions, ScorecardCollector,
    };
    use crate::ai_core::profiles::{AI_2_1_ID, AI_TURTLE_ID};
    use crate::DEFAULT_LIVE_PROFILE_ID;
    use rts_sim::game::command::SimCommand;
    use rts_sim::game::entity::EntityKind;
    use rts_sim::game::replay::CommandLogEntry;
    use rts_sim::game::{Game, PlayerInit};
    use rts_sim::protocol::kinds;
    use rts_sim::protocol::{
        Command, EntityView, Event, FormationPoint, Snapshot, SnapshotNetStatus,
    };

    #[test]
    fn canonical_profiles_are_the_only_selectable_profiles() {
        assert_eq!(canonical_profile_id("ai"), Some(DEFAULT_LIVE_PROFILE_ID));
        assert_eq!(
            canonical_profile_id("default"),
            Some(DEFAULT_LIVE_PROFILE_ID)
        );
        assert_eq!(
            available_profile_ids(),
            vec![
                AI_2_1_ID,
                "jeffs_ai",
                AI_TURTLE_ID,
                "pressure_ai",
                "rush_ai",
                "eco_ai",
                "jeffs_cult",
                "ai_2_3"
            ]
        );
        assert_eq!(canonical_profile_id("jeffs_cult"), Some("jeffs_cult"));
        assert_eq!(canonical_profile_id(AI_2_1_ID), Some(AI_2_1_ID));
        assert_eq!(canonical_profile_id(AI_TURTLE_ID), Some(AI_TURTLE_ID));
        assert_eq!(canonical_profile_id("unsupported_profile"), None);
    }

    #[test]
    fn scorecard_collector_records_phase_one_fields() {
        let mut collector = ScorecardCollector::default();
        let snapshot = snapshot(vec![
            entity(1, 1, kinds::WORKER),
            entity(2, 1, kinds::RIFLEMAN),
            entity(3, 1, kinds::SCOUT_CAR),
            entity(4, 1, kinds::TANK),
            entity(5, 1, kinds::RESOURCE_DEPOT),
            entity(6, 1, kinds::RESOURCE_DEPOT),
        ]);

        collector.observe_snapshot(100, 1, &snapshot);
        collector.observe_command(
            110,
            1,
            &SimCommand::FormationMove {
                units: vec![2],
                points: vec![(400.0, 500.0), (500.0, 500.0)],
                attack_move: true,
                queued: false,
            },
            &snapshot,
        );
        collector.observe_command(
            120,
            1,
            &SimCommand::AttackMove {
                units: vec![3],
                x: 600.0,
                y: 600.0,
                queued: false,
            },
            &snapshot,
        );
        collector.observe_command(
            125,
            1,
            &SimCommand::FormationMove {
                units: vec![3],
                points: vec![(500.0, 600.0), (600.0, 600.0)],
                attack_move: false,
                queued: false,
            },
            &snapshot,
        );
        collector.observe_command(
            130,
            1,
            &SimCommand::Build {
                units: vec![1],
                building: EntityKind::ResourceDepot,
                tile_x: 20,
                tile_y: 20,
                queued: false,
            },
            &snapshot,
        );
        collector.observe_full_snapshot(&snapshot);
        collector.observe_event(
            &Event::Attack {
                from: 2,
                to: 99,
                reveal: None,
                to_pos: None,
                shot_origin: None,
                weapon_kind: None,
            },
            &snapshot,
        );
        collector.observe_event(
            &Event::Death {
                quiet_wreck: false,
                id: 2,
                x: 0.0,
                y: 0.0,
                kind: kinds::RIFLEMAN.to_string(),
            },
            &snapshot,
        );
        collector.observe_event(
            &Event::Death {
                quiet_wreck: false,
                id: 2,
                x: 0.0,
                y: 0.0,
                kind: kinds::RIFLEMAN.to_string(),
            },
            &snapshot,
        );

        let score = collector.players.get(&1).expect("player scorecard");
        assert_eq!(score.first_scout_car_tick, Some(100));
        assert_eq!(score.first_tank_tick, Some(100));
        assert_eq!(
            score.first_expansion_resource_depot_completed_tick,
            Some(100)
        );
        assert_eq!(score.first_rifleman_attack_command_tick, Some(110));
        assert_eq!(score.first_scout_car_harass_command_tick, Some(125));
        assert_eq!(score.first_expansion_resource_depot_planned_tick, Some(130));
        assert_eq!(score.damage_dealt_events, 1);
        assert_eq!(score.death_count, 1);
    }

    #[test]
    fn attack_formation_counts_as_an_attack_command() {
        let commands = vec![CommandLogEntry {
            tick: 42,
            player_id: 1,
            command: Command::FormationMove {
                units: vec![7],
                points: vec![
                    FormationPoint { x: 100.0, y: 100.0 },
                    FormationPoint { x: 200.0, y: 100.0 },
                ],
                attack_move: true,
                queued: false,
            },
        }];

        let stats = command_stats_by_player(&commands);
        let player = stats.get(&1).expect("player command stats");
        assert_eq!(player.attack_command_count, 1);
        assert_eq!(player.first_attack_command_tick, Some(42));
    }

    #[test]
    fn pressure_matchup_verifies_the_classic_checkpoint_instead_of_the_default_map() {
        let result = run_profile_matchup_result(ProfileMatchupOptions {
            profile_a: "pressure_ai".to_string(),
            profile_b: "jeffs_ai".to_string(),
            seed: 0,
            max_ticks: 1000,
            verify_replay: true,
            save_replay_name: None,
            replay_dir: None,
            map_name: Some("Classic".to_string()),
        })
        .expect("Classic command log must replay on its captured map");
        assert!(result.replay_verified);
        assert_eq!(result.map_name, "Classic");
    }

    #[test]
    fn jeffs_cult_opens_with_disciples_and_replays_exactly() {
        let result = run_profile_matchup_result(ProfileMatchupOptions {
            profile_a: "jeffs_cult".to_string(),
            profile_b: "eco_ai".to_string(),
            seed: 3,
            // Check the opening and early expansion after 1:45.
            max_ticks: 3_150,
            verify_replay: true,
            save_replay_name: None,
            replay_dir: None,
            map_name: Some("Classic".to_string()),
        })
        .expect("a Cultivator matchup runs and replays");
        assert!(result.replay_verified);

        let count = |player: usize, kind: &str| {
            result.players[player]
                .final_counts
                .get(kind)
                .copied()
                .unwrap_or(0)
        };
        assert_eq!(result.players[0].profile, "jeffs_cult");
        // Cultivators, not Kriegsia: no Riflemen. Eco keeps Kriegsia's.
        assert_eq!(count(0, "rifleman"), 0);
        assert!(count(1, "rifleman") > 0);
        // Portals repeat Disciples. Combat determines whether a specialist has arrived.
        assert!(count(0, "portal") >= 1);
        assert_eq!(count(0, "three_dao_pavilion"), 0);
        assert_eq!(count(0, "tournament_grounds"), 0);
        assert_eq!(count(0, "technique_library"), 1);
        assert!(count(0, "warrior") > 2);
        let specialists = count(0, "magic_adept") + count(0, "wind_adept") + count(0, "war_adept");
        assert!(specialists <= 1);
        // Extractors are switched on, so the Nexus adds to its 6 mines and 1 pump.
        assert!(count(0, "steel_mine") + count(0, "pump_jack") > 7);
    }

    #[test]
    fn profile_matchup_result_includes_ai_trace_tail() {
        let result = run_profile_matchup_result(ProfileMatchupOptions {
            profile_a: AI_2_1_ID.to_string(),
            profile_b: AI_TURTLE_ID.to_string(),
            seed: 7,
            max_ticks: 12,
            verify_replay: false,
            save_replay_name: None,
            replay_dir: None,
            map_name: None,
        })
        .expect("short profile matchup should run");

        assert!(!result.ai_trace_tail.is_empty());
        assert!(result.ai_trace_tail.len() <= super::PROFILE_MATCHUP_TRACE_TAIL);
        assert_eq!(result.end_reason, super::ProfileMatchupEndReason::TickCap);
        assert!(result.winner.is_none());
        assert_eq!(result.starting_resource_depots.len(), 2);
        assert!(result
            .starting_resource_depots
            .iter()
            .all(|centre| centre.alive && centre.death_tick.is_none()));
        assert!(result
            .ai_trace_tail
            .iter()
            .any(|entry| entry.lines.iter().any(|line| line.contains("goal=Economy"))));
    }

    #[test]
    fn starting_resource_depot_objective_tracks_destroyed_start() {
        let players = vec![
            PlayerInit {
                id: 1,
                team_id: 1,
                faction_id: "kriegsia".to_string(),
                name: AI_2_1_ID.to_string(),
                color: "#4cc9f0".to_string(),
                is_ai: true,
            },
            PlayerInit {
                id: 2,
                team_id: 2,
                faction_id: "kriegsia".to_string(),
                name: AI_TURTLE_ID.to_string(),
                color: "#f72585".to_string(),
                is_ai: true,
            },
        ];
        let mut game = Game::new_without_ai_controllers(&players, 7);
        let start = game.start_payload();
        let mut objective = super::StartingResourceDepotObjective::capture(&game, &start, &players)
            .expect("starting Resource Depots should be captured");

        assert_eq!(objective.alive_player_ids(), vec![1, 2]);
        assert!(objective.winner().is_none());
        assert!(objective.results().iter().all(|centre| centre.alive));

        let replay_start = super::ReplayStartComposition::capture(&game, "test").unwrap();
        game.eliminate(2);
        let snapshot = game.snapshot_full_for(1);
        assert!(objective.observe_snapshot(42, &snapshot));

        let winner = objective.winner().expect("player 1 should win");
        assert_eq!(winner.player_id, 1);
        assert_eq!(winner.profile, AI_2_1_ID);
        let root = std::env::temp_dir().join(format!("rts-matchup-winner-{}", std::process::id()));
        let dir = super::write_replay_artifact(
            "winner",
            Some(&root),
            &replay_start,
            &game,
            Some(winner.player_id),
            &[],
        )
        .unwrap();
        let artifact: serde_json::Value =
            serde_json::from_slice(&std::fs::read(dir.join("replay.json")).unwrap()).unwrap();
        assert_eq!(artifact["winnerId"], 1);
        assert_eq!(artifact["winnerTeamId"], 1);
        std::fs::remove_dir_all(root).unwrap();

        assert_eq!(
            objective.end_reason(),
            super::ProfileMatchupEndReason::StartingResourceDepotKilled
        );
        assert_eq!(objective.alive_player_ids(), vec![1]);
        assert!(objective.results().iter().any(|centre| {
            centre.player_id == 2 && !centre.alive && centre.death_tick == Some(42)
        }));
    }

    fn snapshot(entities: Vec<EntityView>) -> Snapshot {
        Snapshot {
            cosmic_energy: 0,
            tick: 0,
            ground_decal_revision: 0,
            ground_decal_delta: None,
            world_combat_position: None,
            steel: 0,
            oil: 0,
            supply_used: 0,
            supply_cap: 0,
            auto_build: None,
            entities,
            resource_reset: false,
            resource_deltas: Vec::new(),
            smokes: Vec::new(),
            ability_objects: Vec::new(),
            trenches: Vec::new(),
            visible_tiles: Vec::new(),
            explored_tiles: Vec::new(),
            remembered_buildings: Vec::new(),
            remembered_anti_tank_guns: Vec::new(),
            events: Vec::new(),
            upgrades: Vec::new(),
            player_resources: Vec::new(),
            player_factions: Vec::new(),
            net_status: SnapshotNetStatus::default(),
        }
    }

    fn entity(id: u32, owner: u32, kind: &str) -> EntityView {
        EntityView::new(id, owner, kind, id as f32, 0.0, 100, 100, "idle")
    }
}

#[cfg(test)]
mod chat_tests {
    use super::*;
    use rts_sim::game::replay::ChatLogEntry;
    #[test]
    fn offline_artifacts_keep_named_ai_chat_and_bound_long_matches() {
        let players = [1, 2].map(|id| PlayerInit {
            id,
            team_id: id,
            faction_id: "kriegsia".into(),
            name: format!("AI {id}"),
            color: "#fff".into(),
            is_ai: true,
        });
        let mut game = Game::new_without_ai_controllers(&players, 7);
        let start = ReplayStartComposition::capture(&game, "chat-test").unwrap();
        game.tick();
        let row = ChatLogEntry {
            tick: 0,
            sender_id: 1,
            sender_name: "AI One".into(),
            channel: rts_protocol::ChatChannel::All,
            text: "Taking a new base".into(),
        };
        let mut rows = Vec::new();
        append_matchup_chat(
            &mut rows,
            std::iter::repeat_n(row.clone(), rts_protocol::MAX_REPLAY_CHAT_ENTRIES + 1),
        );
        append_matchup_chat(&mut rows, [row.clone()]);
        assert_eq!(rows.len(), rts_protocol::MAX_REPLAY_CHAT_ENTRIES);
        let root = std::env::temp_dir().join(format!("rts-offline-ai-chat-{}", std::process::id()));
        let dir = write_replay_artifact("chat", Some(&root), &start, &game, None, &[row.clone()])
            .unwrap();
        let artifact: rts_sim::game::replay::ReplayArtifactV1 =
            serde_json::from_slice(&std::fs::read(dir.join("replay.json")).unwrap()).unwrap();
        assert_eq!(artifact.chat_log, vec![row]);
        std::fs::remove_dir_all(root).unwrap();
    }
}
