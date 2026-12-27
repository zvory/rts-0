//! Jeff's AI V1.1's squad keep (`sqkeep`, APM redesign phase 2, testing, off): the systems that
//! move units about (the push, the natural, home defense, later bases' guards, staging) re-send
//! their orders on timers and recompute their points every decision, so a unit already walking to
//! its point kept getting it again, a fraction of a tile off. In 18 traced no-limit games against
//! Eco AI (2026-12-09, minutes 7-16) that was about 60 of Jeff's 175 unit orders a minute from the
//! push and 45 from the natural and home defense: the push every 2 s, the natural every 10 s,
//! home defense every 0.6-1.8 s.
//!
//! With `sqkeep` an unqueued Move, AttackMove or formation move from those systems is dropped for a
//! unit when its last order (from any system) was the same kind to a point within `tol` tiles, or
//! `rel` of the unit's distance to it, sent less than `keep` ticks ago, and the unit is still on
//! its way: walking, and closer to that point than when it was sent by `prog` tiles a second.
//! A unit that stands, fights, is stuck, or was given anything else in between gets the order.
//! The fight systems' final passes (the Tank governor, the matchup micro, the Panzerfaust pack and
//! the rest) run after this and keep every order of theirs.
//!
//! Parameters (in `JEFF_V11_LINE`): `sqkeep` ticks (0 = off), `sqtol` tiles, `sqrel`, `sqprog`
//! tiles a second.

use super::*;
use crate::ai_core::decision::geometry::dist2;
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Params {
    keep: u32,
    tol: f32,
    rel: f32,
    prog: f32,
}

fn params() -> Params {
    static PARAMS: std::sync::OnceLock<Params> = std::sync::OnceLock::new();
    *PARAMS.get_or_init(|| {
        let get = |name: &str, default: f32| {
            crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
        };
        Params {
            keep: get("sqkeep", 0.0).max(0.0) as u32,
            tol: get("sqtol", 1.0),
            rel: get("sqrel", 0.25),
            prog: get("sqprog", 0.25),
        }
    })
}

/// A unit's last unqueued order as sent: kind (0 Move, 1 AttackMove, 2 anything else, 3 formation
/// move, 4 formation attack-move), its point (a formation's line by its two ends; the game spreads
/// the units along it), tick, and where the unit stood then (world pixels).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Sent {
    kind: u8,
    point: (i32, i32),
    end: (i32, i32),
    tick: u32,
    from: (i32, i32),
}

/// Distance from `at` to the segment `from`-`to`.
fn to_segment(at: (f32, f32), from: (f32, f32), to: (f32, f32)) -> f32 {
    let (vx, vy) = (to.0 - from.0, to.1 - from.1);
    let len2 = vx * vx + vy * vy;
    let t = if len2 <= f32::EPSILON {
        0.0
    } else {
        (((at.0 - from.0) * vx + (at.1 - from.1) * vy) / len2).clamp(0.0, 1.0)
    };
    dist2(at.0, at.1, from.0 + vx * t, from.1 + vy * t).det_sqrt()
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct SquadKeepMemory {
    last: BTreeMap<u32, Sent>,
    /// Unit orders dropped so far, for the trace.
    dropped: u32,
}

impl SquadKeepMemory {
    pub(in crate::ai_core::decision) fn trace(&self) -> String {
        format!("v1_1_sqkeep dropped={}", self.dropped)
    }
}

fn on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && params().keep > 0
}

/// Whether the order to `unit` of `kind` to the line `point`-`end` (one point: both the same)
/// repeats one it is still on its way to.
#[allow(clippy::too_many_arguments)]
fn keep(
    params: &Params,
    memory: &SquadKeepMemory,
    unit: &AiEntitySummary,
    kind: u8,
    point: (f32, f32),
    end: (f32, f32),
    tick: u32,
    ts: f32,
) -> bool {
    let Some(sent) = memory.last.get(&unit.id) else {
        return false;
    };
    if sent.kind != kind || unit.state != AiEntityState::Move {
        return false;
    }
    let elapsed = tick.saturating_sub(sent.tick);
    if elapsed >= params.keep {
        return false;
    }
    let old = (sent.point.0 as f32, sent.point.1 as f32);
    let old_end = (sent.end.0 as f32, sent.end.1 as f32);
    let now = to_segment((unit.x, unit.y), old, old_end);
    let then = to_segment((sent.from.0 as f32, sent.from.1 as f32), old, old_end);
    let jump = dist2(point.0, point.1, old.0, old.1)
        .max(dist2(end.0, end.1, old_end.0, old_end.1))
        .det_sqrt();
    let seconds = elapsed as f32 / config::TICK_HZ as f32;
    // On its way: closing in at `prog` tiles a second (the first second free).
    let progressing = now <= then - params.prog * ts * (seconds - 1.0).max(0.0);
    progressing && jump <= (params.tol * ts).max(params.rel * now)
}

/// Drops the body's re-sends of points units are still walking to. Runs on the finished decision
/// before the fight systems' final passes.
pub(in crate::ai_core::decision) fn filter(
    decision: &mut AiDecision,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    if !on(memory) {
        return;
    }
    let params = params();
    let ts = observation.map.tile_size.max(1) as f32;
    let tick = observation.tick;
    let units: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .map(|unit| (unit.id, unit))
        .collect();
    // Units with a queued order this decision keep their whole chain.
    let chained: BTreeSet<u32> = decision
        .commands
        .iter()
        .filter_map(|command| match command {
            Command::Move {
                units,
                queued: true,
                ..
            }
            | Command::AttackMove {
                units,
                queued: true,
                ..
            }
            | Command::FormationMove {
                units,
                queued: true,
                ..
            }
            | Command::HoldPosition {
                units,
                queued: true,
            }
            | Command::Attack {
                units,
                queued: true,
                ..
            } => Some(units.iter().copied()),
            _ => None,
        })
        .flatten()
        .collect();
    let state = &memory.jeff_v1_1.squad_keep;
    let mut dropped = 0u32;
    let kept = |id: u32, kind: u8, point: (f32, f32), end: (f32, f32)| {
        !chained.contains(&id)
            && units
                .get(&id)
                .is_some_and(|unit| keep(&params, state, unit, kind, point, end, tick, ts))
    };
    decision.commands.retain_mut(|command| match command {
        Command::Move {
            units,
            x,
            y,
            queued: false,
        } => {
            let before = units.len();
            let point = (*x, *y);
            units.retain(|id| !kept(*id, 0, point, point));
            dropped += (before - units.len()) as u32;
            !units.is_empty()
        }
        Command::AttackMove {
            units,
            x,
            y,
            queued: false,
        } => {
            let before = units.len();
            let point = (*x, *y);
            units.retain(|id| !kept(*id, 1, point, point));
            dropped += (before - units.len()) as u32;
            !units.is_empty()
        }
        Command::FormationMove {
            units,
            points,
            attack_move,
            queued: false,
        } => {
            // The game lays the units out along the line, so the line goes whole or not at all: it
            // is dropped only when every unit is still walking to the same line.
            let kind = 3 + u8::from(*attack_move);
            let (Some(first), Some(last)) = (points.first().copied(), points.last().copied())
            else {
                return true;
            };
            let all = !units.is_empty() && units.iter().all(|id| kept(*id, kind, first, last));
            if all {
                dropped += units.len() as u32;
            }
            !all
        }
        _ => true,
    });
    memory.jeff_v1_1.squad_keep.dropped += dropped;
}

/// Notes what the finished decision sends each unit (after every final pass).
pub(in crate::ai_core::decision) fn note(
    decision: &AiDecision,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    if !on(memory) {
        return;
    }
    let tick = observation.tick;
    let at: BTreeMap<u32, (i32, i32)> = observation
        .owned
        .iter()
        .map(|unit| (unit.id, (unit.x.round() as i32, unit.y.round() as i32)))
        .collect();
    let last = &mut memory.jeff_v1_1.squad_keep.last;
    let mut put = |id: u32, kind: u8, point: (f32, f32), end: (f32, f32)| {
        last.insert(
            id,
            Sent {
                kind,
                point: (point.0.round() as i32, point.1.round() as i32),
                end: (end.0.round() as i32, end.1.round() as i32),
                tick,
                from: at.get(&id).copied().unwrap_or_default(),
            },
        );
    };
    for command in &decision.commands {
        match command {
            Command::Move {
                units,
                x,
                y,
                queued: false,
            } => units.iter().for_each(|id| put(*id, 0, (*x, *y), (*x, *y))),
            Command::AttackMove {
                units,
                x,
                y,
                queued: false,
            } => units.iter().for_each(|id| put(*id, 1, (*x, *y), (*x, *y))),
            Command::FormationMove {
                units,
                points,
                attack_move,
                queued: false,
            } => {
                let first = points.first().copied().unwrap_or_default();
                let last = points.last().copied().unwrap_or(first);
                let kind = 3 + u8::from(*attack_move);
                units.iter().for_each(|id| put(*id, kind, first, last));
            }
            Command::HoldPosition {
                units,
                queued: false,
            }
            | Command::Attack {
                units,
                queued: false,
                ..
            }
            | Command::Stop { units }
            | Command::PointTanks {
                units,
                queued: false,
                ..
            }
            | Command::ClearObstacleArea {
                units,
                queued: false,
                ..
            }
            | Command::AttackTankTrapCluster {
                units,
                queued: false,
                ..
            } => units
                .iter()
                .for_each(|id| put(*id, 2, (0.0, 0.0), (0.0, 0.0))),
            _ => {}
        }
    }
    last.retain(|id, _| at.contains_key(id));
}
