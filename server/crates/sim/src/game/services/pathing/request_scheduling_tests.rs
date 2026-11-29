use super::*;
use crate::game::entity::EntityStore;

#[test]
fn disconnected_tank_route_charges_component_scan_on_miss_and_hit() {
    let map = Map {
        width: 64,
        height: 48,
        terrain: vec![crate::protocol::terrain::GRASS; 64 * 48],
        unwalkable_tiles: (0..48).map(|y| (32, y)).collect(),
        ..Default::default()
    };
    let entities = EntityStore::new();
    let occupancy = Occupancy::build(&map, &entities);
    let mut service = PathingService::new(65536, 32);
    for expected_status in [PathCacheStatus::Miss, PathCacheStatus::Hit] {
        let outcome = service.request_tile_path_with_diagnostics(
            &map,
            &occupancy,
            PathRequest {
                kind: EntityKind::Tank,
                start: (10, 24),
                goal: (50, 24),
                radius_tiles: config::unit_radius_tiles(EntityKind::Tank),
                initial_direction: None,
                route_shape: RouteShape::TankClearance,
                budget: None,
            },
            true,
        );
        let PathingRequestOutcome::Resolved { path, diagnostics } = outcome else {
            panic!("request should resolve");
        };
        assert!(path.is_empty());
        assert_eq!(diagnostics.cache_status, expected_status);
        assert_eq!(diagnostics.expanded_nodes, 0);
        assert_eq!(diagnostics.scheduling_expanded_nodes, 64 * 48);
    }
}
