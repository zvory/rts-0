use crate::game::entity::{static_blocker_class, EntityStore, StaticBlockerClass};
use crate::game::map::Map;
use crate::game::services::occupancy::Occupancy;

#[derive(Debug, PartialEq, Eq)]
struct OccupancyTopology(Vec<OccupancyTopologyEntry>);

#[derive(Debug, PartialEq, Eq)]
struct OccupancyTopologyEntry {
    id: u32,
    kind: crate::game::entity::EntityKind,
    pos_x_bits: u32,
    pos_y_bits: u32,
}

impl OccupancyTopology {
    fn capture(entities: &EntityStore) -> Self {
        Self(
            entities
                .iter()
                .filter(|entity| static_blocker_class(entity.kind) == StaticBlockerClass::AllGround)
                .map(|entity| OccupancyTopologyEntry {
                    id: entity.id,
                    kind: entity.kind,
                    pos_x_bits: entity.pos_x().to_bits(),
                    pos_y_bits: entity.pos_y().to_bits(),
                })
                .collect(),
        )
    }
}

/// Tick-local cache shared by the three named derived-state phase boundaries.
///
/// Unit movement never changes static occupancy, while construction placement and building death
/// do. Each boundary captures and compares the complete topology before cloning the immutable,
/// shared occupancy data, so a mutation rebuilds immediately without persistent invalidation
/// state.
pub(super) struct OccupancyPhaseCache<'a> {
    map: &'a Map,
    topology: Option<OccupancyTopology>,
    occupancy: Option<Occupancy<'a>>,
    #[cfg(test)]
    rebuild_count: usize,
}

impl<'a> OccupancyPhaseCache<'a> {
    pub(super) fn new(map: &'a Map) -> Self {
        Self {
            map,
            topology: None,
            occupancy: None,
            #[cfg(test)]
            rebuild_count: 0,
        }
    }

    pub(super) fn snapshot(&mut self, entities: &EntityStore) -> Occupancy<'a> {
        let topology = OccupancyTopology::capture(entities);
        if self.topology.as_ref() == Some(&topology) {
            if let Some(occupancy) = &self.occupancy {
                return occupancy.clone();
            }
        }

        let occupancy = Occupancy::build(self.map, entities);
        self.topology = Some(topology);
        self.occupancy = Some(occupancy.clone());
        #[cfg(test)]
        {
            self.rebuild_count += 1;
        }
        occupancy
    }

    #[cfg(test)]
    fn rebuild_count(&self) -> usize {
        self.rebuild_count
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::entity::EntityKind;
    use crate::game::services::occupancy::footprint_center;
    use crate::protocol::terrain;

    fn flat_map(size: u32) -> Map {
        Map {
            width: size,
            height: size,
            terrain: vec![terrain::GRASS; (size * size) as usize],
            starts: Vec::new(),
            ..Default::default()
        }
    }

    #[test]
    fn reuses_clearance_for_unchanged_and_unit_movement_phases() {
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let unit = entities
            .spawn_unit(1, EntityKind::Rifleman, 96.0, 96.0)
            .expect("infantry should spawn");
        let mut cache = OccupancyPhaseCache::new(&map);

        cache.snapshot(&entities);
        cache.snapshot(&entities);
        assert_eq!(cache.rebuild_count(), 1);

        entities
            .get_mut(unit)
            .expect("rifleman should remain")
            .set_position(320.0, 320.0);
        cache.snapshot(&entities);

        assert_eq!(
            cache.rebuild_count(),
            1,
            "unit-only position changes must not rebuild static clearance"
        );
    }

    #[test]
    fn rebuilds_after_construction_placement_and_building_death() {
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let mut cache = OccupancyPhaseCache::new(&map);

        cache.snapshot(&entities);
        let (x, y) = footprint_center(&map, EntityKind::Depot, 6, 6);
        let building = entities
            .spawn_building(1, EntityKind::Depot, x, y, false)
            .expect("building scaffold should spawn");
        let after_construction = cache.snapshot(&entities);

        assert!(after_construction.building_blocked_at_tile(6, 6));
        assert_eq!(cache.rebuild_count(), 2);

        entities.remove(building);
        let after_death = cache.snapshot(&entities);

        assert!(!after_death.building_blocked_at_tile(6, 6));
        assert_eq!(
            cache.rebuild_count(),
            3,
            "building removal must invalidate the phase cache immediately"
        );
    }

    #[test]
    fn exact_key_detects_position_changes_but_ignores_owner_changes() {
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let (old_x, old_y) = footprint_center(&map, EntityKind::Depot, 5, 5);
        let building = entities
            .spawn_building(1, EntityKind::Depot, old_x, old_y, true)
            .expect("building should spawn");
        let mut cache = OccupancyPhaseCache::new(&map);
        cache.snapshot(&entities);

        let (new_x, new_y) = footprint_center(&map, EntityKind::Depot, 10, 10);
        entities
            .get_mut(building)
            .expect("building should remain")
            .set_position(new_x, new_y);
        let moved = cache.snapshot(&entities);
        assert!(!moved.building_blocked_at_tile(5, 5));
        assert!(moved.building_blocked_at_tile(10, 10));

        entities
            .get_mut(building)
            .expect("building should remain")
            .owner = 2;
        cache.snapshot(&entities);
        assert_eq!(
            cache.rebuild_count(),
            2,
            "owner changes do not alter owner-independent static occupancy"
        );
    }
}
