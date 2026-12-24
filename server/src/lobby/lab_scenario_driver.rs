mod battle_showcase;
mod combined_arms;

use std::collections::BTreeMap;

use super::lab_replay_operations::lab_op_to_replay_operation;
use crate::protocol::{Command, LabReplayOperation, LabReplayOperationEntry};
use crate::tools::hellhole_spec::{
    fixed_roster_composition, hash_words, respawn_candidates, shuttle_endpoint,
    COMMAND_INTERVAL_TICKS, LEG_TICKS, SCENARIO_ID, SHUTTLE_SELECTION_COUNT, TILE,
};
use rts_sim::game::entity::EntityKind;
use rts_sim::game::lab::{LabCommandOptions, LabOp};
use rts_sim::game::Game;

const MAX_ACTIONS_PER_TICK: usize = 16;
const CORRIDOR_ALONG_RADIUS_TILES: i32 = 5;
const CORRIDOR_LATERAL_RADIUS_TILES: i32 = 2;

pub(crate) fn lab_scenario_driver_for(scenario_id: &str) -> Option<LabScenarioDriver> {
    if matches!(scenario_id, "battle-showcase-day" | "battle-showcase-night") {
        return Some(LabScenarioDriver::scripted(battle_showcase::schedule()));
    }
    if scenario_id != SCENARIO_ID {
        return None;
    }
    match LabScenarioDriver::fixed_roster_hellhole() {
        Ok(driver) => Some(driver),
        Err(err) => {
            eprintln!("Cannot start Lab scenario driver for {scenario_id}: {err}");
            None
        }
    }
}

pub(crate) struct LabScenarioDriver {
    shuttles: Vec<DiagonalShuttle>,
    target_composition: Vec<EntityKind>,
    respawn_candidates: Vec<(f32, f32)>,
    central_unit_provenance: BTreeMap<u32, (u32, EntityKind)>,
    pending_replacements: Vec<(u32, EntityKind)>,
    reset_roster_on_next_tick: bool,
    scheduled_actions: Vec<ScheduledAction>,
    last_processed_tick: Option<u32>,
    retained_entries_at_tick: Vec<LabReplayOperationEntry>,
}

impl LabScenarioDriver {
    fn fixed_roster_hellhole() -> Result<Self, String> {
        Ok(Self {
            shuttles: vec![
                DiagonalShuttle { player_id: 3 },
                DiagonalShuttle { player_id: 4 },
            ],
            target_composition: fixed_roster_composition(),
            respawn_candidates: respawn_candidates(),
            central_unit_provenance: BTreeMap::new(),
            pending_replacements: Vec::new(),
            reset_roster_on_next_tick: true,
            scheduled_actions: Vec::new(),
            last_processed_tick: None,
            retained_entries_at_tick: Vec::new(),
        })
    }

    pub(crate) fn actions_for_tick(&mut self, game: &Game) -> Vec<LabScenarioAction> {
        let tick = game.tick_count();
        if self.last_processed_tick == Some(tick) {
            return Vec::new();
        }
        self.last_processed_tick = Some(tick);

        let mut actions: Vec<_> = self
            .scheduled_actions
            .iter()
            .filter(|scheduled| scheduled.tick == tick)
            .map(|scheduled| scheduled.action.clone())
            .collect();
        if let Some(action) = self.respawn_action(game, tick) {
            actions.push(action);
        }
        if tick.is_multiple_of(COMMAND_INTERVAL_TICKS) {
            let epoch = tick / COMMAND_INTERVAL_TICKS;
            actions.extend(
                self.shuttles
                    .iter()
                    .filter_map(|shuttle| shuttle.command_for_epoch(game, tick, epoch))
                    .map(LabScenarioAction::Command),
            );
        }
        if !self.target_composition.is_empty() {
            combined_arms::orders(game, tick, &mut actions);
        }
        actions.retain(|action| {
            !self
                .retained_entries_at_tick
                .iter()
                .any(|entry| action.matches_replay_entry(entry))
        });
        self.retained_entries_at_tick.clear();
        actions.truncate(MAX_ACTIONS_PER_TICK);
        actions
    }

    fn respawn_action(&mut self, game: &Game, tick: u32) -> Option<LabScenarioAction> {
        if self.target_composition.is_empty() {
            return None;
        }
        let mut current = BTreeMap::new();
        for player_id in [1, 2] {
            let units = match game.lab_owned_units(player_id) {
                Ok(units) => units,
                Err(err) => {
                    eprintln!(
                        "Hellhole could not inspect player {player_id} roster at tick {tick}: {err:?}"
                    );
                    return None;
                }
            };
            current.extend(units.into_iter().map(|(id, kind)| (id, (player_id, kind))));
        }

        let missing_slots: Vec<_> = if self.reset_roster_on_next_tick {
            Vec::new()
        } else {
            self.central_unit_provenance
                .iter()
                .filter(|(entity_id, owner_kind)| {
                    !current
                        .get(entity_id)
                        .is_some_and(|(owner, _)| *owner == owner_kind.0)
                })
                .map(|(entity_id, (owner, kind))| (*entity_id, *owner, *kind))
                .collect()
        };
        if self.reset_roster_on_next_tick {
            self.pending_replacements.clear();
            self.rebuild_roster_provenance(&current);
            self.reset_roster_on_next_tick = false;
        } else {
            self.central_unit_provenance
                .retain(|entity_id, owner_kind| {
                    current
                        .get(entity_id)
                        .is_some_and(|(owner, _)| *owner == owner_kind.0)
                });
            let mut unknown_ids: Vec<_> = current
                .keys()
                .filter(|entity_id| !self.central_unit_provenance.contains_key(entity_id))
                .copied()
                .collect();
            for (expected_owner, expected_kind) in self.pending_replacements.drain(..) {
                let Some(index) = unknown_ids.iter().position(|entity_id| {
                    current.get(entity_id).is_some_and(|(owner, current_kind)| {
                        *owner == expected_owner && *current_kind == expected_kind
                    })
                }) else {
                    continue;
                };
                let entity_id = unknown_ids.remove(index);
                self.central_unit_provenance
                    .insert(entity_id, (expected_owner, expected_kind));
            }
        }

        let mut requests = Vec::new();
        for player_id in [1, 2] {
            let mut live_kinds: Vec<_> = current
                .iter()
                .filter(|(_, (owner, _))| *owner == player_id)
                .map(|(entity_id, (_, current_kind))| {
                    self.central_unit_provenance
                        .get(entity_id)
                        .map_or(*current_kind, |(_, original_kind)| *original_kind)
                })
                .collect();
            let mut deficits = Vec::new();
            for &target_kind in &self.target_composition {
                if let Some(index) = live_kinds.iter().position(|kind| *kind == target_kind) {
                    live_kinds.swap_remove(index);
                } else {
                    deficits.push(target_kind);
                }
            }
            for &(_, missing_owner, missing_kind) in &missing_slots {
                if missing_owner != player_id {
                    continue;
                }
                if let Some(index) = deficits.iter().position(|kind| *kind == missing_kind) {
                    deficits.remove(index);
                    requests.push((player_id, missing_kind));
                }
            }
            requests.extend(deficits.into_iter().map(|kind| (player_id, kind)));
        }
        if requests.is_empty() {
            return None;
        }
        let spawns = match game.lab_plan_unit_spawns(&requests, &self.respawn_candidates) {
            Ok(spawns) => spawns,
            Err(err) => {
                eprintln!("Hellhole respawn planning failed at tick {tick}: {err:?}");
                return None;
            }
        };
        if spawns.len() != requests.len() {
            eprintln!(
                "Hellhole respawn planning left {} of {} deficits unresolved at tick {tick}",
                requests.len() - spawns.len(),
                requests.len()
            );
        }
        self.pending_replacements = spawns
            .iter()
            .map(|spawn| (spawn.owner, spawn.kind))
            .collect();
        (!spawns.is_empty()).then(|| LabScenarioAction::LabOperation {
            request_id: deterministic_request_id(0x52, tick, 0),
            op: LabOp::SpawnEntities(spawns),
        })
    }

    fn rebuild_roster_provenance(&mut self, current: &BTreeMap<u32, (u32, EntityKind)>) {
        self.central_unit_provenance.clear();
        for player_id in [1, 2] {
            let mut unknown_ids: Vec<_> = current
                .iter()
                .filter(|(_, (owner, _))| *owner == player_id)
                .map(|(entity_id, _)| *entity_id)
                .collect();
            for &target_kind in &self.target_composition {
                if let Some(index) = unknown_ids.iter().position(|entity_id| {
                    current
                        .get(entity_id)
                        .is_some_and(|(_, current_kind)| *current_kind == target_kind)
                }) {
                    let entity_id = unknown_ids.remove(index);
                    self.central_unit_provenance
                        .insert(entity_id, (player_id, target_kind));
                }
            }
        }
    }

    pub(super) fn sync_to_tick(&mut self, tick: u32, entries: &[LabReplayOperationEntry]) {
        self.last_processed_tick = None;
        self.reset_roster_on_next_tick = true;
        self.retained_entries_at_tick = entries
            .iter()
            .filter(|entry| entry.tick == tick)
            .cloned()
            .collect();
    }

    #[cfg(test)]
    pub(crate) fn scripted_for_test(tick: u32, action: LabScenarioAction) -> Self {
        Self::scripted_actions_for_test(tick, vec![action])
    }

    #[cfg(test)]
    pub(crate) fn scripted_actions_for_test(tick: u32, actions: Vec<LabScenarioAction>) -> Self {
        Self::scripted(
            actions
                .into_iter()
                .map(|action| ScheduledAction { tick, action })
                .collect(),
        )
    }

    fn scripted(scheduled_actions: Vec<ScheduledAction>) -> Self {
        Self {
            shuttles: Vec::new(),
            target_composition: Vec::new(),
            respawn_candidates: Vec::new(),
            central_unit_provenance: BTreeMap::new(),
            pending_replacements: Vec::new(),
            reset_roster_on_next_tick: true,
            scheduled_actions,
            last_processed_tick: None,
            retained_entries_at_tick: Vec::new(),
        }
    }
}

struct ScheduledAction {
    tick: u32,
    action: LabScenarioAction,
}

struct DiagonalShuttle {
    player_id: u32,
}

impl DiagonalShuttle {
    fn command_for_epoch(&self, game: &Game, tick: u32, epoch: u32) -> Option<LabScenarioCommand> {
        let mut units: Vec<_> = game
            .lab_owned_units(self.player_id)
            .ok()?
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        if units.len() < SHUTTLE_SELECTION_COUNT {
            return None;
        }
        units.sort_unstable_by_key(|entity_id| {
            (
                hash_words(&[0x53, self.player_id, epoch, *entity_id]),
                *entity_id,
            )
        });
        units.truncate(SHUTTLE_SELECTION_COUNT);
        let (x, y) = self.destination_for_epoch(game, epoch)?;
        Some(LabScenarioCommand {
            request_id: deterministic_request_id(0x43, tick, self.player_id),
            player_id: self.player_id,
            command: Command::Move {
                units,
                x,
                y,
                queued: false,
            },
            options: LabCommandOptions {
                ignore_command_limits: true,
            },
        })
    }

    fn destination_for_epoch(&self, game: &Game, epoch: u32) -> Option<(f32, f32)> {
        let phase = epoch.saturating_mul(COMMAND_INTERVAL_TICKS) / LEG_TICKS;
        let base = shuttle_endpoint(self.player_id, phase);
        let mut offsets = Vec::new();
        for along in -CORRIDOR_ALONG_RADIUS_TILES..=CORRIDOR_ALONG_RADIUS_TILES {
            for lateral in -CORRIDOR_LATERAL_RADIUS_TILES..=CORRIDOR_LATERAL_RADIUS_TILES {
                let (axis_y, normal_y) = if self.player_id == 3 {
                    (-1, 1)
                } else {
                    (1, -1)
                };
                offsets.push((along + lateral, along * axis_y + lateral * normal_y));
            }
        }
        let start = hash_words(&[0x47, self.player_id, epoch]) as usize % offsets.len();
        let map = &game.start_payload().map;
        (0..offsets.len()).find_map(|step| {
            let (dx, dy) = offsets[(start + step) % offsets.len()];
            let tile_x = base.0 + dx;
            let tile_y = base.1 + dy;
            if tile_x < 0 || tile_y < 0 || tile_x >= map.width as i32 || tile_y >= map.height as i32
            {
                return None;
            }
            let index = tile_y as usize * map.width as usize + tile_x as usize;
            (map.terrain.get(index).copied() != Some(crate::protocol::terrain::ROCK))
                .then_some(((tile_x as f32 + 0.5) * TILE, (tile_y as f32 + 0.5) * TILE))
        })
    }

    #[cfg(test)]
    fn destination_tile_for_epoch(&self, game: &Game, epoch: u32) -> Option<(i32, i32)> {
        self.destination_for_epoch(game, epoch)
            .map(|(x, y)| ((x / TILE).floor() as i32, (y / TILE).floor() as i32))
    }
}

fn deterministic_request_id(tag: u32, tick: u32, player_id: u32) -> u32 {
    0xa000_0000 | (hash_words(&[tag, tick, player_id]) & 0x0fff_ffff)
}

#[cfg(test)]
fn corridor_contains(player_id: u32, phase: u32, tile: (i32, i32)) -> bool {
    let base = shuttle_endpoint(player_id, phase);
    let dx = tile.0 - base.0;
    let dy = tile.1 - base.1;
    if player_id == 3 {
        let along = (dx - dy) / 2;
        let lateral = (dx + dy) / 2;
        along.abs() <= CORRIDOR_ALONG_RADIUS_TILES && lateral.abs() <= CORRIDOR_LATERAL_RADIUS_TILES
    } else {
        let along = (dx + dy) / 2;
        let lateral = (dx - dy) / 2;
        along.abs() <= CORRIDOR_ALONG_RADIUS_TILES && lateral.abs() <= CORRIDOR_LATERAL_RADIUS_TILES
    }
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) enum LabScenarioAction {
    Command(LabScenarioCommand),
    LabOperation { request_id: u32, op: LabOp },
}

impl LabScenarioAction {
    fn matches_replay_entry(&self, entry: &LabReplayOperationEntry) -> bool {
        match self {
            Self::Command(command) => {
                entry.request_id == command.request_id
                    && entry.op
                        == (LabReplayOperation::IssueCommandAs {
                            player_id: command.player_id,
                            cmd: command.command.clone(),
                            ignore_command_limits: command.options.ignore_command_limits,
                        })
            }
            Self::LabOperation { request_id, op } => {
                entry.request_id == *request_id
                    && lab_op_to_replay_operation(op).is_some_and(|replay_op| entry.op == replay_op)
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct LabScenarioCommand {
    pub(crate) request_id: u32,
    pub(crate) player_id: u32,
    pub(crate) command: Command,
    pub(crate) options: LabCommandOptions,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::hellhole_spec::INITIAL_ENTITY_COUNT;
    use std::collections::BTreeSet;

    use rts_sim::game::entity::EntityKind;
    use rts_sim::game::lab::LabSpawnEntity;

    fn move_entry(player_id: u32, tick: u32, destination: (f32, f32)) -> LabReplayOperationEntry {
        LabReplayOperationEntry {
            sequence: 0,
            tick,
            request_id: tick + 1,
            operator_id: 99,
            op: LabReplayOperation::IssueCommandAs {
                player_id,
                cmd: Command::Move {
                    units: vec![1],
                    x: destination.0,
                    y: destination.1,
                    queued: false,
                },
                ignore_command_limits: true,
            },
        }
    }

    #[test]
    fn replay_matching_only_recognizes_the_exact_scripted_shuttle_command() {
        let driver = LabScenarioDriver::fixed_roster_hellhole().unwrap();
        let scenario = crate::lab_scenarios::load_lab_scenario_by_id(SCENARIO_ID).unwrap();
        let game = scenario.build_game().unwrap();
        let scripted_destination = driver.shuttles[0].destination_for_epoch(&game, 30).unwrap();
        let mut user_entry = move_entry(3, LEG_TICKS, (0.0, 0.0));
        let action = LabScenarioAction::Command(LabScenarioCommand {
            request_id: LEG_TICKS + 1,
            player_id: 3,
            command: Command::Move {
                units: vec![1],
                x: scripted_destination.0,
                y: scripted_destination.1,
                queued: false,
            },
            options: LabCommandOptions {
                ignore_command_limits: true,
            },
        });

        assert!(!action.matches_replay_entry(&user_entry));

        user_entry = move_entry(3, LEG_TICKS, scripted_destination);
        assert!(action.matches_replay_entry(&user_entry));

        user_entry.request_id += 1;
        assert!(!action.matches_replay_entry(&user_entry));
    }

    #[test]
    fn retained_spawn_action_is_filtered_independently() {
        let action = LabScenarioAction::LabOperation {
            request_id: 7,
            op: LabOp::SpawnEntities(vec![LabSpawnEntity {
                owner: 1,
                kind: EntityKind::Rifleman,
                x: 320.0,
                y: 320.0,
                completed: true,
                dao: None,
                dao_master: false,
                faction_id: None,
            }]),
        };
        let replay_op = lab_op_to_replay_operation(match &action {
            LabScenarioAction::LabOperation { op, .. } => op,
            _ => unreachable!(),
        })
        .unwrap();
        let entry = LabReplayOperationEntry {
            sequence: 0,
            tick: 0,
            request_id: 7,
            operator_id: 99,
            op: replay_op,
        };
        let mut driver = LabScenarioDriver::scripted_for_test(0, action);
        driver.sync_to_tick(0, &[entry]);
        let scenario =
            crate::lab_scenarios::load_lab_scenario_by_id(SCENARIO_ID).expect("hellhole scenario");
        let game = scenario.build_game().expect("hellhole game");
        assert!(driver.actions_for_tick(&game).is_empty());
    }

    #[test]
    fn shuttle_commands_select_exactly_43_each_second_and_vary_goal_tiles() {
        let scenario = crate::lab_scenarios::load_lab_scenario_by_id(SCENARIO_ID).unwrap();
        let game = scenario.build_game().unwrap();
        let first_driver = LabScenarioDriver::fixed_roster_hellhole().unwrap();
        let second_driver = LabScenarioDriver::fixed_roster_hellhole().unwrap();

        let first: Vec<_> = first_driver
            .shuttles
            .iter()
            .map(|shuttle| shuttle.command_for_epoch(&game, 0, 0).unwrap())
            .collect();
        let second: Vec<_> = second_driver
            .shuttles
            .iter()
            .map(|shuttle| shuttle.command_for_epoch(&game, 0, 0).unwrap())
            .collect();
        assert_eq!(
            first, second,
            "fresh runs must choose the same units and goals"
        );
        for command in &first {
            assert!(command.options.ignore_command_limits);
            assert!(matches!(
                &command.command,
                Command::Move {
                    units,
                    queued: false,
                    ..
                } if units.len() == SHUTTLE_SELECTION_COUNT
            ));
        }

        for shuttle in &first_driver.shuttles {
            let destinations: BTreeSet<_> = (0..30)
                .map(|epoch| shuttle.destination_tile_for_epoch(&game, epoch).unwrap())
                .collect();
            assert!(
                destinations.len() >= 8,
                "player {} should vary integer goal tiles throughout a leg",
                shuttle.player_id
            );
            assert!(destinations
                .iter()
                .all(|tile| corridor_contains(shuttle.player_id, 0, *tile)));
            let next_leg = shuttle.destination_tile_for_epoch(&game, 30).unwrap();
            assert!(corridor_contains(shuttle.player_id, 1, next_leg));

            let selections: BTreeSet<_> = (0..4)
                .map(|epoch| {
                    let command = shuttle
                        .command_for_epoch(&game, epoch * COMMAND_INTERVAL_TICKS, epoch)
                        .unwrap();
                    match command.command {
                        Command::Move { units, .. } => units,
                        _ => unreachable!(),
                    }
                })
                .collect();
            assert!(
                selections.len() > 1,
                "the selected half should change by epoch"
            );
        }
    }

    #[test]
    fn central_deficit_has_one_low_snapshot_then_restores_owner_kind_and_supply() {
        let scenario = crate::lab_scenarios::load_lab_scenario_by_id(SCENARIO_ID).unwrap();
        let mut game = scenario.build_game().unwrap();
        let mut driver = LabScenarioDriver::fixed_roster_hellhole().unwrap();
        let expected_tanks = fixed_roster_composition()
            .into_iter()
            .filter(|kind| *kind == EntityKind::Tank)
            .count();
        assert_eq!(driver.actions_for_tick(&game).len(), 2);
        let initial_supply = game
            .snapshot_full_for(1)
            .player_resources
            .iter()
            .find(|p| p.id == 1)
            .unwrap()
            .supply_used;
        let victim = game
            .snapshot_full_for(1)
            .entities
            .iter()
            .find(|entity| entity.owner == 1 && entity.kind == "tank")
            .map(|entity| entity.id)
            .unwrap();
        game.apply_lab_op(LabOp::DeleteEntity { entity_id: victim })
            .unwrap();
        game.tick();

        let low = game.snapshot_full_for(1);
        assert!(low.entities.len() < INITIAL_ENTITY_COUNT);
        assert!(low
            .player_resources
            .iter()
            .find(|player| player.id == 1)
            .is_some_and(|player| player.supply_used < initial_supply));

        let actions = driver.actions_for_tick(&game);
        let respawns: Vec<_> = actions
            .iter()
            .filter_map(|action| match action {
                LabScenarioAction::LabOperation {
                    op: LabOp::SpawnEntities(spawns),
                    ..
                } => Some(spawns),
                _ => None,
            })
            .collect();
        assert_eq!(respawns.len(), 1);
        assert_eq!(respawns[0].len(), INITIAL_ENTITY_COUNT - low.entities.len());
        assert!(respawns[0]
            .iter()
            .any(|spawn| (spawn.owner, spawn.kind) == (1, EntityKind::Tank)));

        for action in actions {
            match action {
                LabScenarioAction::Command(command) => game
                    .issue_lab_command_as(command.player_id, command.command, command.options)
                    .unwrap(),
                LabScenarioAction::LabOperation { op, .. } => {
                    game.apply_lab_op(op).unwrap();
                }
            }
        }
        let restored = game.snapshot_full_for(1);
        assert_eq!(restored.entities.len(), INITIAL_ENTITY_COUNT);
        assert!(restored
            .player_resources
            .iter()
            .find(|player| player.id == 1)
            .is_some_and(|player| player.supply_used == initial_supply));
        assert_eq!(
            restored
                .entities
                .iter()
                .filter(|entity| entity.owner == 1 && entity.kind == "tank")
                .count(),
            expected_tanks
        );
    }

    #[test]
    fn extra_unit_does_not_mask_a_different_kind_deficit_or_enlarge_canonical_roster() {
        let scenario = crate::lab_scenarios::load_lab_scenario_by_id(SCENARIO_ID).unwrap();
        let mut game = scenario.build_game().unwrap();
        for player_id in [1, 2] {
            game.apply_lab_op(LabOp::SetPlayerGodMode {
                player_id,
                enabled: true,
            })
            .unwrap();
        }
        let mut driver = LabScenarioDriver::fixed_roster_hellhole().unwrap();
        driver.actions_for_tick(&game);
        let canonical_slot_count = driver.central_unit_provenance.len();

        let extra_spawn = game
            .lab_plan_unit_spawns(&[(1, EntityKind::Rifleman)], &driver.respawn_candidates)
            .unwrap();
        assert_eq!(extra_spawn.len(), 1);
        game.apply_lab_op(LabOp::SpawnEntities(extra_spawn))
            .unwrap();
        let victim = game
            .lab_owned_units(1)
            .unwrap()
            .into_iter()
            .find(|(_, kind)| *kind == EntityKind::Tank)
            .map(|(id, _)| id)
            .unwrap();
        game.apply_lab_op(LabOp::DeleteEntity { entity_id: victim })
            .unwrap();
        game.tick();

        let actions = driver.actions_for_tick(&game);
        assert!(actions.iter().any(|action| matches!(
            action,
            LabScenarioAction::LabOperation {
                op: LabOp::SpawnEntities(spawns),
                ..
            } if spawns.iter().any(|spawn| {
                (spawn.owner, spawn.kind) == (1, EntityKind::Tank)
            })
        )));
        for action in actions {
            match action {
                LabScenarioAction::Command(command) => game
                    .issue_lab_command_as(command.player_id, command.command, command.options)
                    .unwrap(),
                LabScenarioAction::LabOperation { op, .. } => {
                    game.apply_lab_op(op).unwrap();
                }
            }
        }
        game.tick();
        driver.actions_for_tick(&game);

        assert_eq!(driver.central_unit_provenance.len(), canonical_slot_count);
        assert!(driver.pending_replacements.is_empty());
    }
}
