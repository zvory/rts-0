//! One committed force: shared target, stable front, and arrivals that must physically catch up.
use crate::sdk::{
    AiActions, AiEntity, AiEntityState, AiFrame, EntityKind, UnitGroup, WorldQueries,
};
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};
type Point = (f32, f32);
const JOIN_TILES: f32 = 9.;
fn distance(a: Point, b: Point) -> f32 {
    (a.0 - b.0).det_hypot(a.1 - b.1)
}
#[derive(Clone, Debug)]
pub(crate) struct AttackGroupView {
    pub epoch: u32,
    pub members: BTreeSet<u32>,
    pub anchor: Point,
    pub target: Point,
}
#[derive(Default, Debug)]
pub(crate) struct AttackGroup {
    members: BTreeSet<u32>,
    leader: Option<u32>,
    anchor: Option<Point>,
    target: Option<Point>,
    epoch: Option<u32>,
    launched: bool,
    pending: bool,
    issued: BTreeMap<u32, (Point, u32)>,
}
impl AttackGroup {
    pub(crate) fn active(&self) -> bool {
        self.launched
    }
    pub(crate) fn catch_up_active(&self) -> bool {
        self.active() && self.pending
    }
    pub(crate) fn forget_order(&mut self, id: u32) {
        self.issued.remove(&id);
    }
    pub(crate) fn prepare(
        &mut self,
        frame: &AiFrame,
        units: &[&AiEntity],
        anchor: Point,
        target: Point,
    ) {
        if self.active() {
            return;
        }
        self.epoch.get_or_insert(frame.tick());
        self.anchor = Some(anchor);
        self.target = Some(target);
        let radius = JOIN_TILES * frame.map().tile_size as f32;
        let q = WorldQueries::new(frame);
        self.members = units
            .iter()
            .filter(|e| {
                distance(e.position, anchor) <= radius
                    && q.world_point(e.position.0, e.position.1)
                        .zip(q.world_point(anchor.0, anchor.1))
                        .and_then(|(a, b)| q.ground_route(a, b, e.kind))
                        .is_some()
            })
            .map(|e| e.id)
            .collect();
    }
    pub(crate) fn start(
        &mut self,
        frame: &AiFrame,
        initial: &[&AiEntity],
        assembled: &BTreeSet<u32>,
        target: Point,
    ) {
        if self.active() {
            return;
        }
        let seed = initial
            .iter()
            .filter(|e| assembled.contains(&e.id))
            .min_by(|a, b| {
                distance(a.position, target)
                    .total_cmp(&distance(b.position, target))
                    .then(a.id.cmp(&b.id))
            })
            .or_else(|| {
                initial
                    .iter()
                    .filter(|e| e.kind != EntityKind::Tank)
                    .min_by(|a, b| {
                        distance(a.position, target)
                            .total_cmp(&distance(b.position, target))
                            .then(a.id.cmp(&b.id))
                    })
            });
        let Some(seed) = seed else {
            return;
        };
        self.epoch.get_or_insert(frame.tick());
        self.launched = true;
        self.members.clear();
        self.target = Some(target);
        self.anchor = Some(seed.position);
        self.leader = Some(seed.id);
        // The already responding infantry all attack on go-time. Unassembled Tanks catch up.
        self.members.extend(
            initial
                .iter()
                .filter(|e| e.kind != EntityKind::Tank || assembled.contains(&e.id))
                .map(|e| e.id),
        );
    }
    pub(crate) fn refresh(&mut self, frame: &AiFrame, units: &[&AiEntity], target: Point) {
        if !self.active() {
            return;
        }
        self.target = Some(target);
        self.members
            .retain(|id| units.iter().any(|e| e.id == *id && e.health.current > 0));
        let Some(old) = self.anchor else {
            return;
        };
        let radius = JOIN_TILES * frame.map().tile_size as f32;
        let leader = units
            .iter()
            .find(|e| Some(e.id) == self.leader && self.members.contains(&e.id))
            .or_else(|| {
                units
                    .iter()
                    .filter(|e| self.members.contains(&e.id) && distance(e.position, old) <= radius)
                    .min_by(|a, b| {
                        distance(a.position, target)
                            .total_cmp(&distance(b.position, target))
                            .then(a.id.cmp(&b.id))
                    })
            });
        if let Some(leader) = leader {
            self.leader = Some(leader.id);
            self.anchor = Some(leader.position);
        } else {
            self.leader = None;
        }
        let anchor = self.anchor.unwrap_or(old);
        let q = WorldQueries::new(frame);
        for e in units
            .iter()
            .filter(|e| !self.members.contains(&e.id) && distance(e.position, anchor) <= radius)
            .copied()
            .collect::<Vec<_>>()
        {
            if q.world_point(e.position.0, e.position.1)
                .zip(q.world_point(anchor.0, anchor.1))
                .and_then(|(a, b)| q.ground_route(a, b, e.kind))
                .is_some()
            {
                self.members.insert(e.id);
            }
        }
        self.issued
            .retain(|id, _| units.iter().any(|e| e.id == *id));
        self.pending = units.iter().any(|e| !self.members.contains(&e.id));
    }
    pub(crate) fn view(
        &self,
        frame: &AiFrame,
        allowed: impl Fn(u32) -> bool,
    ) -> Option<AttackGroupView> {
        let anchor = self.anchor?;
        let target = self.target?;
        let radius = JOIN_TILES * frame.map().tile_size as f32;
        Some(AttackGroupView {
            epoch: self.epoch?,
            anchor,
            target,
            members: frame
                .owned()
                .iter()
                .filter(|e| {
                    e.health.current > 0
                        && allowed(e.id)
                        && self.members.contains(&e.id)
                        && distance(e.position, anchor) <= radius
                })
                .map(|e| e.id)
                .collect(),
        })
    }
    pub(crate) fn catching_up(&self, units: &[&AiEntity]) -> bool {
        self.active() && units.iter().any(|e| !self.members.contains(&e.id))
    }
    pub(crate) fn order(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        units: &[&AiEntity],
    ) -> bool {
        let Some(target) = self.target else {
            return false;
        };
        let Some(anchor) = self.anchor else {
            return false;
        };
        let mut sent = false;
        let tile = frame.map().tile_size as f32;
        let q = WorldQueries::new(frame);
        let infantry = units
            .iter()
            .filter(|e| self.members.contains(&e.id) && e.kind != EntityKind::Tank)
            .copied()
            .collect::<Vec<_>>();
        let dx = target.0 - anchor.0;
        let dy = target.1 - anchor.1;
        let length = dx.det_hypot(dy).max(1.);
        let forward = (dx / length, dy / length);
        let side = (-forward.1, forward.0);
        for (row, chunk) in infantry.chunks(8).enumerate() {
            let rank = if row == 0 {
                0.
            } else {
                row.div_ceil(2) as f32 * if row % 2 == 1 { -1. } else { 1. }
            };
            let center = (
                target.0 + forward.0 * rank * 1.25 * tile,
                target.1 + forward.1 * rank * 1.25 * tile,
            );
            let half = (chunk.len() - 1) as f32 * 1.25 * tile * 0.5;
            let points = [
                (center.0 - side.0 * half, center.1 - side.1 * half),
                (center.0 + side.0 * half, center.1 + side.1 * half),
            ]
            .map(|p| {
                (
                    p.0.clamp(tile * 0.5, (frame.map().width as f32 - 0.5) * tile),
                    p.1.clamp(tile * 0.5, (frame.map().height as f32 - 0.5) * tile),
                )
            });
            let fresh = chunk
                .iter()
                .any(|e| self.needs_order(frame, e, target, tile));
            if fresh
                && UnitGroup::new(chunk.iter().map(|e| e.id))
                    .and_then(|g| actions.formation_move(&g, &points, true, false))
                    .is_ok()
            {
                sent = true;
                for e in chunk {
                    self.issued.insert(e.id, (target, frame.tick()));
                }
            }
        }
        for e in units
            .iter()
            .filter(|e| e.kind == EntityKind::Tank || !self.members.contains(&e.id))
        {
            let destination = if self.members.contains(&e.id) {
                target
            } else {
                anchor
            };
            if !self.needs_order(frame, e, destination, tile) {
                continue;
            }
            let destination = q
                .world_point(destination.0, destination.1)
                .map(|p| p.as_tuple())
                .unwrap_or(anchor);
            if UnitGroup::new([e.id])
                .and_then(|g| actions.attack_move(&g, destination.0, destination.1, false))
                .is_ok()
            {
                sent = true;
                self.issued.insert(e.id, (destination, frame.tick()));
            }
        }
        sent
    }
    fn needs_order(&self, frame: &AiFrame, e: &AiEntity, target: Point, tile: f32) -> bool {
        self.issued.get(&e.id).is_none_or(|(old, t)| {
            distance(*old, target) > 2. * tile
                || e.state == AiEntityState::Idle && frame.tick().saturating_sub(*t) >= 90
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sdk::actions::AiActionRequest;
    use crate::shared_tactics::response::test_fixture;
    #[test]
    fn assembling_group_keeps_support_identity_and_only_near_reachable_members_count() {
        let (start, mut s) = test_fixture(1, 2, 1);
        for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
            e.x = 40.5 * 32.;
        }
        s.entities.iter_mut().find(|e| e.id == 101).unwrap().x = 28.5 * 32.;
        let target = (70.5 * 32., 60.5 * 32.);
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let units = f.owned().iter().collect::<Vec<_>>();
        let mut group = AttackGroup::default();
        group.prepare(&f, &units, (40.5 * 32., 60.5 * 32.), target);
        let before = group.view(&f, |_| true).unwrap();
        assert!(before.members.contains(&100));
        assert!(!before.members.contains(&101));
        assert!(!group.active());
        s.tick += 9;
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let units = f.owned().iter().collect::<Vec<_>>();
        group.start(&f, &units, &BTreeSet::from([100]), target);
        assert_eq!(group.view(&f, |_| true).unwrap().epoch, before.epoch);
        assert!(!group.members.contains(&101));
    }
    #[test]
    fn late_infantry_catch_up_to_front_before_joining_and_attacking_common_target() {
        let (start, mut s) = test_fixture(1, 1, 1);
        for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
            e.x = 40.5 * 32.;
        }
        let target = (70.5 * 32., 60.5 * 32.);
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let initial = f.owned().iter().collect::<Vec<_>>();
        let mut group = AttackGroup::default();
        group.start(&f, &initial, &BTreeSet::from([100]), target);
        let mut late = s.entities.iter().find(|e| e.id == 0).unwrap().clone();
        late.id = 392;
        late.x = 10.5 * 32.;
        s.entities.push(late);
        s.tick += 9;
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let units = f.owned().iter().collect::<Vec<_>>();
        group.refresh(&f, &units, target);
        let mut a = AiActions::for_frame(&f);
        group.order(&f, &mut a, &units);
        assert!(!group.view(&f, |_| true).unwrap().members.contains(&392));
        assert!(a.into_requests().iter().any(|a|matches!(a,AiActionRequest::AttackMove{units,x,..} if units.contains(&392)&&(*x-40.5*32.).abs()<1.)));
        s.entities.iter_mut().find(|e| e.id == 392).unwrap().x = 35.5 * 32.;
        s.tick += 9;
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let units = f.owned().iter().collect::<Vec<_>>();
        group.refresh(&f, &units, target);
        assert!(group.view(&f, |_| true).unwrap().members.contains(&392));
    }
    #[test]
    fn infantry_share_compact_destination_around_one_enemy_not_a_translated_twenty_tile_arc() {
        let (start, s) = test_fixture(48, 4, 2);
        let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
        let units = f.owned().iter().collect::<Vec<_>>();
        let target = (70.5 * 32., 60.5 * 32.);
        let mut group = AttackGroup::default();
        group.start(&f, &units, &BTreeSet::from([100, 101, 102, 103]), target);
        group.refresh(&f, &units, target);
        let mut a = AiActions::for_frame(&f);
        group.order(&f, &mut a, &units);
        let mut count = 0;
        for order in a.into_requests() {
            if let AiActionRequest::FormationMove {
                points,
                units,
                attack_move,
                ..
            } = order
            {
                assert!(attack_move);
                count += units.len();
                assert!(points.iter().all(|p| distance(*p, target) <= 7. * 32.));
            }
        }
        assert_eq!(count, 48);
    }
}
