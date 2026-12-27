//! `tankexit` (live): Jeff's AI V1.1 never places a building that leaves one of its Factories with
//! no way out for a Tank.
//!
//! A Tank is 36 px across, wider than a 32 px tile, but the sim routes it with radius 0 (only
//! diagonal pinches are refused), so it is sent through one-tile gaps it cannot fit and stops there
//! for good. On The River Jeff's corner Factory (123,122) or its mirror (0,1) is boxed in by the
//! sheltered Barracks at (114,122) or (9,2) 10-13 minutes in: of 60 River games vs Pressure and Eco
//! in the combined build, 17 sealed it, and in 7 of them 3-10 Tanks never left the corner (River vs
//! Pressure seed 88 side 2: 8 Tanks idle in the corner while 7 Pressure Tanks razed the main).
//!
//! A site is refused when, with its footprint added, some Factory within `WINDOW_TILES` (complete,
//! under construction, ordered, or the candidate itself) that had a two-tile-wide way out of the
//! square `WINDOW_TILES` around it no longer has one. A way out is a chain of free 2x2 tile blocks,
//! each one tile from the next along a row or column, from one touching the ring round the Factory
//! to one on the edge of the square. Terrain, every building in sight and every ordered building
//! block; Tank Traps, wire, Steel Mines and Pump Jacks do not.
//!
//! Over the 720-game bench (2026-12-25) no River game sealed a Factory or stranded a Tank, 703 games
//! were unchanged, and two improved (River vs Pressure seed 88 side 2 lost -> won): +0.002 +- 0.002.

use super::*;
use crate::ai_core::map_analysis::AiMapAnalysis;

/// Half the side of the square checked round each Factory. River's sealed corner pocket held 51
/// Tank-sized spots, all within 8 tiles of the Factory.
const WINDOW_TILES: i32 = 16;

/// Whether a `kind` footprint with its top-left tile at (`tile_x`, `tile_y`) keeps every nearby
/// Factory's way out for Tanks.
pub(in crate::ai_core::decision) fn keeps_exit(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    kind: EntityKind,
    tile_x: u32,
    tile_y: u32,
) -> bool {
    let Some(stats) = config::building_stats(kind) else {
        return true;
    };
    let candidate = Rect {
        x: tile_x as i32,
        y: tile_y as i32,
        w: stats.foot_w as i32,
        h: stats.foot_h as i32,
    };
    let mut blockers = Vec::new();
    let mut factories = Vec::new();
    let ts = observation.map.tile_size.max(1) as f32;
    for entity in observation
        .owned
        .iter()
        .chain(observation.visible_enemies.iter())
        .filter(|entity| entity.hp > 0 && blocks(entity.kind))
    {
        let Some(rect) = Rect::of_entity(entity, ts) else {
            continue;
        };
        if entity.kind == EntityKind::Factory && entity.owner == observation.player_id {
            factories.push(rect);
        }
        blockers.push(rect);
    }
    for intent in &observation.pending_builds {
        if !blocks(intent.kind) {
            continue;
        }
        let Some(rect) = Rect::of_site(intent.kind, intent.tile_x, intent.tile_y) else {
            continue;
        };
        if intent.kind == EntityKind::Factory {
            factories.push(rect);
        }
        blockers.push(rect);
    }
    if kind == EntityKind::Factory {
        factories.push(candidate);
    }
    let reach = WINDOW_TILES + 4;
    for factory in factories {
        let (cx, cy) = factory.centre();
        let (kx, ky) = candidate.centre();
        if (cx - kx).abs() > reach || (cy - ky).abs() > reach {
            continue;
        }
        let window = Window::around(observation, analysis, factory, &blockers);
        if window.has_exit(factory, Some(candidate)) {
            continue;
        }
        // Already boxed in without this site (or the candidate Factory itself has no way out):
        // refuse only a site that takes the last way out away.
        if factory == candidate || window.has_exit(factory, None) {
            return false;
        }
    }
    true
}

fn blocks(kind: EntityKind) -> bool {
    rts_rules::static_blocker_class(kind) == rts_rules::StaticBlockerClass::AllGround
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Rect {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl Rect {
    /// The sim's footprint: centred on the building's tile (`building_footprint`).
    fn of_entity(entity: &AiEntitySummary, ts: f32) -> Option<Self> {
        let stats = config::building_stats(entity.kind)?;
        let cx = (entity.x / ts).floor() as i32;
        let cy = (entity.y / ts).floor() as i32;
        Some(Self {
            x: cx - stats.foot_w as i32 / 2,
            y: cy - stats.foot_h as i32 / 2,
            w: stats.foot_w as i32,
            h: stats.foot_h as i32,
        })
    }

    fn of_site(kind: EntityKind, tile_x: u32, tile_y: u32) -> Option<Self> {
        let stats = config::building_stats(kind)?;
        Some(Self {
            x: tile_x as i32,
            y: tile_y as i32,
            w: stats.foot_w as i32,
            h: stats.foot_h as i32,
        })
    }

    fn centre(self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }

    fn contains(self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
}

/// The blocked tiles of the square round one Factory; outside the map counts as blocked.
struct Window {
    x0: i32,
    y0: i32,
    side: i32,
    blocked: Vec<bool>,
}

impl Window {
    fn around(
        observation: &AiObservation,
        analysis: &AiMapAnalysis,
        factory: Rect,
        blockers: &[Rect],
    ) -> Self {
        let (cx, cy) = factory.centre();
        let side = 2 * WINDOW_TILES + 1;
        let (x0, y0) = (cx - WINDOW_TILES, cy - WINDOW_TILES);
        let (width, height) = (observation.map.width as i32, observation.map.height as i32);
        let mut blocked = vec![false; (side * side) as usize];
        for dy in 0..side {
            for dx in 0..side {
                let (x, y) = (x0 + dx, y0 + dy);
                blocked[(dy * side + dx) as usize] = x < 0
                    || y < 0
                    || x >= width
                    || y >= height
                    || !analysis.tile_is_passable(x as u32, y as u32);
            }
        }
        for rect in blockers {
            for y in rect.y.max(y0)..(rect.y + rect.h).min(y0 + side) {
                for x in rect.x.max(x0)..(rect.x + rect.w).min(x0 + side) {
                    blocked[((y - y0) * side + (x - x0)) as usize] = true;
                }
            }
        }
        Self {
            x0,
            y0,
            side,
            blocked,
        }
    }

    fn blocked(&self, x: i32, y: i32, extra: Option<Rect>) -> bool {
        let (dx, dy) = (x - self.x0, y - self.y0);
        if dx < 0 || dy < 0 || dx >= self.side || dy >= self.side {
            return true;
        }
        self.blocked[(dy * self.side + dx) as usize]
            || extra.is_some_and(|rect| rect.contains(x, y))
    }

    /// A free 2x2 block with its top-left tile at (`x`, `y`).
    fn free(&self, x: i32, y: i32, extra: Option<Rect>) -> bool {
        !self.blocked(x, y, extra)
            && !self.blocked(x + 1, y, extra)
            && !self.blocked(x, y + 1, extra)
            && !self.blocked(x + 1, y + 1, extra)
    }

    fn has_exit(&self, factory: Rect, extra: Option<Rect>) -> bool {
        let side = self.side;
        let mut seen = vec![false; (side * side) as usize];
        let mut stack = Vec::new();
        for y in factory.y - 2..=factory.y + factory.h {
            for x in factory.x - 2..=factory.x + factory.w {
                if self.free(x, y, extra) {
                    let (dx, dy) = (x - self.x0, y - self.y0);
                    seen[(dy * side + dx) as usize] = true;
                    stack.push((x, y));
                }
            }
        }
        while let Some((x, y)) = stack.pop() {
            let (dx, dy) = (x - self.x0, y - self.y0);
            if dx == 0 || dy == 0 || dx == side - 2 || dy == side - 2 {
                return true;
            }
            for (nx, ny) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] {
                let (ndx, ndy) = (nx - self.x0, ny - self.y0);
                if ndx < 0 || ndy < 0 || ndx >= side || ndy >= side {
                    continue;
                }
                let index = (ndy * side + ndx) as usize;
                if seen[index] || !self.free(nx, ny, extra) {
                    continue;
                }
                seen[index] = true;
                stack.push((nx, ny));
            }
        }
        false
    }
}

#[cfg(test)]
#[path = "tank_exit_tests.rs"]
mod tests;
