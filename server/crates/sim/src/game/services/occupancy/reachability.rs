use std::collections::VecDeque;

use super::Occupancy;
use crate::config;
use crate::game::entity::{uses_oriented_vehicle_body, EntityKind};
use crate::game::map::Map;

// A legal diagonal requires both side tiles to be open, so it never connects
// components that cannot already reach each other via cardinal steps.
const NEIGHBORS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

impl Occupancy<'_> {
    #[inline]
    pub(in crate::game::services) fn path_tile_passable(
        &self,
        tx: i32,
        ty: i32,
        kind: EntityKind,
    ) -> bool {
        use crate::rules::terrain::{self, TerrainKind};

        !self.static_tile_blocked(tx, ty, kind)
            && TerrainKind::from_map_code(self.map.terrain_at(tx as u32, ty as u32))
                .is_some_and(|tile| terrain::movement_allowed(kind, tile))
    }

    pub(in crate::game::services) fn tile_passable_for_kind(
        &self,
        kind: EntityKind,
        tx: i32,
        ty: i32,
    ) -> bool {
        let radius = config::unit_radius_tiles(kind) as i32;
        for dy in -radius..=radius {
            for dx in -radius..=radius {
                if !self.path_tile_passable(tx + dx, ty + dy, kind) {
                    return false;
                }
            }
        }

        if uses_oriented_vehicle_body(kind) {
            let nw = !self.path_tile_passable(tx - 1, ty - 1, kind);
            let ne = !self.path_tile_passable(tx + 1, ty - 1, kind);
            let sw = !self.path_tile_passable(tx - 1, ty + 1, kind);
            let se = !self.path_tile_passable(tx + 1, ty + 1, kind);
            if (nw && se) || (ne && sw) {
                return false;
            }
        }

        true
    }

    fn formation_grid(&self, kind: EntityKind) -> &ReachabilityGrid {
        // EntityKind has consecutive discriminants. Each snapshot lazily owns at most
        // one grid per kind, shared by all commands using the same static blockers.
        self.data.formation_grids[kind as usize]
            .get_or_init(|| ReachabilityGrid::build(self.map, self, kind))
    }

    pub(in crate::game::services) fn formation_can_reach(
        &self,
        kind: EntityKind,
        pos: (f32, f32),
        tile: (u32, u32),
    ) -> bool {
        let start = self.map.tile_of(pos.0, pos.1);
        if start == tile {
            return true;
        }
        let grid = self.formation_grid(kind);
        let Some(can_reach) = grid.can_reach(start, tile) else {
            // If the unit cannot make useful progress at all, keep the legacy goal so the
            // ordinary path phase can surface PathFailed instead of turning the order into a no-op.
            return true;
        };
        can_reach
    }
}

pub(super) struct ReachabilityGrid {
    width: u32,
    height: u32,
    components: Vec<u32>,
}

impl ReachabilityGrid {
    fn build(map: &Map, occ: &Occupancy<'_>, kind: EntityKind) -> Self {
        let len = map.width.saturating_mul(map.height) as usize;
        let mut passable = vec![false; len];
        for ty in 0..map.height {
            for tx in 0..map.width {
                let idx = map.index(tx, ty);
                passable[idx] = occ.tile_passable_for_kind(kind, tx as i32, ty as i32);
            }
        }

        let mut components = vec![0; len];
        let mut next_component = 1u32;
        let mut queue = VecDeque::new();
        for ty in 0..map.height {
            for tx in 0..map.width {
                let idx = map.index(tx, ty);
                if !passable[idx] || components[idx] != 0 {
                    continue;
                }
                components[idx] = next_component;
                queue.push_back((tx as i32, ty as i32));

                while let Some((cx, cy)) = queue.pop_front() {
                    for (dx, dy) in NEIGHBORS {
                        let nx = cx + dx;
                        let ny = cy + dy;
                        if !map.in_bounds(nx, ny) {
                            continue;
                        }
                        let next_idx = map.index(nx as u32, ny as u32);
                        if !passable[next_idx] || components[next_idx] != 0 {
                            continue;
                        }
                        components[next_idx] = next_component;
                        queue.push_back((nx, ny));
                    }
                }

                next_component = next_component.saturating_add(1);
            }
        }

        Self {
            width: map.width,
            height: map.height,
            components,
        }
    }

    fn component(&self, tile: (u32, u32)) -> Option<u32> {
        if tile.0 >= self.width || tile.1 >= self.height {
            return None;
        }
        let component = self.components[self.index(tile.0, tile.1)];
        (component != 0).then_some(component)
    }

    fn can_reach(&self, start: (u32, u32), target: (u32, u32)) -> Option<bool> {
        let Some(target_component) = self.component(target) else {
            return Some(false);
        };
        if let Some(start_component) = self.component(start) {
            return Some(start_component == target_component);
        }
        let (sx, sy) = (start.0 as i32, start.1 as i32);
        let mut found_progress_component = false;
        for (dx, dy) in NEIGHBORS {
            let nx = sx + dx;
            let ny = sy + dy;
            if let Some(component) = self.component((nx as u32, ny as u32)) {
                found_progress_component = true;
                if component == target_component {
                    return Some(true);
                }
            }
        }
        found_progress_component.then_some(false)
    }

    fn index(&self, tx: u32, ty: u32) -> usize {
        (ty * self.width + tx) as usize
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::entity::EntityStore;
    use crate::protocol::terrain;

    #[test]
    fn formation_components_follow_snapshot_and_cannot_cut_corners() {
        let mut map = Map {
            width: 5,
            height: 5,
            terrain: vec![terrain::GRASS; 25],
            unwalkable_tiles: vec![(0, 1), (1, 0)],
            ..Default::default()
        };
        let kind = EntityKind::Rifleman;
        let entities = EntityStore::new();
        let occ = Occupancy::build(&map, &entities);
        let copy = occ.clone();
        let grid = occ.formation_grid(kind);
        assert!(std::ptr::eq(grid, copy.formation_grid(kind)));
        assert_eq!(grid.can_reach((0, 0), (1, 1)), Some(false));
        assert_eq!(grid.can_reach((0, 1), (1, 1)), Some(true));
        assert_eq!(grid.can_reach((0, 1), (0, 0)), Some(true));
        map.unwalkable_tiles.clear();
        let open = Occupancy::build(&map, &entities);
        assert_eq!(
            open.formation_grid(kind).can_reach((0, 0), (1, 1)),
            Some(true)
        );
    }
}
