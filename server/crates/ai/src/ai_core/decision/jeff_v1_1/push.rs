//! Jeff's AI V1.1's push. V1.0 weighed its push against the most enemy Tanks seen lately, needed a
//! Scout Car to leave, and marched straight down the route at the enemy natural, into whatever
//! stood in the middle of the map; against Pressure AI, which fields Riflemen, guns and Panzerfausts
//! and runs five bases, it lost or drew all 40 games and never reached the enemy half.
//!
//! - **Whole armies**: every enemy fighter seen is remembered at its cost (`unit_value`), where it
//!   was, fading out over `ARMY_FADE_TICKS`, or at once when its last position is in sight without
//!   it. The launch weighs the push (Tanks, Riflemen, spotter) against those seen near the route.
//! - **Spotter**: with no Scout Car a Rifleman leads.
//! - **Raids onto the enemy half**: every enemy base seen (Depots and extractors are remembered
//!   too), the enemy main, and the resource fields nearer the enemy start that Jeff has not seen
//!   empty are targets. The push takes the one most worth hitting for the least defence near it,
//!   among those it outweighs `RAID_RATIO` times: a few guns at a far base before a Tank cluster at
//!   the natural. When remembered enemies stand on the way in, it takes the side lane with the
//!   least on it, sidestepping them; a target with no clear way is passed over.
//! - **The enemy answers**: targets are weighed again every `RETARGET_TICKS`. A target whose
//!   defence outgrows the push, or where the enemy in front outweighs it, is dropped for
//!   `HOT_TICKS` and the push turns to another, falling back home only when routed.
//! - **Rolling line**: with no target worth a raid, the push holds anchor after anchor along the
//!   enemy's route (`ANCHOR_SHARES` of the way, each moved onto a choke near it, then the enemy
//!   natural), stepping forward once it holds an anchor and is ahead, and back one when the enemy
//!   in front outweighs it. New Tanks rally to the push and join it there.
//! - **Strike the gathering wave**: Pressure AI gathers its waves about 25 tiles out from Jeff's
//!   natural and waits there for 5, 10, then 20 arrivals. A group within `STRIKE_TILES` of a Jeff
//!   base that the push outweighs `STRIKE_RATIO` times is hit while it gathers.

use super::*;
use crate::ai_core::decision::frontal::approach::{self, Approach};
use crate::ai_core::decision::geometry::{dist2, squared};
use crate::ai_core::observation::AiPlayerSummary;
use rts_rules::math::GameplayMath as _;

mod march;

use march::anchors;
pub(in crate::ai_core::decision) use march::{
    convoy, going_in, holding_short, legs_min_tanks, wide_ranks,
};

/// A remembered enemy fighter counts fully when just seen and fades to nothing over this long.
const ARMY_FADE_TICKS: u32 = config::TICK_HZ * 90;
/// A remembered enemy whose last position is this close to one of Jeff's units or buildings is in
/// sight, so it is gone if it is not seen there.
const SIGHT_TILES: f32 = 8.0;
/// The push leaves, and steps forward, once it outweighs the remembered enemy army this much.
const ADVANCE_RATIO: f32 = 1.2;
/// Enemies seen this close to the enemy's route to Jeff, or to the push, count against its launch.
const ROUTE_TILES: f32 = 20.0;
/// `routegroup`: remembered fighters this close to one another count as one group.
const ROUTE_GROUP_TILES: f32 = 12.0;
/// Enemies this close to a push unit are the fight in front of it.
const FRONT_TILES: f32 = 16.0;
/// Anchors along the enemy's route, as shares of its length from Jeff's start, each moved onto the
/// map choke within `CHOKE_SNAP_TILES` of it.
const ANCHOR_SHARES: [f32; 3] = [0.3, 0.5, 0.7];
const CHOKE_SNAP_TILES: f32 = 12.0;
/// The push holds an anchor once its centre is this close to it, for `ANCHOR_HOLD_TICKS`.
const ANCHOR_REACHED_TILES: f32 = 10.0;
const ANCHOR_HOLD_TICKS: u32 = config::TICK_HZ * 8;
/// At most one step, forward or back, this often.
const STEP_TICKS: u32 = config::TICK_HZ * 10;
/// Free Tanks this close to the push's rally point join it.
const JOIN_TILES: f32 = 8.0;
const STRIKE_TILES: f32 = 30.0;
const STRIKE_RATIO: f32 = 1.5;
/// Enemies this close to one another are one group.
const GROUP_TILES: f32 = 8.0;
/// A strike holds its target point this long after the group was last seen.
const STRIKE_MEMORY_TICKS: u32 = config::TICK_HZ * 10;
/// Enemy buildings this close to an enemy Depot are its base.
const BASE_TILES: f32 = 12.0;
/// Enemy fighters this close to a target defend it.
const DEFENCE_TILES: f32 = 14.0;
/// Enemy fighters this close to a point on the way in stand on it.
const THREAT_TILES: f32 = 10.0;
/// The push raids a target it outweighs this many times over its defence.
const RAID_RATIO: f32 = 1.3;
/// Enemies on the direct way in worth this share of the push send it round by a side lane, which
/// must carry at most half as much; worth `BLOCKED_SHARE` with no such lane, the target is passed.
const SIDESTEP_SHARE: f32 = 0.5;
const BLOCKED_SHARE: f32 = 0.8;
/// Targets are weighed again this often; another replaces the current one only when it scores this
/// many times as well.
const RETARGET_TICKS: u32 = config::TICK_HZ * 5;
const SWITCH_RATIO: f32 = 1.5;
/// A target dropped as too hot is left alone this long.
const HOT_TICKS: u32 = config::TICK_HZ * 90;
/// A resource field seen with no enemy building at it is passed over this long.
const EMPTY_TICKS: u32 = config::TICK_HZ * 120;
/// What an unseen enemy main and a resource field that may hold a base are worth as targets.
const MAIN_WORTH: f32 = 1500.0;
const SUSPECTED_WORTH: f32 = 300.0;
/// Fields this close to a Jeff building are Jeff's.
const OWN_FIELD_TILES: f32 = 15.0;
/// Outweighed this many times on a raid, the push falls back home instead of turning elsewhere.
const ROUT_RATIO: f32 = 1.5;
/// Travel to a target costs its score one share per this many tiles.
const TRAVEL_TILES: f32 = 60.0;
/// `forcepush`: the push leaves at 4:30 and again every 2 minutes it is home, whatever it weighs
/// against the enemy it remembers. Weighed, it left at 6:23-8:51 on Classic, Schone Tage and The
/// River and never on Crossroads, where Pressure AI's fifth base stood by 7:30. At 4:30 Pressure AI
/// fields Panzerfausts and at most two Tanks against Jeff's 17-25 Riflemen and first Tanks.
/// `tankgroup`: free Tanks leave home to join the launched push this many or more at once.
const CONVOY_TANKS: usize = 3;
/// A convoy Tank this close to the push's centre joins it.
const CONVOY_JOIN_TILES: f32 = 10.0;
/// The convoy is ordered on toward the push this often.
const CONVOY_REORDER_TICKS: u32 = config::TICK_HZ * 3;
/// `strikebig`: a gathering group calls the push back only when worth this share of the push.
const STRIKE_SHARE: f32 = 0.25;
/// `pushstation`: enemies this close to a base's Depot or extractors (those within
/// `CALL_MINE_TILES` of it) call the push when they outweigh Jeff's other fighters there this many
/// times; the push answers from this far, when it and those fighters together outweigh the force
/// `ANSWER_RATIO` times.
const CALL_TILES: f32 = 16.0;
const CALL_MINE_TILES: f32 = 12.0;
const CALL_MARGIN: f32 = 1.2;
const ANSWER_TILES: f32 = 45.0;
const ANSWER_RATIO: f32 = 1.0;
/// `goin`: the push drives into enemy bases once it outweighs every enemy fighter remembered this
/// many times.
const GOIN_RATIO: f32 = 2.0;
/// `goin`: how long the most enemy Tanks remembered at once stands.
const PEAK_TANK_TICKS: u32 = config::TICK_HZ * 180;
/// `wideline`: tiles between Tanks in a rank.
const WIDE_SPACING_TILES: f32 = 2.0;
const FORCED_FIRST_TICKS: u32 = config::TICK_HZ * 270;
const FORCED_EVERY_TICKS: u32 = config::TICK_HZ * 120;

/// An enemy fighter as last seen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct Sighting {
    tick: u32,
    kind: EntityKind,
    value: u32,
    at: (i32, i32),
}

/// An enemy building as last seen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct BuildingSighting {
    kind: EntityKind,
    at: (i32, i32),
}

/// The base the push raids.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct RaidTarget {
    at: (i32, i32),
    side: Option<Approach>,
    /// Its score when chosen, in thousandths.
    score: i64,
}

/// What V1.1's push remembers.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct PushMemory {
    enemies: BTreeMap<u32, Sighting>,
    buildings: BTreeMap<u32, BuildingSighting>,
    /// The anchor the push holds or makes for; past the last, the enemy natural.
    anchor: usize,
    last_step: u32,
    /// Since when the push has stood at its anchor.
    holding_since: Option<u32>,
    /// A gathering enemy group being struck, and when it was last seen.
    strike: Option<((i32, i32), u32)>,
    target: Option<RaidTarget>,
    retargeted: u32,
    /// Targets dropped as too hot, until when.
    hot: BTreeMap<(i32, i32), u32>,
    /// Resource fields seen empty, by cluster id, until when.
    empty: BTreeMap<u32, u32>,
    /// Whether the push holds short of its target, at an anchor or a strike.
    short: bool,
    /// Where new Tanks gather to join the launched push.
    rally: Option<(i32, i32)>,
    /// `forcepush`: the forced waves used up, one per 2-minute slot, and whether the push out left
    /// on one.
    forced_waves: u32,
    forced: bool,
    /// `tankgroup`: Tanks driving out together to join the launched push, and when they were last
    /// ordered.
    convoy: std::collections::BTreeSet<u32>,
    convoy_ordered: u32,
    /// `goin`: whether the push outweighs every enemy fighter remembered `GOIN_RATIO` times and
    /// drives straight into the nearest known enemy base.
    going_in: bool,
    /// The most enemy Tanks remembered at once within `PEAK_TANK_TICKS`, and when.
    peak_tanks: (usize, u32),
    /// Enemy Tanks seen dying by the time of that peak (`peakkill`).
    peak_kills: u32,
    /// `pushstation`: the heaviest call looked at this decision, for the trace.
    call: String,
    /// The last fall back, for the trace: seconds, why, the front, the part of it the push's own
    /// units see, and the push.
    fell: String,
    /// `pairmg`: whether an enemy Machine Gunner was ever seen.
    mg_seen: bool,
    /// `spassive`: the most enemy fighter value seen at once near a Jeff Depot.
    peak_home_threat: u32,
    /// `spassive`: when the enemy last stood near a Jeff Depot with at least
    /// `PASSIVE_VALUE`.
    last_big_threat: Option<u32>,
}

impl PushMemory {
    /// Every enemy fighter remembered: id, kind, value, where and when last seen (`breakout`).
    pub(in crate::ai_core::decision) fn remembered(
        &self,
    ) -> impl Iterator<Item = (u32, EntityKind, u32, (f32, f32), u32)> + '_ {
        self.enemies
            .iter()
            .map(|(id, seen)| (*id, seen.kind, seen.value, point(seen.at), seen.tick))
    }

    /// Whether the Tank drives out with a convoy to join the push (`tankgroup`).
    pub(in crate::ai_core::decision) fn convoy_holds(&self, id: u32) -> bool {
        self.convoy.contains(&id)
    }

    /// Where the gathering group being struck stands.
    pub(in crate::ai_core::decision) fn strike_point(&self) -> Option<(f32, f32)> {
        self.strike.map(|(at, _)| point(at))
    }

    /// The Tanks driving out in a convoy (`tankgroup`).
    pub(in crate::ai_core::decision) fn convoy_units(&self) -> impl Iterator<Item = u32> + '_ {
        self.convoy.iter().copied()
    }

    /// Whether a gathering enemy group is being struck.
    pub(in crate::ai_core::decision) fn striking(&self) -> bool {
        self.strike.is_some()
    }

    /// `pushstation`: the heaviest base call looked at last, for the trace.
    pub(in crate::ai_core::decision) fn call_trace(&self) -> &str {
        &self.call
    }
}

fn v1_1(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("push")
}

/// The 2-minute slot `tick` falls in, from 4:30; `None` before.
fn forced_slot(tick: u32) -> Option<u32> {
    tick.checked_sub(FORCED_FIRST_TICKS)
        .map(|since| since / FORCED_EVERY_TICKS)
}

/// `forcepush`: whether the push is home and this slot's wave has not left yet.
pub(in crate::ai_core::decision) fn forced_due(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> bool {
    v1_1(memory)
        && !super::off("forcepush")
        && forced_slot(observation.tick)
            .is_some_and(|slot| slot >= memory.jeff_v1_1.push.forced_waves)
}

/// Uses up the current slot: the push left on it, or was already out during it. `forced` says
/// whether this launch was a forced one.
pub(in crate::ai_core::decision) fn note_forced_slot(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    forced: Option<bool>,
) {
    if !v1_1(memory) || super::off("forcepush") {
        return;
    }
    let push = &mut memory.jeff_v1_1.push;
    if let Some(slot) = forced_slot(observation.tick) {
        push.forced_waves = push.forced_waves.max(slot + 1);
    }
    if let Some(forced) = forced {
        push.forced = forced;
    }
}

fn is_fighter(kind: EntityKind) -> bool {
    kind.is_unit() && !matches!(kind, EntityKind::Worker | EntityKind::Golem)
}

fn point((x, y): (i32, i32)) -> (f32, f32) {
    (x as f32, y as f32)
}

fn stored((x, y): (f32, f32)) -> (i32, i32) {
    (x.round() as i32, y.round() as i32)
}

/// `fieldgate`: the value of every enemy fighter remembered.
/// `pairmg`: whether an enemy Machine Gunner was ever seen (Rush AI fields them by 2:30, Pressure
/// AI never does that early).
pub(in crate::ai_core::decision) fn enemy_mg_seen(memory: &AiDecisionMemory) -> bool {
    memory.jeff_v1_1.push.mg_seen
}

pub(in crate::ai_core::decision) fn remembered_army(memory: &AiDecisionMemory) -> u32 {
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .map(|seen| seen.value)
        .fold(0, u32::saturating_add)
}

/// `fieldgate`: whether any remembered enemy fighter was seen within `radius` (px) of `points`
/// at or after `since`.
pub(in crate::ai_core::decision) fn army_seen_near(
    memory: &AiDecisionMemory,
    points: &[(f32, f32)],
    radius: f32,
    since: u32,
) -> bool {
    memory.jeff_v1_1.push.enemies.values().any(|seen| {
        let at = point(seen.at);
        seen.tick >= since
            && points
                .iter()
                .any(|p| dist2(p.0, p.1, at.0, at.1) <= squared(radius))
    })
}

/// `nestclear` (testing): where the remembered enemy Machine Gunners and Riflemen seen within
/// `radius` (px) of `at` at or after `since` were.
pub(in crate::ai_core::decision) fn infantry_seen_near(
    memory: &AiDecisionMemory,
    at: (f32, f32),
    radius: f32,
    since: u32,
) -> Vec<(f32, f32)> {
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .filter(|seen| matches!(seen.kind, EntityKind::MachineGunner | EntityKind::Rifleman))
        .map(|seen| (seen.tick, point(seen.at)))
        .filter(|(tick, p)| *tick >= since && dist2(p.0, p.1, at.0, at.1) <= squared(radius))
        .map(|(_, p)| p)
        .collect()
}

/// `nestclear` (testing): whether a remembered enemy Tank, anti-Tank Gun, artillery piece or rocket
/// launcher was seen within `radius` (px) of `at` at or after `since`.
pub(in crate::ai_core::decision) fn armor_seen_near(
    memory: &AiDecisionMemory,
    at: (f32, f32),
    radius: f32,
    since: u32,
) -> bool {
    memory.jeff_v1_1.push.enemies.values().any(|seen| {
        let p = point(seen.at);
        matches!(
            seen.kind,
            EntityKind::Tank
                | EntityKind::AntiTankGun
                | EntityKind::Artillery
                | EntityKind::RocketLauncher
        ) && seen.tick >= since
            && dist2(p.0, p.1, at.0, at.1) <= squared(radius)
    })
}

/// `basewait` (testing): the value of the remembered enemy fighters seen within `radius` (px) of
/// `at` at or after `since`.
pub(in crate::ai_core::decision) fn value_seen_near(
    memory: &AiDecisionMemory,
    at: (f32, f32),
    radius: f32,
    since: u32,
) -> u32 {
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .filter(|seen| {
            let p = point(seen.at);
            seen.tick >= since && dist2(p.0, p.1, at.0, at.1) <= squared(radius)
        })
        .map(|seen| seen.value)
        .fold(0, u32::saturating_add)
}

/// A unit's weight in a fight: its cost, Oil counted double.
pub(in crate::ai_core::decision) fn unit_value(kind: EntityKind) -> u32 {
    let (steel, oil) = rts_rules::economy::cost(kind);
    steel + oil * 2
}

/// Notes the enemy fighters and buildings in sight and forgets those gone. V1.1 only.
pub(in crate::ai_core::decision) fn note_enemy_army(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) {
    let raids = memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("tankraid");
    if !v1_1(memory) && !raids {
        return;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let memory_tanks_killed = memory.jeff_v1_1.tanks_killed;
    let push = &mut memory.jeff_v1_1.push;
    let mut seen = BTreeSet::new();
    for enemy in observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0)
    {
        seen.insert(enemy.id);
        let at = stored((enemy.x, enemy.y));
        if enemy.kind == EntityKind::MachineGunner {
            push.mg_seen = true;
        }
        if is_fighter(enemy.kind) {
            let value = unit_value(enemy.kind);
            let kind = enemy.kind;
            push.enemies.insert(
                enemy.id,
                Sighting {
                    tick,
                    kind,
                    value,
                    at,
                },
            );
        } else if enemy.kind.is_building() {
            let kind = enemy.kind;
            push.buildings
                .insert(enemy.id, BuildingSighting { kind, at });
        }
    }
    let in_sight = |at: (i32, i32)| {
        let at = point(at);
        observation
            .owned
            .iter()
            .any(|unit| dist2(unit.x, unit.y, at.0, at.1) <= squared(SIGHT_TILES * ts))
    };
    push.enemies.retain(|id, sighting| {
        seen.contains(id)
            || (!in_sight(sighting.at) && tick.saturating_sub(sighting.tick) < ARMY_FADE_TICKS)
    });
    // `goin`: the most enemy Tanks remembered at once lately.
    let tanks_now = push
        .enemies
        .values()
        .filter(|sighting| sighting.kind == EntityKind::Tank)
        .count();
    if tanks_now >= push.peak_tanks.0 || tick.saturating_sub(push.peak_tanks.1) > PEAK_TANK_TICKS {
        push.peak_tanks = (tanks_now, tick);
        push.peak_kills = memory_tanks_killed;
    }
    push.buildings
        .retain(|id, building| seen.contains(id) || !in_sight(building.at));
    // `spassive`: the most enemy fighter value seen at once near a Jeff Depot.
    if !super::off("spassive") {
        let depots: Vec<(f32, f32)> = observation
            .owned
            .iter()
            .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
            .map(|unit| (unit.x, unit.y))
            .collect();
        let threat: u32 = observation
            .visible_enemies
            .iter()
            .filter(|enemy| {
                is_fighter(enemy.kind)
                    && enemy.hp > 0
                    && depots.iter().any(|at| {
                        dist2(enemy.x, enemy.y, at.0, at.1) <= squared(HOME_THREAT_TILES * ts)
                    })
            })
            .map(|enemy| unit_value(enemy.kind))
            .sum();
        let push = &mut memory.jeff_v1_1.push;
        push.peak_home_threat = push.peak_home_threat.max(threat);
        if threat >= PASSIVE_VALUE {
            push.last_big_threat = Some(tick);
        }
    }
}

/// `spassive`: enemy fighters this close to a Jeff Depot count toward the home threat.
const HOME_THREAT_TILES: f32 = 30.0;
/// `spassive`: the most enemy value near a Jeff base at once that still counts as passive.
pub(in crate::ai_core::decision) const PASSIVE_VALUE: u32 = 1500;

/// `spassive`: how long, in seconds, the enemy must have kept away to count as passive. Rush AI
/// comes once, at ~4:00; Pressure AI keeps coming. Local testing may replace it with `spwin`.
const PASSIVE_WINDOW_SECONDS: f32 = 240.0;

/// `spassive`: whether the enemy has stayed passive: not near a Jeff base with `PASSIVE_VALUE` or
/// more for `PASSIVE_WINDOW_SECONDS` (`spwin=0`: never in the whole game).
pub(in crate::ai_core::decision) fn enemy_passive(memory: &AiDecisionMemory, tick: u32) -> bool {
    let window = crate::ai_core::profiles::jeff_v1_1_param("spwin")
        .unwrap_or(PASSIVE_WINDOW_SECONDS);
    if window <= 0.0 {
        return memory.jeff_v1_1.push.peak_home_threat < PASSIVE_VALUE;
    }
    let window = (window * config::TICK_HZ as f32) as u32;
    memory
        .jeff_v1_1
        .push
        .last_big_threat
        .is_none_or(|last| tick.saturating_sub(last) >= window)
}


/// The enemy Tanks remembered (seen within `ARMY_FADE_TICKS` and not since seen gone).
pub(in crate::ai_core::decision) fn remembered_tanks(memory: &AiDecisionMemory) -> usize {
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .filter(|sighting| sighting.kind == EntityKind::Tank)
        .count()
}

/// Where enemy Tanks were last seen, by id, for those seen within `max_age` ticks.
pub(in crate::ai_core::decision) fn recent_tank_spots(
    memory: &AiDecisionMemory,
    tick: u32,
    max_age: u32,
) -> Vec<(u32, (f32, f32))> {
    memory
        .jeff_v1_1
        .push
        .enemies
        .iter()
        .filter(|(_, sighting)| {
            sighting.kind == EntityKind::Tank && tick.saturating_sub(sighting.tick) <= max_age
        })
        .map(|(id, sighting)| (*id, point(sighting.at)))
        .collect()
}

/// Remembered enemy strength within `radius_tiles` of `at`, each fighter fading with age.
fn threat_at(
    observation: &AiObservation,
    push: &PushMemory,
    at: (f32, f32),
    radius_tiles: f32,
) -> f32 {
    let ts = observation.map.tile_size as f32;
    push.enemies
        .values()
        .filter(|sighting| {
            let seen = point(sighting.at);
            dist2(seen.0, seen.1, at.0, at.1) <= squared(radius_tiles * ts)
        })
        .map(|sighting| faded(observation, sighting))
        .sum()
}

fn faded(observation: &AiObservation, sighting: &Sighting) -> f32 {
    let age = observation.tick.saturating_sub(sighting.tick) as f32;
    sighting.value as f32 * (1.0 - age / ARMY_FADE_TICKS as f32).max(0.0)
}

/// The nearest living enemy player.
fn enemy_player(observation: &AiObservation) -> Option<&AiPlayerSummary> {
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .min_by(|a, b| {
            let at = |tile: (u32, u32)| tile_center(tile, observation.map.tile_size);
            let (a, b) = (at(a.start_tile), at(b.start_tile));
            dist2(a.0, a.1, home.0, home.1).total_cmp(&dist2(b.0, b.1, home.0, home.1))
        })
}

/// The remembered enemy army near the enemy's route to Jeff or near the push, faded.
fn route_army(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &AiDecisionMemory,
) -> f32 {
    let ts = observation.map.tile_size as f32;
    let reach = squared(ROUTE_TILES * ts);
    let route: Vec<(f32, f32)> = map_analysis
        .and_then(|analysis| analysis.base_route_tiles(observation.player_id))
        .map(|route| {
            route
                .iter()
                .step_by(3)
                .map(|tile| tile_center((tile.x, tile.y), observation.map.tile_size))
                .collect()
        })
        .unwrap_or_default();
    let units = push_units(memory);
    let pushing: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| units.contains(&unit.id))
        .map(|unit| (unit.x, unit.y))
        .collect();
    let near: Vec<(&Sighting, (f32, f32))> = memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .map(|sighting| (sighting, point(sighting.at)))
        .filter(|(_, at)| {
            route.is_empty()
                || route
                    .iter()
                    .chain(pushing.iter())
                    .any(|near| dist2(near.0, near.1, at.0, at.1) <= reach)
        })
        .collect();
    if super::off("routegroup") {
        return near
            .iter()
            .map(|(sighting, _)| faded(observation, sighting))
            .sum();
    }
    // `routegroup`: the heaviest group the push could meet at once, not every fighter seen along
    // the way. With spotters out the sum took in the wave gathering in the middle and the guns at
    // the enemy natural together, and the push waited at home for a force it never meets whole.
    let tiles = crate::ai_core::profiles::jeff_v1_1_param("rgtiles").unwrap_or(ROUTE_GROUP_TILES);
    let group = squared(tiles * ts);
    near.iter()
        .map(|(_, center)| {
            near.iter()
                .filter(|(_, at)| dist2(at.0, at.1, center.0, center.1) <= group)
                .map(|(sighting, _)| faded(observation, sighting))
                .sum::<f32>()
        })
        .fold(0.0, f32::max)
}

/// The push's weight: its units alive, and `joining` Tanks more.
pub(in crate::ai_core::decision) fn push_army(
    observation: &AiObservation,
    units: &[u32],
    joining: usize,
) -> f32 {
    let own: u32 = observation
        .owned
        .iter()
        .filter(|unit| units.contains(&unit.id) && unit.hp > 0)
        .map(|unit| unit_value(unit.kind))
        .sum();
    (own + joining as u32 * unit_value(EntityKind::Tank)) as f32
}

/// The push units: Tanks, spotter and Riflemen.
fn push_units(memory: &AiDecisionMemory) -> Vec<u32> {
    let push = &memory.containment;
    push.active_tanks
        .iter()
        .copied()
        .chain(push.active_scout)
        .chain(push.active_riflemen.iter().copied())
        .collect()
}

/// V1.1's launch gate: the push outweighs the enemy army seen near the route `ADVANCE_RATIO` times,
/// or a gathering group is there to strike. `None` for V1.0, which keeps its Tank-count gates.
pub(in crate::ai_core::decision) fn launch_ready(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    joining: usize,
) -> Option<bool> {
    if !v1_1(memory) {
        return None;
    }
    let units = push_units(memory);
    let ours = push_army(observation, &units, joining);
    let push = &mut memory.jeff_v1_1.push;
    push.anchor = 0;
    push.holding_since = None;
    push.target = None;
    push.rally = None;
    note_strike(observation, memory, ours);
    // `basehold` (testing): the push stays home while a later base is taken and covered.
    if !super::off("basehold") && memory.later_bases.covering() {
        return Some(memory.jeff_v1_1.push.strike.is_some());
    }
    // `natfirst` (testing): the push waits while its Tanks clear the natural.
    if super::natsiege::push_waits(memory) {
        memory.jeff_v1_1.natfirst_waits += 1;
        return Some(false);
    }
    // `launchall` (testing, off): the push also outweighs every enemy fighter remembered `lar`
    // (default 1.25) times. Launches below that came 2.0 a game in Eco AI losses and 0.49 in wins,
    // 0.63 against 0.06 against Pressure AI, 0.83 against 0 against Rush AI (720 games, 2026-12-25):
    // on Doppelganger against Eco (s81 p1) the push left at 1.21 times with the route clear, met the
    // whole army, fell back level and lost 3 Tanks for none.
    let whole = super::off("launchall")
        || ours >= enemy_army(observation, memory) * super::param("lar", 1.25);
    Some(
        memory.jeff_v1_1.push.strike.is_some()
            || (whole
                && ours
                    >= route_army(observation, map_analysis, memory)
                        * crate::ai_core::profiles::jeff_v1_1_param("adv")
                            .unwrap_or(ADVANCE_RATIO)),
    )
}

/// The push marching Schone Tage's southern way looks for a group to strike as its usual
/// targeting would (`marchstrike`), or with `strikes` false drops any.
pub(in crate::ai_core::decision) fn note_march_strike(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    strikes: bool,
) {
    if !v1_1(memory) {
        return;
    }
    if !strikes {
        memory.jeff_v1_1.push.strike = None;
        return;
    }
    let units = push_units(memory);
    let ours = push_army(observation, &units, 0);
    note_strike(observation, memory, ours);
    // `sanswer` (testing, off): on Schone Tage's southern way a base under attack calls the push
    // home as off it (`pushstation`). The strike rule alone wants the push 1.5 times the group:
    // against Pressure AI (which drives through the V since #2231) 7 Tanks walked south at 6:50
    // while 3 shelled the natural, turned back and lost 2,650 in 30 s (2026-12-19).
    if !super::off("sanswer") {
        answer_base(observation, memory, ours, &units);
    }
}

/// The enemy fighters near a Jeff base forming a group the push outweighs `STRIKE_RATIO` times:
/// its centre is struck. Groups seen earlier are held for `STRIKE_MEMORY_TICKS`.
fn note_strike(observation: &AiObservation, memory: &mut AiDecisionMemory, ours: f32) {
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let depots: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    let near: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| is_fighter(enemy.kind) && enemy.hp > 0)
        .filter(|enemy| {
            depots.iter().any(|depot| {
                dist2(enemy.x, enemy.y, depot.0, depot.1) <= squared(STRIKE_TILES * ts)
            })
        })
        .collect();
    // The largest group: the enemies within `GROUP_TILES` of its heaviest member.
    let group = near
        .iter()
        .map(|center| {
            let members: Vec<&&AiEntitySummary> = near
                .iter()
                .filter(|other| {
                    dist2(other.x, other.y, center.x, center.y) <= squared(GROUP_TILES * ts)
                })
                .collect();
            let value: u32 = members.iter().map(|member| unit_value(member.kind)).sum();
            let n = members.len() as f32;
            let at = (
                members.iter().map(|member| member.x).sum::<f32>() / n,
                members.iter().map(|member| member.y).sum::<f32>() / n,
            );
            (value, at)
        })
        .max_by(|a, b| a.0.cmp(&b.0).then(a.1 .0.total_cmp(&b.1 .0)));
    let units = push_units(memory);
    // `strikebig`: only a group worth `STRIKE_SHARE` of the push calls it back; smaller ones are
    // home defense's.
    let big = |value: u32| super::off("strikebig") || value as f32 >= ours * STRIKE_SHARE;
    // `strikejoin` (testing): a group too big for the push alone is struck all the same while the
    // push and Jeff's other fighters within `sjt` tiles of it (default 25) outweigh it `sjr` times
    // (default 1.2). On Classic against Pressure AI (player 2) Jeff led 9,500 to 3,900 at 8:00, and
    // the push's six Tanks turned for the enemy main while five Pressure Tanks stood at the third
    // with 51 of Jeff's Riflemen 20 tiles off: the third fell at 8:40 and the game was lost.
    let join = |value: u32, at: (f32, f32)| {
        if super::off("strikejoin") {
            return false;
        }
        let reach = super::param("sjt", 25.0) * ts;
        let home: f32 = observation
            .owned
            .iter()
            .filter(|unit| {
                is_fighter(unit.kind)
                    && unit.is_complete
                    && unit.hp > 0
                    && !units.contains(&unit.id)
                    && dist2(unit.x, unit.y, at.0, at.1) <= squared(reach)
            })
            .map(|unit| unit_value(unit.kind) as f32)
            .sum();
        ours + home >= value as f32 * super::param("sjr", 1.2)
    };
    let push = &mut memory.jeff_v1_1.push;
    match group {
        Some((value, at)) if ours >= value as f32 * STRIKE_RATIO && big(value) => {
            push.strike = Some((stored(at), tick));
        }
        Some((value, at)) if big(value) && join(value, at) => {
            push.strike = Some((stored(at), tick));
        }
        Some(_) => push.strike = None,
        None => {
            push.strike = push
                .strike
                .filter(|(_, seen)| tick.saturating_sub(*seen) < STRIKE_MEMORY_TICKS);
        }
    }
}

/// `pushstation`: the launched push is one of Jeff's Tank stations (`stations`), and a base calls
/// it home like any other. On Crossroads against Pressure AI the push's 11 Tanks held their anchor
/// 25 tiles from the third while a wave of 8 Tanks and 9 Panzerfausts walked past them to it, where
/// 1 of Jeff's 15 Tanks stood: the strike rule wanted the push alone 1.5 times the wave.
///
/// A base calls when an enemy force worth at least a Tank stands within `CALL_TILES` of its Depot
/// or extractors and outweighs Jeff's other fighters there `CALL_MARGIN` times. The push answers
/// when its centre lies within `ANSWER_TILES` of the base and it and those fighters together at
/// least match the force: it strikes the force, the base calling with the largest shortfall first,
/// and takes up its anchor or raid again once the force is gone (`STRIKE_MEMORY_TICKS` unseen).
fn answer_base(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    ours: f32,
    units: &[u32],
) {
    memory.jeff_v1_1.push.call.clear();
    if super::off("pushstation") {
        return;
    }
    if memory.jeff_v1_1.push.strike.is_some() {
        memory.jeff_v1_1.push.call = "striking".to_string();
        return;
    }
    let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
    let Some(center) = super::super::frontal::group_center(observation, &tanks) else {
        return;
    };
    // The heaviest force at any base, answered or not, for the trace.
    let mut heaviest: Option<(f32, String)> = None;
    let ts = observation.map.tile_size as f32;
    let depots: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .collect();
    let mut call: Option<(f32, (f32, f32))> = None;
    for depot in &depots {
        let far = dist2(center.0, center.1, depot.x, depot.y) > squared(ANSWER_TILES * ts);
        let sites: Vec<(f32, f32)> = std::iter::once((depot.x, depot.y))
            .chain(
                observation
                    .owned
                    .iter()
                    .filter(|unit| {
                        matches!(unit.kind, EntityKind::SteelMine | EntityKind::PumpJack)
                            && unit.hp > 0
                            && dist2(unit.x, unit.y, depot.x, depot.y)
                                <= squared(CALL_MINE_TILES * ts)
                            && depots.iter().all(|other| {
                                dist2(unit.x, unit.y, depot.x, depot.y)
                                    <= dist2(unit.x, unit.y, other.x, other.y)
                            })
                    })
                    .map(|unit| (unit.x, unit.y)),
            )
            // `spotters`: a force seen at the base's spotter post calls too.
            .chain(memory.jeff_v1_1.spotters.post_for((depot.x, depot.y), ts))
            .collect();
        let near = |x: f32, y: f32| {
            sites
                .iter()
                .any(|site| dist2(x, y, site.0, site.1) <= squared(CALL_TILES * ts))
        };
        let force: Vec<&AiEntitySummary> = observation
            .visible_enemies
            .iter()
            .filter(|enemy| is_fighter(enemy.kind) && enemy.hp > 0 && near(enemy.x, enemy.y))
            .collect();
        let value: f32 = force
            .iter()
            .map(|enemy| unit_value(enemy.kind) as f32)
            .sum();
        if force.is_empty() || value < unit_value(EntityKind::Tank) as f32 {
            continue;
        }
        let local: f32 = observation
            .owned
            .iter()
            .filter(|unit| {
                is_fighter(unit.kind)
                    && unit.is_complete
                    && unit.hp > 0
                    && !units.contains(&unit.id)
                    && near(unit.x, unit.y)
            })
            .map(|unit| unit_value(unit.kind) as f32)
            .sum();
        let verdict = if far {
            "far"
        } else if value <= local * CALL_MARGIN {
            "held"
        } else if ours + local < value * ANSWER_RATIO {
            "weak"
        } else {
            "answer"
        };
        if heaviest.as_ref().is_none_or(|(best, _)| value > *best) {
            heaviest = Some((
                value,
                format!(
                    "{} v{:.0} l{:.0} o{:.0} {verdict}",
                    depot.id, value, local, ours
                ),
            ));
        }
        if verdict != "answer" {
            continue;
        }
        let n = force.len() as f32;
        let at = (
            force.iter().map(|enemy| enemy.x).sum::<f32>() / n,
            force.iter().map(|enemy| enemy.y).sum::<f32>() / n,
        );
        let shortfall = value - local;
        if call.is_none_or(|(best, _)| shortfall > best) {
            call = Some((shortfall, at));
        }
    }
    if let Some((_, at)) = call {
        memory.jeff_v1_1.push.strike = Some((stored(at), observation.tick));
    }
    memory.jeff_v1_1.push.call = heaviest.map(|(_, text)| text).unwrap_or_default();
}

/// A place the push might raid: where, and what is there.
struct Candidate {
    at: (f32, f32),
    worth: f32,
}

/// Every enemy base seen, the enemy main, and the resource fields nearer the enemy start that have
/// not been seen empty.
fn candidates(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    push: &mut PushMemory,
    enemy_main: (f32, f32),
) -> Vec<Candidate> {
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let near =
        |a: (f32, f32), b: (f32, f32), tiles: f32| dist2(a.0, a.1, b.0, b.1) <= squared(tiles * ts);
    let buildings: Vec<(EntityKind, (f32, f32))> = push
        .buildings
        .values()
        .map(|building| (building.kind, point(building.at)))
        .collect();
    let worth_near = |at: (f32, f32)| -> f32 {
        buildings
            .iter()
            .filter(|(_, building)| near(*building, at, BASE_TILES))
            .map(|(kind, _)| unit_value(*kind) as f32)
            .sum()
    };
    let depots: Vec<(f32, f32)> = buildings
        .iter()
        .filter(|(kind, _)| *kind == EntityKind::ResourceDepot)
        .map(|(_, at)| *at)
        .collect();
    let mut found: Vec<Candidate> = depots
        .iter()
        .map(|at| Candidate {
            at: *at,
            worth: worth_near(*at),
        })
        .collect();
    // Extractors seen without their Depot.
    for (kind, at) in &buildings {
        if matches!(kind, EntityKind::SteelMine | EntityKind::PumpJack)
            && !found.iter().any(|base| near(base.at, *at, BASE_TILES))
        {
            found.push(Candidate {
                at: *at,
                worth: worth_near(*at),
            });
        }
    }
    if !found
        .iter()
        .any(|base| near(base.at, enemy_main, BASE_TILES))
    {
        found.push(Candidate {
            at: enemy_main,
            worth: MAIN_WORTH,
        });
    }
    // Resource fields that may hold a base: seen with nothing there, they are passed over a while.
    let enemy_id = enemy_player(observation).map(|player| player.id);
    push.empty.retain(|_, until| tick < *until);
    for cluster in analysis.resource_clusters() {
        if cluster.nearest_start_player_id != enemy_id || push.empty.contains_key(&cluster.id) {
            continue;
        }
        let at = tile_center(
            (cluster.center_tile.x, cluster.center_tile.y),
            observation.map.tile_size,
        );
        if found.iter().any(|base| near(base.at, at, BASE_TILES))
            || observation
                .owned
                .iter()
                .any(|unit| unit.kind.is_building() && near((unit.x, unit.y), at, OWN_FIELD_TILES))
        {
            continue;
        }
        if observation
            .owned
            .iter()
            .any(|unit| near((unit.x, unit.y), at, SIGHT_TILES))
        {
            push.empty.insert(cluster.id, tick + EMPTY_TICKS);
            continue;
        }
        found.push(Candidate {
            at,
            worth: SUSPECTED_WORTH,
        });
    }
    found
}

/// Where the scout looks (`super::scout`): the enemy bases seen and the resource fields nearer the
/// enemy start not seen empty, the enemy main left out.
pub(in crate::ai_core::decision) fn scout_points(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    memory: &mut AiDecisionMemory,
    enemy_main: (f32, f32),
) -> Vec<(f32, f32)> {
    let ts = observation.map.tile_size as f32;
    candidates(
        observation,
        analysis,
        &mut memory.jeff_v1_1.push,
        enemy_main,
    )
    .into_iter()
    .map(|candidate| candidate.at)
    .filter(|at| dist2(at.0, at.1, enemy_main.0, enemy_main.1) > squared(BASE_TILES * ts))
    .collect()
}

/// The enemy bases and likely base sites a raid might hit, with their worth: the enemy main left out.
pub(in crate::ai_core::decision) fn raid_candidates(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    memory: &mut AiDecisionMemory,
    enemy_main: (f32, f32),
) -> Vec<((f32, f32), f32)> {
    let ts = observation.map.tile_size as f32;
    candidates(
        observation,
        analysis,
        &mut memory.jeff_v1_1.push,
        enemy_main,
    )
    .into_iter()
    .filter(|candidate| {
        dist2(candidate.at.0, candidate.at.1, enemy_main.0, enemy_main.1) > squared(BASE_TILES * ts)
    })
    .map(|candidate| (candidate.at, candidate.worth))
    .collect()
}

/// The enemy Depots seen and not since seen gone, the enemy main's left out.
pub(in crate::ai_core::decision) fn known_depots(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    enemy_main: (f32, f32),
) -> Vec<(f32, f32)> {
    let ts = observation.map.tile_size as f32;
    memory
        .jeff_v1_1
        .push
        .buildings
        .values()
        .filter(|building| building.kind == EntityKind::ResourceDepot)
        .map(|building| point(building.at))
        .filter(|at| dist2(at.0, at.1, enemy_main.0, enemy_main.1) > squared(BASE_TILES * ts))
        .collect()
}

/// `sweep`: the enemy buildings remembered, their kind and where.
pub(in crate::ai_core::decision) fn remembered_buildings(
    memory: &AiDecisionMemory,
) -> Vec<(EntityKind, (f32, f32))> {
    memory
        .jeff_v1_1
        .push
        .buildings
        .values()
        .map(|building| (building.kind, point(building.at)))
        .collect()
}

/// `sweep`: the enemy army remembered, in value.
pub(in crate::ai_core::decision) fn remembered_enemy_value(memory: &AiDecisionMemory) -> f32 {
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .map(|sighting| sighting.value as f32)
        .sum()
}

/// The nearest living enemy's start.
pub(in crate::ai_core::decision) fn enemy_main(observation: &AiObservation) -> Option<(f32, f32)> {
    enemy_player(observation)
        .map(|player| tile_center(player.start_tile, observation.map.tile_size))
}

/// Remembered enemy strength within `radius_tiles` of `at`.
pub(in crate::ai_core::decision) fn threat_near(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    at: (f32, f32),
    radius_tiles: f32,
) -> f32 {
    threat_at(observation, &memory.jeff_v1_1.push, at, radius_tiles)
}

/// The base the launched push raids, and the side it comes in from (see the module docs).
#[allow(clippy::too_many_arguments)]
fn raid_target(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    center: (f32, f32),
    enemy_main: (f32, f32),
    ours: f32,
    standoff_tiles: f32,
) -> Option<RaidTarget> {
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let analysis = map_analysis.filter(|_| !super::off("raid"))?;
    let push = &mut memory.jeff_v1_1.push;
    push.hot.retain(|_, until| tick < *until);
    if push.target.is_some() && tick.saturating_sub(push.retargeted) < RETARGET_TICKS {
        return push.target;
    }
    push.retargeted = tick;
    let found = candidates(observation, analysis, push, enemy_main);
    let push = &memory.jeff_v1_1.push;
    let mut scored: Vec<RaidTarget> = Vec::new();
    for candidate in found {
        let key = stored(candidate.at);
        if push.hot.keys().any(|hot| {
            dist2(point(*hot).0, point(*hot).1, candidate.at.0, candidate.at.1)
                <= squared(BASE_TILES * ts)
        }) {
            continue;
        }
        let defence = threat_at(observation, push, candidate.at, DEFENCE_TILES);
        if ours < defence * RAID_RATIO {
            continue;
        }
        let around = |at: (f32, f32)| {
            if dist2(at.0, at.1, candidate.at.0, candidate.at.1) <= squared(DEFENCE_TILES * ts) {
                0.0
            } else {
                threat_at(observation, push, at, THREAT_TILES)
            }
        };
        let direct = approach::route_threat(analysis, center, candidate.at, &around);
        let (side, path) = if direct > ours * SIDESTEP_SHARE {
            match approach::safest_side(
                analysis,
                observation,
                center,
                enemy_main,
                candidate.at,
                standoff_tiles,
                &around,
            ) {
                Some((side, risk)) if risk <= direct * 0.5 => (Some(side), risk),
                _ if direct > ours * BLOCKED_SHARE => continue,
                _ => (None, direct),
            }
        } else {
            (None, direct)
        };
        let travel = dist2(center.0, center.1, candidate.at.0, candidate.at.1).det_sqrt() / ts;
        let score = candidate.worth / (1.0 + defence + 0.5 * path) / (1.0 + travel / TRAVEL_TILES);
        scored.push(RaidTarget {
            at: key,
            side,
            score: (score * 1000.0) as i64,
        });
    }
    let best = scored.iter().max_by_key(|target| target.score).copied();
    let current = push.target.and_then(|current| {
        scored
            .iter()
            .find(|target| target.at == current.at)
            .copied()
    });
    let chosen = match (current, best) {
        (Some(current), Some(best))
            if (best.score as f32) < current.score as f32 * SWITCH_RATIO =>
        {
            Some(current)
        }
        (_, best) => best,
    };
    memory.jeff_v1_1.push.target = chosen;
    chosen
}

/// Where V1.1's launched push makes for: a gathering group it strikes, else the base it raids,
/// else the anchor it holds along the enemy's route, else `fallback` (see the module docs). Sets
/// the side the push comes in from. `None` for V1.0.
#[allow(clippy::too_many_arguments)]
pub(in crate::ai_core::decision) fn objective(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    own_base: (f32, f32),
    enemy_main: (f32, f32),
    fallback: (f32, f32),
    standoff_tiles: f32,
) -> Option<(f32, f32)> {
    if !v1_1(memory) {
        return None;
    }
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    join_reinforcements(observation, memory);
    let units = push_units(memory);
    let ours = push_army(observation, &units, 0);
    note_strike(observation, memory, ours);
    answer_base(observation, memory, ours, &units);
    memory.jeff_v1_1.push.short = memory.jeff_v1_1.push.strike.is_some();
    if let Some((at, _)) = memory.jeff_v1_1.push.strike {
        memory.approach.force(None);
        return Some(point(at));
    }
    let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
    let center = super::super::frontal::group_center(observation, &tanks)?;
    // `goin`: far ahead, the push drives into the nearest known enemy base instead of holding short.
    memory.jeff_v1_1.push.going_in = false;
    // `peakkill` (testing, off): the Tanks seen dying since that peak come off it. On Classic
    // against Pressure AI (s84 p2) the push killed 16 Tanks from 8:00 to 10:00 and then outweighed
    // everything remembered 3.3 times with 7 Tanks, but the 3-minute peak still counted the dead.
    let peak = memory.jeff_v1_1.push.peak_tanks.0;
    let peak = if super::off("peakkill") {
        peak
    } else {
        let since = memory
            .jeff_v1_1
            .tanks_killed
            .saturating_sub(memory.jeff_v1_1.push.peak_kills);
        peak.saturating_sub(since as usize)
    };
    let enemy_tanks = peak.max(memory.recent_enemy_tanks());
    // `gtr` (testing, `JEFF_V11_LINE`, default `GOIN_RATIO`): the Tank lead it needs over the most
    // enemy Tanks remembered at once in the last 3 minutes. Against Eco AI on Wald des Todes (s83 p2)
    // the push outweighed every enemy remembered 2.5-23 times from 9:30 to 11:30 with 12 Tanks to a
    // peak of 8, stood off Eco's Tanks at home, and lost the game; such held pushes came in 12 of 13
    // drawn games against Eco and all 5 against Pressure.
    // `gtrmin` (testing, default 0): `gtr` only for a push of at least this many Tanks. At 1.25 on
    // Open Basin against Pressure AI (s82 p1) a 3-Tank push drove in at 6:30 on 640 remembered to a
    // real 3,650 and lost a won game; The River lost three so.
    if !super::off("goin")
        && ours >= enemy_army(observation, memory) * GOIN_RATIO
        && tanks.len() as f32
            >= enemy_tanks as f32
                * if tanks.len() as f32 >= super::param("gtrmin", 0.0) {
                    super::param("gtr", GOIN_RATIO)
                } else {
                    GOIN_RATIO
                }
    {
        let nearest = known_depots(observation, memory, enemy_main)
            .into_iter()
            .chain(std::iter::once(enemy_main))
            .min_by(|a, b| {
                dist2(a.0, a.1, center.0, center.1).total_cmp(&dist2(b.0, b.1, center.0, center.1))
            });
        if let Some(base) = nearest {
            memory.approach.force(None);
            memory.jeff_v1_1.push.going_in = true;
            memory.jeff_v1_1.push.rally = None;
            return Some(base);
        }
    }
    // `hitexp` (testing): the push makes for the nearest known enemy base past its main instead of
    // the enemy natural. Against Pressure AI V1.1 killed its first enemy Depot at 11:55 in lost
    // games (8:12 in won ones) while Pressure ran 4-5 bases by 8:00.
    if !super::off("hitexp") {
        let nearest = known_depots(observation, memory, enemy_main)
            .into_iter()
            .min_by(|a, b| {
                dist2(a.0, a.1, center.0, center.1).total_cmp(&dist2(b.0, b.1, center.0, center.1))
            });
        if let Some(base) = nearest {
            memory.approach.force(None);
            memory.jeff_v1_1.push.rally = None;
            return Some(base);
        }
    }
    let anchors = if super::off("anchors") {
        Vec::new()
    } else {
        anchors(observation, map_analysis, own_base, fallback)
    };
    let target = |anchor: usize| anchors.get(anchor).copied().unwrap_or(fallback);
    if let Some(raid) = raid_target(
        observation,
        map_analysis,
        memory,
        center,
        enemy_main,
        ours,
        standoff_tiles,
    ) {
        memory.approach.force(raid.side);
        // Reinforcements gather at the last anchor behind the push.
        let behind = (0..anchors.len())
            .rev()
            .find(|anchor| {
                let at = target(*anchor);
                dist2(at.0, at.1, own_base.0, own_base.1)
                    <= dist2(center.0, center.1, own_base.0, own_base.1)
            })
            .map(target);
        memory.jeff_v1_1.push.rally = behind.map(stored);
        return Some(point(raid.at));
    }
    memory.approach.force(None);
    let front = front_value(observation, &units);
    let ahead =
        ours >= route_army(observation, map_analysis, memory) * ADVANCE_RATIO && ours >= front;
    let push = &mut memory.jeff_v1_1.push;
    let at = target(push.anchor);
    let reached = dist2(center.0, center.1, at.0, at.1) <= squared(ANCHOR_REACHED_TILES * ts);
    if reached {
        push.holding_since.get_or_insert(tick);
    } else {
        push.holding_since = None;
    }
    let step_due = tick.saturating_sub(push.last_step) >= STEP_TICKS;
    let held = push
        .holding_since
        .is_some_and(|since| tick.saturating_sub(since) >= ANCHOR_HOLD_TICKS);
    if step_due && front > ours && push.anchor > 0 {
        push.anchor -= 1;
        push.last_step = tick;
        push.holding_since = None;
    } else if step_due && ahead && held && push.anchor < anchors.len() {
        push.anchor += 1;
        push.last_step = tick;
        push.holding_since = None;
    }
    push.rally = Some(stored(target(push.anchor)));
    push.short = push.anchor < anchors.len();
    Some(target(push.anchor))
}

/// The value of the visible enemy fighters within `FRONT_TILES` of the push units.
fn front_value(observation: &AiObservation, units: &[u32]) -> f32 {
    let ts = observation.map.tile_size as f32;
    observation
        .visible_enemies
        .iter()
        .filter(|enemy| is_fighter(enemy.kind) && enemy.hp > 0)
        .filter(|enemy| {
            observation.owned.iter().any(|unit| {
                units.contains(&unit.id)
                    && dist2(unit.x, unit.y, enemy.x, enemy.y) <= squared(FRONT_TILES * ts)
            })
        })
        .map(|enemy| unit_value(enemy.kind) as f32)
        .sum()
}

/// Free Tanks that reached the launched push's rally point join it, with two Riflemen each from
/// those that came along.
fn join_reinforcements(observation: &AiObservation, memory: &mut AiDecisionMemory) {
    let Some(rally) = memory.jeff_v1_1.push.rally.map(point) else {
        return;
    };
    let ts = observation.map.tile_size as f32;
    let reserved = memory.squad_reserved();
    let free = |unit: &&AiEntitySummary, kind: EntityKind| {
        unit.kind == kind
            && unit.is_complete
            && unit.hp > 0
            && dist2(unit.x, unit.y, rally.0, rally.1) <= squared(JOIN_TILES * ts)
            && Some(unit.id) != memory.home_defensive_tank
            && memory.containment.active_scout != Some(unit.id)
            && !memory.containment.active_tanks.contains(&unit.id)
            && !memory.containment.active_riflemen.contains(&unit.id)
            && !memory.containment.stuck_tanks.contains_key(&unit.id)
            && !memory.later_bases.guards.contains(&unit.id)
            && !memory.expansion_security.riflemen.contains(&unit.id)
            && !memory.jeff_v1_1.strike.party.contains(&unit.id)
            && !reserved.contains(&unit.id)
    };
    let tanks: Vec<u32> = observation
        .owned
        .iter()
        .filter(|unit| free(unit, EntityKind::Tank))
        .map(|unit| unit.id)
        .collect();
    let riflemen: Vec<u32> = observation
        .owned
        .iter()
        .filter(|unit| free(unit, EntityKind::Rifleman))
        .map(|unit| unit.id)
        .take(tanks.len() * super::RIFLES_PER_TANK)
        .collect();
    memory.containment.active_tanks.extend(tanks);
    memory.containment.active_riflemen.extend(riflemen);
}

/// Where V1.1's new Tanks rally while its push is out: the push's rally point. Under `tankgroup`
/// they rally home and leave in a convoy (`convoy`): each new Tank drove alone to the rally point,
/// at times the enemy natural, across the map past the enemy (Classic against Pressure AI, from
/// 7:29).
pub(in crate::ai_core::decision) fn reinforcement_rally(
    memory: &AiDecisionMemory,
) -> Option<(f32, f32)> {
    let launched = memory.containment.wave_launched && !memory.containment.recovery_active;
    memory
        .jeff_v1_1
        .push
        .rally
        .filter(|_| launched && v1_1(memory) && super::off("tankgroup"))
        .map(point)
}

/// Every enemy fighter remembered, at full value: a sighting leaves only once its spot is seen
/// without it. Faded, Pressure AI's 12 Tanks unseen for a minute counted 3,354 against a 9,740 push,
/// which drove in and lost 5 Tanks.
fn enemy_army(observation: &AiObservation, memory: &AiDecisionMemory) -> f32 {
    let _ = observation;
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .map(|sighting| sighting.value as f32)
        .sum()
}

/// `pushclose`: where a push that stopped on contact but has nothing in range closes in.
///
/// The push stops once an enemy Tank or anti-Tank unit is within `contact_stop_tiles` (18) of it,
/// and its Tanks then shoot only what stands inside their 14-tile reach, else hold. On Crossroads as
/// player 2 against Pressure AI (s81) the launched push of 9 Tanks, worth 6,810 against 1,580 of
/// enemy fighters remembered, held at (72,36) for 80 s with Pressure's Tanks and Panzerfausts 14-18
/// tiles off, while Pressure (five bases to Jeff's three) built back to 6,210 and beat it. With the
/// push worth at least `pcl` (default 2) times every enemy fighter remembered, it attack-moves onto
/// the unit it stopped for.
pub(in crate::ai_core::decision) fn close_in(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    live: bool,
    contact: Option<u32>,
) -> Option<(f32, f32)> {
    if !live || super::off("pushclose") {
        return None;
    }
    let enemy = observation
        .visible_enemies
        .iter()
        .find(|enemy| Some(enemy.id) == contact && enemy.hp > 0)?;
    (value_lead(observation, memory) >= super::param("pcl", 2.0)).then_some((enemy.x, enemy.y))
}

/// `svalue` (testing): the push's own value over every enemy fighter remembered.
pub(in crate::ai_core::decision) fn value_lead(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> f32 {
    let units = push_units(memory);
    push_army(observation, &units, 0) / enemy_army(observation, memory).max(1.0)
}

/// `bigrecall`: the enemy remembered behind the launched push is worth at least `BIG_RECALL_SHARE`
/// of the push, and the push stands more than `BIG_RECALL_KEEP_TILES` from the enemy main (killing
/// the main ends the game).
pub(in crate::ai_core::decision) fn big_recall_due(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    enemy_main: Option<(f32, f32)>,
) -> bool {
    let units = push_units(memory);
    let ours = push_army(observation, &units, 0);
    if ours <= 0.0 || behind_push(observation, memory) < ours * super::param("brs", BIG_RECALL_SHARE) {
        return false;
    }
    let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
    let Some(center) = super::super::frontal::group_center(observation, &tanks) else {
        return false;
    };
    let ts = observation.map.tile_size as f32;
    enemy_main.is_none_or(|main| {
        dist2(center.0, center.1, main.0, main.1) > squared(BIG_RECALL_KEEP_TILES * ts)
    })
}
const BIG_RECALL_SHARE: f32 = 0.5;
const BIG_RECALL_KEEP_TILES: f32 = 25.0;

/// The most enemy Tanks remembered at once lately (`goin`, `southroute`).
pub(in crate::ai_core::decision) fn peak_enemy_tanks(memory: &AiDecisionMemory) -> usize {
    memory.jeff_v1_1.push.peak_tanks.0
}

/// V1.1's push for the decision trace: launched, its weight and the enemy's near the route, its
/// raid target and side, anchor, strike, the bases it knows and the targets it has dropped.
pub(in crate::ai_core::decision) fn trace_line(
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &AiDecisionMemory,
) -> Option<String> {
    if !v1_1(memory) {
        return None;
    }
    let push = &memory.jeff_v1_1.push;
    let launched = memory.containment.wave_launched && !memory.containment.recovery_active;
    let units = push_units(memory);
    let behind = behind_push(observation, memory);
    let bases = push
        .buildings
        .values()
        .filter(|building| building.kind == EntityKind::ResourceDepot)
        .count();
    Some(format!(
        // The trace keeps 256 characters a line: the aim comes before the unit ids.
        "v1_1_push launched={launched} gate={} mv={} nat_dead={} main_dead={} mvb={} nfw={} tanks={} enemy_army={:.0} ours={:.0} route_army={:.0} behind={:.0} fell={} target={:?} anchor={} short={} strike={:?} rally={:?} riflemen={} hot={} ids={:?} scout={:?} car={:?}{} {} convoy={} goin={} forced={}/{} enemy_depots_known={bases} enemies_known={} {}{}",
        memory.containment.gate_note,
        memory.containment.march_note,
        memory.enemy_natural_destroyed,
        memory.enemy_main_destroyed,
        memory.jeff_v1_1.main_unseen_blocks,
        memory.jeff_v1_1.natfirst_waits,
        memory.containment.active_tanks.len(),
        enemy_army(observation, memory),
        push_army(observation, &units, 0),
        route_army(observation, map_analysis, memory),
        behind,
        push.fell,
        push.target.map(|target| (target.at, target.side)),
        push.anchor,
        push.short,
        push.strike.map(|(at, _)| at),
        push.rally,
        memory.containment.active_riflemen.len(),
        push.hot.len(),
        memory.containment.active_tanks,
        memory.containment.active_scout,
        memory.jeff_v1_1.scout.unit,
        memory.jeff_v1_1.scout.mode,
        super::south_route::trace(memory),
        push.convoy.len(),
        push.going_in,
        push.forced,
        push.forced_waves,
        push.enemies.len(),
        memory.jeff_v1_1.tank_pause.trace(),
        super::fb_face::trace(memory),
    ))
}

/// V1.1's spotter when no Scout Car is ready: the free Rifleman nearest `rally`.
pub(in crate::ai_core::decision) fn spotter(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    rally: (f32, f32),
) -> Option<u32> {
    if !v1_1(memory) {
        return None;
    }
    let reserved = memory.squad_reserved();
    observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Rifleman && unit.is_complete && unit.hp > 0)
        .filter(|unit| {
            !memory.containment.active_riflemen.contains(&unit.id)
                && !memory.expansion_security.riflemen.contains(&unit.id)
                && !memory.later_bases.guards.contains(&unit.id)
                && !reserved.contains(&unit.id)
        })
        .min_by(|a, b| {
            dist2(a.x, a.y, rally.0, rally.1)
                .total_cmp(&dist2(b.x, b.y, rally.0, rally.1))
                .then(a.id.cmp(&b.id))
        })
        .map(|unit| unit.id)
}

/// V1.1's field check in place of the Tank count: whether the push falls back home. Outweighed on
/// a raid, it drops the target as too hot and turns elsewhere, falling back only when routed;
/// outweighed on the rolling line short of its first anchor, it falls back; further out it steps
/// back an anchor instead (`objective`). `None` for V1.0.
pub(in crate::ai_core::decision) fn outweighed(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
) -> Option<bool> {
    if !v1_1(memory) {
        return None;
    }
    let units = push_units(memory);
    let ours = push_army(observation, &units, 0);
    let seen = front_value(observation, &units);
    let own = own_front_value(observation, &units);
    // `contactfront`: the push weighs only the enemies its own units see. A wave a spotter sees
    // gathering 16 tiles off is a warning, not a fight: on Classic against Pressure AI, 19 of 21
    // falls back from the first anchor with spotters out came where the enemy in the push's own
    // sight was the smaller, and the waves then met the re-forming push at home.
    let front = if super::off("contactfront") {
        seen
    } else {
        own
    };
    if front <= ours {
        return Some(false);
    }
    let tick = observation.tick;
    let push = &mut memory.jeff_v1_1.push;
    let (why, falls) = if let Some(target) = push.target.take() {
        push.hot.insert(target.at, tick + HOT_TICKS);
        push.retargeted = 0;
        ("raid", front > ours * ROUT_RATIO)
    } else if push.forced && push.anchor == 0 {
        // A forced wave short of its first anchor falls back only when routed, as on a raid: it
        // would otherwise turn round at the first enemy it saw.
        ("forced", front > ours * ROUT_RATIO)
    } else if super::off("holdfirst") {
        // `fbratio` (testing, off): the first anchor gives way only at this many times the push's
        // weight. Against Eco AI every first-anchor fall back came at 1.00-1.29 times, and the
        // minute after cost 5.5 Tanks for 3.2 (Doppelganger, 26 falls).
        let ratio =
            crate::ai_core::profiles::jeff_v1_1_param("fbratio").map_or(0.0, |n| n.max(0.0));
        if ratio > 0.0 {
            ("anchor", push.anchor == 0 && front > ours * ratio)
        } else {
            ("anchor", push.anchor == 0)
        }
    } else {
        // `holdfirst`: at its first anchor, a choke with home behind it, the push too gives way
        // only when routed, as on a raid: it turned round at enemies 1.0-1.3 times its weight.
        ("anchor", push.anchor == 0 && front > ours * ROUT_RATIO)
    };
    if falls {
        push.fell = format!(
            "{}:{why}:f{seen:.0}s{own:.0}o{ours:.0}",
            tick / config::TICK_HZ
        );
    }
    Some(falls)
}

/// The remembered enemy strength (faded) nearer Jeff's main than the push's Tanks are and more
/// than `FRONT_TILES` from them: a force the push has walked past. 0 with no Tanks out.
pub(in crate::ai_core::decision) fn behind_push(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> f32 {
    let tanks: Vec<u32> = memory.containment.active_tanks.iter().copied().collect();
    let launched = memory.containment.wave_launched && !memory.containment.recovery_active;
    let Some(center) =
        super::super::frontal::group_center(observation, &tanks).filter(|_| launched)
    else {
        return 0.0;
    };
    let ts = observation.map.tile_size as f32;
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    let reach = dist2(center.0, center.1, home.0, home.1);
    memory
        .jeff_v1_1
        .push
        .enemies
        .values()
        .filter(|sighting| {
            let at = point(sighting.at);
            dist2(at.0, at.1, home.0, home.1) < reach
                && dist2(at.0, at.1, center.0, center.1) > squared(FRONT_TILES * ts)
        })
        .map(|sighting| faded(observation, sighting))
        .sum()
}

/// Notes a fall back that `outweighed` did not order, for the trace.
pub(in crate::ai_core::decision) fn note_fell(
    observation: &AiObservation,
    memory: &mut AiDecisionMemory,
    why: &str,
) {
    if !v1_1(memory) {
        return;
    }
    let units = push_units(memory);
    let front = front_value(observation, &units);
    let own = own_front_value(observation, &units);
    let ours = push_army(observation, &units, 0);
    memory.jeff_v1_1.push.fell = format!(
        "{}:{why}:f{front:.0}s{own:.0}o{ours:.0}",
        observation.tick / config::TICK_HZ
    );
}

/// The part of `front_value` within sight of the push's own units.
fn own_front_value(observation: &AiObservation, units: &[u32]) -> f32 {
    let ts = observation.map.tile_size as f32;
    observation
        .visible_enemies
        .iter()
        .filter(|enemy| is_fighter(enemy.kind) && enemy.hp > 0)
        .filter(|enemy| {
            observation.owned.iter().any(|unit| {
                let sight = config::unit_stats(unit.kind).map_or(9.0, |s| s.sight_tiles as f32);
                units.contains(&unit.id)
                    && dist2(unit.x, unit.y, enemy.x, enemy.y)
                        <= squared(FRONT_TILES.min(sight) * ts)
            })
        })
        .map(|enemy| unit_value(enemy.kind) as f32)
        .sum()
}
