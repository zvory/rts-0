use std::collections::HashMap;

use crate::game::map::{doodads, BaseResourceCounts, Map};
use crate::game::MapOverlayTiles;
use crate::protocol::{LabBaseSite, LabMapDraft, LabMapTile, MapDoodad, MapTile};
use rts_protocol::{MAX_OIL_PATCHES_PER_BASE, MAX_STEEL_PATCHES_PER_BASE};

use super::{Game, LabError};

impl Game {
    /// Lighting is delivered in Start, not in incremental Lab snapshots.
    pub fn lab_map_lighting(&self) -> (bool, u16) {
        (self.state.map.night, self.state.map.moon_direction)
    }

    /// Export only the authoritative map fields needed by the dedicated Map Editor boundary.
    /// Simulation entities, orders, resources, fog, and timeline state are intentionally absent.
    pub fn export_lab_map(&self) -> LabMapDraft {
        export(&self.state.map, &self.map_metadata().name)
    }
}

pub(super) fn export(map: &Map, name: &str) -> LabMapDraft {
    let overlays = map.protocol_overlay_tiles();
    LabMapDraft {
        name: name.to_string(),
        width: map.width,
        height: map.height,
        terrain: map.terrain.clone(),
        elevation: map.elevation.clone(),
        sun: map.sun,
        night: map.night,
        weather: map.weather,
        weather_cycle: map.weather_cycle,
        moon_direction: map.moon_direction,
        starts: map
            .starts
            .iter()
            .map(|&(x, y)| LabMapTile { x, y })
            .collect(),
        base_sites: map
            .base_sites
            .iter()
            .map(|&(x, y)| {
                let counts = map.resource_counts_at((x, y));
                LabBaseSite {
                    x,
                    y,
                    steel_patches: counts.steel_patches,
                    oil_patches: counts.oil_patches,
                    golden_steel_patches: counts.golden_steel_patches,
                    golden_oil_patches: counts.golden_oil_patches,
                }
            })
            .collect(),
        doodads: map.doodads.clone(),
        concealment_tiles: overlays.concealment,
        no_vehicle_tiles: overlays.no_vehicle,
        no_building_tiles: overlays.no_building,
        no_entrenchment_tiles: overlays.no_entrenchment,
        damage_reduction_tiles: overlays.damage_reduction,
        slow_movement_tiles: overlays.slow_movement,
        unwalkable_tiles: overlays.unwalkable,
    }
}

pub(super) fn resource_counts(
    draft: &LabMapDraft,
    name: &str,
) -> Result<HashMap<(u32, u32), BaseResourceCounts>, LabError> {
    let mut counts = HashMap::with_capacity(draft.base_sites.len());
    for site in &draft.base_sites {
        if site.steel_patches > MAX_STEEL_PATCHES_PER_BASE
            || site.oil_patches > MAX_OIL_PATCHES_PER_BASE
            || site.golden_steel_patches > site.steel_patches
            || site.golden_oil_patches > site.oil_patches
        {
            return Err(LabError::InvalidMap {
                name: name.to_string(),
                reason: "map base resource count is out of range".to_string(),
            });
        }
        if counts
            .insert(
                (site.x, site.y),
                BaseResourceCounts {
                    steel_patches: site.steel_patches,
                    oil_patches: site.oil_patches,
                    golden_steel_patches: site.golden_steel_patches,
                    golden_oil_patches: site.golden_oil_patches,
                },
            )
            .is_some()
        {
            return Err(LabError::InvalidMap {
                name: name.to_string(),
                reason: "map contains duplicate base sites".to_string(),
            });
        }
    }
    Ok(counts)
}

pub(super) fn normalized_elevation(
    draft: &LabMapDraft,
    name: &str,
    tile_count: usize,
) -> Result<Vec<u8>, LabError> {
    let elevation = if draft.elevation.is_empty() {
        vec![0; tile_count]
    } else if draft.elevation.len() == tile_count {
        draft.elevation.clone()
    } else {
        return Err(LabError::InvalidMap {
            name: name.to_string(),
            reason: format!(
                "elevation has {} tiles; expected {tile_count}",
                draft.elevation.len()
            ),
        });
    };
    crate::game::map::validate_map_lighting(
        &elevation,
        draft.sun,
        draft.night,
        draft.moon_direction,
    )
    .map_err(|reason| LabError::InvalidMap {
        name: name.to_string(),
        reason,
    })?;
    Ok(elevation)
}

pub(super) fn canonical_doodads(
    width: u32,
    height: u32,
    records: Vec<MapDoodad>,
    name: &str,
) -> Result<Vec<MapDoodad>, LabError> {
    doodads::canonicalize(width, height, records).map_err(|reason| LabError::InvalidMap {
        name: name.to_string(),
        reason,
    })
}

pub(super) fn canonical_overlays(
    draft: &LabMapDraft,
    name: &str,
) -> Result<MapOverlayTiles<(u32, u32)>, LabError> {
    Ok(MapOverlayTiles {
        concealment: canonical_tiles(
            &draft.concealment_tiles,
            draft.width,
            draft.height,
            "concealmentTiles",
            name,
        )?,
        no_vehicle: canonical_tiles(
            &draft.no_vehicle_tiles,
            draft.width,
            draft.height,
            "noVehicleTiles",
            name,
        )?,
        no_building: canonical_tiles(
            &draft.no_building_tiles,
            draft.width,
            draft.height,
            "noBuildingTiles",
            name,
        )?,
        no_entrenchment: canonical_tiles(
            &draft.no_entrenchment_tiles,
            draft.width,
            draft.height,
            "noEntrenchmentTiles",
            name,
        )?,
        damage_reduction: canonical_tiles(
            &draft.damage_reduction_tiles,
            draft.width,
            draft.height,
            "damageReductionTiles",
            name,
        )?,
        slow_movement: canonical_tiles(
            &draft.slow_movement_tiles,
            draft.width,
            draft.height,
            "slowMovementTiles",
            name,
        )?,
        unwalkable: canonical_tiles(
            &draft.unwalkable_tiles,
            draft.width,
            draft.height,
            "unwalkableTiles",
            name,
        )?,
    })
}

fn canonical_tiles(
    tiles: &[MapTile],
    width: u32,
    height: u32,
    field: &str,
    name: &str,
) -> Result<Vec<(u32, u32)>, LabError> {
    let mut out = Vec::with_capacity(tiles.len());
    for (index, tile) in tiles.iter().enumerate() {
        if tile.x >= width || tile.y >= height {
            return Err(LabError::InvalidMap {
                name: name.to_string(),
                reason: format!("{field}[{index}] is outside the map"),
            });
        }
        out.push((tile.x, tile.y));
    }
    out.sort_unstable();
    if out.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err(LabError::InvalidMap {
            name: name.to_string(),
            reason: format!("{field} contains duplicate tiles"),
        });
    }
    Ok(out)
}
