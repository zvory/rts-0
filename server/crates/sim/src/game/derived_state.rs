//! Rebuildable simulation state owned under `Game`.
//!
//! This shell keeps cache/index state explicit without making it authoritative checkpoint state.

use crate::game::entity::EntityStore;
use crate::game::fog::SightCache;
use crate::game::map::Map;
use crate::game::services::occupancy::OccupancyCache;
use crate::game::services::pathing::PathingService;
use crate::game::services::spatial::SpatialIndex;

#[derive(Clone)]
pub(in crate::game) struct DerivedState {
    final_spatial: SpatialIndex,
    pathing: PathingService,
    occupancy_cache: OccupancyCache,
    pub(in crate::game) sight_cache: SightCache,
}

impl DerivedState {
    pub(in crate::game) fn new(
        map: &Map,
        entities: &EntityStore,
        default_pathing_budget: usize,
        pathing_cache_capacity: usize,
    ) -> Self {
        DerivedState {
            final_spatial: SpatialIndex::build(entities, map.width, map.height),
            pathing: PathingService::new_for_map(
                default_pathing_budget,
                pathing_cache_capacity,
                map,
            ),
            occupancy_cache: OccupancyCache::default(),
            sight_cache: SightCache::default(),
        }
    }

    pub(in crate::game) fn final_spatial(&self) -> &SpatialIndex {
        &self.final_spatial
    }

    pub(in crate::game) fn set_final_spatial(&mut self, spatial: SpatialIndex) {
        self.final_spatial = spatial;
    }

    pub(in crate::game) fn tick_caches(&mut self) -> (&mut PathingService, &mut OccupancyCache) {
        (&mut self.pathing, &mut self.occupancy_cache)
    }

    pub(in crate::game) fn advance_pathing_tick(&mut self, tick: u32) {
        self.pathing.advance_tick(tick);
    }

    pub(in crate::game) fn pathing_config(&self) -> (usize, usize) {
        self.pathing.config()
    }

    pub(in crate::game) fn rebuild_final_spatial(&mut self, map: &Map, entities: &EntityStore) {
        self.final_spatial = SpatialIndex::build(entities, map.width, map.height);
    }

    pub(in crate::game) fn repair_after_lab_entity_mutation(
        &mut self,
        map: &Map,
        entities: &EntityStore,
    ) {
        // Preserve graph tables so building changes take the bounded overlay-update path, while
        // retaining the legacy Lab boundary that clears route-cache and dense-search residency.
        self.pathing.clear_cache_and_search();
        self.rebuild_final_spatial(map, entities);
    }

    #[allow(dead_code)]
    pub(in crate::game) fn clear_and_rebuild_from_authoritative(
        &mut self,
        map: &Map,
        entities: &EntityStore,
    ) {
        self.pathing.clear_rebuildable_state();
        self.occupancy_cache = OccupancyCache::default();
        self.sight_cache = SightCache::default();
        self.rebuild_final_spatial(map, entities);
    }

    #[cfg(test)]
    pub(in crate::game) fn pathing_cache_len_for_test(&self) -> usize {
        self.pathing.cache_len()
    }

    #[cfg(test)]
    pub(in crate::game) fn pathing_config_for_test(&self) -> (usize, usize) {
        self.pathing_config()
    }
}
