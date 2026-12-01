//! Eco's infantry home posts: matching living infantry to defense-plan slots and keeping each
//! unit moving to, or holding at, its post.
use super::construction::dist2;
use super::expansion_claim::ExpansionClaim;
use super::tactics::infantry;
use super::{Claims, Role};
use crate::sdk::{AiActions, AiEntity, AiEntityState, AiFrame, DefensePlan, UnitGroup};
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};

pub(super) type Posts = BTreeMap<u32, (f32, f32)>;

#[derive(Debug, Default)]
pub(super) struct InfantryPosts {
    destinations: Posts,
    held: BTreeSet<u32>,
}
impl InfantryPosts {
    pub(super) fn destinations(&self) -> &Posts {
        &self.destinations
    }
    /// A unit whose command another role took must be re-ordered when it returns.
    pub(super) fn release_hold(&mut self, id: u32) {
        self.held.remove(&id);
    }
    pub(super) fn clear(&mut self) {
        self.destinations.clear();
        self.held.clear();
    }
    /// Whether `id`'s post differs from its previous decision's post.
    pub(super) fn post_changed(&self, id: u32, point: (f32, f32)) -> bool {
        self.destinations
            .get(&id)
            .is_none_or(|old| dist2(*old, point) > 1.)
    }
    /// Match infantry to plan slots, starting from the fixed sentry posts. Surviving exact posts
    /// are kept before newly produced or repositioned infantry take the nearest free slot.
    pub(super) fn assign(
        &self,
        frame: &AiFrame,
        plan: &DefensePlan,
        infantry: &[&AiEntity],
        sentry_posts: &Posts,
    ) -> Posts {
        let mut available: BTreeSet<_> = (0..plan.slots.len())
            .filter(|i| {
                sentry_posts.values().all(|p| {
                    dist2(*p, plan.slots[*i].position)
                        > (1.4 * frame.map().tile_size as f32).det_powi(2)
                })
            })
            .collect();
        let mut assigned = sentry_posts.clone();
        for e in infantry {
            if let Some(old) = self.destinations.get(&e.id) {
                if let Some(i) = available
                    .iter()
                    .copied()
                    .find(|i| dist2(plan.slots[*i].position, *old) < 1.)
                {
                    available.remove(&i);
                    assigned.insert(e.id, plan.slots[i].position);
                }
            }
        }
        for e in infantry {
            if assigned.contains_key(&e.id) {
                continue;
            }
            if let Some(i) = available.iter().copied().min_by(|a, b| {
                dist2(e.position, plan.slots[*a].position)
                    .total_cmp(&dist2(e.position, plan.slots[*b].position))
            }) {
                available.remove(&i);
                assigned.insert(e.id, plan.slots[i].position);
            }
        }
        assigned
    }
    /// Order every unclaimed living infantry unit toward or onto its assigned post. Frontier
    /// screen members first receive their one advance attack-move.
    pub(super) fn emit(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        assigned: &Posts,
        claims: &Claims,
        resumed: &BTreeSet<u32>,
        expansion: &mut ExpansionClaim,
    ) {
        for e in frame
            .owned()
            .iter()
            .filter(|e| infantry(e.kind) && e.health.current > 0)
        {
            if claims.owned_at_or_above(e.id, Role::Offense) {
                continue;
            }
            let resume = resumed.contains(&e.id);
            let Some(point) = assigned.get(&e.id).copied() else {
                continue;
            };
            let changed = resume || self.post_changed(e.id, point);
            let Ok(group) = UnitGroup::new([e.id]) else {
                continue;
            };
            // An expansion is an explicit regroup, including units already fighting or
            // entrenched. Every existing/new infantry unit receives an attack-move first;
            // normal post maintenance must never replace that advance with a plain Move.
            if expansion.needs_advance(e.id) {
                if actions.attack_move(&group, point.0, point.1, false).is_ok() {
                    expansion.record_advance(e.id, frame.tick());
                    self.held.remove(&e.id);
                }
                continue;
            }
            // Leave nearby fights in place. Move commands, rather than chase orders, bring the
            // defenders back to legal posts after a fight or an expansion changes the plan.
            if e.state == AiEntityState::Attack && !resume {
                continue;
            }
            if dist2(e.position, point) > (frame.map().tile_size as f32 * 0.3).det_powi(2) {
                if (changed || e.state != AiEntityState::Move)
                    && if expansion.frontier().is_some() {
                        actions.attack_move(&group, point.0, point.1, false).is_ok()
                    } else {
                        actions.move_group(&group, point.0, point.1, false).is_ok()
                    }
                {
                    self.held.remove(&e.id);
                }
            } else if (changed || !self.held.contains(&e.id) || e.state != AiEntityState::Idle)
                && actions.hold_position(&group, false).is_ok()
            {
                self.held.insert(e.id);
            }
        }
    }
    /// Adopt this decision's assignment as the previous posts for the next one.
    pub(super) fn commit(&mut self, assigned: Posts) {
        self.held.retain(|id| assigned.contains_key(id));
        self.destinations = assigned;
    }
}
