//! Reuse ordinary sight ray results across authoritative refreshes.

use std::collections::HashMap;

use super::{
    sight::{stamp_sight_source, FreshRays, SightRays},
    Entity, EntityKind, LineOfSight, Map, SmokeCloudStore,
};
use crate::config;

// Leave transient stops on the ordinary ray path.
const STABLE_REFRESHES: u64 = 4;
const MAX_LOCAL_BLOCKER_CHANGES: usize = 128;

#[derive(Default)]
pub(in crate::game) struct SightCache {
    refresh: u64,
    dimensions: (u32, u32),
    terrain: Vec<u8>,
    concealment: Vec<(u32, u32)>,
    blockers: Vec<bool>,
    smoke_geometry: Vec<[u32; 3]>,
    sources: HashMap<u32, Source>,
}

impl Clone for SightCache {
    fn clone(&self) -> Self {
        // Replay keyframes retain authoritative fog, so a clone starts with a cold cache.
        Self::default()
    }
}

struct Source {
    key: SourceKey,
    bounds: TileRect,
    stable_since: u64,
    seen: u64,
    rays: Option<SavedRays>,
}

struct SavedRays {
    revealed: Vec<usize>,
    blocked: Vec<bool>,
}

impl SightRays for SavedRays {
    fn clear(&mut self, ray: usize, index: usize, check: impl FnOnce() -> bool) -> bool {
        let Some(blocked) = self.blocked.get_mut(ray) else {
            return check();
        };
        if *blocked {
            return false;
        }
        if check() {
            self.revealed.push(index);
            true
        } else {
            *blocked = true;
            false
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct SourceKey {
    x: u32,
    y: u32,
    kind: EntityKind,
    is_post: bool,
    sight: u32,
}

#[derive(Clone, Copy)]
struct TileRect {
    x: (i32, i32),
    y: (i32, i32),
}

impl TileRect {
    fn around(x: f32, y: f32, tiles: u32) -> Self {
        let size = config::TILE_SIZE as f32;
        let radius = tiles.min(i32::MAX as u32) as i32;
        let axis = |coord: f32| {
            let tile = (coord / size).floor() as i32;
            (tile.saturating_sub(radius), tile.saturating_add(radius))
        };
        Self {
            x: axis(x),
            y: axis(y),
        }
    }

    fn overlaps(self, other: Self) -> bool {
        self.x.0 <= other.x.1
            && self.x.1 >= other.x.0
            && self.y.0 <= other.y.1
            && self.y.1 >= other.y.0
    }

    fn contains(self, x: i32, y: i32) -> bool {
        (self.x.0..=self.x.1).contains(&x) && (self.y.0..=self.y.1).contains(&y)
    }
}

impl SightCache {
    pub(super) fn begin_refresh(
        &mut self,
        map: &Map,
        blockers: &[bool],
        smokes: Option<&SmokeCloudStore>,
    ) {
        self.refresh = self.refresh.wrapping_add(1);
        if self.dimensions != (map.width, map.height)
            || self.terrain != map.terrain
            || self.concealment != map.concealment_tiles
        {
            self.dimensions = (map.width, map.height);
            self.terrain.clone_from(&map.terrain);
            self.concealment.clone_from(&map.concealment_tiles);
            self.sources.clear();
        }
        if self.blockers != blockers {
            self.invalidate_buildings(blockers, map.width);
            self.blockers.clear();
            self.blockers.extend_from_slice(blockers);
        }
        self.invalidate_smoke(smokes);
    }

    fn invalidate_buildings(&mut self, blockers: &[bool], width: u32) {
        if self.sources.is_empty() || width == 0 {
            return;
        }
        let width = width as usize;
        let changed = self
            .blockers
            .iter()
            .zip(blockers)
            .enumerate()
            .filter(|(_, (before, after))| before != after)
            .take(MAX_LOCAL_BLOCKER_CHANGES + 1)
            .map(|(index, _)| ((index % width) as i32, (index / width) as i32))
            .collect::<Vec<_>>();
        if changed.len() > MAX_LOCAL_BLOCKER_CHANGES {
            self.sources.retain(|_, source| source.key.is_post);
        } else {
            self.sources.retain(|_, source| {
                source.key.is_post || !changed.iter().any(|&(x, y)| source.bounds.contains(x, y))
            });
        }
    }

    fn invalidate_smoke(&mut self, smokes: Option<&SmokeCloudStore>) {
        let mut current = smokes
            .into_iter()
            .flat_map(SmokeCloudStore::iter)
            .map(|cloud| {
                [
                    cloud.x.to_world().to_bits(),
                    cloud.y.to_world().to_bits(),
                    cloud.radius_tiles.to_bits(),
                ]
            })
            .collect::<Vec<_>>();
        current.sort_unstable();
        current.dedup();
        if current == self.smoke_geometry {
            return;
        }
        let affected = difference(&current, &self.smoke_geometry)
            .chain(difference(&self.smoke_geometry, &current))
            .map(|[x, y, radius]| {
                let tiles = (f32::from_bits(radius).ceil() as u32).saturating_add(2);
                TileRect::around(f32::from_bits(x), f32::from_bits(y), tiles)
            })
            .collect::<Vec<_>>();
        self.sources
            .retain(|_, source| !affected.iter().any(|rect| rect.overlaps(source.bounds)));
        self.smoke_geometry = current;
    }

    pub(super) fn seed(&mut self, e: &Entity, is_post: bool, sight: u32, grid: &mut [bool]) {
        let key = SourceKey {
            x: e.pos_x().to_bits(),
            y: e.pos_y().to_bits(),
            kind: e.kind,
            is_post,
            sight,
        };
        let new_source = || {
            // Each ray stays between a footprint origin (or a unit's exact position) and a
            // destination in sight range. Include the whole footprint and tile-corner neighbors.
            let footprint = config::building_stats(e.kind)
                .filter(|_| !is_post)
                .map_or(0, |stats| stats.foot_w.max(stats.foot_h));
            let bounds = TileRect::around(
                e.pos_x(),
                e.pos_y(),
                sight.saturating_add(footprint).saturating_add(1),
            );
            Source {
                key,
                bounds,
                stable_since: self.refresh,
                seen: self.refresh,
                rays: None,
            }
        };
        let source = match self.sources.entry(e.id) {
            std::collections::hash_map::Entry::Occupied(mut occupied) => {
                if occupied.get().key != key {
                    occupied.insert(new_source());
                }
                occupied.into_mut()
            }
            std::collections::hash_map::Entry::Vacant(vacant) => vacant.insert(new_source()),
        };
        source.seen = self.refresh;
        if let Some(rays) = &source.rays {
            for &index in &rays.revealed {
                if let Some(tile) = grid.get_mut(index) {
                    *tile = true;
                }
            }
        }
    }

    pub(super) fn stamp(
        &mut self,
        e: &Entity,
        is_post: bool,
        sight: u32,
        map: &Map,
        los: &LineOfSight<'_>,
        grid: &mut [bool],
    ) {
        if let Some(source) = self.sources.get_mut(&e.id) {
            if self.refresh.wrapping_sub(source.stable_since) >= STABLE_REFRESHES {
                let rays = source.rays.get_or_insert_with(|| {
                    let origins = config::building_stats(e.kind)
                        .filter(|_| !is_post)
                        .map_or(1, |stats| stats.foot_w * stats.foot_h)
                        as usize;
                    let side = (2 * sight + 1) as usize;
                    SavedRays {
                        revealed: Vec::new(),
                        blocked: vec![false; origins * side * side],
                    }
                });
                // Cache only rays that are needed after applying the visibility union so far.
                // A blocked ray is relative to one origin, including for multi-tile buildings.
                stamp_sight_source(
                    grid, map.width, map.height, e, is_post, sight, map, los, rays,
                );
                return;
            }
        }
        stamp_sight_source(
            grid,
            map.width,
            map.height,
            e,
            is_post,
            sight,
            map,
            los,
            &mut FreshRays,
        );
    }

    pub(super) fn finish_refresh(&mut self) {
        self.sources.retain(|_, source| source.seen == self.refresh);
    }

    #[cfg(test)]
    pub(super) fn has_mask(&self, id: u32) -> bool {
        self.sources
            .get(&id)
            .is_some_and(|source| source.rays.is_some())
    }
}

fn difference<'a>(
    left: &'a [[u32; 3]],
    right: &'a [[u32; 3]],
) -> impl Iterator<Item = [u32; 3]> + 'a {
    left.iter()
        .copied()
        .filter(|geometry| right.binary_search(geometry).is_err())
}
