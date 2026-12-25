//! `roll` (testing): Jeff's AI V1.1 rolls the units guarding a mined-out base forward. A base's
//! twelve Steel patches run out about seven minutes after their mines go up (625 Steel at 1.5 a
//! second), so the main runs dry from ~7:00 to ~9:20 and the natural from ~9:50. In the 720-game
//! baseline (DX95te) 10-15% of Jeff's army value still stood at a dry main from 10:00 on (12-15% in
//! games not won) and Tanks spent 8.3 Tank-minutes a game there in games not won (2.6 in wins): the
//! home guard's two Tanks are kept all game, and the natural's guards and support stay while its
//! Depot stands, whatever is left to mine there.
//!
//! Once Jeff has `rollbases` (3) complete Depots, a base whose Steel and Oil within mining range
//! hold less than `rollleft` (1,500, about a minute of a full base) lets its keepers go. At the
//! main: the home Tank (`memory`), the home guard (`home_guard`, off live) and the Riflemen past
//! `rollmain` (2) and its threat's share (`stations`, `MAIN_MIN_RIFLES` 8 otherwise). At the
//! natural: its guards and support (`expansion_security`, `natural`). Free, they fall to the
//! systems that hold the live bases and the push.

use super::*;
use crate::ai_core::decision::geometry::{dist2, squared};

/// Mining range around a Depot, as the later-base planner counts it.
const RANGE_TILES: f32 = 12.0;
const LEFT: f32 = 1500.0;
const BASES: f32 = 3.0;

/// Whether the base at `center` (pixels) is mined out and its keepers roll forward.
pub(in crate::ai_core::decision) fn rolled(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    center: (f32, f32),
) -> bool {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || super::off("roll") {
        return false;
    }
    let depots = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .count();
    if (depots as f32) < super::param("rollbases", BASES) {
        return false;
    }
    let reach = squared(RANGE_TILES * observation.map.tile_size as f32);
    let left: u64 = observation
        .resources
        .iter()
        .filter(|node| matches!(node.kind, EntityKind::Steel | EntityKind::Oil))
        .filter(|node| dist2(node.x, node.y, center.0, center.1) <= reach)
        .map(|node| u64::from(node.remaining))
        .sum();
    (left as f32) < super::param("rollleft", LEFT)
}

/// One full Steel patch: a base's weight under `rollwt` counts what it still holds in patches.
const PATCH: f32 = 625.0;

/// `rollwt` (testing): from `rollbases` complete Depots, the stations and base lines weight a base
/// by the Steel and Oil left in its range, in full patches, instead of its live extractors. A new
/// Depot builds its free extractors one every 24 seconds, so for its first four minutes a base
/// weighted by extractors drew almost no guard while the drained bases behind it kept theirs.
pub(in crate::ai_core::decision) fn weigh_left(observation: &AiObservation) -> bool {
    if super::off("rollwt") {
        return false;
    }
    let depots = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .count();
    depots as f32 >= super::param("rollbases", BASES)
}

/// The Steel and Oil left within mining range of `center` (pixels), in full patches.
pub(in crate::ai_core::decision) fn patches_left(
    observation: &AiObservation,
    center: (f32, f32),
) -> f32 {
    let reach = squared(RANGE_TILES * observation.map.tile_size as f32);
    let left: u64 = observation
        .resources
        .iter()
        .filter(|node| matches!(node.kind, EntityKind::Steel | EntityKind::Oil))
        .filter(|node| dist2(node.x, node.y, center.0, center.1) <= reach)
        .map(|node| u64::from(node.remaining))
        .sum();
    left as f32 / PATCH
}
