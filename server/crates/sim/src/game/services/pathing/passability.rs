use super::{tree_detours, Occupancy, RouteShape};
use crate::game::entity::EntityKind;
use crate::game::map::Map;
use crate::game::pathfinding::Passability;
use crate::rules::terrain::{self, TerrainKind};

const VEHICLE_ADJACENT_BLOCKER_COST: u32 = 2;
const VEHICLE_CORNER_GRAZE_COST: u32 = 18;
const VEHICLE_DIAGONAL_BLOCKER_COST: u32 = 3;

/// Passability oracle that layers terrain, occupancy, body clearance, and route shaping.
pub(super) struct TerrainPassability<'a> {
    pub(super) map: &'a Map,
    pub(super) occupancy: &'a Occupancy<'a>,
    pub(super) kind: EntityKind,
    pub(super) radius_tiles: u32,
    pub(super) route_shape: RouteShape,
    /// When true, reject tiles pinched between two diagonally-opposite blocked corners.
    /// Used for oriented vehicle bodies so A* avoids 1-tile gaps that the rotating hull
    /// cannot legally thread (see docs/design/server-sim.md pathing notes).
    pub(super) avoid_diagonal_pinch: bool,
}

impl TerrainPassability<'_> {
    fn tile_passable(&self, tx: i32, ty: i32) -> bool {
        if !self.map.is_passable(tx, ty) {
            return false;
        }
        let Some(terrain_kind) =
            TerrainKind::from_map_code(self.map.terrain_at(tx as u32, ty as u32))
        else {
            return false;
        };
        if !terrain::movement_allowed(self.kind, terrain_kind) {
            return false;
        }
        self.occupancy.passable_for_kind(tx, ty, self.kind)
    }

    pub(super) fn vehicle_corner_cost(&self, tx: i32, ty: i32) -> u32 {
        let n = !self.tile_passable(tx, ty - 1);
        let e = !self.tile_passable(tx + 1, ty);
        let s = !self.tile_passable(tx, ty + 1);
        let w = !self.tile_passable(tx - 1, ty);
        let nw = !self.tile_passable(tx - 1, ty - 1);
        let ne = !self.tile_passable(tx + 1, ty - 1);
        let se = !self.tile_passable(tx + 1, ty + 1);
        let sw = !self.tile_passable(tx - 1, ty + 1);

        let adjacent_blockers = [n, e, s, w].into_iter().filter(|blocked| *blocked).count() as u32;
        let diagonal_blockers = [nw, ne, se, sw]
            .into_iter()
            .filter(|blocked| *blocked)
            .count() as u32;
        let grazes_corner = (w || e) && (s || n);

        adjacent_blockers * VEHICLE_ADJACENT_BLOCKER_COST
            + diagonal_blockers * VEHICLE_DIAGONAL_BLOCKER_COST
            + if grazes_corner {
                VEHICLE_CORNER_GRAZE_COST
            } else {
                0
            }
    }
}

impl Passability for TerrainPassability<'_> {
    fn dimensions(&self) -> (u32, u32) {
        (self.map.width, self.map.height)
    }

    fn passable(&self, tx: i32, ty: i32) -> bool {
        let r = self.radius_tiles as i32;
        for dy in -r..=r {
            for dx in -r..=r {
                if !self.tile_passable(tx + dx, ty + dy) {
                    return false;
                }
            }
        }
        if self.route_shape == RouteShape::TankClearance {
            let radius = rts_rules::navigation::tank_transit_waypoint_radius_px(
                crate::config::TILE_SIZE as f32,
            ) + rts_rules::balance::TREE_TRUNK_RADIUS_PX;
            let p = self.map.tile_center(tx as u32, ty as u32);
            let extent = rts_rules::navigation::TANK_TRANSIT_CLEARANCE_TILES as i32 + 1;
            if self
                .occupancy
                .tree_trunks_in_tile_rect(tx - extent, ty - extent, tx + extent, ty + extent)
                .any(|tree| {
                    let dx = tree.0 - p.0;
                    let dy = tree.1 - p.1;
                    dx * dx + dy * dy <= radius * radius
                })
            {
                return false;
            }
        }
        if self.avoid_diagonal_pinch {
            let nw = !self.tile_passable(tx - 1, ty - 1);
            let ne = !self.tile_passable(tx + 1, ty - 1);
            let sw = !self.tile_passable(tx - 1, ty + 1);
            let se = !self.tile_passable(tx + 1, ty + 1);
            if (nw && se) || (ne && sw) {
                return false;
            }
        }
        true
    }

    fn edge_extra_cost(&self, x: i32, y: i32, dx: i32, dy: i32, step: u32) -> Option<u32> {
        if !self.passable(x + dx, y + dy)
            || (dx != 0 && dy != 0 && (!self.passable(x + dx, y) || !self.passable(x, y + dy)))
        {
            return None;
        }
        if self.route_shape == RouteShape::TankClearance {
            let a = self.map.tile_center(x as u32, y as u32);
            let b = self.map.tile_center((x + dx) as u32, (y + dy) as u32);
            let radius = rts_rules::navigation::tank_transit_waypoint_radius_px(
                crate::config::TILE_SIZE as f32,
            ) + rts_rules::balance::TREE_TRUNK_RADIUS_PX;
            let extent = rts_rules::navigation::TANK_TRANSIT_CLEARANCE_TILES as i32 + 2;
            if self
                .occupancy
                .tree_trunks_in_tile_rect(x - extent, y - extent, x + extent, y + extent)
                .any(|tree| {
                    let vx = b.0 - a.0;
                    let vy = b.1 - a.1;
                    let length = vx * vx + vy * vy;
                    let t = if length > 0. {
                        ((tree.0 - a.0) * vx + (tree.1 - a.1) * vy) / length
                    } else {
                        0.
                    }
                    .clamp(0., 1.);
                    let xx = tree.0 - (a.0 + t * vx);
                    let yy = tree.1 - (a.1 + t * vy);
                    xx * xx + yy * yy <= radius * radius
                })
            {
                return None;
            }
        }
        Some(self.movement_cost(x + dx, y + dy, step))
    }
    fn movement_cost(&self, tx: i32, ty: i32, base_step_cost: u32) -> u32 {
        tree_detours::movement_cost(self, tx, ty, base_step_cost)
    }
}
