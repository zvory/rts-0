//! Jeff's AI V1.1 (`dedupe`): drops the unit orders that repeat what a unit is already doing.
//!
//! Jeff decides every ~10 ticks and many of his systems re-send their order every decision. In 24
//! bench games against Pressure and Rush AI (2026-12-01) he issued 730-1,370 unit orders a minute
//! (Pressure AI 46, Rush AI 108), and 41-59% repeated the unit's last order: natural guards held
//! again every decision, idle Panzerfausts on their slots sent there again, the Meth strike's
//! Attack re-sent on the same target. A repeat is not free: HoldPosition clears the unit's target
//! and a Panzerfaust's windup, and Move/AttackMove/Attack leave the trench and restart digging in.
//!
//! Per unit, the orders one decision gives it (its first unqueued order and the queued ones after
//! it) are dropped when they match the last ones it was sent and it is still carrying them out:
//! holding and not moving; moving or within `ARRIVED_TILES` of a Move/AttackMove goal; on or
//! chasing its Attack target. Points match within `SAME_TILES` of the ones last sent, so a slowly
//! drifting goal is re-sent once it has moved that far. Every `REFRESH_TICKS` the orders go again
//! anyway. Orders of any other kind (and queued-only additions) always go, and forget the unit.

use std::collections::BTreeMap;

use rts_sim::game::command::SimCommand;
use rts_sim::protocol::Snapshot;

const SAME_TILES: f32 = 1.0;
/// A unit standing this close to its Move/AttackMove goal has got as far as it will: Panzerfausts
/// crowded off their pack slots stood idle 1.4-1.6 tiles away and were re-sent every decision
/// (each re-send also cancels a loaded Panzerfaust's windup). `REFRESH_TICKS` still re-sends.
const ARRIVED_TILES: f32 = 3.0;
/// `ddstrict`: only a unit this close to its goal has arrived. Units the group move left short of their
/// post (home defense Riflemen ~2 tiles off) are re-sent until they get there, as without dedupe:
/// the issuing system waits for them to arrive before it holds them. In 31 bench games none of the
/// 87,000 Panzerfaust moves `ARRIVED_TILES` dropped hit a Panzerfaust with a target.
const ARRIVED_STRICT_TILES: f32 = 0.5;
const REFRESH_TICKS: u32 = 300;
/// `ddstuck`: a unit in a move state that has not moved this far in `STUCK_TICKS` is jammed (in a
/// crowd, against tank traps); its repeated order goes, so it plans its path again as without
/// dedupe. A third of the moves the strict bench dropped were to units that had not moved in 2 s.
const STUCK_STEP_TILES: f32 = 0.25;
const STUCK_TICKS: u32 = 60;
/// `ddprog`: a unit walking on a Move/AttackMove that has not got this much nearer its goal in
/// `PROGRESS_TICKS` is not carrying the order out (an attack-move that chased an enemy walks on
/// along the chase); its repeated order goes. Without it, Schone Tage side 2 vs Rush AI fell from
/// 22-4-4 to 12-10-8 on 30 fresh seeds, and keeping every AttackMove repeat won back most of it.
const PROGRESS_STEP_TILES: f32 = 0.25;
const PROGRESS_TICKS: u32 = 60;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Sig {
    Move(f32, f32),
    AttackMove(f32, f32),
    Attack(u32),
    Hold,
}

#[derive(Clone, Debug, Default)]
pub(super) struct OrderDedupe {
    /// Per unit: when its orders were last sent, and what they were.
    last: BTreeMap<u32, (u32, Vec<Sig>)>,
    /// `ddstuck`: per unit, where it was last seen to have moved `STUCK_STEP_TILES`, and when.
    moved: BTreeMap<u32, (f32, f32, u32)>,
    /// `ddprog`: per unit, its Move/AttackMove goal, the nearest it has been to it, and when it
    /// last got `PROGRESS_STEP_TILES` nearer.
    progress: BTreeMap<u32, (f32, f32, f32, u32)>,
}

struct Now {
    kind: String,
    x: f32,
    y: f32,
    state_move: bool,
    state_attack: bool,
    target: Option<u32>,
    /// In a move state but has not moved `STUCK_STEP_TILES` for `STUCK_TICKS` (`ddstuck`).
    stuck: bool,
}

fn sig(command: &SimCommand) -> (Option<Sig>, bool) {
    match command {
        SimCommand::Move { x, y, queued, .. } => (Some(Sig::Move(*x, *y)), *queued),
        SimCommand::AttackMove { x, y, queued, .. } => (Some(Sig::AttackMove(*x, *y)), *queued),
        SimCommand::Attack { target, queued, .. } => (Some(Sig::Attack(*target)), *queued),
        SimCommand::HoldPosition { queued, .. } => (Some(Sig::Hold), *queued),
        _ => (None, false),
    }
}

fn units_of(command: &SimCommand) -> Option<&Vec<u32>> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::FormationMove { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::ClearObstacleArea { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::AttackTankTrapCluster { units, .. }
        | SimCommand::Repair { units, .. }
        | SimCommand::Deconstruct { units, .. }
        | SimCommand::SetupAntiTankGuns { units, .. }
        | SimCommand::TearDownAntiTankGuns { units, .. }
        | SimCommand::UseAbility { units, .. }
        | SimCommand::VectorField { units, .. }
        | SimCommand::ArtilleryFire { units, .. }
        | SimCommand::RecastAbility { units, .. }
        | SimCommand::SetAutocast { units, .. }
        | SimCommand::Gather { units, .. }
        | SimCommand::Build { units, .. }
        | SimCommand::PointTanks { units, .. }
        | SimCommand::Stop { units }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

fn units_mut(command: &mut SimCommand) -> Option<&mut Vec<u32>> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

fn same(a: &[Sig], b: &[Sig], near: f32) -> bool {
    let close = |p: (f32, f32), q: (f32, f32)| (p.0 - q.0).hypot(p.1 - q.1) <= near;
    a.len() == b.len()
        && a.iter().zip(b).all(|pair| match pair {
            (Sig::Move(x0, y0), Sig::Move(x1, y1))
            | (Sig::AttackMove(x0, y0), Sig::AttackMove(x1, y1)) => close((*x0, *y0), (*x1, *y1)),
            (Sig::Attack(a), Sig::Attack(b)) => a == b,
            (Sig::Hold, Sig::Hold) => true,
            _ => false,
        })
}

/// Bench ablation switches: `ddnoam`/`ddnomv`/`ddnohold`/`ddnoatk` never drop that order kind.
fn kind_deduped(first: Sig) -> bool {
    let on = |name| !crate::ai_core::profiles::jeff_v1_1_feature_off(name);
    match first {
        Sig::AttackMove(..) => !on("ddnoam"),
        Sig::Move(..) => !on("ddnomv"),
        Sig::Hold => !on("ddnohold"),
        Sig::Attack(_) => !on("ddnoatk"),
    }
}

/// Why the unit counts as still carrying out `first`, if it does. `progressing`: it got nearer
/// the Move/AttackMove goal lately (always true without `ddprog`).
fn carrying_out(now: &Now, first: Sig, arrived: f32, progressing: bool) -> Option<&'static str> {
    let at = |x: f32, y: f32| (now.x - x).hypot(now.y - y) <= arrived;
    match first {
        // `ddidle`: a repeated hold only changes nothing for a unit without a target (a hold clears
        // the target, so a Tank re-picks it).
        Sig::Hold => (!now.state_move
            && (now.target.is_none()
                || crate::ai_core::profiles::jeff_v1_1_feature_off("ddidle")))
        .then_some("holding"),
        Sig::Move(x, y) => {
            if now.state_move && !now.stuck && progressing {
                Some("moving")
            } else {
                at(x, y).then_some("arrived")
            }
        }
        Sig::AttackMove(x, y) => {
            if now.state_move && !now.stuck && progressing {
                Some("moving")
            } else if now.state_attack {
                Some("fighting")
            } else {
                at(x, y).then_some("arrived")
            }
        }
        Sig::Attack(target) => {
            if now.target == Some(target) {
                Some("on_target")
            } else {
                (now.state_move && !now.stuck).then_some("moving")
            }
        }
    }
}

/// Bench-only (drop before ship): `RTS_DEDUPE_LOG=path` writes every dropped order as
/// "tick player unit kind order why dist_tiles state has_target".
fn drop_log() -> Option<&'static std::sync::Mutex<std::fs::File>> {
    static LOG: std::sync::OnceLock<Option<std::sync::Mutex<std::fs::File>>> =
        std::sync::OnceLock::new();
    LOG.get_or_init(|| {
        std::env::var("RTS_DEDUPE_LOG")
            .ok()
            .and_then(|path| std::fs::File::create(path).ok())
            .map(std::sync::Mutex::new)
    })
    .as_ref()
}

fn log_drop(tick: u32, player: u32, unit: u32, now: &Now, first: Sig, why: &str, tile_size: f32) {
    let Some(log) = drop_log() else {
        return;
    };
    use std::io::Write;
    let (order, dist) = match first {
        Sig::Move(x, y) => ("move", (now.x - x).hypot(now.y - y) / tile_size),
        Sig::AttackMove(x, y) => ("attack_move", (now.x - x).hypot(now.y - y) / tile_size),
        Sig::Attack(_) => ("attack", 0.0),
        Sig::Hold => ("hold", 0.0),
    };
    let state = if now.state_move {
        "move"
    } else if now.state_attack {
        "attack"
    } else {
        "other"
    };
    if let Ok(mut file) = log.lock() {
        let _ = writeln!(
            file,
            "{tick} {player} {unit} {} {order} {why} {dist:.2} {state} {}",
            now.kind,
            now.target.is_some() as u8
        );
    }
}

impl OrderDedupe {
    /// `commands` with the repeated unit orders taken out. `snapshot` is the real-frame snapshot
    /// the decision was made on.
    pub(super) fn filter(
        &mut self,
        player: u32,
        tick: u32,
        tile_size: f32,
        snapshot: &Snapshot,
        mut commands: Vec<SimCommand>,
    ) -> Vec<SimCommand> {
        let now: BTreeMap<u32, Now> = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == player && entity.hp > 0)
            .map(|entity| {
                (
                    entity.id,
                    Now {
                        kind: entity.kind.clone(),
                        x: entity.x,
                        y: entity.y,
                        state_move: entity.state == "move",
                        state_attack: entity.state == "attack",
                        target: entity.target_id,
                        stuck: false,
                    },
                )
            })
            .collect();
        let mut now = now;
        if !crate::ai_core::profiles::jeff_v1_1_feature_off("ddstuck") {
            let step = STUCK_STEP_TILES * tile_size;
            self.moved.retain(|id, _| now.contains_key(id));
            for (id, unit) in now.iter_mut() {
                let anchor = self.moved.entry(*id).or_insert((unit.x, unit.y, tick));
                if (unit.x - anchor.0).hypot(unit.y - anchor.1) >= step {
                    *anchor = (unit.x, unit.y, tick);
                }
                unit.stuck = unit.state_move && tick.saturating_sub(anchor.2) >= STUCK_TICKS;
            }
        }
        self.last.retain(|id, _| now.contains_key(id));
        // Each unit's orders this decision, in order; `None` once it gets one of another kind.
        let mut chains: BTreeMap<u32, Option<(bool, Vec<Sig>)>> = BTreeMap::new();
        for command in &commands {
            let Some(units) = units_of(command) else {
                continue;
            };
            let (sig, queued) = sig(command);
            for unit in units {
                let entry = chains.entry(*unit).or_insert(Some((queued, Vec::new())));
                match (entry.as_mut(), sig) {
                    (Some((_, list)), Some(sig)) => list.push(sig),
                    _ => *entry = None,
                }
            }
        }
        let near = SAME_TILES * tile_size;
        let arrived = if crate::ai_core::profiles::jeff_v1_1_feature_off("ddstrict") {
            ARRIVED_TILES
        } else {
            ARRIVED_STRICT_TILES
        } * tile_size;
        let track_progress = !crate::ai_core::profiles::jeff_v1_1_feature_off("ddprog");
        if track_progress {
            self.progress.retain(|id, _| now.contains_key(id));
        }
        let mut drop: Vec<u32> = Vec::new();
        for (unit, chain) in chains {
            let Some((first_queued, chain)) = chain else {
                self.last.remove(&unit);
                continue;
            };
            if first_queued {
                self.last.remove(&unit);
                continue;
            }
            let progressing = match (track_progress, chain[0], now.get(&unit)) {
                (true, Sig::Move(x, y) | Sig::AttackMove(x, y), Some(at)) => {
                    let dist = (at.x - x).hypot(at.y - y);
                    let entry = self.progress.entry(unit).or_insert((x, y, dist, tick));
                    if (entry.0 - x).hypot(entry.1 - y) > near {
                        *entry = (x, y, dist, tick);
                    } else if dist <= entry.2 - PROGRESS_STEP_TILES * tile_size {
                        entry.2 = dist;
                        entry.3 = tick;
                    }
                    tick.saturating_sub(entry.3) < PROGRESS_TICKS
                }
                _ => true,
            };
            let why = self.last.get(&unit).and_then(|(when, sent)| {
                if tick.saturating_sub(*when) < REFRESH_TICKS
                    && same(sent, &chain, near)
                    && kind_deduped(chain[0])
                {
                    now.get(&unit)
                        .and_then(|now| carrying_out(now, chain[0], arrived, progressing))
                } else {
                    None
                }
            });
            if let Some(why) = why {
                if let Some(now) = now.get(&unit) {
                    log_drop(tick, player, unit, now, chain[0], why, tile_size);
                }
                drop.push(unit);
            } else {
                // A sent order restarts the unit's progress clock from where it stands.
                if let (true, Sig::Move(x, y) | Sig::AttackMove(x, y), Some(at)) =
                    (track_progress, chain[0], now.get(&unit))
                {
                    self.progress
                        .insert(unit, (x, y, (at.x - x).hypot(at.y - y), tick));
                }
                self.last.insert(unit, (tick, chain));
            }
        }
        if drop.is_empty() {
            return commands;
        }
        commands.retain_mut(|command| {
            let Some(units) = units_mut(command) else {
                return true;
            };
            units.retain(|unit| drop.binary_search(unit).is_err());
            !units.is_empty()
        });
        commands
    }
}
