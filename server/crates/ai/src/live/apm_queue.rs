//! Jeffs Cult's APM cap, applied where the controller hands commands to the game, so the bot's own
//! decisions are untouched: at most `CAP_APM * CAP_WINDOW_SECONDS / 60` commands in any
//! `CAP_WINDOW_SECONDS` (200 APM on a 10 s window, the game's live APM meter at 200). Commands over
//! the cap wait in a queue and go out on the first tick with room; nothing is refused. (Tested
//! 2026-12-01 on 600 two-player games: no change in outcomes; uncapped the bot peaks near 420.)
//!
//! The queue sends by tier, re-judged every tick from the player's own view (own units, visible
//! enemies): 0 fight now (combat casts; orders to units in combat: an armed enemy within weapon
//! range + 2 tiles, or HP lost in the last 3 s), 1 joining a fight (units, or an order's target
//! point, within 12 tiles of an armed enemy seen in the last 10 s; attacks on a unit), 2 other army
//! orders, 3 economy (builds, training, research, production repeat, rallies, Dao choice, Shop
//! buys). While a fight is close the last `TIER2_RESERVE` / `TIER3_RESERVE` slots of the window are
//! kept for fights, so a fight never finds the budget spent; with no fight close every tier may use
//! every slot. A command waiting `AGING_TICKS` moves up a tier. A new move/attack/hold removes its
//! units from older queued movement orders, a queued move or attack-move joins a newer one to a
//! point within `MERGE_TILES`, and orders whose units all died are dropped.
//!
//! Point and self casts (`UseAbility` with no target unit) never pile up. The bot re-casts every
//! decision until a cast lands, so a newer cast of an ability takes its units out of older waiting
//! casts of that ability, and a cast left waiting past `CAST_STALE_TICKS` is dropped (its caster and
//! target have moved; the bot casts again if it still wants to). Without this, Throw Sword re-casts
//! filled the budget in long games and army orders waited: vs live Jeff's AI 23 of 32 games hit the
//! cap, 129 capped 30 s windows, Throw Sword 20% of all commands. With it (2026-12-02, 64 games vs
//! Jeff's AI and Eco AI): 37 capped windows, Throw Sword 4% of commands, 60% more swords actually
//! thrown, vs Jeff's AI 28-2-2 instead of 22-2-8 and buildings lost 5.8 -> 3.5 a game.
use std::collections::{BTreeMap, BTreeSet, VecDeque};

use rts_rules::faction::AbilityKind;
use rts_sim::game::command::SimCommand;
use rts_sim::protocol::{Snapshot, StartPayload};

use crate::jeffs_cult::armed_enemy as armed;
use crate::sdk::{AiEntity, AiFrame};

const TICK_HZ: u32 = crate::config::TICK_HZ;
const CAP_APM: u32 = 200;
const CAP_WINDOW_SECONDS: u32 = 10;
const COMBAT_MARGIN_TILES: f32 = 2.0;
const HIT_RECENT_TICKS: u32 = TICK_HZ * 3;
const NEAR_TILES: f32 = 12.0;
const CONTACT_MEMORY_TICKS: u32 = TICK_HZ * 10;
/// The reserve holds only while a fight is close: an armed enemy seen in the last
/// `CONTACT_MEMORY_TICKS` within `HOT_TILES` of an own unit. (A reserve held all game kept economy
/// back in Rush's busy opening: 23% of its economy orders waited ~4 s.)
const HOT_TILES: f32 = 20.0;
const TIER2_RESERVE: usize = 2;
const TIER3_RESERVE: usize = 5;
/// A queued move or attack-move to a point within this of a newer one of the same kind joins the
/// newer one (the bot itself does not re-order a unit for a target change under 3 tiles).
const MERGE_TILES: f32 = 3.0;
const AGING_TICKS: u32 = TICK_HZ * 5;
/// A point or self cast waiting longer than this is dropped.
const CAST_STALE_TICKS: u32 = TICK_HZ;
/// Without a backlog the view is refreshed this often (HP drops and contacts).
const OBSERVE_EVERY_TICKS: u32 = 9;

#[derive(Debug)]
struct Queued {
    at: u32,
    seq: u64,
    command: SimCommand,
}

#[derive(Debug, Default)]
pub(super) struct ApmQueue {
    sent: VecDeque<u32>,
    queue: VecDeque<Queued>,
    seq: u64,
    /// Own unit -> last HP seen and the last tick it dropped.
    hp: BTreeMap<u32, (u32, Option<u32>)>,
    /// Armed enemy -> where and when it was last seen.
    contacts: BTreeMap<u32, ((f32, f32), u32)>,
    observed: Option<u32>,
    /// Tile size seen last (for merging), and whether a fight is close.
    tile: f32,
    hot: bool,
}

/// The player's own view this tick, as the queue judges it.
struct View<'a> {
    frame: &'a AiFrame,
    tick: u32,
    tile: f32,
}

impl ApmQueue {
    pub(super) fn pass(
        &mut self,
        player: u32,
        start: &StartPayload,
        snapshot: &Snapshot,
        alive: &[u32],
        fresh: Vec<SimCommand>,
    ) -> Vec<SimCommand> {
        let tick = snapshot.tick;
        for command in fresh {
            self.enqueue(tick, command);
        }
        let window_ticks = CAP_WINDOW_SECONDS * TICK_HZ;
        while self.sent.front().is_some_and(|t| t + window_ticks <= tick) {
            self.sent.pop_front();
        }
        let allowed = (CAP_APM * CAP_WINDOW_SECONDS / 60) as usize;
        let due = !self.queue.is_empty()
            || self
                .observed
                .is_none_or(|t| tick.saturating_sub(t) >= OBSERVE_EVERY_TICKS);
        let frame = due
            .then(|| AiFrame::from_host(start, snapshot, player, std::iter::empty(), Some(alive)))
            .flatten();
        if let Some(frame) = &frame {
            self.observe(frame, tick);
            let hot = HOT_TILES * self.tile;
            self.hot = frame.owned().iter().filter(|e| e.kind.is_unit()).any(|u| {
                self.contacts
                    .values()
                    .any(|(at, _)| dist2(*at, u.position) <= hot * hot)
            });
        }
        let view = frame.as_ref().map(|frame| View {
            frame,
            tick,
            tile: frame.map().tile_size as f32,
        });
        let reserve = if self.hot {
            (TIER2_RESERVE, TIER3_RESERVE)
        } else {
            (0, 0)
        };
        self.release(tick, allowed, view.as_ref(), reserve)
    }

    fn enqueue(&mut self, tick: u32, mut command: SimCommand) {
        // A newer point/self cast of an ability takes its units out of older waiting casts of it.
        if let SimCommand::UseAbility {
            ability,
            units,
            target_id: None,
            queued: false,
            ..
        } = &command
        {
            let (ability, units) = (*ability, units.clone());
            self.queue.retain_mut(|queued| match &mut queued.command {
                SimCommand::UseAbility {
                    ability: a,
                    units: q,
                    target_id: None,
                    queued: false,
                    ..
                } if *a == ability => {
                    q.retain(|id| !units.contains(id));
                    !q.is_empty()
                }
                _ => true,
            });
        }
        if let Some(units) = replacing_units(&command).map(<[u32]>::to_vec) {
            self.queue
                .retain_mut(|queued| match movement_units_mut(&mut queued.command) {
                    Some(q) => {
                        q.retain(|id| !units.contains(id));
                        !q.is_empty()
                    }
                    None => true,
                });
            // Same order to a nearby point, still waiting: one command carries both groups, to
            // the newer point.
            let near = MERGE_TILES * self.tile;
            if let Some(queued) = self
                .queue
                .iter_mut()
                .find(|q| same_order(&q.command, &command, near))
            {
                retarget(&mut queued.command, &command);
                if let (Some(into), Some(from)) = (
                    movement_units_mut(&mut queued.command),
                    movement_units_mut(&mut command),
                ) {
                    into.append(from);
                    into.sort_unstable();
                    into.dedup();
                    return;
                }
            }
        }
        self.seq += 1;
        self.queue.push_back(Queued {
            at: tick,
            seq: self.seq,
            command,
        });
    }

    fn observe(&mut self, frame: &AiFrame, tick: u32) {
        self.observed = Some(tick);
        self.tile = frame.map().tile_size as f32;
        let mut seen = BTreeSet::new();
        for unit in frame.owned().iter().filter(|e| e.kind.is_unit()) {
            seen.insert(unit.id);
            let hp = unit.health.current;
            let entry = self.hp.entry(unit.id).or_insert((hp, None));
            if hp < entry.0 {
                entry.1 = Some(tick);
            }
            entry.0 = hp;
        }
        self.hp.retain(|id, _| seen.contains(id));
        for enemy in frame.visible_enemies().iter().filter(|e| armed(e)) {
            self.contacts.insert(enemy.id, (enemy.position, tick));
        }
        self.contacts
            .retain(|_, (_, at)| tick.saturating_sub(*at) <= CONTACT_MEMORY_TICKS);
    }

    fn release(
        &mut self,
        tick: u32,
        allowed: usize,
        view: Option<&View<'_>>,
        reserve: (usize, usize),
    ) -> Vec<SimCommand> {
        let mut out = Vec::new();
        let Some(view) = view else {
            return out;
        };
        // Stale point/self casts go; the bot casts again if it still wants to.
        self.queue.retain(|q| {
            !(matches!(
                q.command,
                SimCommand::UseAbility {
                    target_id: None,
                    ..
                }
            ) && tick.saturating_sub(q.at) > CAST_STALE_TICKS)
        });
        while self.sent.len() < allowed && !self.queue.is_empty() {
            let left = allowed - self.sent.len();
            let mut best: Option<(usize, u32, u64, usize)> = None;
            for (i, q) in self.queue.iter().enumerate() {
                let aged = (tick.saturating_sub(q.at) / AGING_TICKS) as usize;
                let tier = self.tier(&q.command, view).saturating_sub(aged);
                if room(tier, left, reserve)
                    && best.is_none_or(|b| (tier, q.at, q.seq) < (b.0, b.1, b.2))
                {
                    best = Some((tier, q.at, q.seq, i));
                }
            }
            let Some((_, _, _, pick)) = best else { break };
            let Some(mut q) = self.queue.remove(pick) else {
                break;
            };
            if let Some(units) = movement_units_mut(&mut q.command) {
                units.retain(|id| view.frame.owned().iter().any(|e| e.id == *id));
                if units.is_empty() {
                    continue;
                }
            }
            self.sent.push_back(tick);
            out.push(q.command);
        }
        out
    }

    /// 0 fight now, 1 joining a fight, 2 other army orders, 3 economy.
    fn tier(&self, command: &SimCommand, view: &View<'_>) -> usize {
        match command {
            SimCommand::VectorField { .. } => 0,
            SimCommand::UseAbility {
                target_id: Some(_), ..
            } => 3,
            SimCommand::UseAbility { ability, .. } => {
                if combat_ability(*ability) {
                    0
                } else {
                    3
                }
            }
            SimCommand::Move { units, x, y, .. } | SimCommand::AttackMove { units, x, y, .. } => {
                self.units_tier(units, view)
                    .min(self.point_tier((*x, *y), view))
            }
            SimCommand::Attack { units, .. } => self.units_tier(units, view).min(1),
            SimCommand::HoldPosition { units, .. } => self.units_tier(units, view),
            _ => 3,
        }
    }

    fn units_tier(&self, units: &[u32], view: &View<'_>) -> usize {
        let mut best = 2;
        for id in units {
            let Some(unit) = view.frame.owned().iter().find(|e| e.id == *id) else {
                continue;
            };
            if self.in_combat(unit, view) {
                return 0;
            }
            if self.near_fight(unit.position, view) {
                best = 1;
            }
        }
        best
    }

    fn point_tier(&self, point: (f32, f32), view: &View<'_>) -> usize {
        if self.near_fight(point, view) {
            1
        } else {
            2
        }
    }

    fn in_combat(&self, unit: &AiEntity, view: &View<'_>) -> bool {
        if self
            .hp
            .get(&unit.id)
            .and_then(|(_, hit)| *hit)
            .is_some_and(|at| view.tick.saturating_sub(at) <= HIT_RECENT_TICKS)
        {
            return true;
        }
        let range =
            rts_rules::balance::unit_stats(unit.kind).map_or(1.0, |s| s.range_tiles.max(1.0));
        let reach = (range + COMBAT_MARGIN_TILES) * view.tile;
        view.frame
            .visible_enemies()
            .iter()
            .filter(|e| armed(e))
            .any(|e| dist2(e.position, unit.position) <= reach * reach)
    }

    fn near_fight(&self, point: (f32, f32), view: &View<'_>) -> bool {
        let near = NEAR_TILES * view.tile;
        self.contacts
            .values()
            .any(|(at, _)| dist2(*at, point) <= near * near)
    }
}

/// Whether a command of this tier may use one of the `left` free slots in the window.
fn room(tier: usize, left: usize, (tier2, tier3): (usize, usize)) -> bool {
    match tier {
        0 | 1 => left > 0,
        2 => left > tier2,
        _ => left > tier3,
    }
}

fn dist2(a: (f32, f32), b: (f32, f32)) -> f32 {
    let (dx, dy) = (a.0 - b.0, a.1 - b.1);
    dx * dx + dy * dy
}

/// Abilities that matter in a fight. Dao choices, Shop purchases (`target_id` set) and the scout
/// plane are economy.
fn combat_ability(ability: AbilityKind) -> bool {
    !matches!(
        ability,
        AbilityKind::EvolveWind
            | AbilityKind::EvolveWar
            | AbilityKind::EvolveMagic
            | AbilityKind::ScoutPlane
            | AbilityKind::DismissScoutPlane
            | AbilityKind::DoubleXp
    )
}

/// The units a command orders to stop what they are doing and go (non-queued move/attack/hold).
fn replacing_units(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::Move {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::Attack {
            units,
            queued: false,
            ..
        }
        | SimCommand::HoldPosition {
            units,
            queued: false,
        } => Some(units),
        _ => None,
    }
}

fn movement_units_mut(command: &mut SimCommand) -> Option<&mut Vec<u32>> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

/// Two non-queued moves (or attack-moves) to points at most `near` apart.
fn same_order(a: &SimCommand, b: &SimCommand, near: f32) -> bool {
    let close = |ax: f32, ay: f32, bx: f32, by: f32| {
        (ax.to_bits() == bx.to_bits() && ay.to_bits() == by.to_bits())
            || dist2((ax, ay), (bx, by)) <= near * near
    };
    match (a, b) {
        (
            SimCommand::Move {
                x: ax,
                y: ay,
                queued: false,
                ..
            },
            SimCommand::Move {
                x: bx,
                y: by,
                queued: false,
                ..
            },
        )
        | (
            SimCommand::AttackMove {
                x: ax,
                y: ay,
                queued: false,
                ..
            },
            SimCommand::AttackMove {
                x: bx,
                y: by,
                queued: false,
                ..
            },
        ) => close(*ax, *ay, *bx, *by),
        _ => false,
    }
}

/// Point a queued move/attack-move at a newer order's point.
fn retarget(queued: &mut SimCommand, newer: &SimCommand) {
    if let (
        SimCommand::Move { x, y, .. } | SimCommand::AttackMove { x, y, .. },
        SimCommand::Move { x: nx, y: ny, .. } | SimCommand::AttackMove { x: nx, y: ny, .. },
    ) = (queued, newer)
    {
        *x = *nx;
        *y = *ny;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mv(units: &[u32], x: f32) -> SimCommand {
        SimCommand::AttackMove {
            units: units.to_vec(),
            x,
            y: 0.0,
            queued: false,
        }
    }

    #[test]
    fn newer_orders_split_older_ones_and_identical_orders_merge() {
        let mut q = ApmQueue::default();
        q.enqueue(0, mv(&[1, 2, 3], 10.0));
        q.enqueue(0, mv(&[2], 20.0));
        assert_eq!(q.queue.len(), 2);
        assert!(
            matches!(&q.queue[0].command, SimCommand::AttackMove { units, .. } if units == &[1, 3])
        );
        q.enqueue(1, mv(&[4], 20.0));
        assert_eq!(q.queue.len(), 2);
        assert!(
            matches!(&q.queue[1].command, SimCommand::AttackMove { units, .. } if units == &[2, 4])
        );
    }

    #[test]
    fn fights_keep_the_last_slots_only_while_a_fight_is_close() {
        let r = (TIER2_RESERVE, TIER3_RESERVE);
        assert!(room(0, 1, r) && room(1, 1, r));
        assert!(!room(2, TIER2_RESERVE, r) && room(2, TIER2_RESERVE + 1, r));
        assert!(!room(3, TIER3_RESERVE, r) && room(3, TIER3_RESERVE + 1, r));
        assert!(!room(0, 0, r));
        // No fight close: economy may take the last slot.
        assert!(room(3, 1, (0, 0)));
    }

    #[test]
    fn nearby_points_merge_into_the_newer_one() {
        let mut q = ApmQueue {
            tile: 32.0,
            ..Default::default()
        };
        q.enqueue(0, mv(&[1], 100.0));
        q.enqueue(0, mv(&[2], 150.0));
        assert_eq!(q.queue.len(), 1);
        assert!(
            matches!(&q.queue[0].command, SimCommand::AttackMove { units, x, .. } if units == &[1, 2] && *x == 150.0)
        );
        q.enqueue(0, mv(&[3], 300.0));
        assert_eq!(q.queue.len(), 2);
    }

    #[test]
    fn a_newer_cast_replaces_the_same_units_waiting_cast() {
        let cast = |ability, units: &[u32], x: f32| SimCommand::UseAbility {
            target_id: None,
            ability,
            units: units.to_vec(),
            x: Some(x),
            y: Some(0.0),
            queued: false,
        };
        let mut q = ApmQueue::default();
        q.enqueue(0, cast(AbilityKind::ThrowSword, &[1, 2], 10.0));
        q.enqueue(0, cast(AbilityKind::DiscipleShield, &[2], 10.0));
        q.enqueue(1, cast(AbilityKind::ThrowSword, &[2], 20.0));
        // Unit 2's older sword is gone, its Shield (another ability) stays.
        assert_eq!(q.queue.len(), 3);
        assert!(
            matches!(&q.queue[0].command, SimCommand::UseAbility { units, .. } if units == &[1])
        );
        q.enqueue(2, cast(AbilityKind::ThrowSword, &[1], 30.0));
        assert_eq!(q.queue.len(), 3);
        assert!(q.queue.iter().all(|w| !matches!(
            &w.command,
            SimCommand::UseAbility { ability: AbilityKind::ThrowSword, x: Some(x), .. } if *x == 10.0
        )));
    }
}
