//! Line-of-sight queries over map terrain plus optional dynamic blockers.
//!
//! Stone blocks both vision and ranged attacks. Shots may leave their starting forest or
//! enter visible cover, but cannot cross another forest completely.
//! Fog can also supply current building-footprint blockers, while smoke supplies dynamic
//! cloud blockers. This service owns the tile raycast so fog, combat, and future terrain
//! features share one interpretation of "can see/shoot through".

use crate::config;
use crate::game::map::Map;
use crate::game::smoke::SmokeCloudStore;
use crate::rules::terrain;

#[derive(Clone, Copy)]
pub(crate) struct LineOfSight<'a> {
    map: &'a Map,
    smokes: Option<&'a SmokeCloudStore>,
    building_blockers: Option<&'a [bool]>,
    concealment_mask: Option<&'a [bool]>,
    static_blockers: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum RaycastStep {
    Clear,
    ReachedTarget,
    Blocked,
}

impl<'a> LineOfSight<'a> {
    pub(crate) fn new(map: &'a Map) -> Self {
        LineOfSight {
            map,
            smokes: None,
            building_blockers: None,
            concealment_mask: None,
            static_blockers: true,
        }
    }

    pub(crate) fn with_smoke(map: &'a Map, smokes: &'a SmokeCloudStore) -> Self {
        LineOfSight {
            map,
            smokes: Some(smokes),
            building_blockers: None,
            concealment_mask: None,
            static_blockers: true,
        }
    }

    pub(crate) fn with_smoke_only(map: &'a Map, smokes: &'a SmokeCloudStore) -> Self {
        LineOfSight {
            map,
            smokes: Some(smokes),
            building_blockers: None,
            concealment_mask: None,
            static_blockers: false,
        }
    }

    pub(crate) fn with_building_blockers(map: &'a Map, building_blockers: &'a [bool]) -> Self {
        LineOfSight {
            map,
            smokes: None,
            building_blockers: Some(building_blockers),
            concealment_mask: None,
            static_blockers: true,
        }
    }

    pub(crate) fn with_smoke_and_building_blockers(
        map: &'a Map,
        smokes: &'a SmokeCloudStore,
        building_blockers: &'a [bool],
    ) -> Self {
        LineOfSight {
            map,
            smokes: Some(smokes),
            building_blockers: Some(building_blockers),
            concealment_mask: None,
            static_blockers: true,
        }
    }

    pub(in crate::game) fn with_concealment_mask(mut self, mask: Option<&'a [bool]>) -> Self {
        self.concealment_mask = mask;
        self
    }

    /// True when no opaque terrain lies on the segment between two world-pixel points.
    /// The origin tile is ignored; the target tile is treated as blocking if it is opaque.
    /// Forest allows up to the normal sight depth into cover. A shot can leave its starting
    /// forest, but cannot exit forest entered from open ground, even with shared vision.
    pub(crate) fn clear_between_world_points(&self, from: (f32, f32), to: (f32, f32)) -> bool {
        self.raycast_clear(from, to, false, false, true)
    }

    /// True when `tile` is visible from a world-pixel origin. The target tile itself may be
    /// opaque so units can reveal the face of a stone wall without seeing past it.
    pub(crate) fn tile_visible_from_world(&self, from: (f32, f32), tile: (u32, u32)) -> bool {
        if tile.0 >= self.map.width || tile.1 >= self.map.height {
            return false;
        }
        self.raycast_clear(
            from,
            self.map.tile_center(tile.0, tile.1),
            true,
            true,
            false,
        )
    }

    fn raycast_clear(
        &self,
        from: (f32, f32),
        to: (f32, f32),
        allow_opaque_target: bool,
        allow_dynamic_target: bool,
        block_forest_exit: bool,
    ) -> bool {
        let (from_x, from_y) = from;
        let (to_x, to_y) = to;
        if !from_x.is_finite() || !from_y.is_finite() || !to_x.is_finite() || !to_y.is_finite() {
            return false;
        }
        if from_x < 0.0 || from_y < 0.0 || to_x < 0.0 || to_y < 0.0 {
            return false;
        }
        if !self.map.contains_world_point(from_x, from_y)
            || !self.map.contains_world_point(to_x, to_y)
        {
            return false;
        }
        if let Some(smokes) = self.smokes {
            let blocked = if allow_dynamic_target {
                smokes.segment_blocked_allowing_target_cloud(from, to)
            } else {
                smokes.segment_blocked(from, to)
            };
            if blocked {
                return false;
            }
        }

        let ts = config::TILE_SIZE as f32;
        let start = self.map.tile_of(from_x, from_y);
        let target = self.map.tile_of(to_x, to_y);
        if start == target {
            return allow_opaque_target || !self.tile_blocks(target);
        }

        let mut tx = start.0 as i32;
        let mut ty = start.1 as i32;
        let target_x = target.0 as i32;
        let target_y = target.1 as i32;

        let x0 = from_x / ts;
        let y0 = from_y / ts;
        let x1 = to_x / ts;
        let y1 = to_y / ts;
        let dx = x1 - x0;
        let dy = y1 - y0;

        let step_x = axis_step(dx);
        let step_y = axis_step(dy);
        let mut t_max_x = first_boundary_t(x0, tx, dx, step_x);
        let mut t_max_y = first_boundary_t(y0, ty, dy, step_y);
        let mut concealment_tiles = 0u32;
        let mut was_in_forest = self.is_concealment_tile(start);
        let mut entered_forest_from_open = false;
        let t_delta_x = if step_x == 0 {
            f32::INFINITY
        } else {
            1.0 / dx.abs()
        };
        let t_delta_y = if step_y == 0 {
            f32::INFINITY
        } else {
            1.0 / dy.abs()
        };

        while tx != target_x || ty != target_y {
            if t_max_x < t_max_y {
                tx += step_x;
                t_max_x += t_delta_x;
            } else if t_max_y < t_max_x {
                ty += step_y;
                t_max_y += t_delta_y;
            } else {
                // Corner neighbors block opaque terrain, but do not count as forest traversed.
                let mut next = (tx + step_x, ty + step_y);
                for tile in [(tx + step_x, ty), (tx, ty + step_y)] {
                    match self.trace_step(tile, target, allow_opaque_target) {
                        RaycastStep::Clear => {}
                        RaycastStep::ReachedTarget => {
                            // An endpoint on a grid corner can belong to a side tile.
                            // Apply the same forest policy as any other target below.
                            next = tile;
                            break;
                        }
                        RaycastStep::Blocked => return false,
                    }
                }
                (tx, ty) = next;
                t_max_x += t_delta_x;
                t_max_y += t_delta_y;
            }

            let step = self.trace_step((tx, ty), target, allow_opaque_target);
            if step == RaycastStep::Blocked {
                return false;
            }
            let in_forest = self.is_concealment_tile((tx as u32, ty as u32));
            if in_forest {
                entered_forest_from_open |= !was_in_forest;
                concealment_tiles = concealment_tiles.saturating_add(1);
                if concealment_tiles > terrain::CONCEALMENT_SIGHT_DEPTH_TILES {
                    return false;
                }
            } else if block_forest_exit && entered_forest_from_open {
                return false;
            }
            was_in_forest = in_forest;
            if step == RaycastStep::ReachedTarget {
                return true;
            }
        }

        true
    }

    fn trace_step(
        &self,
        tile: (i32, i32),
        target: (u32, u32),
        allow_opaque_target: bool,
    ) -> RaycastStep {
        if !self.map.in_bounds(tile.0, tile.1) {
            return RaycastStep::Blocked;
        }
        let current = (tile.0 as u32, tile.1 as u32);
        if current == target {
            if allow_opaque_target || !self.tile_blocks(current) {
                RaycastStep::ReachedTarget
            } else {
                RaycastStep::Blocked
            }
        } else if self.tile_blocks(current) {
            RaycastStep::Blocked
        } else {
            RaycastStep::Clear
        }
    }

    #[inline]
    fn is_concealment_tile(&self, (x, y): (u32, u32)) -> bool {
        match self.concealment_mask {
            Some(mask) => mask.get(self.map.index(x, y)).copied().unwrap_or(false),
            None => self.map.is_concealment_tile(x, y),
        }
    }

    fn tile_blocks(&self, tile: (u32, u32)) -> bool {
        if self.static_blockers
            && terrain::blocks_line_of_sight(self.map.terrain_at(tile.0, tile.1))
        {
            return true;
        }
        let Some(blockers) = self.building_blockers else {
            return false;
        };
        let idx = (tile.1 * self.map.width + tile.0) as usize;
        blockers.get(idx).copied().unwrap_or(false)
    }
}

fn first_boundary_t(coord: f32, tile: i32, delta: f32, step: i32) -> f32 {
    match step {
        1 => ((tile + 1) as f32 - coord) / delta,
        -1 => (coord - tile as f32) / -delta,
        _ => f32::INFINITY,
    }
}

fn axis_step(delta: f32) -> i32 {
    if delta > 0.0 {
        1
    } else if delta < 0.0 {
        -1
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::terrain as wire_terrain;

    fn map_with_rock_at(tile: (u32, u32)) -> Map {
        let size = 8;
        let mut terrain = vec![wire_terrain::GRASS; (size * size) as usize];
        terrain[(tile.1 * size + tile.0) as usize] = wire_terrain::ROCK;
        Map {
            width: size,
            height: size,
            terrain,
            starts: vec![(1, 1)],
            ..Default::default()
        }
    }

    fn flat_map(size: u32) -> Map {
        Map {
            width: size,
            height: size,
            terrain: vec![wire_terrain::GRASS; (size * size) as usize],
            starts: vec![(1, 1)],
            ..Default::default()
        }
    }

    #[test]
    fn stone_blocks_world_point_line_of_sight() {
        let map = map_with_rock_at((3, 2));
        let los = LineOfSight::new(&map);
        assert!(!los.clear_between_world_points(map.tile_center(1, 2), map.tile_center(5, 2),));
        assert!(los.clear_between_world_points(map.tile_center(1, 1), map.tile_center(5, 1),));
    }

    #[test]
    fn fog_can_reveal_stone_but_not_terrain_behind_it() {
        let map = map_with_rock_at((3, 2));
        let los = LineOfSight::new(&map);
        let origin = map.tile_center(1, 2);
        assert!(los.tile_visible_from_world(origin, (3, 2)));
        assert!(!los.tile_visible_from_world(origin, (4, 2)));
    }

    #[test]
    fn corner_crossing_does_not_slip_between_two_stones() {
        let size = 8;
        let mut terrain = vec![wire_terrain::GRASS; (size * size) as usize];
        terrain[2 * size as usize + 3] = wire_terrain::ROCK;
        terrain[3 * size as usize + 2] = wire_terrain::ROCK;
        let map = Map {
            width: size,
            height: size,
            terrain,
            starts: vec![(1, 1)],
            ..Default::default()
        };
        let los = LineOfSight::new(&map);
        assert!(!los.clear_between_world_points(map.tile_center(2, 2), map.tile_center(3, 3),));
    }

    #[test]
    fn grid_corner_target_near_map_edge_does_not_step_past_endpoint() {
        let map = flat_map(126);
        let los = LineOfSight::new(&map);
        assert!(los.clear_between_world_points((213.959, 3941.309), (32.0, 3968.0)));
        assert!(los.clear_between_world_points((213.959, 3941.309), (160.0, 4000.0)));
    }

    #[test]
    fn fog_sight_reaches_four_concealment_tiles_but_not_the_fifth() {
        let mut map = flat_map(10);
        map.concealment_tiles = (2..=6).map(|x| (x, 4)).collect();
        let los = LineOfSight::new(&map);
        let origin = map.tile_center(1, 4);
        assert!(los.tile_visible_from_world(origin, (2, 4)));
        assert!(los.tile_visible_from_world(origin, (5, 4)));
        assert!(!los.tile_visible_from_world(origin, (6, 4)));
        assert!(!los.clear_between_world_points(origin, map.tile_center(7, 4)));
    }

    #[test]
    fn concealment_origin_is_not_counted_when_looking_outward() {
        let mut map = flat_map(10);
        map.concealment_tiles = vec![(2, 4)];
        let los = LineOfSight::new(&map);
        assert!(los.tile_visible_from_world(map.tile_center(2, 4), (8, 4)));
    }

    #[test]
    fn shots_enter_forest_but_cannot_leave_it_or_exceed_sight_depth() {
        let mut map = flat_map(12);
        map.concealment_tiles = (3..=7).map(|x| (x, 4)).collect();
        let los = LineOfSight::new(&map);
        let origin = map.tile_center(1, 4);
        for x in 3..=6 {
            assert!(los.clear_between_world_points(origin, map.tile_center(x, 4)));
        }
        for x in 7..=9 {
            assert!(!los.clear_between_world_points(origin, map.tile_center(x, 4)));
        }
        assert!(los.clear_between_world_points(map.tile_center(3, 4), origin));
        assert!(!los.clear_between_world_points(map.tile_center(9, 4), origin));
    }

    #[test]
    fn shots_cannot_cross_even_one_forest_tile() {
        let mut map = flat_map(10);
        map.concealment_tiles = vec![(4, 4)];
        let los = LineOfSight::new(&map);
        for (from, to) in [((2, 4), (6, 4)), ((2, 2), (6, 6)), ((6, 6), (2, 2))] {
            assert!(!los.clear_between_world_points(
                map.tile_center(from.0, from.1),
                map.tile_center(to.0, to.1)
            ));
            assert!(los.clear_between_world_points(
                map.tile_center(from.0, from.1),
                map.tile_center(4, 4)
            ));
        }
        assert!(los.clear_between_world_points(map.tile_center(2, 3), map.tile_center(6, 3)));
    }

    #[test]
    fn shots_can_leave_starting_forest_but_cannot_cross_a_later_forest() {
        for (dx, dy) in [(1, 0), (0, 1), (1, 1)] {
            for reverse in [false, true] {
                let tile = |x| {
                    let x = if reverse { 10 - x } else { x };
                    (if dx == 0 { 4 } else { x }, if dy == 0 { 4 } else { x })
                };
                let mut map = flat_map(12);
                map.concealment_tiles = [1, 2, 4, 5].into_iter().map(tile).collect();
                map.concealment_tiles.sort_unstable();
                let los = LineOfSight::new(&map);
                for (from, to, allowed) in [
                    (0, 2, true),  // Open -> forest.
                    (1, 3, true),  // Starting forest -> open.
                    (1, 5, true),  // Starting forest -> open -> another forest.
                    (0, 3, false), // Open -> forest -> open.
                    (1, 6, false), // Starting forest -> open -> another forest -> open.
                ] {
                    let start = tile(from);
                    let end = tile(to);
                    assert_eq!(
                        los.clear_between_world_points(
                            map.tile_center(start.0, start.1),
                            map.tile_center(end.0, end.1),
                        ),
                        allowed,
                        "from={start:?} to={end:?} direction=({dx},{dy}) reverse={reverse}"
                    );
                    // Forest exit restrictions apply to shots, not ordinary vision.
                    assert!(los.tile_visible_from_world(map.tile_center(start.0, start.1), end));
                }
            }
        }
    }

    #[test]
    fn leaving_starting_forest_preserves_total_four_tile_depth_limit() {
        let mut map = flat_map(12);
        map.concealment_tiles = [1, 2, 3, 6, 7, 8].into_iter().map(|x| (x, 4)).collect();
        let los = LineOfSight::new(&map);
        let start = map.tile_center(1, 4);
        for target in [5, 7] {
            assert!(los.clear_between_world_points(start, map.tile_center(target, 4)));
            assert!(los.tile_visible_from_world(start, (target, 4)));
        }
        assert!(!los.clear_between_world_points(start, map.tile_center(8, 4)));
        assert!(!los.tile_visible_from_world(start, (8, 4)));
        map.concealment_tiles = (1..=6).map(|x| (x, 4)).collect();
        assert!(!LineOfSight::new(&map).clear_between_world_points(start, map.tile_center(7, 4)));
    }

    #[test]
    fn grid_corner_targets_obey_forest_exit_and_depth_limits() {
        // Mixed-sign diagonals end in a side neighbor rather than the next diagonal tile.
        for transpose in [false, true] {
            let tile = |x, y| if transpose { (y, x) } else { (x, y) };
            let mut map = flat_map(10);
            let start = tile(7, 1);
            let end = tile(3, 6);
            let origin = map.tile_center(start.0, start.1);
            let tile_size = config::TILE_SIZE as f32;
            let target = (end.0 as f32 * tile_size, end.1 as f32 * tile_size);
            map.concealment_tiles = (0..4).map(|i| tile(6 - i, 2 + i)).collect();
            map.concealment_tiles.sort_unstable();
            assert!(!LineOfSight::new(&map).clear_between_world_points(origin, target));

            map.concealment_tiles.push(start);
            map.concealment_tiles.sort_unstable();
            assert!(LineOfSight::new(&map).clear_between_world_points(origin, target));

            map.concealment_tiles = (0..4).map(|i| tile(6 - i, 2 + i)).collect();
            map.concealment_tiles.push(end);
            map.concealment_tiles.sort_unstable();
            assert!(!LineOfSight::new(&map).clear_between_world_points(origin, target));
        }
    }

    #[test]
    fn diagonal_fog_sight_counts_entered_tiles_not_corner_neighbors() {
        let mut map = flat_map(10);
        map.concealment_tiles = (2..=6).flat_map(|x| (2..=6).map(move |y| (x, y))).collect();
        let los = LineOfSight::new(&map);
        let origin = map.tile_center(1, 1);
        assert!(los.tile_visible_from_world(origin, (5, 5)));
        assert!(!los.tile_visible_from_world(origin, (6, 6)));
    }
}
