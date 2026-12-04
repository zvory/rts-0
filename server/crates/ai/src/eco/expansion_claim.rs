//! Eco's prospective expansion: the chosen frontier site, its reserved Depot footprint, the
//! infantry screen and its Engineer lead timer, and the armored claim escort.
use super::construction::dist2;
use super::tactics::infantry;
use crate::sdk::{AiBaseSiteId, AiFrame, EntityKind};
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug)]
pub(super) struct ExpansionClaim {
    frontier: Option<AiBaseSiteId>,
    paused: bool,
    reserved_depot: Option<crate::sdk::AiTile>,
    advance_orders: BTreeMap<u32, u32>,
    screen_units: BTreeSet<u32>,
    // Initial cover wave only; fresh auto-production must not postpone dispatch forever.
    screen_wave: BTreeSet<u32>,
    claim_site: Option<AiBaseSiteId>,
    claim_ready: bool,
    claim_wave: BTreeSet<u32>,
}
impl Default for ExpansionClaim {
    fn default() -> Self {
        Self {
            frontier: None,
            paused: false,
            reserved_depot: None,
            advance_orders: Default::default(),
            screen_units: Default::default(),
            screen_wave: Default::default(),
            claim_site: None,
            claim_ready: true,
            claim_wave: Default::default(),
        }
    }
}
impl ExpansionClaim {
    pub(super) fn pause(&mut self, paused: bool) {
        self.paused = paused;
        if paused {
            self.advance_orders.clear();
            self.screen_units.clear();
            self.screen_wave.clear();
        }
    }
    pub(super) fn prepare(&mut self, site: AiBaseSiteId) {
        if self.frontier != Some(site) {
            self.frontier = Some(site);
            self.claim_site = None;
            self.claim_ready = false;
            self.claim_wave.clear();
            self.screen_units.clear();
            self.screen_wave.clear();
            self.reserved_depot = None;
            self.advance_orders.clear();
        }
    }
    pub(super) fn finish_completed(&mut self, sites: &[AiBaseSiteId]) {
        if self.frontier.is_some_and(|site| sites.contains(&site)) {
            self.frontier = None;
            self.reserved_depot = None;
            self.advance_orders.clear();
            self.screen_units.clear();
            self.screen_wave.clear();
        }
    }
    pub(super) fn screen_ids(&self) -> &BTreeSet<u32> {
        &self.screen_units
    }
    pub(super) fn frontier(&self) -> Option<AiBaseSiteId> {
        self.frontier
    }
    pub(super) fn depot_tile(&self) -> Option<crate::sdk::AiTile> {
        self.reserved_depot
    }
    pub(super) fn reserve_depot(&mut self, tile: crate::sdk::AiTile) {
        if self.reserved_depot != Some(tile) {
            self.reserved_depot = Some(tile);
            self.advance_orders.clear();
            self.screen_wave.clear();
        }
    }
    /// Reserve the frontier's recommended Depot footprint if none is reserved yet.
    pub(super) fn ensure_depot_reserved(&mut self, frame: &AiFrame) {
        if self.reserved_depot.is_none() {
            if let Some(tile) = self.frontier.and_then(|site| {
                crate::sdk::WorldQueries::new(frame)
                    .base_depot_site(site, &crate::sdk::KnownBuildSiteExclusions::default())
            }) {
                self.reserve_depot(tile);
            }
        }
    }
    pub(super) fn reservations(&self) -> Vec<crate::sdk::DefenseReservation> {
        self.reserved_depot
            .map(|tile| crate::sdk::DefenseReservation {
                building: EntityKind::ResourceDepot,
                tile,
            })
            .into_iter()
            .collect()
    }
    fn screen_ready(&self, frame: &AiFrame, site: AiBaseSiteId) -> bool {
        let mut count = 0;
        self.frontier == Some(site)
            && frame
                .owned()
                .iter()
                .filter(|e| {
                    self.screen_wave.contains(&e.id)
                        && self.screen_units.contains(&e.id)
                        && infantry(e.kind)
                        && e.health.current > 0
                })
                .all(|e| {
                    count += 1;
                    self.advance_orders.get(&e.id).is_some_and(|sent| {
                        frame.tick().saturating_sub(*sent) >= super::SCREEN_LEAD_TICKS
                    })
                })
            && count > 0
    }
    pub(super) fn ready_for_builder(&self, frame: &AiFrame, site: AiBaseSiteId) -> bool {
        !self.paused
            && self.screen_ready(frame, site)
            && (self.claim_ready || self.infantry_confirms_site(frame, site))
            && self.builder_route_clear(frame)
    }
    fn infantry_confirms_site(&self, frame: &AiFrame, site: AiBaseSiteId) -> bool {
        let Some(center) = frame
            .base_sites()
            .iter()
            .find(|b| b.id == site)
            .map(|b| b.position)
        else {
            return false;
        };
        let size = frame.map().tile_size as f32;
        let q = crate::sdk::WorldQueries::new(frame);
        // Current infantry presence and recipient visibility can authorize construction
        // independently of the armored escort's arrival. Do not latch this evidence.
        frame.owned().iter().any(|e| {
            infantry(e.kind)
                && e.health.current > 0
                && dist2(e.position, center) <= (10. * size).det_powi(2)
        }) && q
            .world_point(center.0, center.1)
            .is_some_and(|point| q.ground_position_is_observable(point))
            && !frame.visible_enemies().iter().any(|e| {
                e.health.current > 0 && dist2(e.position, center) <= (14. * size).det_powi(2)
            })
    }
    fn builder_route_clear(&self, frame: &AiFrame) -> bool {
        let q = crate::sdk::WorldQueries::new(frame);
        let Some(tile) = self.reserved_depot else {
            return false;
        };
        let Some(from) = frame
            .owned()
            .iter()
            .find(|e| e.kind == EntityKind::Worker)
            .and_then(|worker| q.world_point(worker.position.0, worker.position.1))
        else {
            return false;
        };
        q.ground_route_to_build_site(from, EntityKind::ResourceDepot, tile, EntityKind::Worker)
            .is_some_and(|route| !q.route_has_visible_ground_threat(&route, EntityKind::Worker))
    }
    #[cfg(test)]
    pub(super) fn waiting_for_builder(
        &self,
        frame: &AiFrame,
        site: AiBaseSiteId,
        responding: bool,
    ) -> bool {
        self.frontier == Some(site)
            && !responding
            && !self.screen_units.is_empty()
            && !self.screen_ready(frame, site)
    }
    pub(super) fn expansion_push_ids(&self, frame: &AiFrame) -> BTreeSet<u32> {
        if self.paused || self.frontier.is_none() || self.claim_ready {
            return BTreeSet::new();
        }
        frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::Tank && e.health.current > 0)
            .map(|e| e.id)
            .collect()
    }
    pub(super) fn claim_goal(
        &mut self,
        frame: &AiFrame,
        unavailable: &BTreeSet<u32>,
    ) -> Option<(f32, f32)> {
        let Some(site) = self.frontier else {
            self.claim_site = None;
            self.claim_ready = true;
            return None;
        };
        let center = frame.base_sites().iter().find(|b| b.id == site)?.position;
        if self.claim_site != Some(site) {
            self.claim_site = Some(site);
            self.claim_ready = false;
            self.claim_wave = frame
                .owned()
                .iter()
                .filter(|e| e.kind == EntityKind::Tank && e.health.current > 0)
                .map(|e| e.id)
                .collect();
        }
        self.claim_wave.retain(|id| {
            !unavailable.contains(id)
                && frame
                    .owned()
                    .iter()
                    .any(|e| e.id == *id && e.health.current > 0)
        });
        let size = frame.map().tile_size as f32;
        let present = frame
            .owned()
            .iter()
            .filter(|e| {
                self.claim_wave.contains(&e.id)
                    && dist2(e.position, center) <= (10. * size).det_powi(2)
            })
            .count();
        let q = crate::sdk::WorldQueries::new(frame);
        let observable = q
            .world_point(center.0, center.1)
            .is_some_and(|p| q.ground_position_is_observable(p));
        let hostile = frame
            .visible_enemies()
            .iter()
            .any(|e| e.health.current > 0 && dist2(e.position, center) <= (14. * size).det_powi(2));
        if self.claim_wave.is_empty()
            || (observable && !hostile && present * 10 >= self.claim_wave.len() * 9)
        {
            self.claim_ready = true;
        }
        (!self.claim_ready).then_some(center)
    }

    /// A wounded-unit pullback takes the unit out of the screen and its lead timer.
    pub(super) fn drop_pulled_back(&mut self, id: u32) {
        self.advance_orders.remove(&id);
        self.screen_units.remove(&id);
    }
    /// Responders count as already advanced; released responders need a fresh advance.
    pub(super) fn note_response(
        &mut self,
        active: &BTreeSet<u32>,
        released: &BTreeSet<u32>,
        pulled_back: &BTreeSet<u32>,
        tick: u32,
    ) {
        for id in active.iter().filter(|id| !pulled_back.contains(id)) {
            self.advance_orders.entry(*id).or_insert(tick);
        }
        for id in released {
            self.advance_orders.remove(id);
        }
    }
    pub(super) fn retain_advances(&mut self, eligible: &BTreeSet<u32>) {
        self.advance_orders.retain(|id, _| eligible.contains(id));
    }
    /// Start rebuilding the screen for this decision: only current responders carry over.
    /// Returns the previous screen for change detection.
    pub(super) fn begin_screen(&mut self, responding: &BTreeSet<u32>) -> BTreeSet<u32> {
        let previous = self.screen_units.clone();
        self.screen_units.retain(|id| responding.contains(id));
        previous
    }
    /// Add a defender posted to the frontier sector; a new or moved screen post restarts its lead.
    pub(super) fn add_screen(&mut self, id: u32, previous: &BTreeSet<u32>, post_changed: bool) {
        if !previous.contains(&id) || post_changed {
            self.advance_orders.remove(&id);
        }
        self.screen_units.insert(id);
    }
    /// Whether this unit must receive the frontier advance attack-move before post maintenance.
    pub(super) fn needs_advance(&self, id: u32) -> bool {
        self.frontier.is_some()
            && self.screen_units.contains(&id)
            && !self.advance_orders.contains_key(&id)
    }
    pub(super) fn record_advance(&mut self, id: u32, tick: u32) {
        self.advance_orders.insert(id, tick);
    }
    /// Keep the initial cover wave; form a new one from the current screen once it is gone.
    pub(super) fn refresh_wave(&mut self, frame: &AiFrame) {
        self.screen_wave.retain(|id| {
            self.screen_units.contains(id)
                && frame
                    .owned()
                    .iter()
                    .any(|e| e.id == *id && e.health.current > 0)
        });
        if self.screen_wave.is_empty() {
            self.screen_wave
                .extend(self.screen_units.iter().copied().filter(|id| {
                    frame
                        .owned()
                        .iter()
                        .any(|e| e.id == *id && e.health.current > 0)
                }));
        }
    }
}
