//! Rally line. The Tanks first Move to slots on a line perpendicular to the enemy direction,
//! centred on the goal or, when the goal is within 15 tiles of the enemy, 15 tiles short of it;
//! ranks hold at most 6 Tanks, 2 tiles apart, and Tanks nearer the enemy take the front rank,
//! left Tanks the left slots, so paths do not cross. When 75% stand in their slots, or 15 seconds
//! after half of them do, every Tank points at the enemy. When 75% face within 20 degrees of it, or after 3
//! seconds, every Tank attack-moves along its own lane to its slot shifted forward to the goal;
//! stragglers are never waited for. The leg ends when 75% reach those points.

use super::super::formation::Formation;
use crate::sdk::{AiActions, AiEntityState, AiFrame, EntityKind, UnitGroup, WorldQueries};
use std::collections::BTreeMap;

type P = (f32, f32);
const RANK: usize = 6;
const GAP_TILES: f32 = 2.0;
const STANDOFF_TILES: f32 = 15.0;
const ALIGNED_DEG: f32 = 20.0;
const REISSUE_TICKS: u32 = 90;
/// Go with whoever is ready once this share is ready, or once the phase has lasted this long.
const READY_SHARE: usize = 75;
const FORM_TICKS: u32 = 15 * rts_rules::balance::TICK_HZ;
const POINT_TICKS: u32 = 3 * rts_rules::balance::TICK_HZ;

#[derive(Default)]
pub struct RallyLine {
    slots: BTreeMap<u32, P>,
    shift: P,
    phase: u8, // 0 moving to line, 1 pointing, 2 advancing
    issued: BTreeMap<u32, u32>,
    phase_since: Option<u32>,
}

fn sub(a: P, b: P) -> P {
    (a.0 - b.0, a.1 - b.1)
}
fn dot(a: P, b: P) -> f32 {
    a.0 * b.0 + a.1 * b.1
}
fn len(a: P) -> f32 {
    dot(a, a).sqrt()
}

impl RallyLine {
    /// Fixes the line on the first decision of the leg.
    fn plan(&mut self, frame: &AiFrame, tanks: &[(u32, P)], goal: P, enemy: P) {
        let tile = frame.map().tile_size as f32;
        let n = tanks.len() as f32;
        let centroid = tanks.iter().fold((0., 0.), |a, t| (a.0 + t.1 .0 / n, a.1 + t.1 .1 / n));
        let to_enemy = sub(enemy, centroid);
        let f = (to_enemy.0 / len(to_enemy).max(1.), to_enemy.1 / len(to_enemy).max(1.));
        let side = (-f.1, f.0);
        // Rally at the goal unless the goal lies inside the standoff from the enemy.
        let standoff = STANDOFF_TILES * tile;
        let rally = if dot(sub(enemy, goal), f) >= standoff {
            goal
        } else {
            (enemy.0 - f.0 * standoff, enemy.1 - f.1 * standoff)
        };
        self.shift = sub(goal, rally);
        let q = WorldQueries::new(frame);
        let reach = q
            .world_point(centroid.0, centroid.1)
            .and_then(|p| q.ground_reachability(p, EntityKind::Tank));
        let ok = |p: P| {
            q.world_point(p.0, p.1)
                .is_some_and(|w| reach.as_ref().is_none_or(|r| r.contains(w)))
        };
        // Front rank first: Tanks nearest the enemy; within a rank, left to right.
        let mut order: Vec<_> = tanks.to_vec();
        order.sort_by(|a, b| dot(b.1, f).total_cmp(&dot(a.1, f)).then(a.0.cmp(&b.0)));
        let gap = GAP_TILES * tile;
        let mut used: Vec<P> = Vec::new();
        for (r, rank) in order.chunks(RANK).enumerate() {
            let mut rank = rank.to_vec();
            rank.sort_by(|a, b| dot(a.1, side).total_cmp(&dot(b.1, side)).then(a.0.cmp(&b.0)));
            let width = (rank.len() as f32 - 1.) * gap;
            for (i, (id, _)) in rank.iter().enumerate() {
                let along = i as f32 * gap - width / 2.;
                let back = r as f32 * gap;
                let want = (
                    rally.0 + side.0 * along - f.0 * back,
                    rally.1 + side.1 * along - f.1 * back,
                );
                // Snap to the nearest reachable, unused tile centre within six tiles.
                let mut best = None;
                for ring in 0..=6i32 {
                    for dx in -ring..=ring {
                        for dy in -ring..=ring {
                            if dx.abs().max(dy.abs()) != ring || best.is_some() {
                                continue;
                            }
                            let p = (want.0 + dx as f32 * tile, want.1 + dy as f32 * tile);
                            if ok(p) && used.iter().all(|u| len(sub(*u, p)) >= gap * 0.9) {
                                best = Some(p);
                            }
                        }
                    }
                }
                let slot = best.unwrap_or(want);
                used.push(slot);
                self.slots.insert(*id, slot);
            }
        }
    }
}

impl Formation for RallyLine {
    fn name(&self) -> &'static str {
        "rally_line"
    }

    fn step(&mut self, frame: &AiFrame, actions: &mut AiActions, tanks: &[u32], goal: P, enemy: P) -> bool {
        let tile = frame.map().tile_size as f32;
        let live: Vec<_> = frame.owned().iter().filter(|e| tanks.contains(&e.id)).collect();
        if live.is_empty() {
            return true;
        }
        if self.slots.is_empty() {
            let poses: Vec<_> = live.iter().map(|e| (e.id, e.position)).collect();
            self.plan(frame, &poses, goal, enemy);
        }
        let target = |id: u32, phase: u8| {
            let s = self.slots.get(&id).copied().unwrap_or(goal);
            if phase == 2 { (s.0 + self.shift.0, s.1 + self.shift.1) } else { s }
        };
        let near = |e: &&crate::sdk::AiEntity, p: P, r: f32| len(sub(e.position, p)) <= r * tile;
        let share = |hits: usize| hits * 100 >= live.len() * READY_SHARE;
        let now = frame.tick();
        let in_slots = live.iter().filter(|e| near(e, target(e.id, 0), 1.5)).count();
        // The form-up clock starts once half the line stands; pointing's clock starts at once.
        if self.phase != 0 || in_slots * 2 >= live.len() {
            self.phase_since.get_or_insert(now);
        }
        let elapsed = self.phase_since.map_or(0, |since| now.saturating_sub(since));
        let aligned = |e: &&crate::sdk::AiEntity| {
            let want = sub(enemy, e.position);
            e.facing.is_some_and(|h| {
                let d = (h - want.1.atan2(want.0)).rem_euclid(std::f32::consts::TAU);
                d.min(std::f32::consts::TAU - d).to_degrees() <= ALIGNED_DEG
            })
        };
        // Phase transitions.
        if self.phase == 0
            && (elapsed >= FORM_TICKS || share(in_slots))
        {
            self.phase = 1;
            self.issued.clear();
            self.phase_since = Some(now);
        } else if self.phase == 1 && (elapsed >= POINT_TICKS || share(live.iter().filter(|e| aligned(e)).count())) {
            self.phase = 2;
            self.issued.clear();
            self.phase_since = Some(now);
        }
        if self.phase == 2 && share(live.iter().filter(|e| near(e, target(e.id, 2), 2.5)).count()) {
            return true;
        }
        // Orders: once per phase, then again for idle Tanks that have not finished it.
        for e in &live {
            let fresh = !self.issued.contains_key(&e.id);
            let stale = self.issued.get(&e.id).is_some_and(|t| now.saturating_sub(*t) >= REISSUE_TICKS)
                && e.state == AiEntityState::Idle;
            let done = match self.phase {
                0 => near(e, target(e.id, 0), 1.0),
                1 => aligned(e),
                _ => near(e, target(e.id, 2), 1.0),
            };
            if !(fresh || (stale && !done)) {
                continue;
            }
            let Ok(group) = UnitGroup::new([e.id]) else { continue };
            let t = target(e.id, self.phase);
            let sent = match self.phase {
                0 => actions.move_group(&group, t.0, t.1, false),
                1 => actions.point_tanks(&group, enemy.0, enemy.1, false),
                _ => actions.attack_move(&group, t.0, t.1, false),
            };
            if sent.is_ok() {
                self.issued.insert(e.id, now);
            }
        }
        false
    }

    fn phase(&self) -> String {
        ["moving to line", "pointing", "advancing"][self.phase as usize].to_string()
    }
}
