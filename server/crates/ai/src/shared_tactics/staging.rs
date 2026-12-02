//! Pressure's staging-line geometry, shared with Eco's offensive cohorts.
//! Uses only the public terrain map and fog-filtered frame, never private simulation pathing.
use super::{distance, Point};
use crate::sdk::{AiFrame, AiMap, AiTerrain, EntityKind};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

const STAGING_DISTANCE_TILES: f32 = 45.0;
const TANK_REAR_OFFSET_TILES: f32 = 3.0;
const SLOT_SPACING_TILES: f32 = 1.5;

#[derive(Clone, Copy, Debug)]
pub(crate) struct StagingLine {
    center: Point,
    forward: Point,
    routed: bool,
}

impl StagingLine {
    pub(crate) fn center(&self) -> Point {
        self.center
    }

    #[cfg(test)]
    pub(crate) fn forward(&self) -> Point {
        self.forward
    }

    /// Additional rows use the same Pressure geometry, translated backwards in world pixels.
    pub(crate) fn shifted_back(self, distance_px: f32) -> Self {
        Self {
            center: (
                self.center.0 - self.forward.0 * distance_px,
                self.center.1 - self.forward.1 * distance_px,
            ),
            ..self
        }
    }

    /// A line centred on `center`, facing the unit vector `forward`.
    pub(crate) fn at(center: Point, forward: Point) -> Self {
        Self {
            center,
            forward,
            routed: false,
        }
    }

    pub(crate) fn on_axis(map: &AiMap, home: Point, target: Point) -> Option<Self> {
        let length = distance(home, target);
        if length <= f32::EPSILON {
            return None;
        }
        let forward = ((target.0 - home.0) / length, (target.1 - home.1) / length);
        let radius = 25.0 * map.tile_size as f32;
        Some(Self {
            center: (target.0 - forward.0 * radius, target.1 - forward.1 * radius),
            forward,
            routed: false,
        })
    }

    pub(crate) fn on_route(map: &AiMap, home: Point, target: Point) -> Option<Self> {
        let path = shortest_route(map, home, target)?;
        let radius = STAGING_DISTANCE_TILES * map.tile_size as f32;
        // Walk outward from the enemy along the actual terrain route until it crosses the staging radius.
        for i in (0..path.len().saturating_sub(1)).rev() {
            let outer = path[i];
            let inner = path[i + 1];
            if distance(outer, target) < radius || distance(inner, target) > radius {
                continue;
            }
            let mut low = 0.0;
            let mut high = 1.0;
            for _ in 0..24 {
                let fraction = (low + high) * 0.5;
                let point = (
                    outer.0 + (inner.0 - outer.0) * fraction,
                    outer.1 + (inner.1 - outer.1) * fraction,
                );
                if distance(point, target) >= radius {
                    low = fraction;
                } else {
                    high = fraction;
                }
            }
            let center = (
                outer.0 + (inner.0 - outer.0) * low,
                outer.1 + (inner.1 - outer.1) * low,
            );
            // Smooth grid stair-steps so the line faces the local approach, not one arbitrary tile.
            let behind = path[i.saturating_sub(4)];
            let ahead = path[(i + 5).min(path.len() - 1)];
            let length = distance(behind, ahead);
            if length <= 0.0 {
                continue;
            }
            return Some(Self {
                center,
                forward: ((ahead.0 - behind.0) / length, (ahead.1 - behind.1) / length),
                routed: true,
            });
        }
        None
    }

    pub(crate) fn free_slot(
        &self,
        frame: &AiFrame,
        kind: EntityKind,
        occupied: impl Iterator<Item = Point>,
        reachable: &[bool],
    ) -> Option<Point> {
        self.free_slot_bounded(frame, kind, occupied, reachable, 129)
    }

    pub(crate) fn free_slot_bounded(
        &self,
        frame: &AiFrame,
        kind: EntityKind,
        occupied: impl Iterator<Item = Point>,
        reachable: &[bool],
        columns: usize,
    ) -> Option<Point> {
        self.free_slot_layout(frame, kind, occupied, reachable, columns, true)
    }
    pub(crate) fn free_slot_rank(
        &self,
        frame: &AiFrame,
        kind: EntityKind,
        occupied: impl Iterator<Item = Point>,
        reachable: &[bool],
        columns: usize,
    ) -> Option<Point> {
        self.free_slot_layout(frame, kind, occupied, reachable, columns, false)
    }
    fn free_slot_layout(
        &self,
        frame: &AiFrame,
        kind: EntityKind,
        occupied: impl Iterator<Item = Point>,
        reachable: &[bool],
        columns: usize,
        tank_rear: bool,
    ) -> Option<Point> {
        let occupied = occupied.collect::<Vec<_>>();
        let size = frame.map().tile_size as f32;
        let lateral = (-self.forward.1, self.forward.0);
        // Two fixed parallel lines: front infantry at zero depth, Tanks three tiles back.
        // Skip blocked slots rather than putting Riflemen into the armor formation.
        let back = if tank_rear && kind == EntityKind::Tank {
            TANK_REAR_OFFSET_TILES * size
        } else {
            0.0
        };
        let spacing = if kind == EntityKind::Tank {
            if tank_rear {
                3.0
            } else {
                2.0
            }
        } else {
            SLOT_SPACING_TILES
        };
        for column in 0..columns.min(129) as i32 {
            let signed = if column % 2 == 0 {
                column / 2
            } else {
                -(column + 1) / 2
            };
            let across = signed as f32 * spacing * size;
            let point = (
                self.center.0 + lateral.0 * across - self.forward.0 * back,
                self.center.1 + lateral.1 * across - self.forward.1 * back,
            );
            if occupied
                .iter()
                .any(|other| distance(*other, point) < SLOT_SPACING_TILES * size * 0.9)
            {
                continue;
            }
            let steps = (distance(self.center, point) / (size * 0.5))
                .ceil()
                .max(1.0) as usize;
            // A later axis may cross blocked terrain. Keep its exact requested geometry and
            // use clear slots on either side; ordinary movement owns routes around obstacles.
            let connected = !self.routed
                || (0..=steps).all(|step| {
                    let t = step as f32 / steps as f32;
                    passable_world(
                        frame.map(),
                        (
                            self.center.0 + (point.0 - self.center.0) * t,
                            self.center.1 + (point.1 - self.center.1) * t,
                        ),
                    )
                });
            let tile = ((point.0 / size) as usize, (point.1 / size) as usize);
            let home_connected = self.routed
                || (point.0 >= 0.0
                    && point.1 >= 0.0
                    && tile.0 < frame.map().width as usize
                    && tile.1 < frame.map().height as usize
                    && reachable
                        .get(tile.1 * frame.map().width as usize + tile.0)
                        .copied()
                        .unwrap_or(false));
            if connected && home_connected && clear_slot(frame, point) {
                return Some(point);
            }
        }
        None
    }
}

/// Static ground connectivity from Pressure's original main, ignoring dynamic occupants.
/// Later straight staging lines may cross water, but recruits must stay on reachable ground.
pub(crate) fn ground_reachable(map: &AiMap, home: Point) -> Vec<bool> {
    let mut reachable = vec![false; map.terrain.len()];
    let size = map.tile_size as f32;
    if size <= 0.0 {
        return reachable;
    }
    let start = ((home.0 / size) as i32, (home.1 / size) as i32);
    if !passable(map, start.0, start.1) {
        return reachable;
    }
    let index = |x: i32, y: i32| y as usize * map.width as usize + x as usize;
    let Some(cell) = reachable.get_mut(index(start.0, start.1)) else {
        return reachable;
    };
    *cell = true;
    let mut queue = VecDeque::from([start]);
    while let Some((x, y)) = queue.pop_front() {
        for (dx, dy) in [
            (-1, -1),
            (0, -1),
            (1, -1),
            (-1, 0),
            (1, 0),
            (-1, 1),
            (0, 1),
            (1, 1),
        ] {
            let (nx, ny) = (x + dx, y + dy);
            if !passable(map, nx, ny)
                || (dx != 0 && dy != 0 && (!passable(map, x + dx, y) || !passable(map, x, y + dy)))
            {
                continue;
            }
            if let Some(cell) = reachable.get_mut(index(nx, ny)) {
                if !*cell {
                    *cell = true;
                    queue.push_back((nx, ny));
                }
            }
        }
    }
    reachable
}

fn clear_slot(frame: &AiFrame, point: Point) -> bool {
    let map = frame.map();
    let radius = map.tile_size as f32 * 0.45;
    for (dx, dy) in [
        (0.0, 0.0),
        (-radius, 0.0),
        (radius, 0.0),
        (0.0, -radius),
        (0.0, radius),
    ] {
        if !passable_world(map, (point.0 + dx, point.1 + dy)) {
            return false;
        }
    }
    !frame
        .owned()
        .iter()
        .chain(frame.visible_allies())
        .chain(frame.visible_enemies())
        .any(|entity| {
            let Some(stats) = rts_rules::balance::building_stats(entity.kind) else {
                return false;
            };
            (point.0 - entity.position.0).abs()
                < stats.foot_w as f32 * map.tile_size as f32 / 2.0 + radius
                && (point.1 - entity.position.1).abs()
                    < stats.foot_h as f32 * map.tile_size as f32 / 2.0 + radius
        })
}

fn passable_world(map: &AiMap, point: Point) -> bool {
    if point.0 < 0.0 || point.1 < 0.0 {
        return false;
    }
    let size = map.tile_size as f32;
    passable(map, (point.0 / size) as i32, (point.1 / size) as i32)
}

pub(crate) fn passable(map: &AiMap, x: i32, y: i32) -> bool {
    let (Ok(x), Ok(y)) = (u32::try_from(x), u32::try_from(y)) else {
        return false;
    };
    if x >= map.width || y >= map.height {
        return false;
    }
    let index = y as usize * map.width as usize + x as usize;
    map.terrain.get(index).is_some_and(|terrain| {
        !matches!(
            terrain,
            AiTerrain::Rock | AiTerrain::Water | AiTerrain::Unknown(_)
        )
    })
}

/// Shortest octile terrain route, with deterministic ties and no diagonal corner cutting.
/// Uses only the public terrain map, never hidden occupancy or private simulation pathing.
fn shortest_route(map: &AiMap, home: Point, target: Point) -> Option<Vec<Point>> {
    let size = map.tile_size as f32;
    if size <= 0.0 {
        return None;
    }
    let start = ((home.0 / size) as i32, (home.1 / size) as i32);
    let goal = ((target.0 / size) as i32, (target.1 / size) as i32);
    if !passable(map, start.0, start.1) || !passable(map, goal.0, goal.1) {
        return None;
    }
    let count = usize::try_from(map.width.checked_mul(map.height)?).ok()?;
    let index = |x: i32, y: i32| y as usize * map.width as usize + x as usize;
    let mut costs = vec![u32::MAX; count];
    let mut parents = vec![None; count];
    let mut open = BinaryHeap::new();
    costs[index(start.0, start.1)] = 0;
    open.push(Reverse((0_u32, start.0, start.1)));
    while let Some(Reverse((cost, x, y))) = open.pop() {
        if cost != costs[index(x, y)] {
            continue;
        }
        if (x, y) == goal {
            break;
        }
        for (dx, dy) in [
            (1, 0),
            (-1, 0),
            (0, 1),
            (0, -1),
            (1, 1),
            (1, -1),
            (-1, 1),
            (-1, -1),
        ] {
            let (nx, ny) = (x + dx, y + dy);
            if !passable(map, nx, ny)
                || (dx != 0 && dy != 0 && (!passable(map, x + dx, y) || !passable(map, x, y + dy)))
            {
                continue;
            }
            let next_cost = cost.saturating_add(if dx == 0 || dy == 0 { 10 } else { 14 });
            let next = index(nx, ny);
            if next_cost < costs[next] {
                costs[next] = next_cost;
                parents[next] = Some((x, y));
                open.push(Reverse((next_cost, nx, ny)));
            }
        }
    }
    if costs[index(goal.0, goal.1)] == u32::MAX {
        return None;
    }
    let mut cursor = goal;
    let mut path = vec![(
        (cursor.0 as f32 + 0.5) * size,
        (cursor.1 as f32 + 0.5) * size,
    )];
    while cursor != start {
        cursor = parents[index(cursor.0, cursor.1)]?;
        path.push((
            (cursor.0 as f32 + 0.5) * size,
            (cursor.1 as f32 + 0.5) * size,
        ));
    }
    path.reverse();
    Some(path)
}
#[cfg(test)]
mod tests;
