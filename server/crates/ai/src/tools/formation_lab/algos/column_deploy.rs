//! Column, then deploy.
//!
//! All Tanks follow one shared ground route as a column to a staging point: the goal, or on a
//! fight 15 tiles short of the enemy. Once half of them are within 8 tiles of it, the group deploys
//! into a line perpendicular to the enemy direction (ranks of at most 6, 2 tiles apart), with the
//! front-most Tanks taking the front rank and keeping their left-to-right order. When 75% stand in
//! their slots, or after 15 seconds, each Tank points at the enemy. When 75% face within 20 degrees
//! of it, or after 3 seconds, every Tank attack-moves to its slot shifted forward by the
//! staging-to-goal offset; stragglers are never waited for.

use super::super::formation::Formation;
use crate::sdk::{AiActions, AiFrame, EntityKind, UnitGroup, WorldQueries};
use rts_rules::math::GameplayMath as _;
use std::collections::BTreeMap;

type P = (f32, f32);

#[derive(Default, PartialEq, Clone, Copy)]
enum Phase {
    #[default]
    Start,
    Column,
    Deploying,
    Pointing,
    Advancing,
}

#[derive(Default)]
pub struct ColumnDeploy {
    phase: Phase,
    staging: P,
    slots: BTreeMap<u32, P>,
    decisions: u32,
}

fn sub(a: P, b: P) -> P {
    (a.0 - b.0, a.1 - b.1)
}
fn dot(a: P, b: P) -> f32 {
    a.0 * b.0 + a.1 * b.1
}
fn len(a: P) -> f32 {
    dot(a, a).det_sqrt()
}
fn unit(a: P) -> P {
    let l = len(a).max(1e-3);
    (a.0 / l, a.1 / l)
}

impl ColumnDeploy {
    /// Ranks of at most six, two tiles apart, perpendicular to the enemy direction.
    fn plan_slots(&mut self, frame: &AiFrame, tanks: &[(u32, P)], enemy: P) {
        let tile = frame.map().tile_size as f32;
        let d = unit(sub(enemy, self.staging));
        let side = (-d.1, d.0);
        let q = WorldQueries::new(frame);
        let reach = q
            .world_point(self.staging.0, self.staging.1)
            .and_then(|p| q.ground_reachability(p, EntityKind::Tank));
        // Nearest reachable point to `p`, searching rings outward up to 6 tiles.
        let snap = |p: P| -> P {
            let Some(reach) = &reach else { return p };
            for ring in 0..=12 {
                let r = ring as f32 * tile * 0.5;
                for k in 0..16 {
                    let a = k as f32 * std::f32::consts::TAU / 16.;
                    let c = (p.0 + r * a.det_cos(), p.1 + r * a.det_sin());
                    if q.world_point(c.0, c.1).is_some_and(|w| reach.contains(w)) {
                        return c;
                    }
                    if ring == 0 {
                        break;
                    }
                }
            }
            p
        };
        // Front-most Tanks (closest to the enemy) fill the front rank.
        let mut order: Vec<_> = tanks.to_vec();
        order.sort_by(|a, b| dot(b.1, d).total_cmp(&dot(a.1, d)).then(a.0.cmp(&b.0)));
        for (rank, chunk) in order.chunks(6).enumerate() {
            let mut chunk = chunk.to_vec();
            chunk.sort_by(|a, b| dot(a.1, side).total_cmp(&dot(b.1, side)).then(a.0.cmp(&b.0)));
            let back = rank as f32 * 2. * tile;
            for (i, (id, _)) in chunk.iter().enumerate() {
                let along = (i as f32 - (chunk.len() as f32 - 1.) / 2.) * 2. * tile;
                let slot = (
                    self.staging.0 - d.0 * back + side.0 * along,
                    self.staging.1 - d.1 * back + side.1 * along,
                );
                self.slots.insert(*id, snap(slot));
            }
        }
    }
}

impl Formation for ColumnDeploy {
    fn name(&self) -> &'static str {
        "column_deploy"
    }

    fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        tanks: &[u32],
        goal: (f32, f32),
        enemy: (f32, f32),
    ) -> bool {
        let tile = frame.map().tile_size as f32;
        let live: Vec<(u32, P, Option<f32>)> = frame
            .owned()
            .iter()
            .filter(|e| tanks.contains(&e.id))
            .map(|e| (e.id, e.position, e.facing))
            .collect();
        if live.is_empty() {
            return true;
        }
        self.decisions += 1;
        let retry = self.decisions.is_multiple_of(5);
        let n = live.len() as f32;
        let at = |p: P, q: P, r: f32| len(sub(p, q)) <= r * tile;
        match self.phase {
            Phase::Start => {
                let c = live.iter().fold((0., 0.), |s, t| (s.0 + t.1 .0 / n, s.1 + t.1 .1 / n));
                self.staging = if len(sub(goal, enemy)) < 20. * tile {
                    let d = unit(sub(enemy, c));
                    (enemy.0 - d.0 * 15. * tile, enemy.1 - d.1 * 15. * tile)
                } else {
                    goal
                };
                let q = WorldQueries::new(frame);
                let route = q
                    .world_point(c.0, c.1)
                    .zip(q.world_point(self.staging.0, self.staging.1))
                    .and_then(|(a, b)| q.ground_route(a, b, EntityKind::Tank))
                    .map(|r| {
                        let pts: Vec<_> = r.iter().map(|p| p.as_tuple()).collect();
                        crate::sdk::ground_route_corners(&pts).into_iter().skip(1).collect::<Vec<_>>()
                    })
                    .filter(|r: &Vec<P>| !r.is_empty())
                    .unwrap_or_else(|| vec![self.staging]);
                if let Ok(group) = UnitGroup::new(live.iter().map(|t| t.0)) {
                    if actions.move_route(&group, route[0], &route[1..]).is_ok() {
                        self.phase = Phase::Column;
                    }
                }
            }
            Phase::Column => {
                let near = live.iter().filter(|t| at(t.1, self.staging, 8.)).count();
                if near as f32 >= n / 2. {
                    let positions: Vec<_> = live.iter().map(|t| (t.0, t.1)).collect();
                    self.plan_slots(frame, &positions, enemy);
                    self.phase = Phase::Deploying;
                    self.decisions = 0;
                    for (id, slot) in &self.slots {
                        if let Ok(g) = UnitGroup::new([*id]) {
                            let _ = actions.move_group(&g, slot.0, slot.1, false);
                        }
                    }
                }
            }
            Phase::Deploying => {
                let in_slot = |t: &(u32, P, Option<f32>)| {
                    self.slots.get(&t.0).is_some_and(|s| at(t.1, *s, 1.5))
                };
                // Decisions run every nine ticks: 50 is about 15 seconds.
                if live.iter().filter(|t| in_slot(t)).count() as f32 >= 0.75 * n || self.decisions >= 50 {
                    self.phase = Phase::Pointing;
                    self.decisions = 0;
                    for t in &live {
                        if let Ok(g) = UnitGroup::new([t.0]) {
                            let _ = actions.point_tanks(&g, enemy.0, enemy.1, false);
                        }
                    }
                } else if retry {
                    for t in live.iter().filter(|t| !in_slot(t)) {
                        if let (Some(s), Ok(g)) = (self.slots.get(&t.0), UnitGroup::new([t.0])) {
                            let _ = actions.move_group(&g, s.0, s.1, false);
                        }
                    }
                }
            }
            Phase::Pointing => {
                let aligned = |t: &(u32, P, Option<f32>)| {
                    t.2.is_some_and(|f| {
                        let want = (enemy.1 - t.1 .1).det_atan2(enemy.0 - t.1 .0);
                        let diff = (f - want).rem_euclid(std::f32::consts::TAU);
                        diff.min(std::f32::consts::TAU - diff) <= 20f32.to_radians()
                    })
                };
                // 10 decisions is about 3 seconds.
                if live.iter().filter(|t| aligned(t)).count() as f32 >= 0.75 * n || self.decisions >= 10 {
                    self.phase = Phase::Advancing;
                    let shift = sub(goal, self.staging);
                    for t in &live {
                        let s = self.slots.get(&t.0).copied().unwrap_or(t.1);
                        if let Ok(g) = UnitGroup::new([t.0]) {
                            let _ = actions.attack_move(&g, s.0 + shift.0, s.1 + shift.1, false);
                        }
                    }
                } else if retry {
                    for t in live.iter().filter(|t| !aligned(t)) {
                        if let Ok(g) = UnitGroup::new([t.0]) {
                            let _ = actions.point_tanks(&g, enemy.0, enemy.1, false);
                        }
                    }
                }
            }
            Phase::Advancing => {
                let shift = sub(goal, self.staging);
                return live.iter().all(|t| {
                    let s = self.slots.get(&t.0).copied().unwrap_or(t.1);
                    at(t.1, (s.0 + shift.0, s.1 + shift.1), 3.)
                });
            }
        }
        false
    }

    fn phase(&self) -> String {
        match self.phase {
            Phase::Start | Phase::Column => "column",
            Phase::Deploying => "deploying",
            Phase::Pointing => "pointing",
            Phase::Advancing => "advancing",
        }
        .to_string()
    }
}
