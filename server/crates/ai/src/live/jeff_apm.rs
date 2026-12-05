//! Jeff's AI V1.1 (`apmcap`, testing, off): a 200 APM cap on Jeff's commands, applied where the
//! controller hands them to the game, so his decisions are untouched: at most
//! `CAP_APM * CAP_WINDOW_SECONDS / 60` commands in any `CAP_WINDOW_SECONDS` (the game's live APM
//! meter at 200). Commands over the cap wait and go out on the first tick with room. Jeff's own
//! copy of Jeffs Cult's queue (`apm_queue` on the Cult branch), kept separate on purpose.
//!
//! Uncapped, Jeff runs ~300-540 APM on the game's meter (peaks over 1,000), mostly AttackMove and
//! Move re-sends. The queue sends by tier, re-judged every tick from Jeff's own view: 0 fight now
//! (orders to units in weapon range + 2 tiles of an armed enemy, or hit in the last 3 s), 1 joining
//! a fight (units, or the order's point, within 12 tiles of an armed enemy seen in the last 10 s;
//! attacks on a unit), 2 other army orders, 3 economy, 4 repeats (with `apmrep`: every unit already
//! got this same order, to within a tile or the same target, in the last 10 s). While a fight is
//! close the last slots of the window are kept for fights. A command waiting `AGING_TICKS` moves
//! up a tier.
//!
//! A newer move/attack/hold takes its units out of older waiting orders and keeps the oldest wait
//! among them, so a unit Jeff re-orders every decision still reaches the front. A unit's waiting
//! orders go out in the order Jeff gave them (a queued follower never jumps its leader). Orders
//! whose units all died are dropped.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use rts_sim::game::command::SimCommand;
use rts_sim::protocol::{Snapshot, StartPayload};


use crate::ai_core::profiles::jeff_v1_1_param;
use crate::sdk::{AiEntity, AiFrame, EntityKind};

const TICK_HZ: u32 = crate::config::TICK_HZ;
const CAP_APM: u32 = 200;
const CAP_WINDOW_SECONDS: u32 = 10;
const COMBAT_MARGIN_TILES: f32 = 2.0;
const HIT_RECENT_TICKS: u32 = TICK_HZ * 3;
const NEAR_TILES: f32 = 12.0;
const CONTACT_MEMORY_TICKS: u32 = TICK_HZ * 10;
/// The fight reserve holds only while an armed enemy seen in the last `CONTACT_MEMORY_TICKS` is
/// within this of an own unit.
const HOT_TILES: f32 = 20.0;
const TIER2_RESERVE: usize = 2;
const TIER3_RESERVE: usize = 5;
const AGING_TICKS: u32 = TICK_HZ * 5;
/// An order counts as a repeat when the unit got the same one this recently.
const REPEAT_TICKS: u32 = TICK_HZ * 10;
const REPEAT_TILES: f32 = 1.0;
/// Without a backlog the view is refreshed this often (HP drops and contacts).
const OBSERVE_EVERY_TICKS: u32 = 9;
/// The most units one grouped command carries (the game takes 256).
const MAX_GROUP_UNITS: usize = 128;

#[derive(Debug)]
struct Queued {
    at: u32,
    seq: u64,
    command: SimCommand,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Sig {
    Move(f32, f32),
    AttackMove(f32, f32),
    Attack(u32),
    Hold,
}

#[derive(Debug, Default)]
pub(super) struct JeffApm {
    sent: VecDeque<u32>,
    queue: VecDeque<Queued>,
    seq: u64,
    /// Own unit -> last HP seen and the last tick it dropped.
    hp: BTreeMap<u32, (u32, Option<u32>)>,
    /// Armed enemy -> where and when it was last seen.
    contacts: BTreeMap<u32, ((f32, f32), u32)>,
    /// Own unit -> the last unqueued order sent to it, and when.
    last_sent: BTreeMap<u32, (u32, Sig)>,
    observed: Option<u32>,
    /// Own unit -> position at the last observation (for `apmrel`).
    pos: BTreeMap<u32, (f32, f32)>,
    /// Building -> the last rally sent for it (for `apmrally`).
    rallies: BTreeMap<u32, String>,
    /// Own Tanks at the last observation (for `apmtsup`).
    tanks: BTreeSet<u32>,
    tile: f32,
    hot: bool,
    /// The units of the last unqueued order dropped as a repeat (`apmsup`), and when: their queued
    /// followers from the same decision go too.
    dropped: Option<(u32, Vec<u32>)>,
    /// Bench only: JEFF_APM_LOG=path writes "S tick type tier wait units" per sent command and
    /// "R tick type" / "X tick type wait" per dropped repeat / stale order.
    log: Option<std::io::BufWriter<std::fs::File>>,
    log_open: bool,
}

struct View<'a> {
    frame: &'a AiFrame,
    tick: u32,
    tile: f32,
}

fn param(name: &str, default: f32) -> f32 {
    jeff_v1_1_param(name).unwrap_or(default)
}

impl JeffApm {
    pub(super) fn pass(
        &mut self,
        player: u32,
        start: &StartPayload,
        snapshot: &Snapshot,
        alive: &[u32],
        fresh: Vec<SimCommand>,
    ) -> Vec<SimCommand> {
        let tick = snapshot.tick;
        if !self.log_open {
            self.log_open = true;
            self.log = std::env::var("JEFF_APM_LOG")
                .or_else(|_| std::env::var("ECO_APM").map(|path| format!("{path}q")))
                .ok()
                .and_then(|path| std::fs::File::create(format!("{path}.p{player}")).ok())
                .map(std::io::BufWriter::new);
        }
        if self.tile <= 0.0 {
            self.tile = start.map.tile_size.max(1) as f32;
        }
        // `apmrel`: the repeat test needs where the units are now, so look before queueing.
        let early = param("apmrel", 0.0) > 0.0 && !fresh.is_empty();
        let mut frame = early
            .then(|| AiFrame::from_host(start, snapshot, player, std::iter::empty(), Some(alive)))
            .flatten();
        if let Some(frame) = &frame {
            self.observe(frame, tick);
        }
        for command in fresh {
            self.enqueue(tick, command);
        }
        let window_ticks = CAP_WINDOW_SECONDS * TICK_HZ;
        while self.sent.front().is_some_and(|t| t + window_ticks <= tick) {
            self.sent.pop_front();
        }
        let allowed =
            (param("apm", CAP_APM as f32).max(6.0) as u32 * CAP_WINDOW_SECONDS / 60) as usize;
        let due = !self.queue.is_empty()
            || self
                .observed
                .is_none_or(|t| tick.saturating_sub(t) >= OBSERVE_EVERY_TICKS);
        if frame.is_none() && due {
            frame = AiFrame::from_host(start, snapshot, player, std::iter::empty(), Some(alive));
            if let Some(frame) = &frame {
                self.observe(frame, tick);
            }
        }
        if let Some(frame) = &frame {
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
        let mut at = tick;
        // `apmrally`: Jeff sets the same rally again every few seconds; the game keeps it.
        if param("apmrally", 0.0) > 0.0 {
            if let SimCommand::SetRally { building, .. } = &command {
                if self.rallies.get(building) == Some(&format!("{command:?}")) {
                    let key = econ_key(&command);
                    self.queue.retain(|q| econ_key(&q.command) != key);
                    if let Some(log) = self.log.as_mut() {
                        use std::io::Write as _;
                        let _ = writeln!(log, "R {tick} SetRally");
                    }
                    return;
                }
            }
        }
        // Jeff asks again every decision until the game shows the result (a unit in training, a
        // building placed), so a newer economy order for the same building, site or Tanks takes the
        // waiting one's place instead of piling up behind it.
        if let Some(key) = econ_key(&command) {
            if let Some(waiting) = self
                .queue
                .iter_mut()
                .find(|q| econ_key(&q.command).as_deref() == Some(key.as_str()))
            {
                waiting.command = command;
                return;
            }
        }
        let sup = param("apmsup", 0.0);
        if sup > 0.0 && replacing_units(&command).is_none() {
            // A queued follower of a dropped repeat goes with it.
            let units = command_units(&command);
            if !units.is_empty()
                && self
                    .dropped
                    .as_ref()
                    .is_some_and(|(t, d)| *t == tick && units.iter().all(|u| d.contains(u)))
            {
                return;
            }
        }
        if let Some(units) = replacing_units(&command).map(<[u32]>::to_vec) {
            // `apmtsup`: orders to Tanks get their own repeat distance (0: never dropped).
            let tank_sup = param("apmtsup", -1.0);
            let sup = if tank_sup >= 0.0 && units.iter().any(|id| self.tanks.contains(id)) {
                tank_sup
            } else {
                sup
            };
            let repeat = sup > 0.0
                && self.same_recent(&command, tick, sup, param("apmref", 10.0) * TICK_HZ as f32);
            self.queue.retain_mut(|queued| match units_mut(&mut queued.command) {
                Some(q) => {
                    let before = q.len();
                    q.retain(|id| !units.contains(id));
                    if q.len() < before {
                        at = at.min(queued.at);
                    }
                    !q.is_empty()
                }
                _ => true,
            });
            if repeat {
                // The units already have this order: older waiting orders for them are gone above,
                // and this one is not sent again.
                if let Some(log) = self.log.as_mut() {
                    use std::io::Write as _;
                    let _ = writeln!(log, "R {tick} {}", kind_name(&command));
                }
                self.dropped = Some((tick, units));
                return;
            }
            self.dropped = None;
            // The same order to the same point, still waiting: one command carries both groups.
            let merge = param("apmmerge", 0.0).max(0.0) * self.tile;
            if let Some(queued) = self
                .queue
                .iter_mut()
                .find(|q| same_order(&q.command, &command, merge))
            {
                retarget(&mut queued.command, &command);
                queued.at = queued.at.min(at);
                if let (Some(into), Some(from)) = (
                    units_mut(&mut queued.command),
                    units_mut(&mut command),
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
            at,
            seq: self.seq,
            command,
        });
    }

    fn observe(&mut self, frame: &AiFrame, tick: u32) {
        self.observed = Some(tick);
        self.tile = frame.map().tile_size as f32;
        let mut seen = BTreeSet::new();
        self.tanks.clear();
        for unit in frame.owned().iter().filter(|e| e.kind.is_unit()) {
            seen.insert(unit.id);
            if unit.kind == EntityKind::Tank {
                self.tanks.insert(unit.id);
            }
            self.pos.insert(unit.id, unit.position);
            let hp = unit.health.current;
            let entry = self.hp.entry(unit.id).or_insert((hp, None));
            if hp < entry.0 {
                entry.1 = Some(tick);
            }
            entry.0 = hp;
        }
        self.hp.retain(|id, _| seen.contains(id));
        self.pos.retain(|id, _| seen.contains(id));
        self.last_sent.retain(|id, _| seen.contains(id));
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
        let repeats = param("apmrep", 1.0) > 0.0;
        let stale = (param("apmstale", 0.0).max(0.0) * TICK_HZ as f32) as u32;
        if stale > 0 {
            let log = &mut self.log;
            self.queue.retain(|q| {
                let keep = units_of_movement(&q.command).is_none()
                    || tick.saturating_sub(q.at) <= stale;
                if !keep {
                    if let Some(log) = log.as_mut() {
                        use std::io::Write as _;
                        let _ = writeln!(log, "X {tick} {} {}", kind_name(&q.command), tick - q.at);
                    }
                }
                keep
            });
        }
        let econ_first = param("apmeco", 0.0) > 0.0;
        let fight_floor = param("apmfloor", 0.0) > 0.0;
        let group = param("apmgroup", 0.0) > 0.0;
        let tank_first = param("apmtank", 0.0) > 0.0;
        let forget = param("apmforget", 0.0) > 0.0;
        let has_tank = |command: &SimCommand, view: &View<'_>| {
            command_units(command).iter().any(|id| {
                view.frame
                    .owned()
                    .iter()
                    .any(|e| e.id == *id && e.kind == EntityKind::Tank)
            })
        };
        while self.sent.len() < allowed && !self.queue.is_empty() {
            let left = allowed - self.sent.len();
            let mut best: Option<(usize, u32, u64, usize)> = None;
            let mut earlier: BTreeSet<u32> = BTreeSet::new();
            for (i, q) in self.queue.iter().enumerate() {
                let units = command_units(&q.command);
                // A unit's orders go out in the order they were given.
                let blocked = units.iter().any(|id| earlier.contains(id));
                earlier.extend(units.iter().copied());
                if blocked {
                    continue;
                }
                let aged = (tick.saturating_sub(q.at) / AGING_TICKS) as usize;
                let tank_free = param("apmtsup", -1.0) == 0.0 && has_tank(&q.command, view);
                let base = if repeats && !tank_free && self.is_repeat(&q.command, tick) {
                    4
                } else {
                    self.tier(&q.command, view)
                };
                // 0 economy (with `apmeco`), then 1 + the tier. Waiting moves an order up, but with
                // `apmfloor` never past orders to units fighting now.
                // With `apmtank`, army orders to Tanks go right after economy: Jeff's fights turn
                // on his Tanks, and the infantry fights on its own once it is attack-moving.
                let order = if econ_first && is_econ(&q.command) {
                    0
                } else if tank_first && base <= 2 && has_tank(&q.command, view) {
                    1
                } else {
                    let floor = usize::from(fight_floor && base > 0);
                    1 + usize::from(tank_first) + base.saturating_sub(aged).max(floor)
                };
                // The fight reserve judges the order's own tier (economy and Tanks as fights).
                let tier = order
                    .saturating_sub(1)
                    .saturating_sub(usize::from(tank_first && order > 1));
                if room(tier, left, reserve)
                    && best.is_none_or(|b| (order, q.at, q.seq) < (b.0, b.1, b.2))
                {
                    best = Some((order, q.at, q.seq, i));
                }
            }
            let Some((picked_tier, picked_at, _, pick)) = best else {
                break;
            };
            let Some(mut q) = self.queue.remove(pick) else {
                break;
            };
            if let Some(units) = units_mut(&mut q.command) {
                units.retain(|id| view.frame.owned().iter().any(|e| e.id == *id));
                if units.is_empty() {
                    continue;
                }
            }
            let mut intents: Vec<(u32, Sig)> = Vec::new();
            if group {
                q.command = self.group(q.command, view, &mut intents);
            }
            if intents.is_empty() {
                if let (Some(sig), Some(units)) = (sig(&q.command), replacing_units(&q.command)) {
                    intents.extend(units.iter().map(|id| (*id, sig)));
                }
            }
            if intents.is_empty() && forget {
                // `apmforget`: an order the repeat test cannot compare (a Tank aim, a formation move,
                // a stop) still replaces the unit's order, so its last one is no longer the same.
                if let Some(units) = order_changing_units(&q.command) {
                    for id in units {
                        self.last_sent.remove(id);
                    }
                }
            }
            for (id, sig) in intents {
                self.last_sent.insert(id, (tick, sig));
            }
            if let SimCommand::SetRally { building, .. } = &q.command {
                self.rallies.insert(*building, format!("{:?}", q.command));
            }
            self.sent.push_back(tick);
            if let Some(log) = self.log.as_mut() {
                use std::io::Write as _;
                let _ = writeln!(
                    log,
                    "S {tick} {} {picked_tier} {} {}",
                    kind_name(&q.command),
                    tick.saturating_sub(picked_at),
                    command_units(&q.command).len()
                );
            }
            out.push(q.command);
        }
        out
    }

    /// `apmgroup`: the command going out takes every waiting order it can carry, the way a player
    /// gives one order to a selected group: holds with holds, attacks on the same target, moves
    /// (or attack-moves) to the same point (within `apmnear` tiles), and one-Rifleman (MG,
    /// Panzerfaust) moves whose points chain within `apmlink` tiles along a line become one
    /// formation move, when the game's evenly spaced slots along that line stay within `apmdev`
    /// tiles of every unit's own point. Waiting orders only join while no older waiting order of
    /// theirs is left behind. `intents` gets each unit's own order (for repeat checks).
    fn group(
        &mut self,
        mut command: SimCommand,
        view: &View<'_>,
        intents: &mut Vec<(u32, Sig)>,
    ) -> SimCommand {
        let tile = view.tile;
        let owned = |id: u32| view.frame.owned().iter().find(|e| e.id == id);
        let alive = |id: &u32| owned(*id).is_some();
        let near = param("apmnear", 1.0).max(0.0) * tile;
        // Exact groups: the same hold, the same target, the same point (each kind on unless
        // `apmgh` / `apmga` / `apmgm` is 0).
        let (gh, ga, gm) = (
            param("apmgh", 1.0) > 0.0,
            param("apmga", 1.0) > 0.0,
            param("apmgm", 1.0) > 0.0,
        );
        let lead = command.clone();
        let taken = self.take_waiting(|c| match (&lead, c) {
            (
                SimCommand::HoldPosition { queued: a, .. },
                SimCommand::HoldPosition { queued: b, .. },
            ) => gh && a == b,
            (
                SimCommand::Attack {
                    target: ta,
                    queued: a,
                    ..
                },
                SimCommand::Attack {
                    target: tb,
                    queued: b,
                    ..
                },
            ) => ga && ta == tb && a == b,
            (
                SimCommand::Move {
                    x: ax,
                    y: ay,
                    queued: a,
                    ..
                },
                SimCommand::Move {
                    x: bx,
                    y: by,
                    queued: b,
                    ..
                },
            )
            | (
                SimCommand::AttackMove {
                    x: ax,
                    y: ay,
                    queued: a,
                    ..
                },
                SimCommand::AttackMove {
                    x: bx,
                    y: by,
                    queued: b,
                    ..
                },
            ) => gm && a == b && dist2((*ax, *ay), (*bx, *by)) <= near * near,
            _ => false,
        });
        if !taken.is_empty() {
            for other in &taken {
                if let (Some(sig), Some(units)) = (sig(other), replacing_units(other)) {
                    intents.extend(units.iter().filter(|id| alive(id)).map(|id| (*id, sig)));
                }
            }
            if let (Some(sig), Some(units)) = (sig(&command), replacing_units(&command)) {
                intents.extend(units.iter().map(|id| (*id, sig)));
            }
            if let Some(into) = units_mut(&mut command) {
                for mut other in taken {
                    if let Some(from) = units_mut(&mut other) {
                        into.extend(from.drain(..).filter(|id| alive(id)));
                    }
                }
                into.sort_unstable();
                into.dedup();
                into.truncate(MAX_GROUP_UNITS);
            }
            return command;
        }
        // Formation: one-infantry moves along a line.
        if param("apmform", 0.0) <= 0.0 {
            return command;
        }
        let infantry = |id: u32| {
            owned(id).is_some_and(|e| {
                matches!(
                    e.kind,
                    EntityKind::Rifleman | EntityKind::Panzerfaust | EntityKind::MachineGunner
                )
            })
        };
        let (attack_move, queued, start, lead_unit) = match &command {
            SimCommand::Move {
                units,
                x,
                y,
                queued,
            } if units.len() == 1 && infantry(units[0]) => (false, *queued, (*x, *y), units[0]),
            SimCommand::AttackMove {
                units,
                x,
                y,
                queued,
            } if units.len() == 1 && infantry(units[0]) => (true, *queued, (*x, *y), units[0]),
            _ => return command,
        };
        let one = |c: &SimCommand| -> Option<(u32, (f32, f32))> {
            match c {
                SimCommand::Move {
                    units,
                    x,
                    y,
                    queued: q,
                } if !attack_move && *q == queued && units.len() == 1 && infantry(units[0]) => {
                    Some((units[0], (*x, *y)))
                }
                SimCommand::AttackMove {
                    units,
                    x,
                    y,
                    queued: q,
                } if attack_move && *q == queued && units.len() == 1 && infantry(units[0]) => {
                    Some((units[0], (*x, *y)))
                }
                _ => None,
            }
        };
        // `apmexact`: one kind per line (any slot swap the game makes is then a swap of equals),
        // and the gap between points at least the game's own slot spacing for that kind, so it
        // keeps one rank.
        let exact = param("apmexact", 0.0) > 0.0;
        let lead_kind = owned(lead_unit).map(|e| e.kind);
        let gap = if exact {
            lead_kind
                .and_then(rts_rules::balance::unit_stats)
                .map_or(tile, |s| (2.0 * s.radius + 0.25 * tile).max(tile))
                + 0.5
        } else {
            tile
        };
        let mut candidates: Vec<(u64, u32, (f32, f32))> = Vec::new();
        let mut earlier: BTreeSet<u32> = BTreeSet::new();
        for q in &self.queue {
            let units = command_units(&q.command);
            let blocked = units.iter().any(|id| earlier.contains(id));
            earlier.extend(units.iter().copied());
            if !blocked {
                if let Some((unit, point)) = one(&q.command) {
                    if !exact || owned(unit).map(|e| e.kind) == lead_kind {
                        candidates.push((q.seq, unit, point));
                    }
                }
            }
        }
        candidates.sort_by(|a, b| dist2(a.2, start).total_cmp(&dist2(b.2, start)));
        let link = param("apmlink", 4.0).max(0.0) * tile;
        let dev = param("apmdev", 1.5).max(0.0) * tile;
        // `apmown`: also the game's own slot assignment must give every unit its own point.
        let own = param("apmown", 0.0) > 0.0;
        let margin = param("apmmargin", 0.25).max(0.0) * tile;
        let position = |id: u32| owned(id).map(|e| e.position);
        let mut set: Vec<(u32, (f32, f32))> = vec![(lead_unit, start)];
        let mut chosen: BTreeSet<u64> = BTreeSet::new();
        for (seq, unit, point) in candidates {
            if set.len() >= MAX_GROUP_UNITS {
                break;
            }
            if set.iter().any(|(u, _)| *u == unit)
                || !set.iter().any(|(_, p)| dist2(*p, point) <= link * link)
            {
                continue;
            }
            set.push((unit, point));
            let points: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
            if formation_line(&points, gap, dev)
                .is_some_and(|line| !own || own_slots(&set, &line, position, dev, margin))
            {
                chosen.insert(seq);
            } else {
                set.pop();
            }
        }
        if chosen.is_empty() {
            return command;
        }
        self.queue.retain(|q| !chosen.contains(&q.seq));
        let points: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
        let Some(line) = formation_line(&points, gap, dev) else {
            return command;
        };
        for (unit, point) in &set {
            intents.push((
                *unit,
                if attack_move {
                    Sig::AttackMove(point.0, point.1)
                } else {
                    Sig::Move(point.0, point.1)
                },
            ));
        }
        let mut units: Vec<u32> = set.iter().map(|(u, _)| *u).collect();
        units.sort_unstable();
        SimCommand::FormationMove {
            units,
            points: line,
            attack_move,
            queued,
        }
    }

    /// Takes (removes and returns) every waiting command `accept`s that no older waiting command
    /// shares a unit with.
    fn take_waiting(&mut self, mut accept: impl FnMut(&SimCommand) -> bool) -> Vec<SimCommand> {
        let mut earlier: BTreeSet<u32> = BTreeSet::new();
        let mut taken = Vec::new();
        let mut keep = VecDeque::with_capacity(self.queue.len());
        for q in self.queue.drain(..) {
            let units = command_units(&q.command);
            let blocked = units.iter().any(|id| earlier.contains(id));
            if !blocked && !units.is_empty() && accept(&q.command) {
                taken.push(q.command);
            } else {
                earlier.extend(units.iter().copied());
                keep.push_back(q);
            }
        }
        self.queue = keep;
        taken
    }

    /// Every unit of an unqueued order got this same order in the last `REPEAT_TICKS`.
    fn is_repeat(&self, command: &SimCommand, tick: u32) -> bool {
        self.same_recent(command, tick, REPEAT_TILES, REPEAT_TICKS as f32 + 1.0)
    }

    /// Every unit of an unqueued order was sent the same order (points within `tiles`, same
    /// target) less than `ticks` ago.
    fn same_recent(&self, command: &SimCommand, tick: u32, tiles: f32, ticks: f32) -> bool {
        let (Some(sig), Some(units)) = (sig(command), replacing_units(command)) else {
            return false;
        };
        let near = tiles * self.tile;
        // `apmrel`: a new point counts as the same only within this share of the unit's distance
        // to its current point (at least a tile, at most `tiles`), so a short step near the goal
        // (a pull-back, a slot change) still goes out while far-off re-aims are dropped.
        let rel = param("apmrel", 0.0);
        !units.is_empty()
            && units.iter().all(|id| {
                self.last_sent.get(id).is_some_and(|(at, last)| {
                    let near = match (last, self.pos.get(id)) {
                        (Sig::Move(x, y) | Sig::AttackMove(x, y), Some(p)) if rel > 0.0 => {
                            (rel * dist2(*p, (*x, *y)).sqrt()).max(self.tile).min(near.max(self.tile))
                        }
                        _ => near,
                    };
                    (tick.saturating_sub(*at) as f32) < ticks && same_sig(*last, sig, near)
                })
            })
    }

    /// 0 fight now, 1 joining a fight, 2 other army orders, 3 economy.
    fn tier(&self, command: &SimCommand, view: &View<'_>) -> usize {
        match command {
            SimCommand::UseAbility { .. } | SimCommand::ArtilleryFire { .. } => 0,
            SimCommand::Move { units, x, y, .. } | SimCommand::AttackMove { units, x, y, .. } => {
                self.units_tier(units, view)
                    .min(self.point_tier((*x, *y), view))
            }
            SimCommand::Attack { units, .. } => self.units_tier(units, view).min(1),
            SimCommand::HoldPosition { units, .. }
            | SimCommand::PointTanks { units, .. }
            | SimCommand::SetupAntiTankGuns { units, .. }
            | SimCommand::TearDownAntiTankGuns { units, .. }
            | SimCommand::Stop { units } => self.units_tier(units, view),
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

/// An armed enemy unit (workers and unarmed units don't count).
fn armed(e: &AiEntity) -> bool {
    e.kind.is_unit()
        && e.health.current > 0
        && !matches!(e.kind, EntityKind::Worker)
        && rts_rules::balance::unit_stats(e.kind)
            .is_some_and(|s| s.dmg > 0 || e.kind == EntityKind::Artillery)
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

fn sig(command: &SimCommand) -> Option<Sig> {
    match command {
        SimCommand::Move { x, y, .. } => Some(Sig::Move(*x, *y)),
        SimCommand::AttackMove { x, y, .. } => Some(Sig::AttackMove(*x, *y)),
        SimCommand::Attack { target, .. } => Some(Sig::Attack(*target)),
        SimCommand::HoldPosition { .. } => Some(Sig::Hold),
        _ => None,
    }
}

fn same_sig(a: Sig, b: Sig, near: f32) -> bool {
    match (a, b) {
        (Sig::Move(ax, ay), Sig::Move(bx, by))
        | (Sig::AttackMove(ax, ay), Sig::AttackMove(bx, by)) => {
            dist2((ax, ay), (bx, by)) <= near * near
        }
        (Sig::Attack(a), Sig::Attack(b)) => a == b,
        (Sig::Hold, Sig::Hold) => true,
        _ => false,
    }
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

/// `apmforget`: the units whose current order this command replaces, for orders the repeat test
/// does not record. In 72 capped games vs Pressure (2026-12-04) Jeff's Hold right after a Tank aim
/// (`PointTanks`) was dropped as a repeat of the Hold before it 2 times in 3, leaving the Tank in
/// its aim order, which does not turn the hull to an attacker (Tank-time aiming 4.0% -> 7.3%).
fn order_changing_units(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::FormationMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::ClearObstacleArea {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackTankTrapCluster {
            units,
            queued: false,
            ..
        }
        | SimCommand::Repair {
            units,
            queued: false,
            ..
        }
        | SimCommand::Deconstruct {
            units,
            queued: false,
            ..
        }
        | SimCommand::SetupAntiTankGuns {
            units,
            queued: false,
            ..
        }
        | SimCommand::UseAbility {
            units,
            queued: false,
            ..
        }
        | SimCommand::ArtilleryFire {
            units,
            queued: false,
            ..
        }
        | SimCommand::Gather {
            units,
            queued: false,
            ..
        }
        | SimCommand::Build {
            units,
            queued: false,
            ..
        }
        | SimCommand::PointTanks {
            units,
            queued: false,
            ..
        }
        | SimCommand::TearDownAntiTankGuns { units, .. }
        | SimCommand::VectorField { units, .. }
        | SimCommand::Stop { units } => Some(units),
        _ => None,
    }
}

/// The units of any unit order (for per-unit ordering).
fn command_units(command: &SimCommand) -> &[u32] {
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
        | SimCommand::HoldPosition { units, .. } => units,
        _ => &[],
    }
}

/// The points sorted along their main axis, when the game's formation move (slots evenly spaced
/// along that line, one rank while they are at least `tile` apart on average) puts a slot within
/// `dev` of every point.
fn formation_line(points: &[(f32, f32)], tile: f32, dev: f32) -> Option<Vec<(f32, f32)>> {
    let n = points.len();
    if n < 2 {
        return None;
    }
    let (cx, cy) = points
        .iter()
        .fold((0.0, 0.0), |s, p| (s.0 + p.0 / n as f32, s.1 + p.1 / n as f32));
    let (mut sxx, mut syy, mut sxy) = (0.0f32, 0.0f32, 0.0f32);
    for p in points {
        sxx += (p.0 - cx) * (p.0 - cx);
        syy += (p.1 - cy) * (p.1 - cy);
        sxy += (p.0 - cx) * (p.1 - cy);
    }
    let angle = 0.5 * (2.0 * sxy).atan2(sxx - syy);
    let (ux, uy) = (angle.cos(), angle.sin());
    let mut sorted = points.to_vec();
    sorted.sort_by(|a, b| {
        ((a.0 - cx) * ux + (a.1 - cy) * uy).total_cmp(&((b.0 - cx) * ux + (b.1 - cy) * uy))
    });
    let mut cumulative = vec![0.0f32];
    for w in sorted.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    if total / ((n - 1) as f32) < tile {
        return None;
    }
    for (i, want) in sorted.iter().enumerate() {
        let d = total * i as f32 / (n - 1) as f32;
        let k = cumulative
            .iter()
            .skip(1)
            .position(|c| d <= *c)
            .map_or(n - 1, |k| k + 1);
        let (a, b) = (sorted[k - 1], sorted[k]);
        let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
        let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
        let slot = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
        if dist2(slot, *want) > dev * dev {
            return None;
        }
    }
    Some(sorted)
}

/// The game's formation slots: evenly spaced along the polyline (one rank).
fn line_slots(line: &[(f32, f32)]) -> Vec<(f32, f32)> {
    let n = line.len();
    if n < 2 {
        return line.to_vec();
    }
    let mut cumulative = vec![0.0f32];
    for w in line.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    (0..n)
        .map(|i| {
            let d = total * i as f32 / (n - 1) as f32;
            let k = cumulative
                .iter()
                .skip(1)
                .position(|c| d <= *c)
                .map_or(n - 1, |k| k + 1);
            let (a, b) = (line[k - 1], line[k]);
            let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
            let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
            (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
        })
        .collect()
}

/// `apmown`: the game hands out formation slots to units by id, each taking the free slot nearest
/// where it stands. True when that gives every unit a slot within `dev` of its own point, and the
/// next free slot is at least `margin` farther (units move a little before the game reads it).
fn own_slots(
    set: &[(u32, (f32, f32))],
    line: &[(f32, f32)],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    dev: f32,
    margin: f32,
) -> bool {
    let slots = line_slots(line);
    if slots.len() != set.len() {
        return false;
    }
    let mut free: Vec<usize> = (0..slots.len()).collect();
    let mut units: Vec<(u32, (f32, f32))> = set.to_vec();
    units.sort_by_key(|(id, _)| *id);
    for (id, point) in units {
        let Some(at) = position(id) else {
            return false;
        };
        let mut ranked: Vec<(f32, usize)> = free
            .iter()
            .map(|&i| (dist2(at, slots[i]).sqrt(), i))
            .collect();
        ranked.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let Some(&(best_d, best)) = ranked.first() else {
            return false;
        };
        if dist2(slots[best], point) > dev * dev
            || ranked.get(1).is_some_and(|(d, _)| d - best_d < margin)
        {
            return false;
        }
        free.retain(|&i| i != best);
    }
    true
}

/// Economy: training, rallies, builds, research, production repeat, and other orders to no unit.
/// A few commands a minute; with `apmeco` they go before everything else.
fn is_econ(command: &SimCommand) -> bool {
    matches!(
        command,
        SimCommand::Train { .. }
            | SimCommand::SetRally { .. }
            | SimCommand::Research { .. }
            | SimCommand::Build { .. }
            | SimCommand::AdjustProductionRepeat { .. }
    ) || command_units(command).is_empty()
}

/// What an economy order is for: one waiting order per key.
fn econ_key(command: &SimCommand) -> Option<String> {
    match command {
        SimCommand::Train { building, unit } => Some(format!("train {building} {unit:?}")),
        SimCommand::SetRally {
            building, kind, ..
        } => Some(format!("rally {building} {kind:?}")),
        SimCommand::Research { building, upgrade } => Some(format!("research {building} {upgrade:?}")),
        SimCommand::Build {
            building,
            tile_x,
            tile_y,
            ..
        } => Some(format!("build {building:?} {tile_x} {tile_y}")),
        SimCommand::AdjustProductionRepeat {
            buildings, unit, ..
        } => Some(format!("repeat {buildings:?} {unit:?}")),
        SimCommand::PointTanks {
            units,
            queued: false,
            ..
        } => Some(format!("point {units:?}")),
        _ => None,
    }
}

fn units_of_movement(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

fn kind_name(command: &SimCommand) -> String {
    let debug = format!("{command:?}");
    debug
        .split(|c: char| !c.is_alphanumeric())
        .next()
        .unwrap_or("")
        .to_string()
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

/// Two non-queued moves (or attack-moves) to points at most `near` apart (exactly the same point
/// when `near` is 0).
fn same_order(a: &SimCommand, b: &SimCommand, near: f32) -> bool {
    let close = |ax: f32, ay: f32, bx: f32, by: f32| {
        (ax.to_bits() == bx.to_bits() && ay.to_bits() == by.to_bits())
            || (near > 0.0 && dist2((ax, ay), (bx, by)) <= near * near)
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
