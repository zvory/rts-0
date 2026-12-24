use super::{config, Entity, EntityKind, LineOfSight, Map};
use crate::game::services::occupancy::building_footprint;
use crate::rules::terrain::elevation_sight_bonus_tiles;
use rts_rules::math::GameplayMath as _;

pub(super) trait SightRays {
    fn clear(&mut self, ray: usize, index: usize, check: impl FnOnce() -> bool) -> bool;
}

pub(super) struct FreshRays;

impl SightRays for FreshRays {
    fn clear(&mut self, _ray: usize, _index: usize, check: impl FnOnce() -> bool) -> bool {
        check()
    }
}

/// Mark every tile within an entity's sight area as visible.
pub(super) fn stamp_sight(
    grid: &mut [bool],
    width: u32,
    height: u32,
    e: &Entity,
    map: &Map,
    los: &LineOfSight<'_>,
) {
    let sight_tiles = sight_tiles_at_elevation(map, e.pos_x(), e.pos_y(), e.sight_tiles());
    let is_post = e.kind == EntityKind::ObservationPost || e.has_observation_post();
    stamp_sight_source(
        grid,
        width,
        height,
        e,
        is_post,
        sight_tiles,
        map,
        los,
        &mut FreshRays,
    );
}

#[allow(clippy::too_many_arguments)]
pub(super) fn stamp_sight_source(
    grid: &mut [bool],
    width: u32,
    height: u32,
    e: &Entity,
    is_post: bool,
    sight_tiles: u32,
    map: &Map,
    los: &LineOfSight<'_>,
    rays: &mut impl SightRays,
) {
    if e.is_building() && !is_post {
        stamp_building_sight(grid, width, height, e, map, sight_tiles, los, rays);
    } else {
        stamp_sight_at_with(
            grid,
            width,
            height,
            e.pos_x(),
            e.pos_y(),
            sight_tiles,
            los,
            e.binocular_bearing(),
            rays,
        );
    }
}

pub(super) fn sight_tiles_at_elevation(map: &Map, x: f32, y: f32, base_sight_tiles: u32) -> u32 {
    if base_sight_tiles == 0 {
        return 0;
    }
    let (tx, ty) = map.tile_of(x, y);
    let elevation = map.elevation.get(map.index(tx, ty)).copied().unwrap_or(0);
    base_sight_tiles.saturating_add(elevation_sight_bonus_tiles(elevation))
}

#[allow(clippy::too_many_arguments)]
fn stamp_building_sight(
    grid: &mut [bool],
    width: u32,
    height: u32,
    e: &Entity,
    map: &Map,
    sight_tiles: u32,
    los: &LineOfSight<'_>,
    rays: &mut impl SightRays,
) {
    let r = sight_tiles as i32;
    if r <= 0 {
        return;
    }
    let side = (2 * r + 1) as usize;
    let footprint = building_footprint(map, e);
    for (origin_index, (origin_tx, origin_ty)) in footprint.into_iter().enumerate() {
        if origin_tx >= width || origin_ty >= height {
            continue;
        }
        let origin = map.tile_center(origin_tx, origin_ty);
        let ray_base = origin_index * side * side;
        for dy in -r..=r {
            let ray_row = ray_base + (dy + r) as usize * side;
            for dx in -r..=r {
                let tx = origin_tx as i32 + dx;
                let ty = origin_ty as i32 + dy;
                if tx < 0 || ty < 0 || tx as u32 >= width || ty as u32 >= height {
                    continue;
                }
                let index = (ty as u32 * width + tx as u32) as usize;
                // Sight stamping only adds to this union. An earlier footprint/source already
                // proved visible cells, so another ray cannot change their final value.
                if grid.get(index).copied().unwrap_or(false) {
                    continue;
                }
                if !rays.clear(ray_row + (dx + r) as usize, index, || {
                    los.tile_visible_from_world(origin, (tx as u32, ty as u32))
                }) {
                    continue;
                }
                if let Some(visible) = grid.get_mut(index) {
                    *visible = true;
                }
            }
        }
    }
}

pub(super) fn stamp_sight_at(
    grid: &mut [bool],
    width: u32,
    height: u32,
    x: f32,
    y: f32,
    sight_tiles: u32,
    los: &LineOfSight<'_>,
) {
    stamp_sight_at_with(
        grid,
        width,
        height,
        x,
        y,
        sight_tiles,
        los,
        None,
        &mut FreshRays,
    );
}

#[allow(clippy::too_many_arguments)]
fn stamp_sight_at_with(
    grid: &mut [bool],
    width: u32,
    height: u32,
    x: f32,
    y: f32,
    sight_tiles: u32,
    los: &LineOfSight<'_>,
    bearing: Option<f32>,
    rays: &mut impl SightRays,
) {
    let forward = bearing.map(|a| {
        (
            a.det_cos(),
            a.det_sin(),
            (config::BINOCULARS_ARC_RAD * 0.5).det_cos(),
        )
    });
    let r = sight_tiles as i32;
    if r <= 0 {
        return;
    }
    let ts = config::TILE_SIZE as f32;
    let cx = (x / ts).floor() as i32;
    let cy = (y / ts).floor() as i32;
    let r2 = r * r;
    let side = (2 * r + 1) as usize;
    for dy in -r..=r {
        let ray_row = (dy + r) as usize * side;
        for dx in -r..=r {
            if dx * dx + dy * dy > r2 {
                continue;
            }
            if let Some((fx, fy, limit)) = forward {
                let d2 = dx * dx + dy * dy;
                let dot = fx * dx as f32 + fy * dy as f32;
                if d2 > config::BINOCULARS_NEAR_TILES.pow(2)
                    && (dot <= 0.0 || dot * dot < limit * limit * d2 as f32)
                {
                    continue;
                }
            }
            let tx = cx + dx;
            let ty = cy + dy;
            if tx < 0 || ty < 0 || tx as u32 >= width || ty as u32 >= height {
                continue;
            }
            let index = (ty as u32 * width + tx as u32) as usize;
            if grid.get(index).copied().unwrap_or(false) {
                continue;
            }
            if !rays.clear(ray_row + (dx + r) as usize, index, || {
                los.tile_visible_from_world((x, y), (tx as u32, ty as u32))
            }) {
                continue;
            }
            if let Some(visible) = grid.get_mut(index) {
                *visible = true;
            }
        }
    }
}
