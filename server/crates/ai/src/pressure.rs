//! Copied from Rush staging, intentionally owned independently by Pressure.
//! Cohorts assemble on a timed front before receiving a shared attack route.
use std::collections::{BTreeMap, BTreeSet};

use crate::sdk::{
    AiActions, AiEntityState, AiFrame, EntityKind, PullbackMemory, PullbackParams, UnitGroup,
    UpgradeKind,
};
use crate::shared_tactics::army::ArmyController;
use crate::shared_tactics::response;
use crate::shared_tactics::{distance, ground_reachable, Point, StagingLine};
use rts_sim::game::command::SimCommand;

mod objective;
mod production;
use objective::Objective;
pub(crate) use production::uses_panzerfaust_production;

const FIRST_WAVE_RESEARCH_PROGRESS: f32 = 0.9;
const ARRIVAL_TILES: f32 = 0.75;
const RETRY_TICKS: u32 = 90;

#[derive(Default)]
pub(crate) struct PressureArmy {
    response: response::IncidentResponse,
    production: production::PressureProduction,
    pullback: PullbackMemory,
    wave_routes: BTreeMap<u32, Objective>,
    resume: BTreeSet<u32>,
    plan: Option<(u32, StagingLine)>,
    objective: Option<Objective>,
    reachable: Vec<bool>,
    slots: BTreeMap<u32, Point>,
    issued: BTreeMap<u32, u32>,
    held: BTreeSet<u32>,
    launched: BTreeSet<u32>,
    first_wave_launched: bool,
    first_wave_unlocked: bool,
}

impl PressureArmy {
    /// The live host's Pressure overlay on the AI 2.1 decision: rally toward the first living
    /// enemy's public start, then step the waves. Returns this decision's wave commands, which the
    /// host appends after the core decision's commands.
    pub(crate) fn host_step(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        trained_riflemen: u32,
    ) -> Vec<SimCommand> {
        let Some(enemy) = frame
            .players()
            .iter()
            .find(|p| p.team_id != frame.team_id() && p.is_alive)
        else {
            return Vec::new();
        };
        let size = frame.map().tile_size as f32;
        let target = (
            (enemy.start_tile.0 as f32 + 0.5) * size,
            (enemy.start_tile.1 as f32 + 0.5) * size,
        );
        self.rally(frame, enemy.id, target);
        let mut actions = AiActions::for_frame(frame);
        self.command_army(
            frame,
            PressureMission {
                target,
                eligible,
                trained_riflemen,
            },
            &mut actions,
        );
        actions
            .into_requests()
            .into_iter()
            .map(crate::action_emitter::emit_request)
            .collect()
    }

    pub(crate) fn rally(&mut self, frame: &AiFrame, enemy_id: u32, target: Point) -> Option<Point> {
        // Snapshot the public geography once for this opponent. Resource depletion must not
        // silently redefine "second" and "third" between the timed phase changes.
        let objective = self
            .objective
            .filter(|objective| objective.enemy_id == enemy_id)
            .map(|objective| objective.at_tick(frame.tick()))
            .unwrap_or_else(|| Objective::new(frame, enemy_id, target));
        if self.plan.is_none() || self.objective != Some(objective) {
            let home = frame
                .players()
                .iter()
                .find(|player| player.id == frame.player_id())?;
            let size = frame.map().tile_size as f32;
            let home = (
                (home.start_tile.0 as f32 + 0.5) * size,
                (home.start_tile.1 as f32 + 0.5) * size,
            );
            let line = if objective.phase == 0 {
                StagingLine::on_route(frame.map(), home, objective.target())
            } else {
                StagingLine::on_axis(frame.map(), home, objective.target())
            };
            self.reachable = ground_reachable(frame.map(), home);
            self.plan = line.map(|line| (enemy_id, line));
            self.objective = Some(objective);
            self.slots.clear();
            self.issued.clear();
            self.held.clear();
        }
        self.plan.as_ref().map(|(_, line)| line.center())
    }
}

pub(crate) struct PressureMission<'a> {
    pub(crate) target: Point,
    pub(crate) eligible: &'a BTreeSet<u32>,
    pub(crate) trained_riflemen: u32,
}

impl ArmyController<PressureMission<'_>> for PressureArmy {
    fn command_army(
        &mut self,
        frame: &AiFrame,
        mission: PressureMission<'_>,
        actions: &mut AiActions,
    ) {
        let PressureMission {
            target,
            eligible,
            trained_riflemen,
        } = mission;
        self.production.step(frame, trained_riflemen, actions);
        let response = self.response.step(frame, eligible, actions);
        for id in &response.released {
            // Recalled survivors become staging recruits again, including previously launched units.
            self.launched.remove(id);
            self.wave_routes.remove(id);
            self.resume.remove(id);
            self.slots.remove(id);
            self.issued.remove(id);
            self.held.remove(id);
        }
        self.issued.retain(|id, _| !response.active.contains(id));
        self.held.retain(|id| !response.active.contains(id));
        let Some((_, line)) = self.plan else {
            return;
        };
        let units = frame
            .owned()
            .iter()
            .filter(|entity| {
                matches!(
                    entity.kind,
                    EntityKind::Rifleman | EntityKind::Panzerfaust | EntityKind::Tank
                )
            })
            .collect::<Vec<_>>();
        let alive = units
            .iter()
            .map(|entity| entity.id)
            .collect::<BTreeSet<_>>();
        self.slots
            .retain(|id, _| alive.contains(id) && !self.launched.contains(id));
        self.launched.retain(|id| alive.contains(id));
        self.wave_routes.retain(|id, _| alive.contains(id));
        self.resume.retain(|id| alive.contains(id));
        self.issued.retain(|id, _| alive.contains(id));
        self.held.retain(|id| alive.contains(id));
        // A home-defense or construction-clearance order temporarily owns these units. Reset
        // movement bookkeeping so a surviving unlaunched unit returns to its slot afterwards.
        self.issued.retain(|id, _| eligible.contains(id));
        self.held.retain(|id| eligible.contains(id));
        let units = units
            .into_iter()
            .filter(|entity| eligible.contains(&entity.id) && !response.active.contains(&entity.id))
            .collect::<Vec<_>>();
        let size = frame.map().tile_size as f32;
        for entity in units
            .iter()
            .filter(|entity| !self.launched.contains(&entity.id))
        {
            if self.slots.contains_key(&entity.id) {
                continue;
            }
            if let Some(point) = line.free_slot(
                frame,
                entity.kind,
                self.slots.values().copied(),
                &self.reachable,
            ) {
                self.slots.insert(entity.id, point);
            }
        }
        // Only Riflemen participate. Response and clearance ownership have already been
        // removed; active pull-backs must also be excluded on subsequent decisions.
        let rifles: Vec<_> = units
            .iter()
            .filter(|entity| entity.kind == EntityKind::Rifleman)
            .map(|entity| entity.id)
            .collect();
        let pullback = self
            .pullback
            .step(frame, &rifles, PullbackParams::default(), actions);
        for id in pullback.active.iter().chain(&pullback.released) {
            if !self.launched.contains(id) {
                self.issued.remove(id);
                self.held.remove(id);
            }
        }
        self.resume.extend(
            pullback
                .released
                .iter()
                .filter(|id| self.launched.contains(id)),
        );
        let resumed: Vec<_> = self
            .resume
            .iter()
            .copied()
            .filter(|id| {
                eligible.contains(id)
                    && !response.active.contains(id)
                    && !pullback.active.contains(id)
            })
            .collect();
        for id in resumed {
            let Some(route) = self.wave_routes.get(&id) else {
                continue;
            };
            if UnitGroup::new([id])
                .and_then(|group| {
                    actions.attack_move_route(&group, route.target(), route.followups())
                })
                .is_ok()
            {
                self.resume.remove(&id);
            }
        }
        let ready = units
            .iter()
            .filter(|entity| !pullback.active.contains(&entity.id))
            .filter_map(|entity| {
                let slot = self.slots.get(&entity.id)?;
                (distance(entity.position, *slot) <= ARRIVAL_TILES * size).then_some(entity.id)
            })
            .take(rts_contract::MAX_UNITS_PER_COMMAND)
            .collect::<Vec<_>>();
        self.first_wave_unlocked |= frame
            .completed_upgrades()
            .contains(&UpgradeKind::Methamphetamines)
            || frame.owned().iter().any(|entity| {
                entity.kind == EntityKind::TrainingCentre
                    && entity.production.is_some_and(|production| {
                        production.current_upgrade == Some(UpgradeKind::Methamphetamines)
                            && production
                                .progress
                                .is_some_and(|progress| progress >= FIRST_WAVE_RESEARCH_PROGRESS)
                    })
            });
        let objective = self
            .objective
            .unwrap_or_else(|| Objective::new(frame, 0, target));
        let may_launch = if self.first_wave_launched || objective.phase > 0 {
            ready.len() >= objective.minimum_wave_size()
                && (self.first_wave_launched || self.first_wave_unlocked)
        } else {
            !ready.is_empty() && self.first_wave_unlocked
        };
        if may_launch {
            if let Ok(group) = UnitGroup::new(ready.iter().copied()) {
                if actions
                    .attack_move_route(&group, objective.target(), objective.followups())
                    .is_ok()
                {
                    self.first_wave_launched = true;
                    for id in &ready {
                        self.launched.insert(*id);
                        self.wave_routes.insert(*id, objective);
                        self.slots.remove(id);
                        self.held.remove(id);
                    }
                }
            }
        }
        for entity in units {
            if pullback.active.contains(&entity.id) {
                continue;
            }
            let Some(slot) = self.slots.get(&entity.id) else {
                continue;
            };
            let Ok(group) = UnitGroup::new([entity.id]) else {
                continue;
            };
            if distance(entity.position, *slot) <= ARRIVAL_TILES * size {
                if !self.held.contains(&entity.id) && actions.hold_position(&group, false).is_ok() {
                    self.held.insert(entity.id);
                }
            } else if (!self.issued.contains_key(&entity.id)
                || (entity.state == AiEntityState::Idle
                    && frame
                        .tick()
                        .saturating_sub(*self.issued.get(&entity.id).unwrap_or(&0))
                        >= RETRY_TICKS))
                && actions.attack_move(&group, slot.0, slot.1, false).is_ok()
            {
                self.issued.insert(entity.id, frame.tick());
                self.held.remove(&entity.id);
            }
        }
    }
}

#[cfg(test)]
mod tests;
