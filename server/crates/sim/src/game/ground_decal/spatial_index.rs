use std::collections::BTreeMap;

use crate::config;

use super::GroundDecal;

// Marks are append-only and ordered by ID. Rebuild from checkpoint discoveries once,
// then only test new rows and rows still hidden from this player.
#[derive(Debug, Clone, Default)]
pub(super) struct PendingDiscovery<T> {
    indexed: usize,
    hidden: Vec<(u32, T)>,
}

impl<T> PendingDiscovery<T> {
    pub(super) fn discover<Row>(
        &mut self,
        rows: &[Row],
        known: Option<&BTreeMap<u32, u32>>,
        candidate: impl Fn(&Row) -> Option<(u32, T)>,
        visible: impl Fn(u32, &T) -> bool,
    ) -> Vec<u32> {
        self.hidden.extend(
            rows.iter()
                .skip(self.indexed)
                .filter_map(candidate)
                .filter(|(id, _)| !known.is_some_and(|known| known.contains_key(id))),
        );
        self.indexed = rows.len();
        let mut discovered = Vec::new();
        self.hidden.retain(|(id, data)| {
            if !visible(*id, data) {
                return true;
            }
            discovered.push(*id);
            false
        });
        discovered
    }
}

#[derive(Debug, Clone, Default)]
pub(super) struct GroundDecalSpatialIndex {
    tiles: Vec<Box<[(u32, u32)]>>,
}

impl GroundDecalSpatialIndex {
    pub(super) fn ensure(&mut self, decals: &[GroundDecal]) {
        self.tiles
            .extend(decals.iter().skip(self.tiles.len()).map(spatial_tile_keys));
    }

    pub(super) fn visible(&self, id: u32, width: u32, visible: &[bool]) -> bool {
        let Some(keys) = self.tiles.get(id.saturating_sub(1) as usize) else {
            return false;
        };
        keys.iter().any(|&(x, y)| {
            x < width && visible.get(y as usize * width as usize + x as usize) == Some(&true)
        })
    }
}

fn spatial_tile_keys(decal: &GroundDecal) -> Box<[(u32, u32)]> {
    let tile_size = config::TILE_SIZE as f32;
    let center_tx = (decal.x / tile_size).floor() as i32;
    let center_ty = (decal.y / tile_size).floor() as i32;
    let mut keys = Vec::new();
    if center_tx >= 0 && center_ty >= 0 {
        keys.push((center_tx as u32, center_ty as u32));
    }
    let Some(radius_tiles) = decal.radius_tiles else {
        return keys.into_boxed_slice();
    };
    let radius_px = radius_tiles * tile_size;
    let tile_radius = radius_tiles.ceil() as i32;
    for dy in -tile_radius..=tile_radius {
        for dx in -tile_radius..=tile_radius {
            let tx = center_tx + dx;
            let ty = center_ty + dy;
            if (dx == 0 && dy == 0) || tx < 0 || ty < 0 {
                continue;
            }
            let x = (tx as f32 + 0.5) * tile_size;
            let y = (ty as f32 + 0.5) * tile_size;
            let offset_x = x - decal.x;
            let offset_y = y - decal.y;
            if offset_x * offset_x + offset_y * offset_y <= radius_px * radius_px {
                keys.push((tx as u32, ty as u32));
            }
        }
    }
    keys.into_boxed_slice()
}
