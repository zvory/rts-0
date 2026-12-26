use std::collections::HashMap;

use super::BaseResourceCounts;
use crate::protocol::{MapDoodad, MapSun};

/// Canonical materialization of an authored-map document before player starts are assigned.
///
/// HTTP/session boundaries use this to bind an untrusted authored document to an equivalent
/// wire-format draft without maintaining a second copy of the authored-map decoder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthoredMapData {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub terrain: Vec<u8>,
    pub elevation: Vec<u8>,
    pub sun: Option<MapSun>,
    pub night: bool,
    pub weather: rts_contract::MapWeather,
    pub weather_cycle: Option<rts_contract::WeatherCycle>,
    pub moon_direction: u16,
    pub starts: Vec<(u32, u32)>,
    /// Empty for unrestricted maps; otherwise one authored team group per start.
    pub start_team_groups: Vec<u32>,
    pub base_sites: Vec<(u32, u32)>,
    pub base_resource_counts: HashMap<(u32, u32), BaseResourceCounts>,
    pub doodads: Vec<MapDoodad>,
    pub concealment_tiles: Vec<(u32, u32)>,
    pub no_vehicle_tiles: Vec<(u32, u32)>,
    pub no_building_tiles: Vec<(u32, u32)>,
    pub no_entrenchment_tiles: Vec<(u32, u32)>,
    pub damage_reduction_tiles: Vec<(u32, u32)>,
    pub slow_movement_tiles: Vec<(u32, u32)>,
    pub unwalkable_tiles: Vec<(u32, u32)>,
}
