use super::*;

fn segment_crosses_slow_movement(map: &Map, from: (f32, f32), to: (f32, f32)) -> bool {
    let dx = to.0 - from.0;
    let dy = to.1 - from.1;
    let steps = (dx.det_hypot(dy) / (config::TILE_SIZE as f32 / 4.0))
        .ceil()
        .max(1.0) as u32;
    (0..=steps).any(|index| {
        let t = index as f32 / steps as f32;
        let (tx, ty) = map.tile_of(from.0 + dx * t, from.1 + dy * t);
        map.is_slow_movement_tile(tx, ty)
    })
}

#[cfg(test)]
mod scheduling_tests {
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
}

impl PathingService {
    /// Request a path. Returns world-pixel waypoints in reverse order (next waypoint = pop).
    #[cfg(test)]
    pub fn request(
        &mut self,
        map: &Map,
        occupancy: &Occupancy,
        req: PathRequest,
    ) -> Vec<(f32, f32)> {
        match self.request_with_diagnostics(map, occupancy, req, None, true) {
            PathingRequestOutcome::Resolved { path, .. } => path,
            PathingRequestOutcome::Deferred => Vec::new(),
        }
    }

    pub(in crate::game::services) fn request_with_diagnostics(
        &mut self,
        map: &Map,
        occupancy: &Occupancy,
        req: PathRequest,
        direct_segment: Option<((f32, f32), (f32, f32))>,
        allow_pathfinding: bool,
    ) -> PathingRequestOutcome<Vec<(f32, f32)>> {
        let start = req.start;
        let kind = req.kind;
        let initial_direction = req.initial_direction;
        if let Some((from, to)) = direct_segment {
            if req.start != req.goal
                && standability::unit_static_segment_standable(map, occupancy, req.kind, from, to)
                && (movement_body_class(req.kind) != MovementBodyClass::InfantryLike
                    || !segment_crosses_slow_movement(map, from, to))
            {
                return PathingRequestOutcome::Resolved {
                    path: vec![to],
                    diagnostics: PathingRequestDiagnostics {
                        cache_status: PathCacheStatus::Bypassed,
                        expanded_nodes: 0,
                        scheduling_expanded_nodes: 0,
                        budget_exhausted: false,
                        tile_path_len: 1,
                    },
                };
            }
        }

        let PathingRequestOutcome::Resolved {
            path: tile_path,
            diagnostics,
        } = self.request_tile_path_with_diagnostics(map, occupancy, req, allow_pathfinding)
        else {
            return PathingRequestOutcome::Deferred;
        };
        if uses_pivot_vehicle_movement(kind) {
            let pass = TerrainPassability {
                map,
                occupancy,
                kind,
                radius_tiles: 0,
                route_shape: RouteShape::VehicleClearance,
                avoid_diagonal_pinch: true,
            };
            let tile_path = expand_vehicle_diagonal_steps_to_l_waypoints(
                start,
                &tile_path,
                &pass,
                initial_direction,
            );
            return PathingRequestOutcome::Resolved {
                path: pathfinding::to_world_waypoints(&tile_path),
                diagnostics,
            };
        }
        PathingRequestOutcome::Resolved {
            path: pathfinding::to_world_waypoints(&tile_path),
            diagnostics,
        }
    }

    #[cfg(test)]
    pub(crate) fn request_tile_path(
        &mut self,
        map: &Map,
        occupancy: &Occupancy,
        req: PathRequest,
    ) -> Vec<(i32, i32)> {
        match self.request_tile_path_with_diagnostics(map, occupancy, req, true) {
            PathingRequestOutcome::Resolved { path, .. } => path,
            PathingRequestOutcome::Deferred => Vec::new(),
        }
    }

    pub(in crate::game::services) fn request_tile_path_with_diagnostics(
        &mut self,
        map: &Map,
        occupancy: &Occupancy,
        req: PathRequest,
        allow_pathfinding: bool,
    ) -> PathingRequestOutcome<Vec<(i32, i32)>> {
        // Cache residency is rebuildable state, so it must not decide whether an authoritative
        // request resolves this tick. Direct routes are handled above; all tile-path requests,
        // hits and misses alike, use the same coordinator-owned scheduling allowance.
        if !allow_pathfinding {
            return PathingRequestOutcome::Deferred;
        }
        let pass = self.path_graph.view(
            map,
            occupancy,
            req.kind,
            req.radius_tiles,
            if req.route_shape == RouteShape::TankClearance {
                RouteShape::VehicleClearance
            } else {
                req.route_shape
            },
        );

        let search_budget = req.budget.unwrap_or(self.default_budget);
        let static_fingerprint = occupancy.static_fingerprint_for_kind(req.kind);
        if let Some((tile_path, search_expanded_nodes)) =
            self.cache_lookup(&req, &pass, static_fingerprint, search_budget)
        {
            let diagnostics = PathingRequestDiagnostics {
                cache_status: PathCacheStatus::Hit,
                expanded_nodes: 0,
                scheduling_expanded_nodes: search_expanded_nodes,
                budget_exhausted: false,
                tile_path_len: tile_path.len(),
            };
            return PathingRequestOutcome::Resolved {
                path: tile_path,
                diagnostics,
            };
        }

        let (tile_path, expanded_nodes, budget_exhausted) =
            if req.route_shape == RouteShape::TankClearance {
                let wide = self.path_graph.view(
                    map,
                    occupancy,
                    req.kind,
                    rts_rules::navigation::tank_transit_grid_radius_tiles(config::TILE_SIZE as f32),
                    RouteShape::TankClearance,
                );
                tank_clearance::find_path(
                    &pass,
                    &wide,
                    &req,
                    search_budget,
                    &mut self.search_scratch,
                    &tank_clearance::production_campus(occupancy),
                )
            } else {
                pathfinding::find_path_with_initial_direction(
                    &pass,
                    req.start,
                    req.goal,
                    search_budget,
                    req.route_shape.turn_penalty(),
                    req.initial_direction,
                    &mut self.search_scratch,
                )
            };

        // Tank component discovery scans the entire grid even when no endpoint
        // attachments connect and A* expands nothing. Charge that deterministic
        // work on both misses and cached hits so failed routes cannot bypass
        // the coordinator's per-tick scheduling allowance.
        let scheduling_expanded_nodes = if req.route_shape == RouteShape::TankClearance {
            expanded_nodes.saturating_add((map.width as usize).saturating_mul(map.height as usize))
        } else {
            expanded_nodes
        };
        let diagnostics = PathingRequestDiagnostics {
            cache_status: PathCacheStatus::Miss,
            expanded_nodes,
            scheduling_expanded_nodes,
            budget_exhausted,
            tile_path_len: tile_path.len(),
        };
        // The effective budget is part of the key, so best-effort results cannot poison a later
        // request with a larger allowance. Memoizing them avoids repeating identical bounded work.
        self.cache_insert(
            &req,
            static_fingerprint,
            search_budget,
            tile_path.clone(),
            diagnostics,
        );
        PathingRequestOutcome::Resolved {
            path: tile_path,
            diagnostics,
        }
    }
}
