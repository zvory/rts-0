//! Economy and resource-node balance constants.

pub const STARTING_STEEL: u32 = 25;
pub const STARTING_OIL: u32 = 0;
pub const STARTING_WORKERS: u32 = 1;
pub const STARTING_RIFLEMEN: u32 = 4;
pub const STARTING_STEEL_MINES: u32 = 6;
pub const STARTING_PUMP_JACKS: u32 = 1;
/// Free depot construction remains independent of paid Engineer construction.
pub const AUTOMATIC_STEEL_MINE_BUILD_TICKS: u32 = super::TICK_HZ * 24;
pub const AUTOMATIC_PUMP_JACK_BUILD_TICKS: u32 = super::TICK_HZ * 36;

pub const STEEL_LOAD: u32 = 2;
pub const OIL_LOAD: u32 = 2;
pub const HARVEST_TICKS: u32 = 40;
/// Unsupported completed extractors lose their full maximum HP over twenty-five seconds.
pub const EXTRACTOR_DECAY_TICKS: u32 = super::TICK_HZ * 25;
pub const STEEL_PATCH_AMOUNT: u32 = 625;
// Twelve steel patches and three oil patches yield a 2.599:1 Steel/Oil base ratio, the nearest
// whole-unit oil capacity to the 2.6:1 target.
pub const OIL_GEYSER_AMOUNT: u32 = 962;
pub const STEEL_PATCHES_PER_BASE: u32 = 12;
pub const OIL_PATCHES_PER_BASE: u32 = 3;

// Keep tile-centered oil patches clear of the 4x4 starting Resource Depot footprint.
pub const START_RESOURCE_MIN_DIST_TILES: f32 = 4.0;
pub const START_RESOURCE_MAX_DIST_TILES: f32 = 7.0;
// Four-tile mining buffer beyond authored/base resource cluster placement.
pub const MINING_ANCHOR_RANGE_TILES: f32 = 11.0;
pub const STEEL_BLOCK_DIST_TILES: f32 = 4.5;
pub const OIL_DIST_TILES: f32 = 6.0;

/// Each engineer/serf restores two target HP per second.
pub const REPAIR_HP_PER_SECOND: u32 = 2;
/// A full repair costs one quarter of the target's original steel and oil price.
pub const REPAIR_COST_DIVISOR: u32 = 4;
