//! Jeff's AI V1.1 (`apmcap`, testing, off): an APM cap on Jeff's commands, applied where the
//! controller hands them to the game, so his decisions are untouched: at most
//! `CAP_APM * CAP_WINDOW_SECONDS / 60` commands in any `CAP_WINDOW_SECONDS`, i.e. 22 in any 5 s,
//! AlphaStar's final limit (264 APM; was 33 in any 10 s = 200 until 2026-12-14). Commands over the
//! cap wait and go out on the first tick with room. Jeff's own copy of Jeffs Cult's queue
//! (`apm_queue` on the Cult branch), kept separate on purpose.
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
const CAP_APM: u32 = 264;
const CAP_WINDOW_SECONDS: u32 = 5;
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
/// The game takes up to this many points in a formation line.
const MAX_LINE_POINTS: usize = 128;
/// `apmpad`: a padded line needs up to two points a unit, less one.
const PAD_UNITS: usize = (MAX_LINE_POINTS + 1) / 2;
/// `apmpad`: a padded line's slot lands within this of its point (float error, 0.7 px seen).
const PAD_SLOT_PX: f32 = 1.0;
/// `apmpad`: a slot at least this far inside its tile lands in the same tile in the game's sums.
const PAD_EDGE_PX: f32 = 0.05;

#[derive(Debug)]
struct Queued {
    at: u32,
    /// Bench log only: when Jeff last gave this order (`at` keeps the oldest wait it took over).
    fresh: u32,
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
    /// `apmhold`: own unit -> where it stood when its last command, an unqueued Hold, went out.
    hold_at: BTreeMap<u32, (f32, f32)>,
    /// `apmwalk`: own units walking at the last observation.
    moving: BTreeSet<u32>,
    /// `apmtile`: own Riflemen, machine gunners and Panzerfausts at the last observation.
    infantry: BTreeSet<u32>,
    /// `apmwalk`/`apmthere`: own units in a fight at the last observation (in weapon range + 2
    /// tiles of an armed enemy, or hit in the last 3 s): their orders are never kept back.
    fighting: BTreeSet<u32>,
    /// `apmadopt`: own unit -> its adopted line, the order Jeff gave it, and the point the game's
    /// slot assignment gave it instead (another unit's of the same kind in that line).
    adopted: BTreeMap<u32, (u64, Sig, (f32, f32))>,
    adopt_seq: u64,
    /// `apmadopt`: the line `group` just built, when the game hands its slots out differently from
    /// Jeff's points: each moved unit, the order Jeff gave it and the point it gets.
    adopting: Vec<(u32, Sig, (f32, f32))>,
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

/// `apmwin` (s, default `CAP_WINDOW_SECONDS`): the rolling window the cap counts over. With
/// `apm`, at most `apm * apmwin / 60` commands go out in any `apmwin` seconds; apm=200,apmwin=10
/// replays the old 200 cap (33 in any 10 s).
fn window_secs() -> u32 {
    param("apmwin", CAP_WINDOW_SECONDS as f32).max(1.0) as u32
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
            self.enqueue(tick, command, frame.as_ref());
        }
        let window_ticks = window_secs() * TICK_HZ;
        while self.sent.front().is_some_and(|t| t + window_ticks <= tick) {
            self.sent.pop_front();
        }
        // Bench only (`apmfrom`/`apmto`, minutes): the cap holds only inside that stretch of the
        // game, to find where the cap costs games. Unset = always capped.
        let minute = tick as f32 / (60 * TICK_HZ) as f32;
        let capped = minute >= param("apmfrom", 0.0) && minute < param("apmto", f32::MAX);
        let apm = if capped { param("apm", CAP_APM as f32) } else { 100_000.0 };
        let allowed = (apm.max(6.0) as u32 * window_secs() / 60) as usize;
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

    /// `apmroom` (APM): the last window plus everything waiting still fits under this rate, so the
    /// orders go out exactly as Jeff gave them (no repeat drop, no merging, decision order). The
    /// filters exist to save budget; while there is budget to spare they only change the game.
    fn spare(&self, tick: u32) -> bool {
        let room = param("apmroom", 0.0);
        if room <= 0.0 {
            return false;
        }
        let window_ticks = window_secs() * TICK_HZ;
        let used = self.sent.iter().filter(|t| *t + window_ticks > tick).count();
        let slots = (room * window_secs() as f32 / 60.0) as usize;
        used + self.queue.len() < slots
    }

    /// Bench log only: the tier a dropped order would have had (9: no frame to judge it).
    fn drop_tier(&self, command: &SimCommand, tick: u32, frame: Option<&AiFrame>) -> usize {
        if self.log.is_none() {
            return 9;
        }
        frame.map_or(9, |frame| {
            let view = View {
                frame,
                tick,
                tile: frame.map().tile_size as f32,
            };
            self.tier(command, &view)
        })
    }

    fn enqueue(&mut self, tick: u32, mut command: SimCommand, frame: Option<&AiFrame>) {
        let mut at = tick;
        if !self.adopted.is_empty() {
            command = self.adopt_translate(tick, command);
        }
        if self.spare(tick) {
            self.dropped = None;
            self.seq += 1;
            self.queue.push_back(Queued {
                at,
                fresh: tick,
                seq: self.seq,
                command,
            });
            return;
        }
        // `apmrally`: Jeff sets the same rally again every few seconds; the game keeps it.
        if param("apmrally", 0.0) > 0.0 {
            if let SimCommand::SetRally { building, .. } = &command {
                if self.rallies.get(building) == Some(&format!("{command:?}")) {
                    let key = econ_key(&command);
                    self.queue.retain(|q| econ_key(&q.command) != key);
                    if let Some(log) = self.log.as_mut() {
                        use std::io::Write as _;
                        let _ = writeln!(log, "R {tick} SetRally 3 rally");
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
                waiting.fresh = tick;
                return;
            }
        }
        // `apmcast` (on; apmcast=0 turns it off): Jeff decides a cast again every 1.5 s while the game still shows the charge
        // ready (in 312 capped games of 2026-12-13 a waiting Smoke was cast up to 11 times in 9 s),
        // so a newer cast by the same units with the same ability takes the waiting one's place,
        // keeping its wait. Casts given in one decision all stay.
        if param("apmcast", 1.0) > 0.0 {
            if let SimCommand::UseAbility { units, ability, .. } = &command {
                let (units, ability) = (units.clone(), *ability);
                if let Some(waiting) = self.queue.iter_mut().find(|q| {
                    q.at < tick
                        && matches!(
                            &q.command,
                            SimCommand::UseAbility { units: u, ability: a, .. }
                                if *u == units && *a == ability
                        )
                }) {
                    waiting.command = command;
                    waiting.fresh = tick;
                    return;
                }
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
                let tier = self.drop_tier(&command, tick, frame);
                if let Some(log) = self.log.as_mut() {
                    use std::io::Write as _;
                    let _ = writeln!(log, "R {tick} {} {tier} follow", kind_name(&command));
                }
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
            let recent = sup > 0.0
                && self.same_recent(&command, tick, sup, param("apmref", 10.0) * TICK_HZ as f32);
            let repeat = recent || self.kept(&command);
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
                let tier = self.drop_tier(&command, tick, frame);
                let rule = if recent { "recent" } else { "kept" };
                let walking = units.iter().filter(|id| self.moving.contains(id)).count();
                let fighting = units.iter().filter(|id| self.fighting.contains(id)).count();
                if let Some(log) = self.log.as_mut() {
                    use std::io::Write as _;
                    let _ = writeln!(
                        log,
                        "R {tick} {} {tier} {rule} {} {walking} {fighting}",
                        kind_name(&command),
                        units.len()
                    );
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
                queued.fresh = tick;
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
            fresh: tick,
            seq: self.seq,
            command,
        });
    }

    fn observe(&mut self, frame: &AiFrame, tick: u32) {
        self.observed = Some(tick);
        self.tile = frame.map().tile_size as f32;
        let mut seen = BTreeSet::new();
        self.tanks.clear();
        self.infantry.clear();
        for unit in frame.owned().iter().filter(|e| e.kind.is_unit()) {
            seen.insert(unit.id);
            if unit.kind == EntityKind::Tank {
                self.tanks.insert(unit.id);
            }
            if matches!(
                unit.kind,
                EntityKind::Rifleman | EntityKind::MachineGunner | EntityKind::Panzerfaust
            ) {
                self.infantry.insert(unit.id);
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
        self.hold_at.retain(|id, _| seen.contains(id));
        // `apmadopt`: a dead unit leaves its adopted point empty, so its whole line goes back to
        // Jeff's own points.
        let dead: BTreeSet<u64> = self
            .adopted
            .iter()
            .filter(|(id, _)| !seen.contains(id))
            .map(|(_, (line, _, _))| *line)
            .collect();
        if !dead.is_empty() {
            self.adopted.retain(|_, (line, _, _)| !dead.contains(line));
        }
        for enemy in frame.visible_enemies().iter().filter(|e| armed(e)) {
            self.contacts.insert(enemy.id, (enemy.position, tick));
        }
        if param("apmwalk", 0.0) > 0.0
            || param("apmthere", 0.0) > 0.0
            || param("apmtile", 0.0) > 0.0
        {
            let tile = self.tile;
            let enemies: Vec<&AiEntity> =
                frame.visible_enemies().iter().filter(|e| armed(e)).collect();
            self.moving.clear();
            self.fighting.clear();
            for unit in frame.owned().iter().filter(|e| e.kind.is_unit()) {
                if unit.state == crate::sdk::AiEntityState::Move {
                    self.moving.insert(unit.id);
                }
                let hit = self
                    .hp
                    .get(&unit.id)
                    .and_then(|(_, hit)| *hit)
                    .is_some_and(|at| tick.saturating_sub(at) <= HIT_RECENT_TICKS);
                let range = rts_rules::balance::unit_stats(unit.kind)
                    .map_or(1.0, |s| s.range_tiles.max(1.0));
                let reach = (range + COMBAT_MARGIN_TILES) * tile;
                if hit
                    || enemies
                        .iter()
                        .any(|e| dist2(e.position, unit.position) <= reach * reach)
                {
                    self.fighting.insert(unit.id);
                }
            }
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
        // Bench only, both off by default.
        // `apmostale` (s): an order away from every fight (tier 2), not to a Tank, that Jeff has
        // not given again for this long is dropped instead of going out late; its queued
        // followers (the Hold after a Move) go with it.
        // `apmpoint` (tier): turret aims to Tanks of this tier and up (1 joining or elsewhere,
        // 2 elsewhere only) are not sent.
        let own_stale = (param("apmostale", 0.0).max(0.0) * TICK_HZ as f32) as u32;
        let point_from = param("apmpoint", 0.0).max(0.0) as usize;
        if own_stale > 0 || point_from > 0 {
            let mut gone: Vec<(usize, &'static str)> = Vec::new();
            let mut dropped_units: BTreeSet<u32> = BTreeSet::new();
            for (i, q) in self.queue.iter().enumerate() {
                let units = command_units(&q.command);
                let aim = matches!(q.command, SimCommand::PointTanks { .. });
                if aim && point_from > 0 && self.tier(&q.command, view) >= point_from {
                    gone.push((i, "point"));
                } else if own_stale > 0
                    && replacing_units(&q.command).is_none()
                    && !units.is_empty()
                    && units.iter().all(|id| dropped_units.contains(id))
                {
                    gone.push((i, "follow"));
                } else if own_stale > 0
                    && !aim
                    && units_of_movement(&q.command).is_some()
                    && tick.saturating_sub(q.fresh) > own_stale
                    && !units.iter().any(|id| self.tanks.contains(id))
                    && self.tier(&q.command, view) >= 2
                {
                    dropped_units.extend(units.iter().copied());
                    gone.push((i, "ostale"));
                }
            }
            for (i, rule) in gone.into_iter().rev() {
                if let Some(q) = self.queue.remove(i) {
                    if let Some(log) = self.log.as_mut() {
                        use std::io::Write as _;
                        let _ = writeln!(
                            log,
                            "X {tick} {} {} {rule}",
                            kind_name(&q.command),
                            tick.saturating_sub(q.fresh)
                        );
                    }
                }
            }
        }
        let econ_first = param("apmeco", 0.0) > 0.0;
        let fight_floor = param("apmfloor", 0.0) > 0.0;
        let group = param("apmgroup", 0.0) > 0.0;
        let tank_first = param("apmtank", 0.0) > 0.0;
        // `apmttier` (with `apmtank`): 1 = Tank orders go out by their own tier (fight now, joining,
        // other) instead of first come; 2 = also only Tank orders fighting now or joining jump the
        // queue, the rest wait with the other army orders.
        let tank_tier = param("apmttier", 0.0).max(0.0) as usize;
        // `apmifight` (with `apmtank`): infantry orders no longer wait behind every Tank order.
        // 1 = infantry orders fighting now go right after Tank orders fighting now (before Tank
        // orders joining or elsewhere), and abilities (Panzerfaust shots, smoke) before economy;
        // 2 = also infantry orders joining go right after Tank orders joining.
        let inf_fight = param("apmifight", 0.0).max(0.0) as usize;
        // `apmtres` (with `apmtank`): while Jeff has a Tank, orders outside the economy and Tank
        // classes leave this many slots of the window free, so a Tank order rarely waits for room.
        let tank_res = if tank_first && !self.tanks.is_empty() {
            param("apmtres", 0.0).max(0.0) as usize
        } else {
            0
        };
        // `apmage` (s): how long an order waits before it moves up a tier (default `AGING_TICKS`).
        let aging = (param("apmage", (AGING_TICKS / TICK_HZ) as f32).max(0.5) * TICK_HZ as f32) as u32;
        let forget = param("apmforget", 0.0) > 0.0;
        // `apmcast`: casts (Jeff's are the Scout Car's Smoke) go out with the Tank orders fighting
        // now instead of waiting behind every Tank and economy order (p50 9 s, p90 26 s).
        let cast_first = param("apmcast", 1.0) > 0.0;
        let aim_first = param("apmaim", 0.0).max(0.0) as usize;
        let has_tank =|command: &SimCommand, view: &View<'_>| {
            command_units(command).iter().any(|id| {
                view.frame
                    .owned()
                    .iter()
                    .any(|e| e.id == *id && e.kind == EntityKind::Tank)
            })
        };
        // `apmpf` (with `apmtank`, testing, off): orders naming a Panzerfaust go out with the Tank
        // orders, by the same tiers: the pack screens the Tanks, and at 16 per 5 s its orders waited
        // p50 5 s (11 s in a decisive Classic fight) behind every Tank order.
        let pf_first = param("apmpf", 0.0) > 0.0;
        let has_pf = |command: &SimCommand, view: &View<'_>| {
            command_units(command).iter().any(|id| {
                view.frame
                    .owned()
                    .iter()
                    .any(|e| e.id == *id && e.kind == EntityKind::Panzerfaust)
            })
        };
        // `apmroom`: everything waiting fits, so it goes out in Jeff's order, ungrouped.
        let plain = param("apmroom", 0.0) > 0.0
            && self.sent.len() + self.queue.len()
                <= (param("apmroom", 0.0) * window_secs() as f32 / 60.0) as usize;
        // Bench only (`apmfree`): one class of orders goes out past the cap and does not count
        // against it, to find which waits cost games. 1 fight now, 2 fight now and joining, 3 every
        // army order (base tier 0-2), 4 orders to Tanks.
        let free = param("apmfree", 0.0).max(0.0) as usize;
        let exempt = |base: usize, tank: bool| match free {
            1 => base == 0,
            2 => base <= 1,
            3 => base <= 2,
            4 => tank,
            _ => false,
        };
        // `apmpace` (own tier, 0 = off): army orders of this own tier and below (1 = joining and
        // elsewhere, 2 = elsewhere only), outside the economy, Tank and cast classes, go out only
        // while the last `apmpsec` seconds (default 1) hold fewer sends than that stretch's share of
        // the window (rounded up), so a burst of them cannot fill the window just before a fight.
        // `apmjres` (slots, 0 = off): while the fight reserve holds, every order below the fight
        // tier (infantry joining, other army, repeats) also leaves this many slots of the window
        // free. Without it orders to units walking to a fight may take the last slot, and a burst
        // of them just before contact left the fight's own orders waiting up to 4.4 s.
        let join_res = if reserve.0 > 0 || reserve.1 > 0 {
            param("apmjres", 0.0).max(0.0) as usize
        } else {
            0
        };
        let pace_from = param("apmpace", 0.0).max(0.0) as usize;
        let pace_ticks = (param("apmpsec", 1.0).max(0.1) * TICK_HZ as f32) as u32;
        let pace_cap = ((allowed * pace_ticks as usize) as f32
            / (window_secs() * TICK_HZ).max(1) as f32)
            .ceil() as usize;
        while !self.queue.is_empty() {
            let full = self.sent.len() >= allowed;
            if full && free == 0 {
                break;
            }
            let left = allowed.saturating_sub(self.sent.len());
            let recent = if pace_from > 0 {
                self.sent
                    .iter()
                    .rev()
                    .take_while(|t| **t + pace_ticks > tick)
                    .count()
            } else {
                0
            };
            let mut best_free = false;
            let mut best: Option<(usize, usize, u32, u64, usize)> = None;
            // Bench log only: the picked order's own tier before waiting moved it up.
            let mut best_base = 9usize;
            let mut earlier: BTreeSet<u32> = BTreeSet::new();
            if plain {
                best = self.queue.front().map(|q| (0, 0, q.at, q.seq, 0));
            }
            for (i, q) in self.queue.iter().enumerate().filter(|_| !plain) {
                let units = command_units(&q.command);
                // A unit's orders go out in the order they were given.
                let blocked = units.iter().any(|id| earlier.contains(id));
                earlier.extend(units.iter().copied());
                if blocked {
                    continue;
                }
                let aged = (tick.saturating_sub(q.at) / aging) as usize;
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
                // `apmifight` spaces the Tank tiers out (0, 2, 4) so infantry fits between them.
                let ability = matches!(
                    q.command,
                    SimCommand::UseAbility { .. } | SimCommand::ArtilleryFire { .. }
                );
                let (order, sub) = if inf_fight > 0 && tank_first && ability {
                    (0, 0)
                } else if cast_first && ability {
                    (1, 0)
                } else if econ_first && is_econ(&q.command) {
                    (0, usize::from(inf_fight > 0 && tank_first))
                } else if tank_first
                    && base <= if tank_tier >= 2 { 1 } else { 2 }
                    && (has_tank(&q.command, view) || (pf_first && has_pf(&q.command, view)))
                {
                    let sub = match (tank_tier, inf_fight) {
                        (0, _) => 0,
                        (_, 0) => base,
                        _ => 2 * base,
                    };
                    // Bench only, `apmaim` (with `apmttier`, off by default): turret aims are the
                    // Tank orders that wait longest, and leaving them out costs Tanks. 1 = aims go
                    // ahead of every other Tank order; 2 = ahead of Tank orders of their own tier.
                    let sub = if aim_first > 0 && tank_tier > 0 && inf_fight == 0 {
                        let aim = matches!(q.command, SimCommand::PointTanks { .. });
                        match (aim_first, aim) {
                            (1, true) => 0,
                            (1, false) => base + 1,
                            (_, true) => 2 * base,
                            (_, false) => 2 * base + 1,
                        }
                    } else {
                        sub
                    };
                    (1, sub)
                } else if tank_first && base < inf_fight.min(2) {
                    (1, 2 * base + 1)
                } else {
                    let floor = usize::from(fight_floor && base > 0);
                    (1 + usize::from(tank_first) + base.saturating_sub(aged).max(floor), 0)
                };
                // The fight reserve judges the order's own tier (economy and Tanks as fights).
                let tier = order
                    .saturating_sub(1)
                    .saturating_sub(usize::from(tank_first && order > 1));
                let is_free = free > 0 && exempt(base, free == 4 && has_tank(&q.command, view));
                if full && !is_free {
                    continue;
                }
                // `apmpace`: with `apmtank`, order 2 and up is the army outside the Tank class.
                if pace_from > 0 && base >= pace_from && order >= 2 && recent >= pace_cap {
                    continue;
                }
                if (full
                    || (room(tier, left, reserve)
                        && (tier == 0 || left > join_res)
                        && (order < 2 || left > tank_res)))
                    && best.is_none_or(|b| (order, sub, q.at, q.seq) < (b.0, b.1, b.2, b.3))
                {
                    best = Some((order, sub, q.at, q.seq, i));
                    best_base = base;
                    best_free = is_free;
                }
            }
            let Some((picked_tier, _, picked_at, _, pick)) = best else {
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
            if group && !plain {
                q.command = self.group(q.command, view, &mut intents);
            }
            if !self.adopting.is_empty() {
                let moved = std::mem::take(&mut self.adopting);
                self.adopt_register(tick, moved);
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
            if param("apmhold", 0.0) > 0.0 {
                // `apmhold`: a unit holds only while an unqueued Hold was the last thing it got.
                let hold = matches!(q.command, SimCommand::HoldPosition { queued: false, .. });
                for id in command_units(&q.command) {
                    match self.pos.get(id) {
                        Some(at) if hold => {
                            self.hold_at.insert(*id, *at);
                        }
                        _ => {
                            self.hold_at.remove(id);
                        }
                    }
                }
            }
            if let SimCommand::SetRally { building, .. } = &q.command {
                self.rallies.insert(*building, format!("{:?}", q.command));
            }
            if !best_free {
                self.sent.push_back(tick);
            }
            // Bench log: ... own wait (since Jeff last gave it), Tank (0/1), free slots before it,
            // hot (0/1).
            let tank = self.log.is_some() && has_tank(&q.command, view);
            let hot = self.hot;
            if let Some(log) = self.log.as_mut() {
                use std::io::Write as _;
                let _ = writeln!(
                    log,
                    "S {tick} {} {picked_tier} {} {} {best_base} {} {} {left} {}",
                    kind_name(&q.command),
                    tick.saturating_sub(picked_at),
                    command_units(&q.command).len(),
                    tick.saturating_sub(q.fresh),
                    u8::from(tank),
                    u8::from(hot)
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
            // `apmaimgrp` (tiles, bench, off): turret aims to points within that distance share one
            // command. The game turns every Tank of one aim to the same facing (from the Tanks'
            // centre to the point), a few degrees off each Tank's own aim when they stand close.
            (
                SimCommand::PointTanks {
                    x: ax,
                    y: ay,
                    queued: a,
                    ..
                },
                SimCommand::PointTanks {
                    x: bx,
                    y: by,
                    queued: b,
                    ..
                },
            ) => {
                let aim = param("apmaimgrp", 0.0).max(0.0) * tile;
                aim > 0.0 && a == b && dist2((*ax, *ay), (*bx, *by)) <= aim * aim
            }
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
        // `apmpad` (testing, off): the line runs through every unit's own point, each gap bent out
        // to one path length, so the game's evenly spaced slots land on the points however they
        // lie (up to `PAD_UNITS`); only the game's own slot assignment must still give every unit
        // its own point. 1: infantry; 2: also Tanks and Scout Cars, in lines of their own. Without
        // it a line needs its points already nearly evenly spaced along it, and in the 10 traced
        // games of 2026-12-05 about a seventh of Jeff's commands could have shared such lines.
        // A lone vehicle's move keeps its exact point where a line's goes to the tile centre, so
        // only 1 sends every unit where its own move would.
        let pad = param("apmpad", 0.0);
        let class = |id: u32| {
            owned(id).and_then(|e| match e.kind {
                EntityKind::Rifleman | EntityKind::Panzerfaust | EntityKind::MachineGunner => {
                    Some(0)
                }
                EntityKind::Tank | EntityKind::ScoutCar if pad >= 2.0 => Some(1),
                _ => None,
            })
        };
        let infantry = |id: u32| class(id).is_some();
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
                    let joins = if pad > 0.0 {
                        class(unit) == class(lead_unit)
                    } else {
                        !exact || owned(unit).map(|e| e.kind) == lead_kind
                    };
                    if joins {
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
        let bounds = (
            view.frame.map().width as f32 * tile - 1.0,
            view.frame.map().height as f32 * tile - 1.0,
        );
        let spacing = |set: &[(u32, (f32, f32))]| {
            set.iter()
                .filter_map(|(id, _)| owned(*id))
                .map(|e| {
                    let radius = rts_rules::balance::unit_stats(e.kind)
                        .map_or(0.0, |s| s.radius)
                        .max(rts_rules::balance::unit_placement_radius(e.kind));
                    (2.0 * radius + 0.25 * tile).max(tile)
                })
                .fold(tile, f32::max)
        };
        // The game sends each unit to the tile its point is in, as for a one-unit move: so every
        // slot in its point's tile (`padded_line`), and one point per tile (a line hands each unit
        // a tile of its own).
        let padded =
            |set: &[(u32, (f32, f32))]| padded_line(set, spacing(set), bounds, PAD_SLOT_PX, tile);
        let own_tiles = |set: &[(u32, (f32, f32))]| {
            let mut tiles = BTreeSet::new();
            set.iter().all(|(_, p)| {
                tiles.insert(((p.0 / tile).floor() as i64, (p.1 / tile).floor() as i64))
            })
        };
        // `apmadopt` (testing, off): in an unqueued line of one unit kind the game may hand the
        // points out its own way (by id, nearest free point) as long as no unit walks more than
        // `apmaslack` tiles (2) farther than to its own point; the queue then keeps each moved unit
        // on the point it got (`adopt_translate`) instead of ordering it back.
        let adopt = param("apmadopt", 0.0) > 0.0 && pad > 0.0 && !queued;
        let slack = param("apmaslack", 2.0).max(0.0) * tile;
        let one_kind = |set: &[(u32, (f32, f32))]| {
            let kind = owned(set[0].0).map(|e| e.kind);
            kind.is_some() && set.iter().all(|(id, _)| owned(*id).map(|e| e.kind) == kind)
        };
        let fair = |set: &[(u32, (f32, f32))], picks: &[usize]| {
            set.iter().zip(picks).all(|((id, own), pick)| {
                position(*id).is_some_and(|at| {
                    dist2(at, set[*pick].1).sqrt() <= dist2(at, *own).sqrt() + slack
                })
            })
        };
        let adoptable = |set: &[(u32, (f32, f32))]| {
            adopt
                && one_kind(set)
                && game_picks(set, position, margin).is_some_and(|picks| fair(set, &picks))
        };
        let fits = |set: &[(u32, (f32, f32))]| {
            if pad > 0.0 {
                own_tiles(set)
                    && padded(set).is_some_and(|(_, slots)| {
                        own_slots_at(set, &slots, position, PAD_SLOT_PX, margin) || adoptable(set)
                    })
            } else {
                let points: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
                formation_line(&points, gap, dev)
                    .is_some_and(|line| !own || own_slots(set, &line, position, dev, margin))
            }
        };
        let most = if pad > 0.0 { PAD_UNITS } else { MAX_GROUP_UNITS };
        let mut set: Vec<(u32, (f32, f32))> = vec![(lead_unit, start)];
        let mut chosen: BTreeSet<u64> = BTreeSet::new();
        for (seq, unit, point) in candidates {
            if set.len() >= most {
                break;
            }
            if set.iter().any(|(u, _)| *u == unit)
                || (pad <= 0.0 && !set.iter().any(|(_, p)| dist2(*p, point) <= link * link))
            {
                continue;
            }
            set.push((unit, point));
            if fits(&set) {
                chosen.insert(seq);
            } else {
                set.pop();
            }
        }
        if chosen.is_empty() {
            return command;
        }
        let line = if pad > 0.0 {
            padded(&set).map(|(line, _)| line)
        } else {
            let points: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
            formation_line(&points, gap, dev)
        };
        let Some(line) = line else {
            return command;
        };
        self.queue.retain(|q| !chosen.contains(&q.seq));
        let order = |point: (f32, f32)| {
            if attack_move {
                Sig::AttackMove(point.0, point.1)
            } else {
                Sig::Move(point.0, point.1)
            }
        };
        // Each unit's repeat record is the point it really gets.
        let picks = adopt
            .then(|| game_picks(&set, position, margin))
            .flatten()
            .unwrap_or_else(|| (0..set.len()).collect());
        for (i, (unit, point)) in set.iter().enumerate() {
            let gets = set[picks[i]].1;
            intents.push((*unit, order(gets)));
            if picks[i] != i {
                self.adopting.push((*unit, order(*point), gets));
            }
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

    /// `apmadopt`: units the game sent to another unit's point of their line keep the order Jeff
    /// gave them as theirs; a unit that already stood on an adopted point keeps Jeff's first order,
    /// and its old line joins the new one (one break then frees them all).
    fn adopt_register(&mut self, tick: u32, moved: Vec<(u32, Sig, (f32, f32))>) {
        self.adopt_seq += 1;
        let line = self.adopt_seq;
        let old: BTreeSet<u64> = moved
            .iter()
            .filter_map(|(id, _, _)| self.adopted.get(id).map(|(l, _, _)| *l))
            .collect();
        for entry in self.adopted.values_mut() {
            if old.contains(&entry.0) {
                entry.0 = line;
            }
        }
        let count = moved.len();
        for (id, asked, gets) in moved {
            let asked = match (self.adopted.get(&id), asked) {
                (Some((_, first, was)), Sig::Move(x, y) | Sig::AttackMove(x, y))
                    if dist2(*was, (x, y)) <= 1.0 =>
                {
                    *first
                }
                _ => asked,
            };
            self.adopted.insert(id, (line, asked, gets));
        }
        if let Some(log) = self.log.as_mut() {
            use std::io::Write as _;
            let _ = writeln!(log, "J {tick} {count}");
        }
    }

    /// `apmadopt`: Jeff's order to a unit on an adopted point, the same as the one it was adopted
    /// from (within `apmatol` tiles, 1), goes to the point the unit got instead, so the queue's
    /// repeat tests see it as the order the unit already has. An order sending one of the line's
    /// units somewhere else frees the whole line (every unit gets Jeff's own point again); holds,
    /// attacks on a unit and other orders without a place keep it.
    fn adopt_translate(&mut self, tick: u32, mut command: SimCommand) -> SimCommand {
        let Some(units) = relocating_units(&command).map(<[u32]>::to_vec) else {
            return command;
        };
        let tol = param("apmatol", 1.0).max(0.0) * self.tile;
        if let (Some(asked), [unit]) = (sig(&command), units.as_slice()) {
            if let Some((_, first, gets)) = self.adopted.get(unit).copied() {
                if same_sig(first, asked, tol) {
                    if let SimCommand::Move { x, y, .. } | SimCommand::AttackMove { x, y, .. } =
                        &mut command
                    {
                        (*x, *y) = gets;
                    }
                    if let Some(log) = self.log.as_mut() {
                        use std::io::Write as _;
                        let _ = writeln!(log, "T {tick} {}", kind_name(&command));
                    }
                    return command;
                }
            }
        }
        let lines: BTreeSet<u64> = units
            .iter()
            .filter_map(|id| self.adopted.get(id).map(|(l, _, _)| *l))
            .collect();
        if !lines.is_empty() {
            let before = self.adopted.len();
            self.adopted.retain(|_, (l, _, _)| !lines.contains(l));
            if let Some(log) = self.log.as_mut() {
                use std::io::Write as _;
                let _ = writeln!(log, "B {tick} {}", before - self.adopted.len());
            }
        }
        command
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

    /// Every unit of an unqueued order already does it, however long ago it was sent (the queue's
    /// own repeat test looks back only `apmref` seconds, so a unit walking a long way, or standing
    /// on its post, got the same order again every 10 s; Jeffs Cult re-orders a unit only when its
    /// order changes):
    /// - `apmhold`: a Hold to a unit whose last command was an unqueued Hold and which has not
    ///   moved half a tile since;
    /// - `apmthere` (tiles): a move or attack-move like the unit's last one (points within that
    ///   distance) to a point it stands within that distance of;
    /// - `apmwalk` (tiles): a move or attack-move like the unit's last one to a unit still walking,
    ///   points within `apmwrel` (0.5) of its distance to the old point, at least `apmwalk` tiles,
    ///   at most `apmwcap` (10).
    ///
    /// Units in a fight always get their moves.
    fn kept(&self, command: &SimCommand) -> bool {
        let (Some(sig), Some(units)) = (sig(command), replacing_units(command)) else {
            return false;
        };
        let hold = param("apmhold", 0.0) > 0.0;
        let there = param("apmthere", 0.0).max(0.0) * self.tile;
        let walk = param("apmwalk", 0.0).max(0.0) * self.tile;
        // `apmtile` (bench, off): one Rifleman, gun or Panzerfaust sent the same move or
        // attack-move into the same tile as its last one already has that goal: the game puts an
        // infantry unit's goal on the centre of the tile clicked, so the re-send only restarts its
        // path. 1: not to units in a fight; 2: to them too.
        let same_tile = param("apmtile", 0.0);
        if same_tile > 0.0 && units.len() == 1 && self.infantry.contains(&units[0]) {
            let id = units[0];
            let cell = |x: f32, y: f32| ((x / self.tile).floor(), (y / self.tile).floor());
            let same = self.last_sent.get(&id).is_some_and(|(_, last)| match (*last, sig) {
                (Sig::Move(ox, oy), Sig::Move(nx, ny))
                | (Sig::AttackMove(ox, oy), Sig::AttackMove(nx, ny)) => {
                    cell(ox, oy) == cell(nx, ny)
                }
                _ => false,
            });
            if same && (same_tile >= 2.0 || !self.fighting.contains(&id)) {
                return true;
            }
        }
        if units.is_empty() || !hold && there <= 0.0 && walk <= 0.0 {
            return false;
        }
        let rel = param("apmwrel", 0.5).max(0.0);
        let cap = param("apmwcap", 10.0).max(0.0) * self.tile;
        let still = 0.5 * self.tile;
        units.iter().all(|id| {
            let (Some((_, last)), Some(at)) = (self.last_sent.get(id), self.pos.get(id)) else {
                return false;
            };
            match (*last, sig) {
                (Sig::Hold, Sig::Hold) => {
                    hold && self
                        .hold_at
                        .get(id)
                        .is_some_and(|held| dist2(*held, *at) <= still * still)
                }
                (Sig::Move(ox, oy), Sig::Move(nx, ny))
                | (Sig::AttackMove(ox, oy), Sig::AttackMove(nx, ny)) => {
                    if self.fighting.contains(id) {
                        return false;
                    }
                    let jump2 = dist2((ox, oy), (nx, ny));
                    if there > 0.0
                        && jump2 <= there * there
                        && dist2(*at, (nx, ny)) <= there * there
                    {
                        return true;
                    }
                    if walk <= 0.0 || !self.moving.contains(id) {
                        return false;
                    }
                    let tol = (rel * dist2(*at, (ox, oy)).sqrt()).max(walk).min(cap.max(walk));
                    jump2 <= tol * tol
                }
                _ => false,
            }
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

/// `apmadopt`: the units an unqueued order sends to a place of its own (a move, a line, work).
fn relocating_units(command: &SimCommand) -> Option<&[u32]> {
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
        | SimCommand::FormationMove {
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
        | SimCommand::VectorField { units, .. } => Some(units),
        _ => None,
    }
}

/// `apmadopt`: the point (index into `set`) the game gives each unit of `set` in a line whose slots
/// are the set's own points: by id, each unit takes the free point nearest where it stands (ties by
/// slot order, here the set's). None when a unit's pick is not `margin` nearer than its next (it
/// moves a little before the game reads it) or a unit is unknown.
fn game_picks(
    set: &[(u32, (f32, f32))],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    margin: f32,
) -> Option<Vec<usize>> {
    let mut order: Vec<usize> = (0..set.len()).collect();
    order.sort_by_key(|&i| set[i].0);
    let mut free: Vec<usize> = (0..set.len()).collect();
    let mut picks = vec![0; set.len()];
    for i in order {
        let at = position(set[i].0)?;
        let mut ranked: Vec<(f32, usize)> = free
            .iter()
            .map(|&j| (dist2(at, set[j].1).sqrt(), j))
            .collect();
        ranked.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let &(best_d, best) = ranked.first()?;
        if ranked.get(1).is_some_and(|(d, _)| d - best_d < margin) {
            return None;
        }
        picks[i] = best;
        free.retain(|&j| j != best);
    }
    Some(picks)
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

/// `apmpad`: a line through every point of `set` (nearest-neighbour order, from the point farthest
/// from their middle), each gap bent out at its middle to one path length (the longest gap, at least
/// `spacing`), and the game's slots on it: evenly spaced by path length, so one on every point.
/// None when a bend would leave the map (the game would move it) or a slot misses its point by
/// more than `dev`.
fn padded_line(
    set: &[(u32, (f32, f32))],
    spacing: f32,
    bounds: (f32, f32),
    dev: f32,
    tile: f32,
) -> Option<(Vec<(f32, f32)>, Vec<(f32, f32)>)> {
    let n = set.len();
    if !(2..=PAD_UNITS).contains(&n) {
        return None;
    }
    let mid = set.iter().fold((0.0, 0.0), |s, (_, p)| {
        (s.0 + p.0 / n as f32, s.1 + p.1 / n as f32)
    });
    let mut left: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
    let first = (0..n).max_by(|a, b| {
        dist2(left[*a], mid)
            .total_cmp(&dist2(left[*b], mid))
            .then(b.cmp(a))
    })?;
    let mut chain = vec![left.remove(first)];
    while let Some(last) = chain.last().copied() {
        let Some(next) = (0..left.len()).min_by(|a, b| {
            dist2(left[*a], last)
                .total_cmp(&dist2(left[*b], last))
                .then(a.cmp(b))
        }) else {
            break;
        };
        chain.push(left.remove(next));
    }
    let longest = chain
        .windows(2)
        .map(|w| dist2(w[0], w[1]).sqrt())
        .fold(0.0, f32::max);
    // Every gap as long as the longest, which needs no bend (nor do evenly spaced points); a
    // little over the game's own spacing, so it never folds the line into a second rank.
    let step = longest.max(spacing * 1.02 + 1.0);
    let mut line = vec![chain[0]];
    for w in chain.windows(2) {
        let (a, b) = (w[0], w[1]);
        let gap = dist2(a, b).sqrt();
        if step - gap > 0.5 {
            let rise = ((step * 0.5).powi(2) - (gap * 0.5).powi(2)).max(0.0).sqrt();
            let middle = ((a.0 + b.0) * 0.5, (a.1 + b.1) * 0.5);
            let across = if gap > 1e-3 {
                (-(b.1 - a.1) / gap, (b.0 - a.0) / gap)
            } else {
                (0.0, 1.0)
            };
            let inside = |p: (f32, f32)| p.0 >= 0.0 && p.1 >= 0.0 && p.0 <= bounds.0 && p.1 <= bounds.1;
            let bend = [1.0, -1.0]
                .into_iter()
                .map(|side| {
                    (
                        middle.0 + across.0 * rise * side,
                        middle.1 + across.1 * rise * side,
                    )
                })
                .find(|p| inside(*p))?;
            line.push(bend);
        }
        line.push(b);
    }
    if line.len() > MAX_LINE_POINTS {
        return None;
    }
    let slots = slots_on(&line, n);
    let lands = slots
        .iter()
        .zip(&chain)
        .all(|(slot, want)| dist2(*slot, *want) <= dev * dev && same_tile(*slot, *want, tile));
    lands.then_some((line, slots))
}

/// The game sends a unit to the tile its point is in: true when `slot` is in `want`'s tile, and not
/// within `PAD_EDGE_PX` of its edge (so the game's own float sums land there too).
fn same_tile(slot: (f32, f32), want: (f32, f32), tile: f32) -> bool {
    let cell = |v: f32| (v / tile).floor();
    let clear = |v: f32| {
        let off = v - cell(v) * tile;
        off >= PAD_EDGE_PX && tile - off >= PAD_EDGE_PX
    };
    cell(slot.0) == cell(want.0) && cell(slot.1) == cell(want.1) && clear(slot.0) && clear(slot.1)
}

/// The game's formation slots for `n` units: evenly spaced by path length along `line` (one rank).
fn slots_on(line: &[(f32, f32)], n: usize) -> Vec<(f32, f32)> {
    let mut cumulative = vec![0.0f32];
    for w in line.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    (0..n)
        .map(|i| {
            let d = if n <= 1 {
                total * 0.5
            } else {
                total * i as f32 / (n - 1) as f32
            };
            let k = cumulative
                .iter()
                .skip(1)
                .position(|c| d <= *c)
                .map_or(line.len() - 1, |k| k + 1);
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
    own_slots_at(set, &line_slots(line), position, dev, margin)
}

/// `own_slots` with the slots given.
fn own_slots_at(
    set: &[(u32, (f32, f32))],
    slots: &[(f32, f32)],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    dev: f32,
    margin: f32,
) -> bool {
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
