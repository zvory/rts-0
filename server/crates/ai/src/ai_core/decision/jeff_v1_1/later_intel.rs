//! `siteintel` (testing, off): Jeff's AI V1.1 checks a site before its base 4 or later goes there.
//! Against Pressure AI bases 4 and 5 are the contested middle sites (Schone Tage's centre, The
//! River's 33,85), and the enemy army that holds them also keeps Jeff from seeing them: the escort
//! walked in blind, a guard died and the site was given up, over and over.
//!
//! - **Held sites are skipped.** A site is held while any of these stands: enemy fighters worth
//!   `ithreat` remembered within `itiles` of it in the last `THREAT_TICKS`; a remembered enemy Depot
//!   within `DEPOT_TILES`; Jeff's fighters worth `iloss` lost within `LOSS_TILES` of it in the last
//!   `LOSS_TICKS` (whatever killed them, seen or not); or a scout's report (below).
//! - **No far side.** A site more than `iexp` of the way to the enemy main is not taken: with the
//!   middle held, the next pick was the enemy's own bases (bench: freesite).
//! - **Look before the escort goes.** A site no Jeff unit has seen in `FRESH_TICKS` gets one free
//!   Rifleman first. If it dies, or sees enemy fighters worth `ithreat` near the site, or an enemy
//!   Depot, the site is held for `HELD_TICKS`; if it gets there and sees nothing, the escort goes.

use super::*;
use crate::ai_core::decision::geometry::{building_center, dist2, squared, tile_center};
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

const HELD_TICKS: u32 = config::TICK_HZ * 150;
const LOSS_TICKS: u32 = config::TICK_HZ * 120;
const LOSS_TILES: f32 = 14.0;
const THREAT_TICKS: u32 = config::TICK_HZ * 90;
const DEPOT_TILES: f32 = 14.0;
/// A site the scout cleared, or that a Jeff unit stands near, needs no new look for this long.
const FRESH_TICKS: u32 = config::TICK_HZ * 60;
/// A scout that has not got there by now is let go, and the escort goes anyway.
const SCOUT_TIMEOUT_TICKS: u32 = config::TICK_HZ * 75;
const REORDER_TICKS: u32 = config::TICK_HZ * 3;
/// The scout has looked once it is this close to the site.
const ARRIVE_TILES: f32 = 7.0;
/// Any Jeff unit this close to a site sees it.
const VIEW_TILES: f32 = 8.0;
/// Marks this close to a site belong to it.
const SAME_SITE_TILES: f32 = 8.0;
/// An enemy-side field this close to the enemy main is its main.
const MAIN_TILES: f32 = 12.0;

fn param(name: &str, default: f32) -> f32 {
    crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Scout {
    unit: u32,
    site: (u32, u32),
    center: (i32, i32),
    sent: u32,
    ordered: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct LaterIntelMemory {
    /// Jeff's fighters last decision: where, and their value.
    prev: BTreeMap<u32, ((i32, i32), u32)>,
    /// Jeff's fighters lost: when, where, value.
    losses: Vec<(u32, (i32, i32), u32)>,
    /// Sites held by a scout's report (their centers), until when.
    held: Vec<((i32, i32), u32)>,
    /// `basedark`: enemy-side base sites held and unseen, as of the last decision.
    dark: usize,
    /// The last site a scout found clear, and when.
    cleared: Option<((u32, u32), u32)>,
    scout: Option<Scout>,
    /// Diagnostic: scouts sent, dead, reporting held, clear, timed out; picks passed over.
    sent: u32,
    dead: u32,
    reported: u32,
    clear: u32,
    timeouts: u32,
    skipped: u32,
}

impl LaterIntelMemory {
    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.scout.map(|scout| scout.unit).into_iter()
    }

    /// Trace token: `li=sent/dead/held/clear/timeout/skipped:scouting site`.
    pub(in crate::ai_core::decision) fn trace(&self) -> String {
        format!(
            "li={}/{}/{}/{}/{}/{}:{}",
            self.sent,
            self.dead,
            self.reported,
            self.clear,
            self.timeouts,
            self.skipped,
            self.scout
                .map_or("-".to_string(), |s| format!("{},{}", s.site.0, s.site.1))
        )
    }
}

pub(in crate::ai_core::decision) fn on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("siteintel")
}

fn fighter(kind: EntityKind) -> bool {
    kind.is_unit() && !matches!(kind, EntityKind::Worker | EntityKind::Golem)
}

fn near(a: (f32, f32), b: (f32, f32), tiles: f32, ts: f32) -> bool {
    dist2(a.0, a.1, b.0, b.1) <= squared(tiles * ts)
}

fn tiles_near(a: (u32, u32), b: (u32, u32), tiles: f32) -> bool {
    (a.0 as f32 - b.0 as f32).det_hypot(a.1 as f32 - b.1 as f32) <= tiles
}

/// `basedark` (testing): whether base sites the enemy keeps Jeff from seeing count as enemy bases.
pub(in crate::ai_core::decision) fn dark_on(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("basedark")
}

/// `basedark`: the enemy-side base sites (resource fields nearest the enemy start, its main left
/// out) with no enemy Depot known at them, that are held as `HeldView` judges: an enemy army seen
/// at them or Jeff's units lost there. The scout passes over a field with an army at it, so a base
/// the enemy army stands over is never seen.
pub(in crate::ai_core::decision) fn dark_bases(memory: &AiDecisionMemory) -> usize {
    memory.jeff_v1_1.later_intel.dark
}

fn count_dark(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    analysis: &AiMapAnalysis,
) -> usize {
    let Some(enemy_main) = push::enemy_main(observation) else {
        return 0;
    };
    let Some(view) = view_of(observation, memory, enemy_main) else {
        return 0;
    };
    let enemy_id = observation
        .players
        .iter()
        .find(|player| player.is_alive && observation.is_enemy_player(player.id))
        .map(|player| player.id);
    let ts = observation.map.tile_size as f32;
    analysis
        .resource_clusters()
        .iter()
        .filter(|cluster| cluster.nearest_start_player_id == enemy_id)
        .map(|cluster| {
            tile_center(
                (cluster.center_tile.x, cluster.center_tile.y),
                observation.map.tile_size,
            )
        })
        .filter(|at| !near(*at, enemy_main, MAIN_TILES, ts))
        .filter(|at| !view.depots.iter().any(|depot| near(*depot, *at, DEPOT_TILES, ts)))
        .filter(|at| {
            !observation
                .owned
                .iter()
                .any(|unit| unit.kind.is_building() && near((unit.x, unit.y), *at, MAIN_TILES, ts))
        })
        .filter(|at| view.held_at(*at))
        .count()
}

/// Notes Jeff's losses and settles the scout. Call every decision.
pub(in crate::ai_core::decision) fn note(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    analysis: Option<&AiMapAnalysis>,
) {
    if !on(memory) && !dark_on(memory) {
        return;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let threat = param("ithreat", 600.0) as u32;
    let threat_tiles = param("itiles", 16.0);
    let state = &mut memory.jeff_v1_1.later_intel;
    let now: BTreeMap<u32, ((i32, i32), u32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.is_complete && unit.hp > 0 && fighter(unit.kind))
        .map(|unit| {
            (
                unit.id,
                ((unit.x as i32, unit.y as i32), push::unit_value(unit.kind)),
            )
        })
        .collect();
    for (id, (at, value)) in &state.prev {
        if !now.contains_key(id) {
            state.losses.push((tick, *at, *value));
        }
    }
    state.prev = now;
    state
        .losses
        .retain(|(at, _, _)| tick.saturating_sub(*at) <= LOSS_TICKS);
    state.held.retain(|(_, until)| tick < *until);
    if dark_on(memory) {
        let dark = analysis.map_or(0, |analysis| count_dark(observation, memory, analysis));
        memory.jeff_v1_1.later_intel.dark = dark;
    }
    let state = &mut memory.jeff_v1_1.later_intel;
    let Some(scout) = state.scout else {
        return;
    };
    let center = (scout.center.0 as f32, scout.center.1 as f32);
    let alive = observation
        .owned
        .iter()
        .find(|unit| unit.id == scout.unit && unit.hp > 0);
    let Some(unit) = alive else {
        state.held.push((scout.center, tick + HELD_TICKS));
        state.dead += 1;
        state.scout = None;
        return;
    };
    let threat_seen: u32 = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && fighter(enemy.kind))
        .filter(|enemy| near((enemy.x, enemy.y), center, threat_tiles, ts))
        .map(|enemy| push::unit_value(enemy.kind))
        .fold(0, u32::saturating_add);
    let depot_seen = observation.visible_enemies.iter().any(|enemy| {
        enemy.hp > 0
            && enemy.kind == EntityKind::ResourceDepot
            && near((enemy.x, enemy.y), center, DEPOT_TILES, ts)
    });
    if threat_seen >= threat || depot_seen {
        state.held.push((scout.center, tick + HELD_TICKS));
        state.reported += 1;
        state.scout = None;
    } else if near((unit.x, unit.y), center, ARRIVE_TILES, ts) {
        state.cleared = Some((scout.site, tick));
        state.clear += 1;
        state.scout = None;
    } else if tick.saturating_sub(scout.sent) >= SCOUT_TIMEOUT_TICKS {
        state.cleared = Some((scout.site, tick));
        state.timeouts += 1;
        state.scout = None;
    }
}

/// What the site search passes over, read from memory once per search.
pub(in crate::ai_core::decision) struct HeldView {
    threats: Vec<((f32, f32), u32)>,
    depots: Vec<(f32, f32)>,
    losses: Vec<((f32, f32), u32)>,
    held: Vec<(f32, f32)>,
    own: (f32, f32),
    foe: (f32, f32),
    ts: f32,
    tile_size: u32,
    threat: u32,
    threat_tiles: f32,
    loss: u32,
    exposure: f32,
}

impl HeldView {
    /// Whether the Depot footprint at `tile` may be taken.
    pub(in crate::ai_core::decision) fn allows(&self, tile: (u32, u32)) -> bool {
        let Some(center) = building_center(tile, EntityKind::ResourceDepot, self.tile_size) else {
            return true;
        };
        let to_own = (center.0 - self.own.0).det_hypot(center.1 - self.own.1);
        let to_foe = (center.0 - self.foe.0).det_hypot(center.1 - self.foe.1);
        if to_own / (to_own + to_foe).max(1.0) > self.exposure {
            return false;
        }
        !self.held_at(center)
    }

    /// Whether a site centred at `center` is held (see the module docs).
    pub(in crate::ai_core::decision) fn held_at(&self, center: (f32, f32)) -> bool {
        if self
            .held
            .iter()
            .any(|at| near(*at, center, SAME_SITE_TILES, self.ts))
        {
            return true;
        }
        if self
            .depots
            .iter()
            .any(|at| near(*at, center, DEPOT_TILES, self.ts))
        {
            return true;
        }
        let threat: u32 = self
            .threats
            .iter()
            .filter(|(at, _)| near(*at, center, self.threat_tiles, self.ts))
            .map(|(_, value)| *value)
            .fold(0, u32::saturating_add);
        if threat >= self.threat {
            return true;
        }
        let lost: u32 = self
            .losses
            .iter()
            .filter(|(at, _)| near(*at, center, LOSS_TILES, self.ts))
            .map(|(_, value)| *value)
            .fold(0, u32::saturating_add);
        lost >= self.loss
    }
}

/// The site search's filter for a later base, or `None` when `siteintel` is off.
pub(in crate::ai_core::decision) fn view(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    enemy_main: (f32, f32),
) -> Option<HeldView> {
    if !on(memory) {
        return None;
    }
    view_of(observation, memory, enemy_main)
}

fn view_of(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    enemy_main: (f32, f32),
) -> Option<HeldView> {
    let tick = observation.tick;
    let state = &memory.jeff_v1_1.later_intel;
    let since = tick.saturating_sub(THREAT_TICKS);
    Some(HeldView {
        threats: memory
            .jeff_v1_1
            .push
            .remembered()
            .filter(|(_, _, _, _, seen)| *seen >= since)
            .map(|(_, _, value, at, _)| (at, value))
            .collect(),
        depots: push::known_depots(observation, memory, enemy_main),
        losses: state
            .losses
            .iter()
            .map(|(_, at, value)| ((at.0 as f32, at.1 as f32), *value))
            .collect(),
        held: state
            .held
            .iter()
            .map(|(at, _)| (at.0 as f32, at.1 as f32))
            .collect(),
        own: tile_center(observation.own_start_tile, observation.map.tile_size),
        foe: enemy_main,
        ts: observation.map.tile_size as f32,
        tile_size: observation.map.tile_size,
        threat: param("ithreat", 600.0) as u32,
        threat_tiles: param("itiles", 16.0),
        loss: param("iloss", 300.0) as u32,
        exposure: param("iexp", 0.6),
    })
}

/// Whether the escort may go to `site` now. Sends a scout first to a site no Jeff unit has seen
/// lately; `false` while it looks.
pub(in crate::ai_core::decision) fn vet(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    site: (u32, u32),
    center: (f32, f32),
) -> bool {
    if !on(memory) {
        return true;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let state = &memory.jeff_v1_1.later_intel;
    if state.cleared.is_some_and(|(cleared, at)| {
        tiles_near(cleared, site, SAME_SITE_TILES) && tick.saturating_sub(at) <= FRESH_TICKS
    }) {
        return true;
    }
    if observation
        .owned
        .iter()
        .any(|unit| unit.hp > 0 && near((unit.x, unit.y), center, VIEW_TILES, ts))
    {
        return true;
    }
    let stored = (center.0 as i32, center.1 as i32);
    if let Some(scout) = memory.jeff_v1_1.later_intel.scout.as_mut() {
        if !tiles_near(scout.site, site, SAME_SITE_TILES) {
            scout.site = site;
            scout.center = stored;
            scout.sent = tick;
            scout.ordered = 0;
        }
        return false;
    }
    let reserved = memory.squad_reserved();
    let unit = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.kind == EntityKind::Rifleman
                && unit.is_complete
                && unit.hp > 0
                && !reserved.contains(&unit.id)
                && !memory.rush_reserved(unit.id)
                && !memory.stays_out_of_home_defense(unit.id)
                && !memory.jeff_v1_1.natural.holds(unit.id)
                && !memory.jeff_v1_1.natclear.holds(unit.id)
                && !memory.jeff_v1_1.home_guard.holds(unit.id)
                && !memory.later_bases.guards.contains(&unit.id)
        })
        .min_by(|a, b| {
            dist2(a.x, a.y, center.0, center.1)
                .total_cmp(&dist2(b.x, b.y, center.0, center.1))
                .then(a.id.cmp(&b.id))
        })
        .map(|unit| unit.id);
    let Some(unit) = unit else {
        // No one to look: the escort goes as before.
        return true;
    };
    let state = &mut memory.jeff_v1_1.later_intel;
    state.scout = Some(Scout {
        unit,
        site,
        center: stored,
        sent: tick,
        ordered: 0,
    });
    state.sent += 1;
    false
}

/// A pick passed over because its site is held (for the trace).
pub(in crate::ai_core::decision) fn note_skip(memory: &mut AiDecisionMemory) {
    memory.jeff_v1_1.later_intel.skipped += 1;
}

/// The scout's orders, over every other system's.
pub(in crate::ai_core::decision) fn finish(
    decision: &mut crate::ai_core::decision::AiDecision,
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    if !on(memory) {
        return;
    }
    let tick = observation.tick;
    let Some(scout) = memory.jeff_v1_1.later_intel.scout.as_mut() else {
        return;
    };
    let Some(unit) = observation
        .owned
        .iter()
        .find(|unit| unit.id == scout.unit && unit.hp > 0)
    else {
        return;
    };
    let held: BTreeSet<u32> = [scout.unit].into_iter().collect();
    decision
        .commands
        .retain_mut(|command| super::matchup::strip(command, &held));
    if scout.ordered == 0
        || tick.saturating_sub(scout.ordered) >= REORDER_TICKS
        || unit.state == AiEntityState::Idle
    {
        decision.commands.push(Command::Move {
            units: vec![scout.unit],
            x: scout.center.0 as f32,
            y: scout.center.1 as f32,
            queued: false,
        });
        scout.ordered = tick.max(1);
    }
}
