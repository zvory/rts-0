use super::{topology, EntityStore, Map, Occupancy, OccupancyData};
use std::sync::Arc;

/// Inputs read by OccupancyData::build, including Map::is_passable.
/// Keep exact values so even in-place map edits invalidate the snapshot.
struct MapInputs {
    dimensions: (u32, u32),
    terrain: Vec<u8>,
    unwalkable: Vec<(u32, u32)>,
    no_vehicle: Vec<(u32, u32)>,
    trees: Vec<(u32, u32)>,
}

fn trees(map: &Map) -> impl Iterator<Item = (u32, u32)> + '_ {
    map.doodads
        .iter()
        .filter(|d| crate::game::map::doodads::is_tree(d))
        .map(|d| (d.x, d.y))
}

impl MapInputs {
    fn capture(map: &Map) -> Self {
        Self {
            dimensions: (map.width, map.height),
            terrain: map.terrain.clone(),
            unwalkable: map.unwalkable_tiles.clone(),
            no_vehicle: map.no_vehicle_tiles.clone(),
            trees: trees(map).collect(),
        }
    }

    fn matches(&self, map: &Map) -> bool {
        self.dimensions == (map.width, map.height)
            && self.terrain == map.terrain
            && self.unwalkable == map.unwalkable_tiles
            && self.no_vehicle == map.no_vehicle_tiles
            && trees(map).eq(self.trees.iter().copied())
    }
}

/// One immutable snapshot per game. Cloned replay keyframes start cold to
/// avoid retaining old map-sized clearance grids after topology changes.
#[derive(Default)]
pub(in crate::game) struct OccupancyCache {
    entry: Option<(MapInputs, Arc<OccupancyData>)>,
    #[cfg(test)]
    pub(in crate::game) rebuild_count: usize,
}

impl Clone for OccupancyCache {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl OccupancyCache {
    pub(in crate::game) fn snapshot<'a>(
        &mut self,
        map: &'a Map,
        entities: &EntityStore,
    ) -> Occupancy<'a> {
        if let Some((inputs, data)) = &self.entry {
            if inputs.matches(map) && topology(entities).eq(data.topology.iter().copied()) {
                return Occupancy {
                    map,
                    data: Arc::clone(data),
                };
            }
        }
        let occupancy = Occupancy::build(map, entities);
        self.entry = Some((MapInputs::capture(map), Arc::clone(&occupancy.data)));
        #[cfg(test)]
        {
            self.rebuild_count += 1;
        }
        occupancy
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
        let mut cache = OccupancyCache::default();

        cache.snapshot(&map, &entities);
        cache.snapshot(&map, &entities);
        assert_eq!(cache.rebuild_count, 1);

        entities
            .get_mut(unit)
            .expect("rifleman should remain")
            .set_position(320.0, 320.0);
        cache.snapshot(&map, &entities);

        assert_eq!(
            cache.rebuild_count, 1,
            "unit-only position changes must not rebuild static clearance"
        );
    }

    #[test]
    fn rebuilds_after_construction_placement_and_building_death() {
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let mut cache = OccupancyCache::default();

        cache.snapshot(&map, &entities);
        let (x, y) = footprint_center(&map, EntityKind::Depot, 6, 6);
        let building = entities
            .spawn_building(1, EntityKind::Depot, x, y, false)
            .expect("building scaffold should spawn");
        let after_construction = cache.snapshot(&map, &entities);

        assert!(after_construction.building_blocked_at_tile(6, 6));
        assert_eq!(cache.rebuild_count, 2);

        entities.remove(building);
        let after_death = cache.snapshot(&map, &entities);

        assert!(!after_death.building_blocked_at_tile(6, 6));
        assert_eq!(
            cache.rebuild_count, 3,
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
        let mut cache = OccupancyCache::default();
        cache.snapshot(&map, &entities);

        let (new_x, new_y) = footprint_center(&map, EntityKind::Depot, 10, 10);
        entities
            .get_mut(building)
            .expect("building should remain")
            .set_position(new_x, new_y);
        let moved = cache.snapshot(&map, &entities);
        assert!(!moved.building_blocked_at_tile(5, 5));
        assert!(moved.building_blocked_at_tile(10, 10));

        entities
            .get_mut(building)
            .expect("building should remain")
            .owner = 2;
        cache.snapshot(&map, &entities);
        assert_eq!(
            cache.rebuild_count, 2,
            "owner changes do not alter owner-independent static occupancy"
        );
    }

    #[test]
    fn invalidates_all_map_inputs_and_keeps_prior_snapshots_immutable() {
        let mut map = flat_map(24);
        let entities = EntityStore::new();
        let mut cache = OccupancyCache::default();
        let old_map = map.clone();
        let old = cache.snapshot(&old_map, &entities);
        let hit = cache.snapshot(&map, &entities);
        assert!(Arc::ptr_eq(&old.data, &hit.data));
        assert!(cache.clone().entry.is_none());

        let index = map.index(6, 6);
        map.terrain[index] = terrain::ROCK;
        assert_eq!(cache.snapshot(&map, &entities).clearance_at_tile(6, 6), 0);
        assert!(old.clearance_at_tile(6, 6) > 0);

        map.unwalkable_tiles.push((7, 7));
        assert_eq!(cache.snapshot(&map, &entities).clearance_at_tile(7, 7), 0);
        map.no_vehicle_tiles.push((8, 8));
        assert_eq!(
            cache
                .snapshot(&map, &entities)
                .clearance_at_tile_for_movement_body(
                    8,
                    8,
                    crate::game::entity::MovementBodyClass::VehicleBody
                ),
            0
        );

        map.doodads.push(crate::protocol::MapDoodad {
            id: 1,
            type_id: "tree.oak".into(),
            x: 96,
            y: 96,
            color: None,
        });
        assert_eq!(
            cache
                .snapshot(&map, &entities)
                .tree_path_avoidance_cost(3, 3),
            1
        );
        map.width = 12;
        map.height = 48;
        cache.snapshot(&map, &entities);
        assert_eq!(cache.rebuild_count, 6);
    }
}
