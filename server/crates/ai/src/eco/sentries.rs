//! Keep observation infantry at every completed base before borrowing a response force.
use super::construction::dist2;
use crate::sdk::{
    AiActions, AiBaseSiteId, AiCompletion, AiEntityState, AiFrame, AiGroundReachability,
    DefensePlan, DefensePlanner, PullbackParams, UnitGroup, WorldQueries,
};
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};

pub(super) struct Sentries {
    planner: DefensePlanner,
    plan: DefensePlan,
    posts: BTreeMap<u32, (f32, f32)>,
    orders: crate::order_memory::OrderMemory<(f32, f32)>,
}
impl Default for Sentries {
    fn default() -> Self {
        Self {
            planner: DefensePlanner::with_garrison_posts_per_base(4),
            plan: DefensePlan::default(),
            posts: BTreeMap::new(),
            orders: Default::default(),
        }
    }
}
impl std::fmt::Debug for Sentries {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Sentries")
            .field("posts", &self.posts)
            .finish()
    }
}
impl Sentries {
    pub(super) fn refresh(
        &mut self,
        frame: &AiFrame,
        sites: &[AiBaseSiteId],
        home_posts: &BTreeMap<u32, (f32, f32)>,
    ) -> BTreeSet<u32> {
        let mut candidates = frame
            .owned()
            .iter()
            .filter(|e| {
                super::tactics::infantry(e.kind)
                    && e.completion == AiCompletion::Complete
                    && e.health.current > PullbackParams::default().hp
            })
            .map(|e| (e.id, e))
            .collect::<BTreeMap<_, _>>();
        let queries = WorldQueries::new(frame);
        let mut fields: Vec<(crate::sdk::EntityKind, AiGroundReachability)> = Vec::new();
        let mut components = BTreeMap::new();
        for (&id, unit) in &candidates {
            let Some(origin) = queries.world_point(unit.position.0, unit.position.1) else {
                continue;
            };
            let index = fields
                .iter()
                .position(|(kind, field)| *kind == unit.kind && field.contains(origin))
                .or_else(|| {
                    let field = queries.ground_reachability(origin, unit.kind)?;
                    fields.push((unit.kind, field));
                    Some(fields.len() - 1)
                });
            if let Some(index) = index {
                components.insert(id, index);
            }
        }
        let reachable = |id: u32, point: (f32, f32)| {
            components
                .get(&id)
                .and_then(|i| fields.get(*i))
                .is_some_and(|(_, field)| {
                    queries
                        .world_point(point.0, point.1)
                        .is_some_and(|p| field.contains(p))
                })
        };
        // Ask for potential posts at every base, then match actual reachable guards.
        // An inaccessible site's quota cannot consume the posts available at another base.
        let mut plan = self
            .planner
            .plan(frame, sites, sites.len().saturating_mul(4));
        // Count each infantry unit once at its assigned home, not at a temporary
        // combat position. Sparse bases keep their infantry; no guards are imported.
        let homes = candidates
            .values()
            .filter_map(|unit| {
                let point = home_posts
                    .get(&unit.id)
                    .or_else(|| self.posts.get(&unit.id))
                    .copied()
                    .unwrap_or(unit.position);
                frame
                    .base_sites()
                    .iter()
                    .filter(|site| {
                        plan.sectors
                            .iter()
                            .any(|sector| sector.base_ids.contains(&site.id))
                    })
                    .min_by(|a, b| {
                        dist2(a.position, point)
                            .total_cmp(&dist2(b.position, point))
                            .then(a.id.cmp(&b.id))
                    })
                    .map(|site| (unit.id, site.id))
            })
            .collect::<BTreeMap<_, _>>();
        let mut counts = BTreeMap::<AiBaseSiteId, usize>::new();
        for home in homes.values() {
            *counts.entry(*home).or_default() += 1;
        }
        let quotas = counts
            .into_iter()
            .map(|(site, count)| (site, (count / 8).min(4)))
            .collect::<BTreeMap<_, _>>();
        let mut assigned = BTreeMap::new();
        let mut slots = plan.slots.clone();
        slots.sort_by_key(|slot| {
            plan.sectors
                .get(slot.sector_id)
                .and_then(|sector| {
                    sector
                        .slots
                        .iter()
                        .position(|p| p.position == slot.position)
                        .map(|rank| (rank, sector.id))
                })
                .unwrap_or((usize::MAX, usize::MAX))
        });
        // The SDK selects widely separated ring posts. Keep only the first local
        // quota (one eighth, rounded down, capped at four) in each sector.
        for slot in slots {
            let Some(sector) = plan.sectors.get(slot.sector_id) else {
                continue;
            };
            let Some(site) = sector.base_ids.first().copied() else {
                continue;
            };
            let rank = sector
                .slots
                .iter()
                .position(|p| p.position == slot.position)
                .unwrap_or(usize::MAX);
            if rank >= quotas.get(&site).copied().unwrap_or(0) {
                continue;
            }
            let previous = self.posts.iter().find_map(|(id, p)| {
                (candidates.contains_key(id)
                    && dist2(*p, slot.position) < 1.
                    && reachable(*id, slot.position)
                    && homes.get(id) == Some(&site))
                .then_some(*id)
            });
            let id = previous.or_else(|| {
                candidates
                    .values()
                    .filter(|e| homes.get(&e.id) == Some(&site) && reachable(e.id, slot.position))
                    .min_by(|a, b| {
                        self.posts
                            .contains_key(&a.id)
                            .cmp(&self.posts.contains_key(&b.id))
                            .then(
                                dist2(a.position, slot.position)
                                    .total_cmp(&dist2(b.position, slot.position)),
                            )
                            .then(a.id.cmp(&b.id))
                    })
                    .map(|e| e.id)
            });
            let Some(id) = id else { continue };
            candidates.remove(&id);
            assigned.insert(id, slot.position);
        }
        self.orders.retain_issued(|id, i| {
            assigned
                .get(&id)
                .is_some_and(|next| dist2(i.target, *next) < 1.)
        });
        let posts = &self.posts;
        self.orders.retain_held(|id| {
            posts
                .get(&id)
                .zip(assigned.get(&id))
                .is_some_and(|(old, next)| dist2(*old, *next) < 1.)
        });
        let staffed = |point| assigned.values().any(|p| *p == point);
        plan.slots.retain(|slot| staffed(slot.position));
        for sector in &mut plan.sectors {
            sector.slots.retain(|slot| staffed(slot.position));
        }
        self.plan = plan;
        self.posts = assigned;
        self.posts.keys().copied().collect()
    }
    // Observation guards get orders before the combat response can consume the
    // action budget. Plain movement and Hold keep them from chasing a passing raid.
    pub(super) fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        unavailable: &BTreeSet<u32>,
    ) {
        let tolerance = (frame.map().tile_size as f32 * 0.3).det_powi(2);
        for unit in frame
            .owned()
            .iter()
            .filter(|e| self.posts.contains_key(&e.id) && !unavailable.contains(&e.id))
        {
            let Some(point) = self.posts.get(&unit.id).copied() else {
                continue;
            };
            let Ok(group) = UnitGroup::new([unit.id]) else {
                continue;
            };
            if dist2(unit.position, point) > tolerance {
                if (self
                    .orders
                    .issued(unit.id)
                    .is_none_or(|i| dist2(i.target, point) > 1.)
                    || unit.state != AiEntityState::Move)
                    && actions.move_group(&group, point.0, point.1, false).is_ok()
                {
                    self.orders.record_move(unit.id, frame.tick(), point);
                }
            } else if (!self.orders.is_held(unit.id)
                || !matches!(unit.state, AiEntityState::Idle | AiEntityState::Attack))
                && actions.hold_position(&group, false).is_ok()
            {
                self.orders.record_hold(unit.id);
            }
        }
    }
    pub(super) fn plan(&self) -> &DefensePlan {
        &self.plan
    }
    pub(super) fn posts(&self) -> &BTreeMap<u32, (f32, f32)> {
        &self.posts
    }
}
