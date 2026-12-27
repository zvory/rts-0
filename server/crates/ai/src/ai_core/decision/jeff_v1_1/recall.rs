//! Jeff's AI V1.1 in the shared home defense: when the launched push comes home and how much of
//! it (`recallwarn`, `bigrecall`), and which units the frontal push and home defense leave alone.

use super::*;
use crate::ai_core::decision::{defense, frontal, geometry};

/// `recallwarn`: how far past a building enemy Tanks bring the push home.
const RECALL_WARN_TILES: f32 = 26.0;

/// The most Tanks of the push that come home this decision, or `None` when it stays out. Every
/// current-Jeff profile brings a small push home once enemy Tanks outgun the home defense
/// (`memory.home_outgunned`).
pub(in crate::ai_core::decision) fn push_recall(
    profile_id: &str,
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    local_defenders: &[u32],
    enemy_base: Option<(f32, f32)>,
) -> Option<usize> {
    let v1_1 = is_jeff_v1_1(profile_id);
    // `recallwarn` (testing): the push comes home once enemy Tanks that outnumber the home Tanks
    // are within `rwreach` tiles of a building, before they can shell it. On Classic against
    // Pressure AI (s80 p2) five Tanks walked past the push to the natural; it was recalled once
    // they shelled it, 30 s before it fell. A Depot fell with a push out in 26 of 49 games not won
    // and 28 of 671 won.
    let warned = v1_1
        && !memory.home_outgunned
        && !off("recallwarn")
        && defense::tank_siege_warning(
            observation,
            local_defenders,
            param("rwreach", RECALL_WARN_TILES),
        )
        .is_some_and(|siege| {
            // `rwfar` (default 0): only a push at least this many tiles from the Tanks comes
            // home; nearer, it can take them on where it is. On The River against Pressure AI
            // (s80 p1) a push 25 tiles out was called back from three parked Tanks and the game
            // it had won was lost.
            let far = param("rwfar", 0.0);
            !siege.matched()
                && (far <= 0.0
                    || frontal::push_center(observation, memory).is_none_or(|at| {
                        let ts = observation.map.tile_size as f32;
                        let contact = siege.contact.centroid;
                        geometry::dist2(at.0, at.1, contact.0, contact.1) >= (far * ts) * (far * ts)
                    }))
        });
    if !memory.home_outgunned && !warned {
        return None;
    }
    let big = v1_1 && !off("bigrecall") && push::big_recall_due(observation, memory, enemy_base);
    Some(if big {
        usize::MAX
    } else {
        frontal::SMALL_PUSH_TANKS
    })
}

/// Units Jeff's AI V1.1's own systems hold, which the frontal push leaves to them. Every set is
/// empty for other profiles; the Scout Car only counts for V1.1 (`scoutmeet`, it scouts while the
/// push waits).
pub(in crate::ai_core::decision) fn frontal_held(
    profile_id: &str,
    memory: &AiDecisionMemory,
) -> BTreeSet<u32> {
    let v1_1 = &memory.jeff_v1_1;
    let mut held: BTreeSet<u32> = v1_1.natural.support.keys().copied().collect();
    held.extend(v1_1.natclear.units());
    held.extend(v1_1.breakout.units());
    held.extend(v1_1.counter.units());
    held.extend(v1_1.nest_crush.units());
    held.extend(v1_1.front_line.units());
    held.extend(v1_1.home_guard.units());
    held.extend(v1_1.rovers.units());
    if is_jeff_v1_1(profile_id) && scout::meet_on() && !scout::meet_only() {
        held.extend(v1_1.scout.unit);
    }
    held
}

/// `routeown` (testing, off): V1.1's home defense leaves the route line's, the trap breach's and
/// the third-base party's units to them. It took route-line sealers that the route line ordered
/// back every decision (10 traced games, 2026-12-05: 20 commands a minute between the two after
/// 7:00, 80-97% replaced within 3 s).
pub(in crate::ai_core::decision) fn route_units_out(
    profile_id: &str,
    route_line_reserved: &BTreeSet<u32>,
    local_defenders: &mut Vec<u32>,
) {
    if is_jeff_v1_1(profile_id) && !off("routeown") {
        local_defenders.retain(|id| !route_line_reserved.contains(id));
    }
}
