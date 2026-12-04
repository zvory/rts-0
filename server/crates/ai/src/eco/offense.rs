//! Loss-triggered cohorts, following a scout-ranked attack queue. A wave with Tanks forms a rally
//! line 35 tiles short of the target along the ground route, points, and advances in lanes through
//! it; its infantry stage just behind that line and attack-move when the line launches.
use super::{Claims, Role};
use crate::sdk::{
    AiActions, AiBaseSiteId, AiChatTag, AiEntity, AiEntityState, AiFrame, AiRulebook, EntityKind,
    UnitGroup, WorldQueries,
};
use crate::shared_tactics::rally_line::{RallyLine, RallyPhase};
use crate::shared_tactics::{ground_reachable, StagingLine};
/// A Tank wave's rally line stands this far short of the target, along the ground route.
const OFFENSE_STANDOFF_TILES: f32 = 35.0;
/// Infantry stage this many tiles behind the Tank line's last rank.
const INFANTRY_BEHIND_TILES: f32 = 2.0;
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};
type Point = (f32, f32);
#[derive(Default)]
pub(super) struct EcoOffense {
    group: crate::shared_tactics::attack_group::AttackGroup,
    activated: bool,
    cleared: BTreeSet<AiBaseSiteId>,
    has_launched: bool,
    targets: Vec<AiBaseSiteId>,
    index: usize,
    line: Option<StagingLine>,
    reachable: Vec<bool>,
    slots: BTreeMap<u32, Point>,
    cohort: BTreeSet<u32>,
    launched: BTreeSet<u32>,
    orders: crate::order_memory::OrderMemory,
    failed: BTreeMap<u32, u32>,
    /// The current Tank wave's rally line; `None` until a wave with Tanks forms.
    rally: Option<RallyLine>,
}
pub(super) fn combat(kind: EntityKind) -> bool {
    matches!(
        kind,
        EntityKind::Rifleman
            | EntityKind::MachineGunner
            | EntityKind::Panzerfaust
            | EntityKind::Tank
    )
}
fn distance(a: Point, b: Point) -> f32 {
    ((a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1)).det_sqrt()
}
fn value(book: AiRulebook, e: &AiEntity) -> f64 {
    book.cost(e.kind)
        .map_or(0., |c| f64::from(c.steel.saturating_add(c.oil)))
        * f64::from(e.health.current)
        / f64::from(e.health.maximum.max(1))
}
impl EcoOffense {
    pub(super) fn diagnostic(&self, frame: &AiFrame) -> String {
        let state = if !self.activated {
            "waiting_for_15_percent"
        } else if !self.has_targets() {
            "waiting_for_scouts"
        } else if self.has_launched {
            "attacking"
        } else {
            "staging"
        };
        let tanks = frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::Tank && self.cohort.contains(&e.id))
            .collect::<Vec<_>>();
        let ready = tanks
            .iter()
            .filter(|e| {
                self.slots
                    .get(&e.id)
                    .is_some_and(|p| distance(e.position, *p) <= 2. * frame.map().tile_size as f32)
            })
            .count();
        format!(
            "offense={state} rally={:?} target={:?} staged_tanks={ready}/{} launched={} remaining_targets={}",
            self.rally.as_ref().map(RallyLine::phase),
            self.targets.get(self.index),
            tanks.len(),
            self.launched.len(),
            self.targets.len().saturating_sub(self.index)
        )
    }
    pub(super) fn activated(&self) -> bool {
        self.activated
    }
    pub(super) fn has_targets(&self) -> bool {
        self.index < self.targets.len()
    }
    pub(super) fn cleared_sites(&self) -> &BTreeSet<AiBaseSiteId> {
        &self.cleared
    }
    pub(super) fn observe(&mut self, frame: &AiFrame, scouted: &[AiBaseSiteId]) {
        let mined = frame.lifetime_mined();
        let gathered = u64::from(mined.steel) + u64::from(mined.oil);
        let lost = frame
            .observed_enemy_losses()
            .values()
            .map(|l| u64::from(l.steel_value) + u64::from(l.oil_value))
            .sum::<u64>();
        if !self.activated {
            self.activated =
                gathered > 0 && lost > 0 && u128::from(lost) * 100 >= u128::from(gathered) * 15;
        }
        if !self.activated || self.has_targets() {
            return;
        }
        self.targets = scouted
            .iter()
            .copied()
            .filter(|id| !self.cleared.contains(id))
            .collect();
        self.index = 0;
    }
    /// Claim every living combat unit no other role holds yet for the active offensive.
    pub(super) fn claim(&self, frame: &AiFrame, claims: &mut Claims) {
        if !self.activated || self.index >= self.targets.len() {
            return;
        }
        claims.claim_unclaimed(
            Role::Offense,
            frame
                .owned()
                .iter()
                .filter(|e| combat(e.kind) && e.health.current > 0)
                .map(|e| e.id),
        );
    }
    pub(super) fn attack_group(
        &self,
        frame: &AiFrame,
        claims: &Claims,
    ) -> Option<crate::shared_tactics::attack_group::AttackGroupView> {
        self.group
            .view(frame, |id| !claims.outranks(id, Role::Offense))
    }
    pub(super) fn group_active(&self) -> bool {
        self.group.active()
    }
    pub(super) fn group_catching_up(&self) -> bool {
        self.group.catch_up_active()
    }
    pub(super) fn attacking_ids(&self) -> &BTreeSet<u32> {
        &self.launched
    }
    fn target(&self, frame: &AiFrame) -> Option<Point> {
        let id = self.targets.get(self.index)?;
        frame
            .base_sites()
            .iter()
            .find(|b| b.id == *id)
            .map(|b| b.position)
    }
    fn reset_stage(&mut self) {
        self.group = Default::default();
        self.has_launched = false;
        self.line = None;
        self.slots.clear();
        self.cohort.clear();
        self.launched.clear();
        self.orders.clear();
        self.failed.clear();
        self.rally = None;
    }
    fn clear(&self, frame: &AiFrame, target: Point) -> bool {
        let Some(id) = self.targets.get(self.index) else {
            return false;
        };
        let q = WorldQueries::new(frame);
        let size = frame.map().tile_size as f32;
        if q.known_base_depots(*id)
            .iter()
            .any(|d| d.owner != frame.player_id())
        {
            return false;
        }
        if frame.visible_enemies().iter().any(|e| {
            e.health.current > 0
                && (distance(e.position, target) <= 12. * size
                    || e.target.is_some_and(|id| {
                        frame.owned().iter().any(|u| {
                            u.id == id
                                && combat(u.kind)
                                && distance(u.position, target) <= 12. * size
                        })
                    }))
        }) {
            return false;
        }
        let Some(site) = frame.base_sites().iter().find(|b| b.id == *id) else {
            return false;
        };
        std::iter::once(target)
            .chain(
                frame
                    .resources()
                    .iter()
                    .filter(|r| site.resource_ids.contains(&r.id))
                    .map(|r| r.position),
            )
            .all(|p| {
                q.world_point(p.0, p.1)
                    .is_some_and(|p| q.ground_position_is_observable(p))
            })
            && frame
                .owned()
                .iter()
                .any(|e| self.launched.contains(&e.id) && distance(e.position, target) <= 6. * size)
    }
    /// Transfer the assembled wave into one committed group with a shared target.
    #[allow(clippy::too_many_arguments)]
    fn launch_rally_wave(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        claims: &Claims,
        units: &[&AiEntity],
        ready: &[&AiEntity],
        rally_tanks: &[u32],
        target: Point,
    ) {
        let followers = units
            .iter()
            .filter(|e| {
                e.kind != EntityKind::Tank
                    && self.cohort.contains(&e.id)
                    && !claims.outranks(e.id, Role::Offense)
            })
            .chain(ready.iter().filter(|e| !self.cohort.contains(&e.id)))
            .map(|e| e.id)
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect::<Vec<_>>();
        self.launched.extend(followers);
        self.launched.extend(rally_tanks.iter().copied());
        let initial = units
            .iter()
            .copied()
            .filter(|e| self.launched.contains(&e.id) && !claims.outranks(e.id, Role::Offense))
            .collect::<Vec<_>>();
        let assembled = self
            .rally
            .as_ref()
            .map(|r| r.assembled_ids(frame))
            .unwrap_or_default();
        self.group.start(frame, &initial, &assembled, target);
        self.group.refresh(frame, &initial, target);
        let sent = self.group.order(frame, actions, &initial);
        self.has_launched = true;
        if sent {
            actions.announce(AiChatTag::Attacking);
        }
        self.cohort.clear();
        // Reinforcements now rendezvous with the committed group's front.
        self.rally = None;
        self.line = None;
    }
    pub(super) fn step(&mut self, frame: &AiFrame, actions: &mut AiActions, claims: &Claims) {
        if !self.activated {
            return;
        }
        let q = WorldQueries::new(frame);
        // Friendly occupation is public evidence, not an invented enemy base to attack.
        while self.targets.get(self.index).is_some_and(|site| {
            q.known_base_depots(*site)
                .iter()
                .any(|d| d.owner == frame.player_id())
        }) {
            if let Some(id) = self.targets.get(self.index) {
                self.cleared.insert(*id);
            }
            self.index += 1;
            self.reset_stage();
        }
        let Some(mut target) = self.target(frame) else {
            return;
        };
        if !self.launched.is_empty() && self.clear(frame, target) {
            if let Some(id) = self.targets.get(self.index) {
                self.cleared.insert(*id);
            }
            self.index += 1;
            self.reset_stage();
            let Some(next) = self.target(frame) else {
                return;
            };
            target = next;
        }
        let units = frame
            .owned()
            .iter()
            .filter(|e| claims.holds(e.id, Role::Offense) && e.health.current > 0)
            .collect::<Vec<_>>();
        let alive = units.iter().map(|e| e.id).collect::<BTreeSet<_>>();
        self.launched.retain(|id| alive.contains(id));
        self.cohort.retain(|id| alive.contains(id));
        self.slots
            .retain(|id, _| alive.contains(id) && !self.launched.contains(id));
        self.orders.retain(|id| alive.contains(&id));
        self.failed.retain(|id, _| alive.contains(id));
        for id in claims.released() {
            self.orders.forget(*id);
            self.group.forget_order(*id);
        }
        if !self.group.active() && !self.launched.is_empty() {
            let initial = units
                .iter()
                .copied()
                .filter(|e| self.launched.contains(&e.id) && !claims.outranks(e.id, Role::Offense))
                .collect::<Vec<_>>();
            self.group.start(frame, &initial, &self.launched, target);
        }
        if self.group.active() {
            let eligible = units
                .iter()
                .copied()
                .filter(|e| !claims.outranks(e.id, Role::Offense))
                .collect::<Vec<_>>();
            self.group.refresh(frame, &eligible, target);
            self.group.order(frame, actions, &eligible);
            self.launched = self
                .group
                .view(frame, |_| true)
                .map(|g| g.members)
                .unwrap_or_default();
            return;
        }
        let mut waiting = units
            .iter()
            .filter(|e| !self.launched.contains(&e.id))
            .copied()
            .collect::<Vec<_>>();
        waiting.sort_by_key(|e| (e.kind != EntityKind::Tank, e.id));
        // Snapshot each wave: ongoing auto-production cannot postpone its departure forever.
        if self.cohort.is_empty() && (!self.has_launched || waiting.len() >= 20) {
            self.cohort.extend(waiting.iter().map(|e| e.id));
        }
        // A wave with Tanks: they form the rally line, which decides when the wave launches.
        let rally_tanks = waiting
            .iter()
            .filter(|e| {
                e.kind == EntityKind::Tank
                    && self.cohort.contains(&e.id)
                    && !claims.outranks(e.id, Role::Offense)
            })
            .map(|e| e.id)
            .collect::<Vec<_>>();
        let armored = units
            .iter()
            .any(|e| e.kind == EntityKind::Tank && self.cohort.contains(&e.id));
        let mut rally_phase = None;
        if armored && !rally_tanks.is_empty() {
            let rally = self
                .rally
                .get_or_insert_with(|| RallyLine::with_standoff(OFFENSE_STANDOFF_TILES));
            rally_phase =
                Some(rally.assemble_group(frame, actions, &rally_tanks, target, target, true));
            if let Some((anchor, _)) = rally.anchor() {
                let staged = waiting
                    .iter()
                    .copied()
                    .filter(|e| {
                        self.cohort.contains(&e.id) && !claims.outranks(e.id, Role::Offense)
                    })
                    .collect::<Vec<_>>();
                self.group.prepare(frame, &staged, anchor, target);
            }
        }
        if self.line.is_none() {
            let Some(home) = frame.players().iter().find(|p| p.id == frame.player_id()) else {
                return;
            };
            let size = frame.map().tile_size as f32;
            let home = (
                (home.start_tile.0 as f32 + 0.5) * size,
                (home.start_tile.1 as f32 + 0.5) * size,
            );
            self.line = if armored {
                // Infantry stand just behind the Tank line's last rank, facing the same way.
                self.rally.as_ref().and_then(|rally| {
                    let (center, forward) = rally.anchor()?;
                    let back = (rally.ranks().max(1) as f32 * 2. + INFANTRY_BEHIND_TILES) * size;
                    Some(StagingLine::at(
                        (center.0 - forward.0 * back, center.1 - forward.1 * back),
                        forward,
                    ))
                })
            } else {
                StagingLine::on_axis(frame.map(), home, target)
            };
            if self.line.is_some() {
                self.reachable = ground_reachable(frame.map(), home);
            }
        }
        let Some(line) = self.line else {
            return;
        };
        let size = frame.map().tile_size as f32;
        // Spread the full cohort over exactly three ranks, each two tiles behind the last.
        let armor_columns = waiting
            .iter()
            .filter(|e| e.kind == EntityKind::Tank)
            .count()
            .div_ceil(3)
            .max(1);
        let columns = waiting.len().div_ceil(3) + armor_columns * 2 + 4;
        for (rank_index, e) in waiting.iter().enumerate() {
            if claims.outranks(e.id, Role::Offense)
                || (armored && e.kind == EntityKind::Tank && self.cohort.contains(&e.id))
            {
                continue;
            }
            if !self.slots.contains_key(&e.id)
                && self
                    .failed
                    .get(&e.id)
                    .is_none_or(|t| frame.tick().saturating_sub(*t) >= 90)
            {
                let mut occupied = self.slots.values().copied().collect::<Vec<_>>();
                let mut selected = None;
                'rows: for offset in 0..3 {
                    let row = (rank_index + offset) % 3;
                    let row = line.shifted_back(row as f32 * 2. * size);
                    for _ in 0..8 {
                        let Some(p) = row.free_slot_rank(
                            frame,
                            e.kind,
                            occupied.iter().copied(),
                            &self.reachable,
                            // Existing infantry posts can occupy the original Tank columns.
                            // Search the whole formation frontage for new armor as well.
                            columns,
                        ) else {
                            break;
                        };
                        let reachable = q
                            .world_point(e.position.0, e.position.1)
                            .zip(q.world_point(p.0, p.1))
                            .and_then(|(a, b)| q.ground_route(a, b, e.kind))
                            .is_some();
                        if reachable {
                            selected = Some(p);
                            break 'rows;
                        }
                        occupied.push(p);
                    }
                }
                if let Some(p) = selected {
                    self.slots.insert(e.id, p);
                } else {
                    self.failed.insert(e.id, frame.tick());
                }
            }
        }
        let Some(book) = AiRulebook::for_frame(frame) else {
            return;
        };
        let ready = waiting
            .iter()
            .filter(|e| !claims.outranks(e.id, Role::Offense))
            .filter(|e| {
                let arrival_tiles = if e.kind == EntityKind::Tank { 2.0 } else { 0.9 };
                self.slots
                    .get(&e.id)
                    .is_some_and(|p| distance(e.position, *p) <= size * arrival_tiles)
            })
            .copied()
            .collect::<Vec<_>>();
        let required = units
            .iter()
            .filter(|e| {
                self.cohort.contains(&e.id)
                    && !claims.outranks(e.id, Role::Offense)
                    && self.slots.contains_key(&e.id)
            })
            .map(|e| value(book, e))
            .sum::<f64>();
        let assembled = ready
            .iter()
            .filter(|e| {
                self.cohort.contains(&e.id)
                    && !claims.outranks(e.id, Role::Offense)
                    && self.slots.contains_key(&e.id)
            })
            .map(|e| value(book, e))
            .sum::<f64>();
        // Armor leads the offensive: the rally line's own gates launch a Tank wave, and late
        // infantry cannot hold it. Infantry-only waves keep the value gate below.
        if armored && rally_phase == Some(RallyPhase::Advancing) {
            self.launch_rally_wave(frame, actions, claims, &units, &ready, &rally_tanks, target);
        }
        let wave_ready = if armored {
            false
        } else {
            required > 0. && assembled >= required * 0.9 && ready.len() >= 20.min(self.cohort.len())
        };
        if wave_ready {
            let ids = ready.iter().map(|e| e.id).collect::<Vec<_>>();
            let mut sent = false;
            for chunk in ids.chunks(rts_contract::MAX_UNITS_PER_COMMAND) {
                if UnitGroup::new(chunk.iter().copied())
                    .and_then(|g| actions.attack_move(&g, target.0, target.1, false))
                    .is_ok()
                {
                    sent = true;
                    self.has_launched = true;
                    for id in chunk {
                        self.launched.insert(*id);
                        self.slots.remove(id);
                        self.orders.record_move(*id, frame.tick(), ());
                    }
                }
            }
            if sent {
                actions.announce(AiChatTag::Attacking);
                self.cohort.clear();
            }
        }
        if self.has_launched && !self.group.active() {
            let initial = units
                .iter()
                .copied()
                .filter(|e| self.launched.contains(&e.id) && !claims.outranks(e.id, Role::Offense))
                .collect::<Vec<_>>();
            self.group.start(frame, &initial, &self.launched, target);
            self.group.refresh(frame, &initial, target);
            self.group.order(frame, actions, &initial);
        }
        for e in units {
            if claims.outranks(e.id, Role::Offense) {
                continue;
            }
            let Ok(group) = UnitGroup::new([e.id]) else {
                continue;
            };
            if self.launched.contains(&e.id) {
                let resume = !self.orders.was_issued(e.id)
                    || (e.state == AiEntityState::Idle
                        && self
                            .orders
                            .issued(e.id)
                            .is_none_or(|i| frame.tick().saturating_sub(i.tick) >= 90));
                if resume
                    && actions
                        .attack_move(&group, target.0, target.1, false)
                        .is_ok()
                {
                    self.orders.note_issued(e.id, frame.tick(), ());
                }
                continue;
            }
            let Some(p) = self.slots.get(&e.id).copied() else {
                continue;
            };
            if distance(e.position, p) <= size * 0.9 {
                if !self.orders.is_held(e.id) && actions.hold_position(&group, false).is_ok() {
                    self.orders.record_hold(e.id);
                }
                continue;
            }
            if self
                .orders
                .issued(e.id)
                .is_some_and(|i| frame.tick().saturating_sub(i.tick) < 90)
                || (self.orders.was_issued(e.id) && e.state != AiEntityState::Idle)
            {
                continue;
            }
            let route = q
                .world_point(e.position.0, e.position.1)
                .zip(q.world_point(p.0, p.1))
                .and_then(|(a, b)| q.ground_route(a, b, e.kind));
            let Some(route) = route else {
                self.slots.remove(&e.id);
                self.orders.forget_issued(e.id);
                continue;
            };
            let points = crate::sdk::ground_route_corners(
                &route.iter().map(|p| p.as_tuple()).collect::<Vec<_>>(),
            );
            let points = points.into_iter().skip(1).take(24).collect::<Vec<_>>();
            if let Some((first, rest)) = points.split_first() {
                if actions.move_route(&group, *first, rest).is_ok() {
                    self.orders.record_move(e.id, frame.tick(), ());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
