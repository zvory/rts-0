//! Spatial query layer: uniform grid index for fast range queries.
//!
//! Rebuilt each tick from the live [`EntityStore`] so it always reflects current positions.
//! Used by combat target acquisition, resource search, building overlap checks, unit
//! collision resolution, and snapshot interest filtering.

use crate::config;
use crate::game::entity::{Entity, EntityStore};

/// A uniform grid index with 1-tile cells.
///
/// Each cell stores the ids of entities whose center falls on that tile.
#[derive(Debug, Clone, Default)]
pub struct SpatialIndex {
    width: u32,
    height: u32,
    cells: Vec<Vec<u32>>,
}

/// Scratch grid for repeated passes over the same sorted subset. A full map can
/// contain tens of thousands of cells even when only a few hundred units move.
pub(super) struct SpatialScratch {
    index: SpatialIndex,
    occupied: Vec<usize>,
}

impl SpatialScratch {
    pub(super) fn new(width: u32, height: u32) -> Self {
        Self {
            index: SpatialIndex::empty(width, height),
            occupied: Vec::new(),
        }
    }

    pub(super) fn rebuild(&mut self, entities: &EntityStore, sorted_ids: &[u32]) -> &SpatialIndex {
        for idx in self.occupied.drain(..) {
            self.index.cells[idx].clear();
        }
        for entity in sorted_ids.iter().filter_map(|&id| entities.get(id)) {
            if let Some(idx) = self.index.cell_for(entity) {
                let cell = &mut self.index.cells[idx];
                if cell.is_empty() {
                    self.occupied.push(idx);
                }
                cell.push(entity.id);
            }
        }
        &self.index
    }
}

impl SpatialIndex {
    fn empty(width: u32, height: u32) -> Self {
        Self {
            width,
            height,
            cells: vec![Vec::new(); width.saturating_mul(height) as usize],
        }
    }

    fn cell_for(&self, e: &Entity) -> Option<usize> {
        let tx = (e.pos_x() / config::TILE_SIZE as f32).floor() as i32;
        let ty = (e.pos_y() / config::TILE_SIZE as f32).floor() as i32;
        if tx < 0 || ty < 0 || tx >= self.width as i32 || ty >= self.height as i32 {
            return None;
        }
        Some((ty as u32 * self.width + tx as u32) as usize)
    }

    /// Build a fresh index from all live entities.
    pub fn build(entities: &EntityStore, map_width: u32, map_height: u32) -> Self {
        let mut index = Self::empty(map_width, map_height);
        // EntityStore::iter already yields ascending ids, including within each cell.
        for e in entities.iter() {
            if let Some(idx) = index.cell_for(e) {
                index.cells[idx].push(e.id);
            }
        }
        index
    }

    /// Iterate all entity ids whose tile center lies within the inclusive tile rectangle.
    pub fn ids_in_rect(&self, min_tx: i32, min_ty: i32, max_tx: i32, max_ty: i32) -> RectIter<'_> {
        let min_tx = min_tx.clamp(0, self.width as i32 - 1);
        let min_ty = min_ty.clamp(0, self.height as i32 - 1);
        let max_tx = max_tx.clamp(0, self.width as i32 - 1);
        let max_ty = max_ty.clamp(0, self.height as i32 - 1);
        RectIter {
            index: self,
            x: min_tx,
            y: min_ty,
            min_tx,
            max_tx,
            max_ty,
            cell_idx: 0,
        }
    }

    /// Iterate all entity ids whose tile center lies within the bounding box of the circle
    /// centered at `(cx, cy)` with radius `radius_px`.
    pub fn ids_in_circle_bbox(
        &self,
        cx: f32,
        cy: f32,
        radius_px: f32,
    ) -> impl Iterator<Item = u32> + '_ {
        let ts = config::TILE_SIZE as f32;
        let min_tx = ((cx - radius_px) / ts).floor() as i32;
        let min_ty = ((cy - radius_px) / ts).floor() as i32;
        let max_tx = ((cx + radius_px) / ts).floor() as i32;
        let max_ty = ((cy + radius_px) / ts).floor() as i32;
        self.ids_in_rect(min_tx, min_ty, max_tx, max_ty)
    }

    /// Iterate all entity ids in every cell (row-major order). Equivalent to a full scan but
    /// avoids borrowing the [`EntityStore`].
    pub fn all_ids(&self) -> impl Iterator<Item = u32> + '_ {
        self.cells.iter().flat_map(|c| c.iter().copied())
    }
}

/// Iterator over entity ids inside a tile rectangle.
pub struct RectIter<'a> {
    index: &'a SpatialIndex,
    x: i32,
    y: i32,
    min_tx: i32,
    max_tx: i32,
    max_ty: i32,
    cell_idx: usize,
}

impl Iterator for RectIter<'_> {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        loop {
            if self.y > self.max_ty {
                return None;
            }
            let idx = (self.y as u32 * self.index.width + self.x as u32) as usize;
            if self.cell_idx < self.index.cells[idx].len() {
                let id = self.index.cells[idx][self.cell_idx];
                self.cell_idx += 1;
                return Some(id);
            }
            self.cell_idx = 0;
            self.x += 1;
            if self.x > self.max_tx {
                self.x = self.min_tx;
                self.y += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::entity::EntityKind;

    #[test]
    fn repeated_subset_rebuilds_match_filtered_full_cells_in_order() {
        let mut entities = EntityStore::new();
        let tile = config::TILE_SIZE as f32;
        let unit = EntityKind::ALL
            .into_iter()
            .find(|kind| kind.is_unit())
            .unwrap();
        let ids: Vec<_> = (0..36)
            .map(|_| entities.spawn_unit(1, unit, tile, tile).unwrap())
            .collect();
        let selected: Vec<_> = ids.iter().copied().filter(|id| id % 3 != 0).collect();
        let mut scratch = SpatialScratch::new(8, 7);
        for pass in 0..8 {
            // Alternate a dense group with scattered units, revisiting emptied
            // cells and moving through exact tile boundaries.
            for &id in &ids {
                let x = (id * pass % 8) as f32 * tile;
                let y = (id * pass % 7) as f32 * tile;
                entities.get_mut(id).unwrap().set_position(x, y);
            }
            let full = SpatialIndex::build(&entities, 8, 7);
            let rebuilt = scratch.rebuild(&entities, &selected);
            for (original, subset) in full.cells.iter().zip(&rebuilt.cells) {
                assert!(original.windows(2).all(|pair| pair[0] < pair[1]));
                let expected: Vec<_> = original
                    .iter()
                    .copied()
                    .filter(|id| selected.contains(id))
                    .collect();
                assert_eq!(subset, &expected, "pass {pass}");
            }
        }
        assert_eq!(scratch.rebuild(&entities, &[]).all_ids().count(), 0);
    }
}
