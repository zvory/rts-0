//! Rally line. The rally point is where the Tanks' ground route to the enemy first comes within the
//! standoff (15 tiles by default; Eco's base attack uses 35) of it; Tanks Move to slots on a line through it perpendicular to the enemy, in ranks of at
//! most 6 Tanks 2 tiles apart, and a slot must see the rally point over open ground, so no slot
//! lies across water; Tanks nearer the enemy take the front rank and left Tanks the left slots. When 75% stand in their slots, or 15
//! seconds after half of them do, every Tank points at the enemy. When 75% face within 20 degrees
//! of it, or after 3 seconds, every Tank attack-moves along its own lane to its slot shifted
//! forward to the goal; stragglers are never waited for. New Tanks get slots on the same line; the
//! strategic line follows enemy movement only once, beyond eight tiles before launch; blocked slots
//! always trigger a fresh open-ground plan.
//! Defensive combined-arms staging supplies its shared geometry through `stage` instead.
use super::{distance, Point};
use crate::sdk::{
    AiActions, AiEntity, AiEntityState, AiFrame, EntityKind, UnitGroup, WorldQueries,
};
use rts_rules::math::GameplayMath as _;
use std::collections::BTreeMap;

const RANK: usize = 6;
const GAP_TILES: f32 = 2.0;
const STANDOFF_TILES: f32 = 15.0;
const REPLAN_TILES: f32 = 8.0;
const ALIGNED_DEG: f32 = 20.0;
const REISSUE_TICKS: u32 = 90;
/// Go with whoever is ready once this share (percent) is ready, or once the phase lasts this long.
const READY_SHARE: usize = 75;
const FORM_TICKS: u32 = 15 * rts_rules::balance::TICK_HZ;
const POINT_TICKS: u32 = 3 * rts_rules::balance::TICK_HZ;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum RallyPhase {
    #[default]
    Forming,
    Pointing,
    Advancing,
}

#[derive(Debug, Default)]
pub(crate) struct RallyLine {
    slots: BTreeMap<u32, Point>,
    planned: BTreeMap<u32, Point>,
    shift: Point,
    enemy: Point,
    /// Fixed line geometry: rally point and unit direction toward the enemy.
    anchor: Option<(Point, Point)>,
    replanned: bool,
    fixed_anchor: bool,
    phase: RallyPhase,
    phase_since: Option<u32>,
    issued: BTreeMap<u32, u32>,
    /// Standoff from the enemy in tiles; zero means `STANDOFF_TILES`.
    standoff_tiles: f32,
}

fn sub(a: Point, b: Point) -> Point {
    (a.0 - b.0, a.1 - b.1)
}
fn dot(a: Point, b: Point) -> f32 {
    a.0 * b.0 + a.1 * b.1
}
fn unit_vec(a: Point) -> Point {
    let l = a.0.det_hypot(a.1).max(1.);
    (a.0 / l, a.1 / l)
}

/// The first point on the Tanks' ground route to the enemy that is within `standoff` of it; the
/// straight-line point when there is no route.
fn route_rally(q: &WorldQueries, from: Point, enemy: Point, standoff: f32) -> Point {
    let straight = {
        let f = unit_vec(sub(enemy, from));
        (enemy.0 - f.0 * standoff, enemy.1 - f.1 * standoff)
    };
    let Some(route) = q
        .world_point(from.0, from.1)
        .zip(q.world_point(enemy.0, enemy.1))
        .and_then(|(a, b)| q.ground_route(a, b, EntityKind::Tank))
    else {
        return straight;
    };
    let points: Vec<Point> = route.iter().map(|p| p.as_tuple()).collect();
    if points
        .first()
        .is_some_and(|p| distance(*p, enemy) <= standoff)
    {
        return from;
    }
    for pair in points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if distance(b, enemy) <= standoff {
            // Walk this segment in small steps to the first point inside the standoff circle.
            let steps = (distance(a, b) / 4.0).ceil().max(1.0) as i32;
            for i in 1..=steps {
                let f = i as f32 / steps as f32;
                let p = (a.0 + (b.0 - a.0) * f, a.1 + (b.1 - a.1) * f);
                if distance(p, enemy) <= standoff {
                    return p;
                }
            }
            return b;
        }
    }
    straight
}

/// Ideal slots, before snapping: front rank = Tanks nearest the enemy, each rank left to right.
pub(crate) fn line_slots(
    tanks: &[(u32, Point)],
    rally: Point,
    forward: Point,
    gap: f32,
) -> Vec<(u32, Point)> {
    let side = (-forward.1, forward.0);
    let mut order = tanks.to_vec();
    order.sort_by(|a, b| {
        dot(b.1, forward)
            .total_cmp(&dot(a.1, forward))
            .then(a.0.cmp(&b.0))
    });
    let mut out = Vec::new();
    for (r, rank) in order.chunks(RANK).enumerate() {
        let mut rank = rank.to_vec();
        rank.sort_by(|a, b| {
            dot(a.1, side)
                .total_cmp(&dot(b.1, side))
                .then(a.0.cmp(&b.0))
        });
        let width = (rank.len() as f32 - 1.) * gap;
        for (i, (id, _)) in rank.iter().enumerate() {
            let along = i as f32 * gap - width / 2.;
            let back = r as f32 * gap;
            out.push((
                *id,
                (
                    rally.0 + side.0 * along - forward.0 * back,
                    rally.1 + side.1 * along - forward.1 * back,
                ),
            ));
        }
    }
    out
}

/// True when the share reached `READY_SHARE`, or the phase clock ran out.
pub(crate) fn gate(ready: usize, total: usize, elapsed: Option<u32>, limit: u32) -> bool {
    ready * 100 >= total * READY_SHARE || elapsed.is_some_and(|e| e >= limit)
}

impl RallyLine {
    /// Defensive combined-arms assembly receives its geometry from the shared staging plan.
    pub(crate) fn fixed() -> Self {
        Self {
            fixed_anchor: true,
            ..Self::default()
        }
    }

    /// Rebuild both slots and phase timing when the shared defensive staging plan moves.
    /// Launched forces keep their commitment and are never pulled back into assembly.
    pub(crate) fn stage(&mut self, rally: Point, enemy: Point, goal: Point) {
        if self.launched() {
            return;
        }
        self.anchor = Some((rally, unit_vec(sub(enemy, rally))));
        self.enemy = enemy;
        self.shift = sub(goal, rally);
        self.phase = RallyPhase::Forming;
        self.phase_since = None;
        self.slots.clear();
        self.issued.clear();
    }

    /// A line whose rally point stands `tiles` short of the enemy along the route.
    pub(crate) fn with_standoff(tiles: f32) -> Self {
        Self {
            standoff_tiles: tiles,
            ..Self::default()
        }
    }
    fn standoff_tiles(&self) -> f32 {
        if self.standoff_tiles > 0. {
            self.standoff_tiles
        } else {
            STANDOFF_TILES
        }
    }
    /// The fixed rally point and unit direction toward the enemy, once planned.
    pub(crate) fn anchor(&self) -> Option<(Point, Point)> {
        self.anchor
    }
    /// Number of ranks the planned line uses.
    pub(crate) fn ranks(&self) -> usize {
        self.slots.len().div_ceil(RANK)
    }
    pub(crate) fn phase(&self) -> RallyPhase {
        self.phase
    }
    pub(crate) fn launched(&self) -> bool {
        self.phase == RallyPhase::Advancing
    }

    fn plan(&mut self, frame: &AiFrame, tanks: &[&AiEntity], enemy: Point, goal: Point) {
        let tile = frame.map().tile_size as f32;
        let n = tanks.len() as f32;
        let centroid = tanks.iter().fold((0., 0.), |a, t| {
            (a.0 + t.position.0 / n, a.1 + t.position.1 / n)
        });
        let q = WorldQueries::new(frame);
        let (wanted, forward) = self.anchor.unwrap_or_else(|| {
            let p = route_rally(&q, centroid, enemy, self.standoff_tiles() * tile);
            (p, unit_vec(sub(enemy, p)))
        });
        if !self.slots.is_empty() {
            self.issued.clear();
        }
        self.slots.clear();
        self.planned = tanks.iter().map(|t| (t.id, t.position)).collect();
        self.phase = RallyPhase::Forming;
        self.phase_since = None;
        // A centroid can lie inside a Depot although every Tank stands outside it. Flood
        // actual Tank positions, never interpret an unavailable component as open ground.
        let mut fields: Vec<crate::sdk::AiGroundReachability> = Vec::new();
        let mut component = BTreeMap::new();
        for tank in tanks {
            let Some(point) = q.world_point(tank.position.0, tank.position.1) else {
                continue;
            };
            let field = fields.iter().position(|f| f.contains(point)).or_else(|| {
                let field = q.ground_reachability(point, EntityKind::Tank)?;
                fields.push(field);
                Some(fields.len() - 1)
            });
            if let Some(field) = field {
                component.insert(tank.id, field);
            }
        }
        let Some(index) =
            (0..fields.len()).max_by_key(|i| component.values().filter(|j| *j == i).count())
        else {
            return;
        };
        let field = &fields[index];
        let poses: Vec<_> = tanks
            .iter()
            .filter(|t| component.get(&t.id) == Some(&index))
            .map(|t| (t.id, t.position))
            .collect();
        let clear = |p: Point| {
            q.world_point(p.0, p.1)
                .is_some_and(|w| field.contains(w) && q.unit_staging_clear(w, EntityKind::Tank))
        };
        let behind = |p: Point| !self.fixed_anchor || dot(sub(p, wanted), forward) <= 0.01;
        // Translate the whole line together to the nearest open alternative within twelve
        // tiles per axis. Defensive alternatives stay on the rear side of the original safe plane.
        let mut candidates = Vec::new();
        for dx in -12..=12i32 {
            for dy in -12..=12i32 {
                candidates.push((wanted.0 + dx as f32 * tile, wanted.1 + dy as f32 * tile));
            }
        }
        candidates.sort_by(|a, b| {
            distance(*a, wanted)
                .total_cmp(&distance(*b, wanted))
                .then(a.0.total_cmp(&b.0))
                .then(a.1.total_cmp(&b.1))
        });
        for rally in candidates {
            if !behind(rally) || !clear(rally) {
                continue;
            }
            let slots = line_slots(&poses, rally, forward, GAP_TILES * tile);
            if slots.iter().all(|(_, p)| {
                behind(*p) && clear(*p) && {
                    let steps = (distance(*p, rally) / (tile * 0.5)).ceil().max(1.) as i32;
                    (0..=steps).all(|i| {
                        let f = i as f32 / steps as f32;
                        clear((p.0 + (rally.0 - p.0) * f, p.1 + (rally.1 - p.1) * f))
                    })
                }
            }) {
                self.anchor = Some((rally, forward));
                self.shift = sub(goal, rally);
                self.enemy = enemy;
                self.slots.extend(slots);
                self.issued.clear();
                return;
            }
        }
        // No safe formation exists in the bounded search: wait and retry, never issue an
        // unchecked desired slot inside a building or send an unassigned Tank to the enemy.
    }

    pub(crate) fn assembled_ids(&self, frame: &AiFrame) -> std::collections::BTreeSet<u32> {
        frame
            .owned()
            .iter()
            .filter(|e| {
                self.slots
                    .get(&e.id)
                    .is_some_and(|p| distance(e.position, *p) <= 1.5 * frame.map().tile_size as f32)
            })
            .map(|e| e.id)
            .collect()
    }
    pub(crate) fn assemble_group(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        members: &[u32],
        enemy: Point,
        goal: Point,
        ready: bool,
    ) -> RallyPhase {
        self.step_inner(frame, actions, members, enemy, goal, ready, false)
    }
    /// Orders `members` (living owned Tanks) for one decision and returns the phase.
    #[cfg(test)]
    pub(crate) fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        members: &[u32],
        enemy: Point,
        goal: Point,
    ) -> RallyPhase {
        self.step_with_launch_gate(frame, actions, members, enemy, goal, true)
    }

    /// Formation and facing progress normally, but one army-level gate authorizes the launch.
    #[cfg(test)]
    pub(crate) fn step_with_launch_gate(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        members: &[u32],
        enemy: Point,
        goal: Point,
        launch_ready: bool,
    ) -> RallyPhase {
        self.step_inner(frame, actions, members, enemy, goal, launch_ready, true)
    }
    #[allow(clippy::too_many_arguments)]
    fn step_inner(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        members: &[u32],
        enemy: Point,
        goal: Point,
        launch_ready: bool,
        advance_orders: bool,
    ) -> RallyPhase {
        let tile = frame.map().tile_size as f32;
        let live: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| members.contains(&e.id))
            .collect();
        if live.is_empty() {
            return self.phase;
        }
        if !self.launched() {
            let newcomer = live.iter().any(|e| {
                self.planned.get(&e.id).is_none_or(|old| {
                    !self.slots.contains_key(&e.id) && distance(*old, e.position) > tile
                })
            });
            let moved = !self.fixed_anchor
                && !self.replanned
                && !self.slots.is_empty()
                && distance(self.enemy, enemy) > REPLAN_TILES * tile;
            if moved {
                self.replanned = true;
                self.anchor = None;
            }
            let q = WorldQueries::new(frame);
            let blocked = self.slots.values().any(|p| {
                q.world_point(p.0, p.1)
                    .is_none_or(|w| !q.unit_staging_clear(w, EntityKind::Tank))
            });
            let departed = self
                .planned
                .keys()
                .any(|id| !live.iter().any(|e| e.id == *id));
            if self.slots.is_empty() || newcomer || departed || moved || blocked {
                self.plan(frame, &live, enemy, goal);
            }
        }
        if self.fixed_anchor {
            let moved = distance(self.enemy, enemy) > 2. * tile;
            if !self.launched() || distance(self.enemy, enemy) > 5. * tile {
                if let Some((anchor, _)) = self.anchor {
                    self.shift = sub(goal, anchor);
                }
                self.enemy = enemy;
                if moved {
                    self.issued.clear();
                }
            }
        }
        let target = |id: u32, advancing: bool| {
            let s = self.slots.get(&id).copied().unwrap_or(goal);
            if advancing && self.slots.contains_key(&id) {
                (s.0 + self.shift.0, s.1 + self.shift.1)
            } else {
                s
            }
        };
        let aim = self.enemy;
        let aligned = |e: &AiEntity| {
            let want = sub(aim, e.position);
            e.facing.is_some_and(|h| {
                let d = (h - want.1.det_atan2(want.0)).rem_euclid(std::f32::consts::TAU);
                d.min(std::f32::consts::TAU - d).to_degrees() <= ALIGNED_DEG
            })
        };
        let now = frame.tick();
        let in_slots = live
            .iter()
            .filter(|e| {
                self.slots.contains_key(&e.id)
                    && distance(e.position, target(e.id, false)) <= 1.5 * tile
            })
            .count();
        // The form-up clock starts once half the line stands; pointing's clock starts at once.
        if self.phase != RallyPhase::Forming || in_slots * 2 >= live.len() {
            self.phase_since.get_or_insert(now);
        }
        let elapsed = self.phase_since.map(|since| now.saturating_sub(since));
        let next = match self.phase {
            RallyPhase::Forming if gate(in_slots, live.len(), elapsed, FORM_TICKS) => {
                Some(RallyPhase::Pointing)
            }
            RallyPhase::Pointing
                if launch_ready
                    && gate(
                        live.iter().filter(|e| aligned(e)).count(),
                        live.len(),
                        elapsed,
                        POINT_TICKS,
                    ) =>
            {
                Some(RallyPhase::Advancing)
            }
            _ => None,
        };
        if let Some(next) = next {
            self.phase = next;
            self.phase_since = Some(now);
            self.issued.clear();
        }
        if self.launched() && !advance_orders {
            return self.phase;
        }
        // Orders: once per phase, then again for idle Tanks that have not finished it.
        self.issued.retain(|id, _| members.contains(id));
        let advancing = self.launched();
        for e in &live {
            if !advancing && !self.slots.contains_key(&e.id) {
                // The response owns this Tank even without a safe slot. Cancel an old
                // expansion route instead of letting it keep marching under stale orders.
                if let std::collections::btree_map::Entry::Vacant(entry) = self.issued.entry(e.id) {
                    if let Ok(group) = UnitGroup::new([e.id]) {
                        if actions.hold_position(&group, false).is_ok() {
                            entry.insert(now);
                        }
                    }
                }
                continue;
            }
            let fresh = !self.issued.contains_key(&e.id);
            let stale = self
                .issued
                .get(&e.id)
                .is_some_and(|t| now.saturating_sub(*t) >= REISSUE_TICKS)
                && e.state == AiEntityState::Idle;
            let t = target(e.id, advancing);
            let done = match self.phase {
                RallyPhase::Pointing => aligned(e),
                _ => distance(e.position, t) <= tile,
            };
            if !(fresh || (stale && !done)) {
                continue;
            }
            let Ok(group) = UnitGroup::new([e.id]) else {
                continue;
            };
            let sent = match self.phase {
                RallyPhase::Forming => actions.move_group(&group, t.0, t.1, false),
                RallyPhase::Pointing => actions.point_tanks(&group, aim.0, aim.1, false),
                RallyPhase::Advancing => actions.attack_move(&group, t.0, t.1, false),
            };
            if sent.is_ok() {
                self.issued.insert(e.id, now);
            }
        }
        self.phase
    }
}

#[cfg(test)]
mod tests;
