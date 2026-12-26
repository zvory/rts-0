//! `tankhold` (testing): Jeff's AI V1.1's Tanks outside a launched push do not meet a Panzerfaust
//! wave on their own. Against Pressure AI, a Tank lost before 5:30 went 3-12-0 in 236 games (80-13-10
//! otherwise): a lone Tank fresh off the Factory walking to its rally, or a later-base guard
//! chasing, met Pressure's wave of 2-6 Panzerfausts with Riflemen on Jeff's own side and took five
//! rockets in two seconds while LocalDefense still saw no threat. A Panzerfaust reaches 5 tiles, as
//! far as a moving Tank's cannon, and sees 11 tiles to the Tank's 9; Jeff's Riflemen beat the
//! wave's Panzerfausts.
//!
//! A Tank within `HOME_TILES` of a Jeff Depot, off a launched push, Tank raid, home duel and the
//! third-base party, with no enemy Tank within `ENEMY_TANK_TILES` (a Tank fight is the Tank micro's)
//! and at least `MIN_PFS` enemy Panzerfausts within `THREAT_TILES`:
//! - stands on hold position where it is when Jeff's Riflemen within `SCREEN_TILES` of it, no
//!   farther from the Panzerfausts than it, at least match the enemy infantry around them, so the
//!   Riflemen take the wave and the standing cannon reaches past the rockets;
//! - otherwise falls back `BEHIND_TILES` behind the nearest group of `ANCHOR_RIFLES` Riflemen no
//!   nearer the Panzerfausts than it (else the nearest such Depot, else `RETREAT_TILES` straight
//!   away), and stands there once it arrives. A standing Tank falls back again only when a
//!   Panzerfaust comes within `CLOSE_TILES` of it unscreened: every move resets its cannon's ramp.
//!
//! It keeps the Tank until no such threat has been seen for `RELEASE_TICKS`.

use super::*;
use crate::ai_core::decision::geometry::{clamp_to_map, dist2, squared};
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

const HOME_TILES: f32 = 32.0;
const THREAT_TILES: f32 = 10.0;
const CLOSE_TILES: f32 = 6.5;
const ENEMY_TANK_TILES: f32 = 14.0;
const MIN_PFS: usize = 2;
const GROUP_TILES: f32 = 6.0;
const SCREEN_TILES: f32 = 6.0;
const ANCHOR_RIFLES: usize = 3;
const ANCHOR_SPREAD_TILES: f32 = 4.0;
/// An anchor at least this far from the Panzerfausts.
const SAFE_TILES: f32 = 7.0;
const BEHIND_TILES: f32 = 3.0;
const RETREAT_TILES: f32 = 8.0;
const RELEASE_TICKS: u32 = config::TICK_HZ * 3;
const ARRIVED_TILES: f32 = 2.5;

/// `tankhold`: each held Tank, and counts for the trace.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct PfHoldMemory {
    held: BTreeMap<u32, Hold>,
    /// Falls back and stands ordered so far.
    retreats: u32,
    stands: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Hold {
    /// The last decision that saw the threat.
    seen: u32,
    /// Where it is falling back to; None while it stands.
    falling: Option<(i32, i32)>,
    /// A hold position order went out since its last move.
    holding: bool,
}

pub(in crate::ai_core::decision) fn active(profile_id: &str) -> bool {
    is_jeff_v1_1(profile_id) && !super::off("tankhold")
}

fn unit_vector(from: (f32, f32), to: (f32, f32)) -> Option<(f32, f32)> {
    let (dx, dy) = (to.0 - from.0, to.1 - from.1);
    let length = (dx * dx + dy * dy).det_sqrt();
    (length > 1.0).then(|| (dx / length, dy / length))
}

/// Keeps Jeff's exposed Tanks off Panzerfaust waves (see the module docs); runs after the Tank
/// micro and the matchup micro and takes the held Tanks' orders over.
pub(in crate::ai_core::decision) fn finish(
    decision: &mut AiDecision,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    if !memory.profile_id().is_some_and(active) {
        memory.jeff_v1_1.pf_hold = PfHoldMemory::default();
        return;
    }
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let d2 = |a: (f32, f32), b: (f32, f32)| dist2(a.0, a.1, b.0, b.1);
    let within = |a: (f32, f32), b: (f32, f32), tiles: f32| d2(a, b) <= squared(tiles * ts);
    let at = |unit: &AiEntitySummary| (unit.x, unit.y);
    let depots: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    let enemies = |kind: EntityKind| -> Vec<(f32, f32)> {
        observation
            .visible_enemies
            .iter()
            .filter(|enemy| enemy.kind == kind && enemy.hp > 0)
            .map(|enemy| (enemy.x, enemy.y))
            .collect()
    };
    let pfs = enemies(EntityKind::Panzerfaust);
    let enemy_tanks = enemies(EntityKind::Tank);
    let enemy_infantry: Vec<(f32, f32)> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| {
            enemy.hp > 0
                && matches!(
                    enemy.kind,
                    EntityKind::Rifleman | EntityKind::MachineGunner | EntityKind::Panzerfaust
                )
        })
        .map(|enemy| (enemy.x, enemy.y))
        .collect();
    let rifles: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.hp > 0 && matches!(unit.kind, EntityKind::Rifleman | EntityKind::MachineGunner)
        })
        .map(|unit| (unit.x, unit.y))
        .collect();
    let mut exempt: BTreeSet<u32> = memory
        .jeff_v1_1
        .tank_raid
        .units()
        .chain(memory.jeff_v1_1.home_duel.units())
        .chain(memory.third_pressure.reserved())
        .collect();
    if memory.containment.wave_launched {
        exempt.extend(memory.containment.active_tanks.iter().copied());
    }
    let tanks: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.is_complete && unit.hp > 0)
        .collect();
    let mut hold = std::mem::take(&mut memory.jeff_v1_1.pf_hold);
    // Let go of Tanks gone, taken by a role it leaves alone, or facing an enemy Tank.
    hold.held.retain(|id, _| {
        tanks.iter().any(|tank| {
            tank.id == *id
                && !enemy_tanks
                    .iter()
                    .any(|enemy| within(*enemy, at(tank), ENEMY_TANK_TILES))
        }) && !exempt.contains(id)
    });

    let mut orders: Vec<Command> = Vec::new();
    let mut note = String::new();
    let hold_order = |id: u32| Command::HoldPosition {
        units: vec![id],
        queued: false,
    };
    for tank in &tanks {
        if exempt.contains(&tank.id)
            || !depots.iter().any(|d| within(*d, at(tank), HOME_TILES))
            || enemy_tanks
                .iter()
                .any(|enemy| within(*enemy, at(tank), ENEMY_TANK_TILES))
        {
            continue;
        }
        let near: Vec<(f32, f32)> = pfs
            .iter()
            .copied()
            .filter(|pf| within(*pf, at(tank), THREAT_TILES))
            .collect();
        if near.len() < MIN_PFS {
            continue;
        }
        let n = near.len() as f32;
        let center = (
            near.iter().map(|p| p.0).sum::<f32>() / n,
            near.iter().map(|p| p.1).sum::<f32>() / n,
        );
        let close = near.iter().any(|pf| within(*pf, at(tank), CLOSE_TILES));
        let threat = enemy_infantry
            .iter()
            .filter(|e| within(**e, center, GROUP_TILES))
            .count();
        let own_d2 = d2(at(tank), center);
        let front = squared(own_d2.det_sqrt() + ts);
        let screen = rifles
            .iter()
            .filter(|r| within(**r, at(tank), SCREEN_TILES) && d2(**r, center) <= front)
            .count();
        let screened = screen >= threat;
        let new = !hold.held.contains_key(&tank.id);
        let entry = hold.held.entry(tank.id).or_insert(Hold {
            seen: tick,
            falling: None,
            holding: false,
        });
        entry.seen = tick;
        use std::fmt::Write as _;
        // Falling back: keep going until there, then stand.
        if let Some(spot) = entry.falling {
            let spot_at = (spot.0 as f32, spot.1 as f32);
            if within(at(tank), spot_at, ARRIVED_TILES) || tank.state != AiEntityState::Move {
                entry.falling = None;
                orders.push(hold_order(tank.id));
                entry.holding = true;
                hold.stands += 1;
                let _ = write!(note, ",{}a{}/{}", tank.id, screen, threat);
            } else {
                let _ = write!(note, ",{}f{}/{}", tank.id, screen, threat);
            }
            continue;
        }
        // Standing, or new: stand while screened, and also while standing with no Panzerfaust
        // close; otherwise fall back.
        if screened || (!new && !close) {
            if !entry.holding || tank.state == AiEntityState::Move {
                orders.push(hold_order(tank.id));
                entry.holding = true;
                hold.stands += 1;
            }
            let _ = write!(note, ",{}s{}/{}", tank.id, screen, threat);
            continue;
        }
        let floor = own_d2.max(squared(SAFE_TILES * ts));
        let anchor = rifles
            .iter()
            .copied()
            .filter(|r| d2(*r, center) >= floor)
            .filter(|r| {
                rifles
                    .iter()
                    .filter(|o| within(**o, *r, ANCHOR_SPREAD_TILES))
                    .count()
                    >= ANCHOR_RIFLES
            })
            .min_by(|a, b| d2(*a, at(tank)).total_cmp(&d2(*b, at(tank))))
            .or_else(|| {
                depots
                    .iter()
                    .copied()
                    .filter(|d| d2(*d, center) >= floor)
                    .min_by(|a, b| d2(*a, at(tank)).total_cmp(&d2(*b, at(tank))))
            });
        let place = match anchor {
            Some(anchor) => {
                let away = unit_vector(center, anchor).unwrap_or((0.0, 1.0));
                (
                    anchor.0 + away.0 * BEHIND_TILES * ts,
                    anchor.1 + away.1 * BEHIND_TILES * ts,
                )
            }
            None => {
                let away = unit_vector(center, at(tank)).unwrap_or((0.0, 1.0));
                (
                    tank.x + away.0 * RETREAT_TILES * ts,
                    tank.y + away.1 * RETREAT_TILES * ts,
                )
            }
        };
        let place = clamp_to_map(place, observation.map);
        orders.push(Command::Move {
            units: vec![tank.id],
            x: place.0,
            y: place.1,
            queued: false,
        });
        entry.falling = Some((place.0 as i32, place.1 as i32));
        entry.holding = false;
        hold.retreats += 1;
        let _ = write!(note, ",{}r{}/{}", tank.id, screen, threat);
    }
    // Let go once the threat has been gone a while; until then the Tank stays put.
    hold.held
        .retain(|_, entry| tick.saturating_sub(entry.seen) <= RELEASE_TICKS);
    let held: BTreeSet<u32> = hold.held.keys().copied().collect();
    if !held.is_empty() {
        decision
            .commands
            .retain_mut(|command| super::matchup::strip(command, &held));
        // Out of every staging, attack and assembly intent, and into an assembly of their own: the
        // live layer drops a staged unit's later moves (the forward Tank kept walking to its post
        // through the wave), and an assembly clears that so its old post is taken up again after.
        for intent in decision.intents.iter_mut() {
            if let AiIntent::Stage { units }
            | AiIntent::Attack { units }
            | AiIntent::Assemble { units }
            | AiIntent::Move { units } = intent
            {
                units.retain(|unit| !held.contains(unit));
            }
        }
        decision.intents.retain(|intent| match intent {
            AiIntent::Stage { units }
            | AiIntent::Attack { units }
            | AiIntent::Assemble { units }
            | AiIntent::Move { units } => !units.is_empty(),
            _ => true,
        });
        decision.intents.push(AiIntent::Assemble {
            units: held.iter().copied().collect(),
        });
    }
    decision.commands.extend(orders);
    // On the matchup line, near the top of the capped trace.
    let token = format!(
        " pfh={}r{}s{}{}",
        held.len(),
        hold.retreats,
        hold.stands,
        note
    );
    match decision.trace.matchup.as_mut() {
        Some(line) => line.push_str(&token),
        None => decision.trace.matchup = Some(format!("v1_1_mm{token}")),
    }
    memory.jeff_v1_1.pf_hold = hold;
}
