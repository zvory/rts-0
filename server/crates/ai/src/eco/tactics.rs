use super::expansion_claim::ExpansionClaim;
use super::infantry_posts::InfantryPosts;
use super::{Claims, Role};
use crate::sdk::{
    AiActions, AiBaseSiteId, AiFrame, DefensePlanner, EntityKind, PullbackMemory, PullbackParams,
};
use std::collections::{BTreeMap, BTreeSet};
/// Eco's home-defense coordinator. It keeps the decision order of pullback, sentries, home
/// response, armor and infantry posts, recording each one's units in the claims ledger, and
/// owns the guard anchors the response defends. Expansion bookkeeping and infantry post
/// maintenance live in their own parts.
#[derive(Debug)]
pub(super) struct DefenseAssignments {
    posts: InfantryPosts,
    expansion: ExpansionClaim,
    guard_posts: BTreeMap<u32, (f32, f32)>,
    armor: super::armor::ArmorAssignments,
    sentries: super::sentries::Sentries,
    pullback: PullbackMemory,
    response: crate::shared_tactics::response::IncidentResponse,
    responding: BTreeSet<u32>,
    recorded_pullback: bool,
    expansion_values: (u64, u64),
}
impl Default for DefenseAssignments {
    fn default() -> Self {
        Self {
            posts: Default::default(),
            expansion: Default::default(),
            guard_posts: Default::default(),
            armor: Default::default(),
            sentries: Default::default(),
            pullback: Default::default(),
            response: crate::shared_tactics::response::IncidentResponse::with_cohesive_reserve(),
            responding: Default::default(),
            recorded_pullback: false,
            expansion_values: (0, 0),
        }
    }
}
impl DefenseAssignments {
    pub(super) fn recorded_state(&self, tick: u32, player_id: u32) -> crate::RecordedRuleState {
        let mut state = self.response.recorded_state(tick, player_id);
        state.expansion_paused = self.expansion_paused();
        if state.expansion_paused {
            state.active_nodes.push("pause-expansion".into());
        } else if self.response.active() {
            state.active_nodes.push("continue-expansion".into());
        }
        if self.recorded_pullback {
            state.active_nodes.push("pull-back".into());
        }
        state
    }
    pub(super) fn diagnostic(&self) -> Option<String> {
        self.response.diagnostic()
    }

    #[cfg(test)]
    pub(super) fn assigned_sentry_posts(&self) -> &BTreeMap<u32, (f32, f32)> {
        self.sentries.posts()
    }
    pub(super) fn prepare_sentries(
        &mut self,
        frame: &AiFrame,
        sites: &[AiBaseSiteId],
    ) -> BTreeSet<u32> {
        let previous = self
            .sentries
            .posts()
            .keys()
            .copied()
            .collect::<BTreeSet<_>>();
        let ids = self
            .sentries
            .refresh(frame, sites, self.posts.destinations());
        self.guard_posts
            .retain(|id, _| !previous.contains(id) || ids.contains(id));
        self.guard_posts.extend(self.sentries.posts());
        ids
    }
    pub(super) fn prepare_expansion(&mut self, site: AiBaseSiteId) {
        self.expansion.prepare(site);
    }
    pub(super) fn finish_completed_expansion(&mut self, sites: &[AiBaseSiteId]) {
        self.expansion.finish_completed(sites);
    }
    pub(super) fn screen_ids(&self) -> &BTreeSet<u32> {
        self.expansion.screen_ids()
    }
    #[cfg(test)]
    pub(super) fn assigned_posts(&self) -> &BTreeMap<u32, (f32, f32)> {
        self.posts.destinations()
    }
    #[cfg(test)]
    pub(super) fn has_responders(&self) -> bool {
        !self.responding.is_empty()
    }
    pub(super) fn frontier(&self) -> Option<AiBaseSiteId> {
        self.expansion.frontier()
    }
    pub(super) fn depot_tile(&self) -> Option<crate::sdk::AiTile> {
        self.expansion.depot_tile()
    }
    pub(super) fn reserve_depot(&mut self, tile: crate::sdk::AiTile) {
        self.expansion.reserve_depot(tile);
    }
    pub(super) fn ready_for_builder(&self, frame: &AiFrame, site: AiBaseSiteId) -> bool {
        self.expansion.ready_for_builder(frame, site)
    }
    #[cfg(test)]
    pub(super) fn waiting_for_builder(&self, frame: &AiFrame, site: AiBaseSiteId) -> bool {
        self.expansion
            .waiting_for_builder(frame, site, !self.responding.is_empty())
    }
    fn defended_areas(
        &mut self,
        frame: &AiFrame,
    ) -> Vec<crate::shared_tactics::response::DefendedArea> {
        use crate::shared_tactics::response::DefendedArea;
        self.guard_posts.retain(|id, _| {
            frame
                .owned()
                .iter()
                .any(|e| e.id == *id && e.health.current > 0)
        });
        let mut areas: Vec<_> = self
            .guard_posts
            .iter()
            .map(|(id, anchor)| DefendedArea {
                anchor: *anchor,
                radius_tiles: None,
                members: BTreeSet::from([*id]),
            })
            .collect();
        // Every living friendly building is a rear-area anchor, including scaffolds and
        // exhausted Depots. Economic weighting still independently decides normal staffing.
        for building in frame
            .owned()
            .iter()
            .chain(frame.visible_allies())
            .filter(|e| e.kind.is_building() && e.health.current > 0)
        {
            areas.push(DefendedArea {
                anchor: building.position,
                radius_tiles: Some(20.),
                members: BTreeSet::from([building.id]),
            });
        }
        areas
    }
    pub(super) fn expansion_paused(&self) -> bool {
        let (attack, army) = self.expansion_values;
        attack > 0 && attack.saturating_mul(2) >= army
    }
    pub(super) fn pause_expansion(&mut self, frame: &AiFrame) {
        self.expansion_values = self.response.expansion_values(frame);
        self.expansion.pause(self.expansion_paused());
    }
    pub(super) fn response_ids(&self) -> &BTreeSet<u32> {
        &self.responding
    }
    pub(super) fn expansion_push_ids(&self, frame: &AiFrame) -> BTreeSet<u32> {
        self.expansion
            .expansion_push_ids(frame)
            .difference(&self.responding)
            .copied()
            .collect()
    }
    pub(super) fn prepare_recon(&mut self, frame: &AiFrame, claims: &Claims) -> Option<(f32, f32)> {
        self.guard_posts
            .retain(|id, _| !claims.holds(*id, Role::Offense));
        let areas = self.defended_areas(frame);
        let recon = self.response.prepare_defended(frame, &areas);
        let eligible = frame
            .owned()
            .iter()
            .filter(|e| infantry(e.kind) || e.kind == EntityKind::Tank)
            .filter(|e| !claims.outranks(e.id, Role::Response))
            .map(|e| e.id)
            .collect();
        self.responding = self.response.reserve_defended(frame, &eligible);
        recon
    }
    pub(super) fn attack_group(
        &self,
        frame: &AiFrame,
    ) -> Option<crate::shared_tactics::attack_group::AttackGroupView> {
        self.response.attack_group(frame)
    }
    pub(super) fn attacking_ids(&self) -> BTreeSet<u32> {
        self.response.attacking_ids()
    }
    /// Run pullback, guards, home response, armor and infantry posts, recording the units each
    /// takes in `claims`. Units the offensive already claimed keep that claim; a response may
    /// still borrow them for a home invasion.
    #[cfg(test)]
    pub(super) fn step(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        planner: &mut DefensePlanner,
        sites: &[AiBaseSiteId],
    ) {
        self.step_claimed(frame, actions, planner, sites, &mut Claims::default());
    }
    pub(super) fn step_claimed(
        &mut self,
        frame: &AiFrame,
        actions: &mut AiActions,
        planner: &mut DefensePlanner,
        sites: &[AiBaseSiteId],
        claims: &mut Claims,
    ) {
        let sentries = self.prepare_sentries(frame, sites);
        claims.replace(Role::Sentry, sentries.iter().copied());
        let members: Vec<_> = frame
            .owned()
            .iter()
            .filter(|e| infantry(e.kind) || e.kind == EntityKind::Tank)
            .map(|e| e.id)
            .collect();
        // Reuse Pressure/Rush's shared wounded-unit policy. It must keep command ownership
        // during combat responses as well as ordinary defensive post maintenance.
        let infantry_members = frame
            .owned()
            .iter()
            .filter(|e| infantry(e.kind))
            .map(|e| e.id)
            .collect::<Vec<_>>();
        let pullback =
            self.pullback
                .step(frame, &infantry_members, PullbackParams::default(), actions);
        self.recorded_pullback = !pullback.active.is_empty();
        for id in pullback.active.iter().chain(&pullback.released) {
            self.posts.release_hold(*id);
            self.expansion.drop_pulled_back(*id);
        }
        claims.claim(Role::Pullback, pullback.active.iter().copied());
        claims.release(pullback.released.iter().copied());
        self.sentries
            .step(frame, actions, &claims.ids_outranking(Role::Sentry));
        let eligible = members
            .into_iter()
            .filter(|id| !claims.outranks(*id, Role::Response))
            .collect();
        // Outbound troops no longer staff their old posts. Buildings remain home anchors,
        // and the shared response may still borrow these troops for a real home invasion.
        self.guard_posts
            .retain(|id, _| !claims.holds(*id, Role::Offense));
        let areas = self.defended_areas(frame);
        let response = self
            .response
            .step_defended(frame, &eligible, &areas, actions);
        // Ownership persists across decisions where the response emits no fresh order.
        // Never let a frontier Move/Hold steal a responder during its reissue cooldown.
        for id in response.active.iter().chain(&response.released) {
            self.posts.release_hold(*id);
        }
        // Preserve tactical ownership while the shared incident pauses prospective expansion.
        self.expansion.note_response(
            &response.active,
            &response.released,
            &pullback.active,
            frame.tick(),
        );
        claims.claim(Role::Response, response.active.iter().copied());
        claims.release(response.released.iter().copied());
        self.responding = response.active;
        self.pause_expansion(frame);
        let frontier = (!self.expansion_paused())
            .then(|| self.expansion.frontier())
            .flatten();
        self.expansion.retain_advances(&eligible);
        // Borrowing a defender for combat does not remove its home post or shrink the
        // planner's capacity. Otherwise a fight can replace a broad cut with rear garrisons.
        let infantry: Vec<_> = frame
            .owned()
            .iter()
            .filter(|e| infantry(e.kind) && e.health.current > 0 && !sentries.contains(&e.id))
            .collect();
        if infantry.is_empty() {
            self.posts.clear();
        }
        self.expansion.ensure_depot_reserved(frame);
        let reservations = self.expansion.reservations();
        planner.reserve_posts(&self.sentries.posts().values().copied().collect::<Vec<_>>());
        let mut plan = if let Some(site) = frontier {
            planner.plan_claim(frame, sites, site, infantry.len(), &reservations)
        } else {
            planner.plan(frame, sites, infantry.len())
        };
        // Armor and role lookup see both fixed observation garrisons and the hybrid
        // line, so a reserve post cannot overlap the guards left at a base.
        let offset = plan.sectors.len();
        for sector in &self.sentries.plan().sectors {
            let mut sector = sector.clone();
            sector.id += offset;
            for slot in &mut sector.slots {
                slot.sector_id += offset;
            }
            plan.sectors.push(sector);
        }
        plan.slots.extend(
            self.sentries
                .plan()
                .slots
                .iter()
                .map(|slot| crate::sdk::DefenseSlot {
                    position: slot.position,
                    sector_id: slot.sector_id + offset,
                }),
        );
        // Armor keeps only reserve and expansion-escort Tanks; Sentries are infantry only.
        let armor_unavailable = claims.ids_owned_at_or_above(Role::Offense);
        let claim = frontier.and_then(|_| self.expansion.claim_goal(frame, &armor_unavailable));
        if frontier.is_some() {
            self.armor.step_goal(
                frame,
                actions,
                &plan,
                &armor_unavailable,
                self.expansion.depot_tile(),
                (frontier, claim),
            );
        } else {
            self.armor.step(
                frame,
                actions,
                &plan,
                &armor_unavailable,
                self.expansion.depot_tile(),
            );
        }
        let previous_screen = self.expansion.begin_screen(&self.responding);
        let assigned = self
            .posts
            .assign(frame, &plan, &infantry, self.sentries.posts());
        // Only defenders allocated to the prospective sector participate in its Engineer lead.
        // Rear-sector troops retain their own posts and never need to regroup at the new base.
        for (id, point) in &assigned {
            if pullback.active.contains(id) {
                continue;
            }
            if plan
                .slots
                .iter()
                .find(|slot| slot.position == *point)
                .and_then(|slot| plan.sectors.get(slot.sector_id))
                .is_some_and(|sector| frontier.is_some_and(|site| sector.base_ids.contains(&site)))
            {
                let post_changed = self.posts.post_changed(*id, *point);
                self.expansion
                    .add_screen(*id, &previous_screen, post_changed);
            }
        }
        let resumed: BTreeSet<u32> = response
            .released
            .union(&pullback.released)
            .copied()
            .collect();
        self.posts.emit(
            frame,
            actions,
            &assigned,
            claims,
            &resumed,
            &mut self.expansion,
        );
        if !self.expansion_paused() {
            self.expansion.refresh_wave(frame);
        }
        self.guard_posts.extend(
            assigned
                .iter()
                .filter(|(id, _)| !claims.holds(**id, Role::Offense))
                .map(|(id, p)| (*id, *p)),
        );
        self.guard_posts.extend(
            self.armor
                .guard_posts()
                .filter(|(id, _)| !claims.holds(*id, Role::Offense)),
        );
        self.posts.commit(assigned);
    }
}

pub(super) fn infantry(kind: EntityKind) -> bool {
    matches!(
        kind,
        EntityKind::Rifleman | EntityKind::MachineGunner | EntityKind::Panzerfaust
    )
}

#[cfg(test)]
mod threshold_tests {
    use super::*;
    #[test]
    fn expansion_pause_includes_exact_half_but_not_smaller_attacks() {
        let mut defense = DefenseAssignments::default();
        for (attack, army, paused) in [
            (49, 100, false),
            (50, 100, true),
            (51, 100, true),
            (1, 0, true),
            (0, 0, false),
            (0, 100, false),
        ] {
            defense.expansion_values = (attack, army);
            assert_eq!(
                defense.expansion_paused(),
                paused,
                "attack={attack}, army={army}"
            );
        }
    }
}
