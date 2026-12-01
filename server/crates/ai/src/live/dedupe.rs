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
const ARRIVED_TILES: f32 = 1.5;
const REFRESH_TICKS: u32 = 300;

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
}

struct Now {
    x: f32,
    y: f32,
    state_move: bool,
    state_attack: bool,
    target: Option<u32>,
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

fn carrying_out(now: &Now, first: Sig, arrived: f32) -> bool {
    let at = |x: f32, y: f32| (now.x - x).hypot(now.y - y) <= arrived;
    match first {
        Sig::Hold => !now.state_move,
        Sig::Move(x, y) => now.state_move || at(x, y),
        Sig::AttackMove(x, y) => now.state_move || now.state_attack || at(x, y),
        Sig::Attack(target) => now.target == Some(target) || now.state_move,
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
                        x: entity.x,
                        y: entity.y,
                        state_move: entity.state == "move",
                        state_attack: entity.state == "attack",
                        target: entity.target_id,
                    },
                )
            })
            .collect();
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
        let arrived = ARRIVED_TILES * tile_size;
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
            let repeat = self.last.get(&unit).is_some_and(|(when, sent)| {
                tick.saturating_sub(*when) < REFRESH_TICKS
                    && same(sent, &chain, near)
                    && now
                        .get(&unit)
                        .is_some_and(|now| carrying_out(now, chain[0], arrived))
            });
            if repeat {
                drop.push(unit);
            } else {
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
