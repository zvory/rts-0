//! Bounding line. The Tanks always travel as a line perpendicular to the enemy direction, in
//! ranks of at most six, two tiles apart, with slots snapped to reachable ground. Each hop moves
//! the line's center up to eight tiles along the ground route toward the final point, sorting
//! Tanks into slots by their position along the line so paths do not cross. When 75% of the
//! Tanks reach their slots, or after 10 seconds, the next hop starts at once, without pointing; a
//! stalled Tank short of its slot is sent there again. At the final point (the goal, or 15 tiles
//! short of the enemy when the goal lies past it) every Tank points at the enemy, and when 75%
//! face within 20 degrees, or after 3 seconds, they all attack-move straight to the goal.

use super::super::formation::Formation;
use crate::sdk::{AiActions, AiFrame, EntityKind, UnitGroup, WorldQueries};
use std::collections::BTreeMap;

type P = (f32, f32);
const HOP: f32 = 8.0; // tiles
const STAND_OFF: f32 = 15.0; // tiles short of the enemy on a fight leg
const RANK: usize = 6;
const GAP: f32 = 2.0; // tiles between Tanks
const ARRIVED: f32 = 3.0; // tiles from a slot
const ALIGNED: f32 = 20.0; // degrees

#[derive(Default)]
pub struct BoundingLine {
    phase: &'static str,
    slots: BTreeMap<u32, P>,
    final_hop: bool,
    last: BTreeMap<u32, P>,
    /// Tick the current hop or pointing began; a phase that runs long goes without stragglers.
    since: u32,
}

fn dist(a: P, b: P) -> f32 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}
fn unit(a: P, b: P) -> P {
    let d = dist(a, b).max(1e-3);
    ((b.0 - a.0) / d, (b.1 - a.1) / d)
}
/// The point `len` pixels along a polyline (or its end).
fn along(route: &[P], mut len: f32) -> P {
    for w in route.windows(2) {
        let d = dist(w[0], w[1]);
        if len <= d {
            let u = unit(w[0], w[1]);
            return (w[0].0 + u.0 * len, w[0].1 + u.1 * len);
        }
        len -= d;
    }
    *route.last().unwrap_or(&(0.0, 0.0))
}

impl BoundingLine {
    /// Slots for `n` Tanks centered on `center`, perpendicular to the enemy, snapped to ground.
    fn line(q: &WorldQueries, tile: f32, center: P, enemy: P, n: usize, from: P) -> Vec<P> {
        let f = unit(center, enemy);
        let side = (-f.1, f.0);
        // Flood from a Tank's own position: it is certainly on Tank ground.
        let reach = q
            .world_point(from.0, from.1)
            .and_then(|p| q.ground_reachability(p, EntityKind::Tank));
        let ok = |p: P| {
            let Some(r) = &reach else { return true };
            q.world_point(p.0, p.1).is_some_and(|w| r.contains(w))
        };
        let mut taken: Vec<P> = Vec::new();
        (0..n)
            .map(|i| {
                let (rank, in_rank) = (i / RANK, i % RANK);
                let width = (n - rank * RANK).min(RANK) as f32;
                let s = (in_rank as f32 - (width - 1.0) / 2.0) * GAP * tile;
                let back = rank as f32 * GAP * tile;
                let want = (
                    center.0 + side.0 * s - f.0 * back,
                    center.1 + side.1 * s - f.1 * back,
                );
                // Nearest reachable, unclaimed point within six tiles, else the center.
                let slot = (0..=12)
                    .flat_map(|r| (0..8).map(move |k| (r, k)))
                    .map(|(r, k)| {
                        let a = k as f32 * std::f32::consts::FRAC_PI_4;
                        let rad = r as f32 * 0.5 * tile;
                        (want.0 + a.cos() * rad, want.1 + a.sin() * rad)
                    })
                    .find(|p| ok(*p) && taken.iter().all(|t| dist(*t, *p) >= 0.75 * GAP * tile))
                    .unwrap_or(center);
                taken.push(slot);
                slot
            })
            .collect()
    }

    /// Assign Tanks to slots in order along the line's axis, and Move each one there.
    fn assign(&mut self, actions: &mut AiActions, pos: &[(u32, P)], slots: Vec<P>, axis: P) {
        let key = |p: P| p.0 * axis.0 + p.1 * axis.1;
        let mut tanks = pos.to_vec();
        tanks.sort_by(|a, b| key(a.1).total_cmp(&key(b.1)).then(a.0.cmp(&b.0)));
        let mut slots = slots;
        slots.sort_by(|a, b| key(*a).total_cmp(&key(*b)));
        self.slots.clear();
        for ((id, _), slot) in tanks.iter().zip(slots) {
            if let Ok(g) = UnitGroup::new([*id]) {
                let _ = actions.move_group(&g, slot.0, slot.1, false);
            }
            self.slots.insert(*id, slot);
        }
    }
}

impl Formation for BoundingLine {
    fn name(&self) -> &'static str {
        "bounding_line"
    }

    fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        tanks: &[u32],
        goal: P,
        enemy: P,
    ) -> bool {
        let tile = frame.map().tile_size as f32;
        let q = WorldQueries::new(frame);
        let pos: Vec<(u32, P)> = frame
            .owned()
            .iter()
            .filter(|e| tanks.contains(&e.id))
            .map(|e| (e.id, e.position))
            .collect();
        if pos.is_empty() {
            return true;
        }
        let n = pos.len() as f32;
        let center = (
            pos.iter().map(|p| p.1 .0).sum::<f32>() / n,
            pos.iter().map(|p| p.1 .1).sum::<f32>() / n,
        );
        let near = |frac: f32, slots: &BTreeMap<u32, P>| {
            pos.iter()
                .filter(|(id, p)| {
                    slots
                        .get(id)
                        .is_some_and(|s| dist(*s, *p) <= ARRIVED * tile)
                })
                .count() as f32
                >= (frac * n).floor()
        };
        // Fight leg: the goal is past the enemy, so stop 15 tiles short of it.
        let fight = dist(goal, enemy) < STAND_OFF * tile;
        let target = if fight {
            let u = unit(enemy, center);
            (
                enemy.0 + u.0 * STAND_OFF * tile,
                enemy.1 + u.1 * STAND_OFF * tile,
            )
        } else {
            goal
        };
        let prev = std::mem::replace(&mut self.last, pos.iter().copied().collect());
        match self.phase {
            "" | "hopping" => {
                let hop_over = near(0.75, &self.slots) || frame.tick().saturating_sub(self.since) >= 10 * 30;
                if self.phase.is_empty() || (!self.final_hop && hop_over) {
                    let route: Vec<P> = q
                        .world_point(center.0, center.1)
                        .zip(q.world_point(target.0, target.1))
                        .and_then(|(a, b)| q.ground_route(a, b, EntityKind::Tank))
                        .map(|r| r.into_iter().map(|p| p.as_tuple()).collect())
                        .unwrap_or_else(|| vec![center, target]);
                    let hop = along(&route, HOP * tile);
                    self.final_hop = dist(hop, target) < 1.0;
                    let slots = Self::line(&q, tile, hop, enemy, pos.len(), pos[0].1);
                    let f = unit(hop, enemy);
                    self.assign(actions, &pos, slots, (-f.1, f.0));
                    self.phase = "hopping";
                    self.since = frame.tick();
                } else if !hop_over {
                    for (id, p) in &pos {
                        let stalled = prev.get(id).is_some_and(|l| dist(*l, *p) < 0.1 * tile);
                        let Some(slot) = self.slots.get(id) else {
                            continue;
                        };
                        if stalled && dist(*slot, *p) > ARRIVED * tile {
                            if let Ok(g) = UnitGroup::new([*id]) {
                                let _ = actions.move_group(&g, slot.0, slot.1, false);
                            }
                        }
                    }
                } else if self.final_hop {
                    for (id, _) in &pos {
                        if let Ok(g) = UnitGroup::new([*id]) {
                            let _ = actions.point_tanks(&g, enemy.0, enemy.1, false);
                        }
                    }
                    self.phase = "pointing";
                    self.since = frame.tick();
                }
                false
            }
            "pointing" => {
                let aligned = frame
                    .owned()
                    .iter()
                    .filter(|e| tanks.contains(&e.id))
                    .filter(|e| {
                        let want = (enemy.1 - e.position.1).atan2(enemy.0 - e.position.0);
                        e.facing.is_some_and(|f| {
                            let d = (f - want).rem_euclid(std::f32::consts::TAU);
                            d.min(std::f32::consts::TAU - d).to_degrees() <= ALIGNED
                        })
                    })
                    .count() as f32;
                if aligned >= (0.75 * n).floor() || frame.tick().saturating_sub(self.since) >= 3 * 30 {
                    self.phase = "advancing";
                    if !fight {
                        return true;
                    }
                    let shift = (goal.0 - center.0, goal.1 - center.1);
                    for (id, slot) in self.slots.iter_mut() {
                        *slot = (slot.0 + shift.0, slot.1 + shift.1);
                        if let Ok(g) = UnitGroup::new([*id]) {
                            let _ = actions.attack_move(&g, slot.0, slot.1, false);
                        }
                    }
                }
                false
            }
            _ => near(0.75, &self.slots),
        }
    }

    fn phase(&self) -> String {
        if self.phase.is_empty() {
            "hopping"
        } else {
            self.phase
        }
        .to_string()
    }
}
