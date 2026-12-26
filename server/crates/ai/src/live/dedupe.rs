//! Jeff's AI V1.1 (`dedupe`): drops repeated hold orders that would change nothing.
//!
//! Jeff decides every ~10 ticks and several of his systems re-send their order every decision. In
//! bench games against Pressure and Rush AI (2026-12-01) he issued 1,000-1,300 unit orders a minute
//! (Pressure AI 46, Rush AI 108), and natural guards alone were held again every decision. A
//! repeated HoldPosition to a unit already standing still without a target changes nothing, so it
//! is dropped: in 19 bench games play stayed identical while Jeff's unit orders fell 20% against
//! Pressure AI and 18% against Rush AI.
//!
//! Other repeats still go. A hold clears the unit's target (a Tank then picks one again), and a
//! repeated Move/AttackMove/Attack plans the path again and clears the target. Dropping those
//! changed games: Schone Tage side 2 vs Rush AI fell from 22-4-4 to 12-10-8 on 30 fresh seeds.
//!
//! Per unit, the orders one decision gives it (its first unqueued order and the queued ones after
//! it) are dropped when they start with a hold, match the last ones it was sent within
//! `REFRESH_TICKS` (points within `SAME_TILES`), and the unit stands without a target. Queued-only
//! additions always go and forget the unit, as do orders of any kind not tracked here.

use rts_rules::math::GameplayMath as _;
use std::collections::BTreeMap;

use rts_sim::game::command::SimCommand;
use rts_sim::protocol::Snapshot;

const SAME_TILES: f32 = 1.0;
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
    let close = |p: (f32, f32), q: (f32, f32)| (p.0 - q.0).det_hypot(p.1 - q.1) <= near;
    a.len() == b.len()
        && a.iter().zip(b).all(|pair| match pair {
            (Sig::Move(x0, y0), Sig::Move(x1, y1))
            | (Sig::AttackMove(x0, y0), Sig::AttackMove(x1, y1)) => close((*x0, *y0), (*x1, *y1)),
            (Sig::Attack(a), Sig::Attack(b)) => a == b,
            (Sig::Hold, Sig::Hold) => true,
            _ => false,
        })
}

impl OrderDedupe {
    /// `commands` with the repeated holds taken out. `snapshot` is the real-frame snapshot the
    /// decision was made on.
    pub(super) fn filter(
        &mut self,
        player: u32,
        tick: u32,
        tile_size: f32,
        snapshot: &Snapshot,
        mut commands: Vec<SimCommand>,
    ) -> Vec<SimCommand> {
        // Own living units, and whether each stands still without a target.
        let settled: BTreeMap<u32, bool> = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == player && entity.hp > 0)
            .map(|entity| {
                (
                    entity.id,
                    entity.state != "move" && entity.target_id.is_none(),
                )
            })
            .collect();
        self.last.retain(|id, _| settled.contains_key(id));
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
            let repeat = chain[0] == Sig::Hold
                && settled.get(&unit).copied().unwrap_or(false)
                && self.last.get(&unit).is_some_and(|(when, sent)| {
                    tick.saturating_sub(*when) < REFRESH_TICKS && same(sent, &chain, near)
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
