//! Jeff's AI V1.1's push fall back, both live (`JEFF_V1_1_FEATURES`): `fbkeep` lets the fallen
//! push leave, and `fbface` turns its Tanks to the enemy once they stand.
//!
//! When the push falls back (`push::outweighed`), every unit gets a plain move home. Against Eco AI
//! (2026-12-18, 80 traced games on four maps) Jeff's Tanks then lost 8.3 Tanks' worth of hit points
//! a game in the minute after a fall back, against 4.0 in all the rest of minutes 5-14; 84% of it
//! struck the fallen push's own Tanks, most in the first 20 seconds and most standing idle, 32% on
//! the rear (1.7 times a front hit's damage) where the rest of the game saw 3%.
//!
//! `fbkeep`: the matchup micro (`mm`) runs over the finished decision and steers every Tank an enemy
//! is near, so the fall back's move was replaced the same tick by its attacks, holds and points: the
//! push stood where it fell and fought the army that outweighed it (13 Tanks to 4 in a minute on
//! Doppelganger). For `fbkeeps` seconds (default `KEEP_SECS`) after a fall back, the fallen push's
//! units are reserved from the micro, like raids and scouts; a unit standing still after the first
//! `SETTLE_TICKS` is let go.
//!
//! `fbface`: while the push regroups after a fall back, Tanks of the fallen push and of the
//! regrouping push that stand idle are pointed (`PointTanks`) at the threat: the enemy anti-Tank
//! units in sight within `THREAT_TILES` of them, else where the push stood when it fell back. One
//! order for all, at most every `REPOINT_TICKS`, and a Tank is pointed again only once it has moved
//! or the threat has swung by `TURN_RAD`. A Tank turns toward a hit only by 80 degrees, never round
//! from behind.

use super::*;
use crate::ai_core::decision::geometry::dist2;
use crate::sdk::actions::AiActionRequest;
use rts_rules::math::GameplayMath as _;

/// Enemy anti-Tank units this close to the idle Tanks set their facing.
const THREAT_TILES: f32 = 20.0;
/// At most one pointing order this often.
const REPOINT_TICKS: u32 = config::TICK_HZ * 2;
/// A pointed Tank is pointed again once the threat's bearing has moved this much (radians).
const TURN_RAD: f32 = 0.7;
/// `fbkeep`: how long the fallen push is kept from the micro.
const KEEP_SECS: f32 = 30.0;
/// `fbkeep`: a kept unit standing still after this long has arrived and is let go.
const SETTLE_TICKS: u32 = config::TICK_HZ * 5;
/// `fbhome`: a Tank this close to the regroup point has arrived and may be pointed.
const ARRIVE_TILES: f32 = 10.0;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct FbFaceMemory {
    /// The launched push's Tanks, and its Riflemen and spotter, as of the last decision.
    push: Vec<u32>,
    push_infantry: Vec<u32>,
    /// Since the last fall back: the push's Tanks and infantry then, where they stood (pixels), and
    /// when.
    fallen: Vec<u32>,
    fallen_infantry: Vec<u32>,
    from: Option<(i32, i32)>,
    fell_at: Option<u32>,
    recovering: bool,
    /// `fbhome`: where the regrouping push forms (pixels), as of this decision.
    regroup: Option<(i32, i32)>,
    /// `fbkeep`: the fallen units kept from the micro this decision.
    keep: Vec<u32>,
    /// Pointed Tanks and the bearing they were pointed at (milliradians).
    pointed: BTreeMap<u32, i32>,
    last: Option<u32>,
    /// Pointing orders so far, for the trace.
    sent: u32,
}

fn jeff(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1)
}

pub(in crate::ai_core::decision) fn active(memory: &AiDecisionMemory) -> bool {
    jeff(memory) && !super::off("fbface")
}

fn keeping(memory: &AiDecisionMemory) -> bool {
    jeff(memory) && !super::off("fbkeep")
}

fn keep_ticks() -> u32 {
    let secs =
        crate::ai_core::profiles::jeff_v1_1_param("fbkeeps").map_or(KEEP_SECS, |s| s.max(0.0));
    (secs * config::TICK_HZ as f32) as u32
}

/// `fbkeep`: the fallen push's units the matchup micro leaves alone this decision.
pub(in crate::ai_core::decision) fn kept(
    memory: &AiDecisionMemory,
) -> impl Iterator<Item = u32> + '_ {
    memory.jeff_v1_1.fb_face.keep.iter().copied()
}

pub(in crate::ai_core::decision) fn trace(memory: &AiDecisionMemory) -> String {
    let f = &memory.jeff_v1_1.fb_face;
    let mut out = String::new();
    if active(memory) {
        out.push_str(&format!(" fbface={}/{}", f.sent, f.pointed.len()));
    }
    if keeping(memory) {
        out.push_str(&format!(" fbkeep={}", f.keep.len()));
    }
    out
}

fn center(observation: &AiObservation, ids: &[u32]) -> Option<(f32, f32)> {
    let mut n = 0.0;
    let (mut x, mut y) = (0.0, 0.0);
    for unit in observation
        .owned
        .iter()
        .filter(|u| ids.contains(&u.id) && u.hp > 0)
    {
        x += unit.x;
        y += unit.y;
        n += 1.0;
    }
    (n > 0.0).then(|| (x / n, y / n))
}

/// After the push's commands this decision (`orders_start`): note a fall back, keep the fallen push
/// from the micro for a while (`fbkeep`), and point the idle Tanks while the push regroups after one
/// (`fbface`). Tanks given an order this decision are not pointed.
pub(in crate::ai_core::decision) fn face(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    orders_start: usize,
) {
    let (facing, keep) = (active(memory), keeping(memory));
    let home = jeff(memory) && !super::off("fbhome");
    if !facing && !keep && !home {
        return;
    }
    let launched = memory.containment.wave_launched && !memory.containment.recovery_active;
    let recovering = memory.containment.recovery_active;
    if recovering && !memory.jeff_v1_1.fb_face.recovering {
        // The fall back is this decision: the push's units still stand where it fell.
        let fallen = memory.jeff_v1_1.fb_face.push.clone();
        let from = center(observation, &fallen);
        let f = &mut memory.jeff_v1_1.fb_face;
        f.from = from.map(|(x, y)| (x as i32, y as i32));
        f.fallen = fallen;
        f.fallen_infantry = f.push_infantry.clone();
        f.fell_at = Some(observation.tick);
        f.pointed.clear();
    }
    memory.jeff_v1_1.fb_face.recovering = recovering;
    if launched {
        let infantry: Vec<u32> = memory
            .containment
            .active_riflemen
            .iter()
            .copied()
            .chain(memory.containment.active_scout)
            .collect();
        let f = &mut memory.jeff_v1_1.fb_face;
        f.push = memory.containment.active_tanks.iter().copied().collect();
        f.push_infantry = infantry;
    }
    memory.jeff_v1_1.fb_face.keep.clear();
    if !recovering {
        let f = &mut memory.jeff_v1_1.fb_face;
        f.fallen.clear();
        f.fallen_infantry.clear();
        f.from = None;
        f.fell_at = None;
        f.regroup = None;
        f.pointed.clear();
        return;
    }
    if keep {
        let f = &memory.jeff_v1_1.fb_face;
        if let Some(at) = f.fell_at.filter(|at| observation.tick < at + keep_ticks()) {
            let settled = observation.tick >= at + SETTLE_TICKS;
            let units: BTreeSet<u32> = f.fallen.iter().chain(&f.fallen_infantry).copied().collect();
            let kept: Vec<u32> = observation
                .owned
                .iter()
                .filter(|u| {
                    units.contains(&u.id)
                        && u.hp > 0
                        && !(settled && u.state == AiEntityState::Idle)
                })
                .map(|u| u.id)
                .collect();
            memory.jeff_v1_1.fb_face.keep = kept;
        }
    }
    if !facing {
        return;
    }
    let ordered: BTreeSet<u32> = actions
        .unit_orders_since(orders_start)
        .into_iter()
        .map(|(id, _)| id)
        .collect();
    let watched: BTreeSet<u32> = memory
        .jeff_v1_1
        .fb_face
        .fallen
        .iter()
        .chain(memory.containment.active_tanks.iter())
        .copied()
        .collect();
    // With `fbhome`, only Tanks back at the regroup point are pointed: one stopped on the way
    // home would stand there.
    let regroup = memory.jeff_v1_1.fb_face.regroup;
    let near = squared(ARRIVE_TILES * observation.map.tile_size as f32);
    let arrived =
        |x: f32, y: f32| regroup.map_or(true, |(rx, ry)| dist2(x, y, rx as f32, ry as f32) <= near);
    let idle: Vec<u32> = observation
        .owned
        .iter()
        .filter(|u| {
            watched.contains(&u.id)
                && u.kind == EntityKind::Tank
                && u.hp > 0
                && u.state == AiEntityState::Idle
                && !ordered.contains(&u.id)
                && !memory.jeff_v1_1.fb_face.keep.contains(&u.id)
                && arrived(u.x, u.y)
        })
        .map(|u| u.id)
        .collect();
    // A Tank seen moving, ordered or gone is pointed again when it next stands.
    memory
        .jeff_v1_1
        .fb_face
        .pointed
        .retain(|id, _| idle.contains(id));
    let Some(here) = center(observation, &idle) else {
        return;
    };
    let reach = squared(THREAT_TILES * observation.map.tile_size as f32);
    let threats: Vec<(f32, f32)> = observation
        .visible_enemies
        .iter()
        .filter(|e| {
            e.hp > 0
                && matches!(
                    e.kind,
                    EntityKind::Tank | EntityKind::Panzerfaust | EntityKind::AntiTankGun
                )
                && dist2(e.x, e.y, here.0, here.1) <= reach
        })
        .map(|e| (e.x, e.y))
        .collect();
    let threat = if threats.is_empty() {
        match memory.jeff_v1_1.fb_face.from {
            Some((x, y)) => (x as f32, y as f32),
            None => return,
        }
    } else {
        let n = threats.len() as f32;
        let (sx, sy) = threats
            .iter()
            .fold((0.0, 0.0), |(ax, ay), (x, y)| (ax + x, ay + y));
        (sx / n, sy / n)
    };
    if dist2(threat.0, threat.1, here.0, here.1) < squared(observation.map.tile_size as f32 * 2.0) {
        return;
    }
    let bearing = (threat.1 - here.1).det_atan2(threat.0 - here.0);
    let mrad = (bearing * 1000.0) as i32;
    let f = &memory.jeff_v1_1.fb_face;
    if f.last
        .is_some_and(|last| observation.tick < last + REPOINT_TICKS)
    {
        return;
    }
    let turn = (TURN_RAD * 1000.0) as i32;
    let swung = |was: i32| {
        let mut d = (mrad - was).rem_euclid(6283);
        if d > 3141 {
            d = 6283 - d;
        }
        d > turn
    };
    let due: Vec<u32> = idle
        .iter()
        .copied()
        .filter(|id| f.pointed.get(id).map_or(true, |was| swung(*was)))
        .collect();
    if due.is_empty() {
        return;
    }
    // A far point along the bearing, so each Tank's heading is the threat's from the group.
    let far = observation.map.tile_size as f32 * 60.0;
    let (cx, cy) = center(observation, &due).unwrap_or(here);
    let (x, y) = (cx + far * bearing.det_cos(), cy + far * bearing.det_sin());
    actions.mark("frontal");
    actions.emit_action(AiActionRequest::PointTanks {
        units: due.clone(),
        x,
        y,
        queued: false,
    });
    actions.mark("fbface");
    let f = &mut memory.jeff_v1_1.fb_face;
    for id in due {
        f.pointed.insert(id, mrad);
    }
    f.last = Some(observation.tick);
    f.sent += 1;
}

/// `fbhome` (testing, off): where the push regrouping after a fall back forms. The assembly formed
/// around its Tanks' own centre, so a fallen push stepped a few tiles back, stopped facing home
/// 3-10 tiles from where it fell and was shot in the back. With `fbhome` it forms at `rally` (the
/// regroup point 8 tiles out from the main), or with `fbback` (tiles) that far back from where it
/// fell towards `rally`, never past it. `None` when off or not regrouping after a fall back.
pub(in crate::ai_core::decision) fn regroup_center(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    rally: (f32, f32),
) -> Option<(f32, f32)> {
    let at = regroup_point(observation, memory, rally);
    memory.jeff_v1_1.fb_face.regroup = at.map(|(x, y)| (x as i32, y as i32));
    at
}

fn regroup_point(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    rally: (f32, f32),
) -> Option<(f32, f32)> {
    if !jeff(memory) || super::off("fbhome") || !memory.containment.recovery_active {
        return None;
    }
    let from = memory.jeff_v1_1.fb_face.from?;
    let from = (from.0 as f32, from.1 as f32);
    let back = crate::ai_core::profiles::jeff_v1_1_param("fbback").unwrap_or(0.0);
    if back <= 0.0 {
        return Some(rally);
    }
    let back = back * observation.map.tile_size as f32;
    let (dx, dy) = (rally.0 - from.0, rally.1 - from.1);
    let d = (dx * dx + dy * dy).det_sqrt();
    if d <= back || d <= f32::EPSILON {
        return Some(rally);
    }
    Some((from.0 + dx * back / d, from.1 + dy * back / d))
}
