//! Jeff's AI V1.1's push march re-sends (`marchkeep`, testing, off).
//!
//! The march re-issues its whole formation every `CONTAINMENT_FORMATION_REISSUE_TICKS` (2 s) to
//! every unit more than half a tile off its slot. Within one waypoint leg the slots stand still,
//! so in 10 traced games (2026-12-04) half of the push's attack-moves (88 a minute to Riflemen,
//! 25 to Tanks) repeated the unit's last one. With `marchkeep` a unit still walking (`Move`) to
//! the slot it was sent to within `MARCH_RESEND_TICKS` is left walking.

use super::*;

/// A unit walking to its slot is sent there again after this long (a stuck unit gets a fresh path).
const MARCH_RESEND_TICKS: u32 = config::TICK_HZ * 6;

/// `asmkeep` (testing, off): the push assembles around its Tanks' centre, recomputed every
/// decision. While Tanks join from different distances that centre walks (toward the farthest
/// Tank), so every 2 s each unit got a new slot 1.5-3 tiles on (Classic, 10 traced games
/// 2026-12-04: 30 Tank Moves a minute replaced within 3 s). With `asmkeep` the slots stand around
/// a held centre until the Tanks' centre is `ASSEMBLY_SLACK_TILES` (param `asmslack`) from it.
const ASSEMBLY_SLACK_TILES: f32 = 5.0;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct OrderKeepMemory {
    /// Each march unit's last slot sent, and when.
    march: BTreeMap<u32, (u32, (i32, i32))>,
    /// `asmkeep`: the assembly (by its start tick) and the centre its slots stand around.
    assembly: Option<(u32, (i32, i32))>,
    /// `sitepass`: each unit's last unqueued Move or AttackMove point, and when.
    last_point: BTreeMap<u32, (u32, (i32, i32))>,
    /// `asmyield`: the units home defense holds this decision.
    home_held: BTreeSet<u32>,
}

/// `asmyield` (testing, off): until the push leaves, home defense may take its gathering units,
/// but the gathering formation kept ordering them to their slots every 2 s while home defense held
/// them (Pressure Crossroads, 2026-12-04: one Rifleman 126 times). With `asmyield` the push's
/// formation orders leave out the units home defense holds that decision.
pub(in crate::ai_core::decision) fn note_home_held(
    memory: &mut AiDecisionMemory,
    held: &BTreeSet<u32>,
) {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || super::off("asmyield") {
        return;
    }
    memory.jeff_v1_1.order_keep.home_held = held.clone();
}

/// `pushown` (testing, off): the push keeps the units it chose for good, also once another squad
/// (natural denial, a later base's guards, a raid) takes one; both then ordered it every 2 s, each
/// its own way (Classic, 2026-12-04: one Rifleman 69 times between denial and the push, another 43
/// times between a later base's guard post and the push). With `pushown` such units leave the push.
pub(in crate::ai_core::decision) fn drop_taken_push_units(memory: &mut AiDecisionMemory) {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || super::off("pushown") {
        return;
    }
    // Squads with a job of their own. The third-base party and the trap breach hand their units
    // to the push, and the counter-attack gives them back, so those keep them.
    let v = &memory.jeff_v1_1;
    let taken: BTreeSet<u32> = memory
        .later_bases
        .guards
        .iter()
        .copied()
        .chain(memory.route_line.reserved())
        .chain(v.deny.units())
        .chain(v.tank_raid.units())
        .chain(v.rifle_raid.units())
        .chain(v.nat_guns.units())
        .collect();
    let push = &mut memory.containment;
    push.active_tanks.retain(|id| !taken.contains(id));
    push.active_riflemen.retain(|id| !taken.contains(id));
}

/// `asmyield`: the units home defense holds this decision (none when off).
pub(in crate::ai_core::decision) fn home_held(memory: &AiDecisionMemory) -> BTreeSet<u32> {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || super::off("asmyield") {
        return BTreeSet::new();
    }
    memory.jeff_v1_1.order_keep.home_held.clone()
}

/// `sitepass` (testing, off): the natural's site clearing pushed every unit within a tile of the
/// Depot footprint out over the nearest edge, also units only walking across it. A natural guard
/// walking to its post across the site was pushed back every decision and sent on again by the
/// guard system (Pressure Crossroads, 2026-12-04: one Rifleman 111 times). With `sitepass` a unit
/// walking to a point off the site is left to walk.
const WALK_POINT_TICKS: u32 = config::TICK_HZ * 10;

fn site_pass_on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("sitepass")
}

/// `sitepass`: notes the points this decision's commands send units to.
pub(in crate::ai_core::decision) fn note_points(
    commands: &[Command],
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    if !site_pass_on(memory) {
        return;
    }
    let tick = observation.tick;
    let points = &mut memory.jeff_v1_1.order_keep.last_point;
    for command in commands {
        match command {
            Command::Move {
                units,
                x,
                y,
                queued: false,
            }
            | Command::AttackMove {
                units,
                x,
                y,
                queued: false,
            } => {
                for id in units {
                    points.insert(*id, (tick, (x.round() as i32, y.round() as i32)));
                }
            }
            Command::Move { .. } | Command::AttackMove { .. } => {}
            Command::HoldPosition {
                units,
                queued: false,
            }
            | Command::Attack {
                units,
                queued: false,
                ..
            }
            | Command::Stop { units, .. } => {
                for id in units {
                    points.remove(id);
                }
            }
            _ => {}
        }
    }
    points.retain(|_, (when, _)| tick.saturating_sub(*when) < WALK_POINT_TICKS);
}

/// `sitepass`: where `unit` is walking to, if it walks to a point it was sent to in the last
/// `WALK_POINT_TICKS`.
pub(in crate::ai_core::decision) fn walking_to(
    memory: &AiDecisionMemory,
    unit: &AiEntitySummary,
    tick: u32,
) -> Option<(f32, f32)> {
    if !site_pass_on(memory) || unit.state != AiEntityState::Move {
        return None;
    }
    memory
        .jeff_v1_1
        .order_keep
        .last_point
        .get(&unit.id)
        .filter(|(when, _)| tick.saturating_sub(*when) < WALK_POINT_TICKS)
        .map(|(_, at)| (at.0 as f32, at.1 as f32))
}

/// `asmkeep`: the centre the assembly started at `started` forms around, given its Tanks' centre
/// `live` now.
pub(in crate::ai_core::decision) fn assembly_center(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    started: u32,
    live: (f32, f32),
) -> (f32, f32) {
    if !memory.profile_id().is_some_and(is_jeff_v1_1) || super::off("asmkeep") {
        return live;
    }
    let ts = observation.map.tile_size as f32;
    let slack = super::param("asmslack", ASSEMBLY_SLACK_TILES) * ts;
    let keep = &mut memory.jeff_v1_1.order_keep.assembly;
    if let Some((since, held)) = *keep {
        let held = (held.0 as f32, held.1 as f32);
        if since == started && dist2(held.0, held.1, live.0, live.1) <= squared(slack) {
            return held;
        }
    }
    *keep = Some((started, (live.0.round() as i32, live.1.round() as i32)));
    live
}

/// `marchkeep` for this memory's profile.
pub(in crate::ai_core::decision) fn march_on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("marchkeep")
}

/// Whether `id` is still walking to `point`, sent there within `MARCH_RESEND_TICKS`.
pub(in crate::ai_core::decision) fn walking(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    id: u32,
    point: (f32, f32),
) -> bool {
    let ts = observation.map.tile_size as f32;
    observation
        .owned
        .iter()
        .find(|unit| unit.id == id)
        .is_some_and(|unit| unit.state == AiEntityState::Move)
        && memory
            .jeff_v1_1
            .order_keep
            .march
            .get(&id)
            .is_some_and(|(when, to)| {
                observation.tick.saturating_sub(*when) < MARCH_RESEND_TICKS
                    && dist2(to.0 as f32, to.1 as f32, point.0, point.1) <= squared(ts)
            })
}

/// Notes the march slots just sent, and forgets units no longer alive.
pub(in crate::ai_core::decision) fn note_march(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    sent: impl IntoIterator<Item = (u32, (f32, f32))>,
) {
    let march = &mut memory.jeff_v1_1.order_keep.march;
    for (id, point) in sent {
        march.insert(
            id,
            (
                observation.tick,
                (point.0.round() as i32, point.1.round() as i32),
            ),
        );
    }
    march.retain(|id, _| observation.owned.iter().any(|unit| unit.id == *id));
}
