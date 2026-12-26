//! Jeff's AI V1.1 counter-strikes the enemy's outer bases in its early power spike (`counter`,
//! testing). In the 25 lost 20-minute games against Pressure AI (lgmatch) Jeff's army led
//! 1.9-2.2 times from 4:00 to 5:30 (26-28 Riflemen and 2-4 Tanks against 7-10 Riflemen, 10-14
//! Panzerfausts and 0-2 Tanks), all of it at home, while Pressure took its fourth base at 6:02 and
//! its fifth at 6:24, half way across the map; its fifth before 7:00 went with 15-18-2, later with
//! 68-7-8. Jeff's extractors fell behind from 5:00 and its army from 9:00.
//!
//! - **When**: from `FROM_SECS` to `TO_SECS`, once an enemy wave has come near Jeff's bases in the
//!   last `WAVE_TICKS` and none is near them now (`cwave`), while Jeff's fighters outweigh every
//!   enemy fighter remembered `ARMY_RATIO` times.
//! - **Party**: the healthy Riflemen the Rifle split posted past what each post keeps (`KEEP_MAIN`,
//!   `KEEP_NATURAL`, `KEEP_BASE`), at least `MIN_RIFLES`, and the free Tanks past `KEEP_TANKS` at
//!   home (the home Tank counted), at least `MIN_TANKS`.
//! - **Target**: an enemy Depot seen and not since seen gone, clear of the enemy main, else an enemy
//!   field nearer the enemy start not seen empty, within `FIELD_REACH_TILES` and `FIELD_SHARE` of the
//!   way to the enemy main: the least defended for the way among those whose
//!   remembered defence and route the party outweighs `LAUNCH_RATIO` times (the Rifle raid's
//!   choice).
//! - **Out**: the Riflemen attack-move at a point `STEP_TILES` ahead of their centre, so they keep
//!   together (strung out, the first strike met three Tanks with half its Riflemen), the Tanks `FOLLOW_TILES` behind their centre, so
//!   Panzerfausts meet the Riflemen first.
//! - **Hit**: the guards, then the Depot (Tanks too), then the extractors, foundations and Engineers
//!   near it; a kill goes to the denial watch. Then on to the next target that passes until
//!   `END_SECS`, or home.
//! - **Home**: outmatched near the party (`RUN_RATIO`), down to `LOSS_SHARE`, out too long, the
//!   Riflemen gone, more enemy Tanks near it than it has (`ctank`: Riflemen cannot hurt them; the
//!   first strike died to Pressure's Tanks built from 5:30), or a Jeff base attacked (`ALARM_VALUE` within `ALARM_TILES` of a Depot): back to
//!   the nearest Jeff Depot, and the target is left alone for `HOT_TICKS`.

use super::push::unit_value;
use super::stations::RiflePost;
use super::*;
use crate::ai_core::decision::geometry::{clamp_to_map, dist2, squared, tile_center};
use crate::ai_core::observation::AiEntityState;
use rts_rules::math::GameplayMath as _;

const FROM_SECS: f32 = 270.0;
const TO_SECS: f32 = 360.0;
/// No new target past this; the party finishes the one it has and goes home.
const END_SECS: f32 = 480.0;
/// An enemy wave: this much enemy fighter value remembered within `WAVE_TILES` of a Jeff Depot.
const WAVE_VALUE: u32 = 300;
const WAVE_TILES: f32 = 30.0;
/// The strike goes within this long of the last wave...
const WAVE_TICKS: u32 = config::TICK_HZ * 120;
/// ... once no more than `QUIET_VALUE` was seen that close in the last `QUIET_TICKS`.
const QUIET_VALUE: u32 = 150;
const QUIET_TICKS: u32 = config::TICK_HZ * 15;
const ARMY_RATIO: f32 = 1.5;
const MIN_RIFLES: usize = 12;
const MAX_RIFLES: usize = 30;
const KEEP_MAIN: usize = 2;
const KEEP_NATURAL: usize = 3;
const KEEP_BASE: usize = 2;
const MIN_TANKS: usize = 1;
const MAX_TANKS: usize = 4;
const KEEP_TANKS: usize = 1;
/// A unit sets out with this share of its health or more.
const SET_OUT_HP: f32 = 0.8;
const LAUNCH_RATIO: f32 = 1.5;
const DEFENCE_TILES: f32 = 16.0;
const ROUTE_TILES: f32 = 10.0;
const ROUTE_STEP_TILES: f32 = 6.0;
/// A remembered enemy counts fully when just seen and fades to nothing over this long.
const FADE_TICKS: u32 = config::TICK_HZ * 90;
const RUN_RATIO: f32 = 1.0;
const DANGER_TILES: f32 = 14.0;
const LOSS_SHARE: f32 = 0.5;
const ARRIVE_TILES: f32 = 9.0;
/// A Depot this close to the target point is the target's.
const DEPOT_TILES: f32 = 10.0;
/// A known Depot is worth this many likely base sites.
const KNOWN_WORTH: f32 = 3.0;
/// A field seen empty is passed over this long; fields this close to a Jeff building are Jeff's.
const EMPTY_TICKS: u32 = config::TICK_HZ * 120;
const OWN_FIELD_TILES: f32 = 15.0;
const SITE_TILES: f32 = 12.0;
/// Enemy fighters this close to the target are fought before the Depot.
const GUARD_TILES: f32 = 14.0;
/// The target point is in sight with a party Rifleman this close.
const SIGHT_TILES: f32 = 7.0;
const OUT_TICKS: u32 = config::TICK_HZ * 150;
const HIT_TICKS: u32 = config::TICK_HZ * 45;
const HOT_TICKS: u32 = config::TICK_HZ * 120;
const REST_TICKS: u32 = config::TICK_HZ * 20;
const REORDER_TICKS: u32 = config::TICK_HZ * 2;
/// Orders to a point go again when it moved this far or the unit stands idle.
const REAIM_TILES: f32 = 2.0;
/// Home once the party's centre is this close to a Jeff Depot.
const HOME_TILES: f32 = 14.0;
/// A Rifleman with an enemy fighter this close is fighting and keeps its own target.
const FIGHT_TILES: f32 = 7.0;
/// Travel to a target costs its score one share per this many tiles.
const TRAVEL_TILES: f32 = 60.0;
/// Depots this close to the enemy main are left alone.
const MAIN_CLEAR_TILES: f32 = 30.0;
/// The Tanks keep this far behind the Riflemen's centre.
const FOLLOW_TILES: f32 = 3.0;
/// Out, the Riflemen make for a point this far ahead of their centre, so the party stays together.
const STEP_TILES: f32 = 7.0;
/// A likely field is a target only this close to the party and at most this share of the way from
/// Jeff's main to the enemy's: two strikes walked 90 s to empty fields in the enemy's corner.
const FIELD_REACH_TILES: f32 = 75.0;
const FIELD_SHARE: f32 = 0.7;
/// A Jeff base is attacked with this much enemy fighter value in sight this close to a Depot.
const ALARM_VALUE: u32 = 300;
const ALARM_TILES: f32 = 14.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Out,
    Hit,
    Home,
}

/// V1.1's counter-strike.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct CounterMemory {
    rifles: BTreeSet<u32>,
    tanks: BTreeSet<u32>,
    phase: Option<Phase>,
    target: Option<(i32, i32)>,
    /// The party's size when it set out, and when the current phase began.
    start: usize,
    since: u32,
    /// Group orders: when last given.
    ordered: u32,
    /// Per-unit point orders: when and where.
    aimed: BTreeMap<u32, (u32, (i32, i32))>,
    checked: u32,
    /// When an enemy wave was last near Jeff's bases.
    wave: Option<u32>,
    empty: BTreeMap<u32, u32>,
    hot: BTreeMap<(i32, i32), u32>,
    rest_until: u32,
    depot_seen: bool,
    weighed: (u32, u32),
    sent: u32,
    kills: u32,
    why: &'static str,
    /// Why the last launch look did not go.
    look: String,
}

impl CounterMemory {
    pub(in crate::ai_core::decision) fn holds(&self, id: u32) -> bool {
        self.rifles.contains(&id) || self.tanks.contains(&id)
    }

    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.rifles.iter().chain(self.tanks.iter()).copied()
    }

    /// The trace token for the matchup line.
    fn token(&self) -> String {
        let phase = match self.phase {
            Some(Phase::Out) => "O",
            Some(Phase::Hit) => "H",
            Some(Phase::Home) => "B",
            None => "-",
        };
        format!(
            " cs={phase}{}r{}t/{} w{}/{} s{}k{} {} {}",
            self.rifles.len(),
            self.tanks.len(),
            self.start,
            self.weighed.0,
            self.weighed.1,
            self.sent,
            self.kills,
            self.why,
            self.look
        )
    }
}

pub(in crate::ai_core::decision) fn active(memory: &AiDecisionMemory) -> bool {
    memory.profile_id().is_some_and(is_jeff_v1_1) && !super::off("counter")
}

fn param(name: &str, default: f32) -> f32 {
    crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
}

fn point((x, y): (i32, i32)) -> (f32, f32) {
    (x as f32, y as f32)
}

fn stored((x, y): (f32, f32)) -> (i32, i32) {
    (x.round() as i32, y.round() as i32)
}

/// A fighter's weight against Meth Riflemen, in Riflemen.
fn weight(kind: EntityKind) -> f32 {
    match kind {
        EntityKind::Rifleman | EntityKind::Panzerfaust => 1.0,
        EntityKind::MachineGunner => 2.5,
        EntityKind::ScoutCar => 3.0,
        EntityKind::Tank => 6.0,
        other => unit_value(other) as f32 / 35.0,
    }
}

fn is_fighter(kind: EntityKind) -> bool {
    kind.is_unit() && !matches!(kind, EntityKind::Worker | EntityKind::Golem)
}

fn hp_share(unit: &AiEntitySummary) -> f32 {
    let max = config::unit_stats(unit.kind).map_or(1, |stats| stats.hp.max(1));
    unit.hp as f32 / max as f32
}

fn center(units: &[&AiEntitySummary]) -> (f32, f32) {
    let n = units.len().max(1) as f32;
    (
        units.iter().map(|unit| unit.x).sum::<f32>() / n,
        units.iter().map(|unit| unit.y).sum::<f32>() / n,
    )
}

fn strength(units: &[&AiEntitySummary]) -> f32 {
    units
        .iter()
        .map(|unit| weight(unit.kind) * hp_share(unit))
        .sum()
}

/// The remembered enemy weight within `tiles` of any of `points`, faded with age.
fn remembered_near(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    points: &[(f32, f32)],
    tiles: f32,
) -> f32 {
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    memory
        .jeff_v1_1
        .push
        .remembered()
        .filter(|(_, _, _, at, _)| {
            points
                .iter()
                .any(|p| dist2(p.0, p.1, at.0, at.1) <= squared(tiles * ts))
        })
        .map(|(_, kind, _, _, seen)| {
            let age = tick.saturating_sub(seen) as f32;
            weight(kind) * (1.0 - age / FADE_TICKS as f32).max(0.0)
        })
        .sum()
}

/// The enemy fighter value remembered within `tiles` of a Jeff Depot, seen at or after `since`.
fn near_bases(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
    depots: &[(f32, f32)],
    tiles: f32,
    since: u32,
) -> u32 {
    let ts = observation.map.tile_size as f32;
    memory
        .jeff_v1_1
        .push
        .remembered()
        .filter(|(_, _, _, at, seen)| {
            *seen >= since
                && depots
                    .iter()
                    .any(|d| dist2(d.0, d.1, at.0, at.1) <= squared(tiles * ts))
        })
        .map(|(_, _, value, _, _)| value)
        .fold(0, u32::saturating_add)
}

/// Points every `ROUTE_STEP_TILES` along the straight way from `from` to `to`.
fn way(from: (f32, f32), to: (f32, f32), ts: f32) -> Vec<(f32, f32)> {
    let length = dist2(from.0, from.1, to.0, to.1).det_sqrt();
    let steps = (length / (ROUTE_STEP_TILES * ts)).ceil().max(1.0) as usize;
    (0..=steps)
        .map(|step| {
            let share = step as f32 / steps as f32;
            (
                from.0 + (to.0 - from.0) * share,
                from.1 + (to.1 - from.1) * share,
            )
        })
        .collect()
}

/// The targets: the enemy Depots seen (worth `KNOWN_WORTH`), and the resource fields nearer the
/// enemy start, clear of the enemy main and of Jeff's buildings, not seen empty (worth 1).
fn targets(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    enemy_main: (f32, f32),
    from: (f32, f32),
) -> Vec<((f32, f32), f32)> {
    let ts = observation.map.tile_size as f32;
    let known: Vec<((f32, f32), f32)> = super::push::known_depots(observation, memory, enemy_main)
        .into_iter()
        .map(|at| (at, KNOWN_WORTH))
        .collect();
    let Some(analysis) = analysis.filter(|_| param("csus", 1.0) > 0.5) else {
        return known;
    };
    let tick = observation.tick;
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    let enemy_id = observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .min_by(|a, b| {
            let at = |tile: (u32, u32)| tile_center(tile, observation.map.tile_size);
            let (a, b) = (at(a.start_tile), at(b.start_tile));
            dist2(a.0, a.1, home.0, home.1).total_cmp(&dist2(b.0, b.1, home.0, home.1))
        })
        .map(|player| player.id);
    let near =
        |a: (f32, f32), b: (f32, f32), tiles: f32| dist2(a.0, a.1, b.0, b.1) <= squared(tiles * ts);
    let state = &mut memory.jeff_v1_1.counter;
    state.empty.retain(|_, until| tick < *until);
    let mut all = known;
    for cluster in analysis.resource_clusters() {
        if cluster.nearest_start_player_id != enemy_id || state.empty.contains_key(&cluster.id) {
            continue;
        }
        let at = tile_center(
            (cluster.center_tile.x, cluster.center_tile.y),
            observation.map.tile_size,
        );
        let share = {
            let a = dist2(at.0, at.1, home.0, home.1).det_sqrt();
            let b = dist2(at.0, at.1, enemy_main.0, enemy_main.1).det_sqrt();
            a / (a + b).max(1.0)
        };
        if near(at, enemy_main, DEPOT_TILES)
            || !near(at, from, param("cfreach", FIELD_REACH_TILES))
            || share > param("cfshare", FIELD_SHARE)
            || all.iter().any(|(seen, _)| near(*seen, at, DEPOT_TILES))
            || observation
                .owned
                .iter()
                .any(|unit| unit.kind.is_building() && near((unit.x, unit.y), at, OWN_FIELD_TILES))
        {
            continue;
        }
        let enemy_building = observation.visible_enemies.iter().any(|enemy| {
            enemy.hp > 0 && enemy.kind.is_building() && near((enemy.x, enemy.y), at, DEPOT_TILES)
        });
        if !enemy_building
            && observation
                .owned
                .iter()
                .any(|unit| near((unit.x, unit.y), at, SIGHT_TILES))
        {
            state.empty.insert(cluster.id, tick + EMPTY_TICKS);
            continue;
        }
        all.push((at, 1.0));
    }
    all
}

/// The target a party of `strength` takes from `from`, if any passes.
fn pick_target(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    from: (f32, f32),
    strength: f32,
) -> Option<(f32, f32)> {
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let enemy_main = super::push::enemy_main(observation)?;
    let ratio = param("cratio", LAUNCH_RATIO);
    let main_clear = param("cmainx", MAIN_CLEAR_TILES);
    let found = targets(observation, analysis, memory, enemy_main, from);
    let hot = &memory.jeff_v1_1.counter.hot;
    let memory: &AiDecisionMemory = memory;
    found
        .into_iter()
        .filter(|(at, _)| hot.get(&stored(*at)).is_none_or(|until| tick >= *until))
        .filter(|(at, _)| dist2(at.0, at.1, enemy_main.0, enemy_main.1) > squared(main_clear * ts))
        .filter_map(|(at, worth)| {
            let defence = remembered_near(observation, memory, &[at], DEFENCE_TILES);
            let route = remembered_near(observation, memory, &way(from, at, ts), ROUTE_TILES);
            let threat = defence.max(route);
            (strength >= ratio * threat).then(|| {
                let travel = dist2(from.0, from.1, at.0, at.1).det_sqrt() / (TRAVEL_TILES * ts);
                (at, worth / ((1.0 + threat) * (1.0 + travel)))
            })
        })
        .max_by(|a, b| a.1.total_cmp(&b.1).then(b.0 .0.total_cmp(&a.0 .0)))
        .map(|(at, _)| at)
}

/// Sends `unit` to `at` (attack-move when `attack`), again only when the point moved `REAIM_TILES`
/// or the unit stands idle away from it, and never sooner than `REORDER_TICKS`.
fn aim(
    actions: &mut AiActionContext<'_>,
    intents: &mut Vec<AiIntent>,
    state: &mut CounterMemory,
    observation: &AiObservation,
    unit: &AiEntitySummary,
    at: (f32, f32),
    attack: bool,
) {
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    if let Some((when, to)) = state.aimed.get(&unit.id) {
        let to = point(*to);
        let moved = dist2(to.0, to.1, at.0, at.1) > squared(REAIM_TILES * ts);
        let idle = unit.state == AiEntityState::Idle
            && dist2(unit.x, unit.y, at.0, at.1) > squared(REAIM_TILES * ts);
        if tick.saturating_sub(*when) < REORDER_TICKS || !(moved || idle) {
            return;
        }
    }
    let sent = if attack {
        actions::attack_move_units(actions, [unit.id], at.0, at.1)
    } else {
        actions::move_units(actions, [unit.id], at.0, at.1)
    };
    if let Some(units) = sent {
        intents.push(if attack {
            AiIntent::Attack { units }
        } else {
            AiIntent::Move { units }
        });
        state.aimed.insert(unit.id, (tick, stored(at)));
    }
}

/// The point `FOLLOW_TILES` behind the Riflemen's centre on the way to `at`.
fn follow_point(
    observation: &AiObservation,
    rifles: &[&AiEntitySummary],
    at: (f32, f32),
) -> (f32, f32) {
    let ts = observation.map.tile_size as f32;
    let front = center(rifles);
    let back =
        crate::ai_core::decision::geometry::normalized_direction(front, at).unwrap_or((0.0, 0.0));
    clamp_to_map(
        (
            front.0 - back.0 * FOLLOW_TILES * ts,
            front.1 - back.1 * FOLLOW_TILES * ts,
        ),
        observation.map,
    )
}

/// Sends, steers and brings home V1.1's counter-strike (see the module docs). `held`: units other
/// systems keep this decision. Runs last in the late orders, so its orders stand.
pub(in crate::ai_core::decision) fn strike(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    intents: &mut Vec<AiIntent>,
    held: &BTreeSet<u32>,
) {
    if !active(memory) {
        memory.jeff_v1_1.counter = CounterMemory::default();
        return;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let by_id: BTreeMap<u32, &AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| unit.hp > 0)
        .map(|unit| (unit.id, unit))
        .collect();
    let depots: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.hp > 0)
        .map(|unit| (unit.x, unit.y))
        .collect();
    // The last enemy wave near Jeff's bases.
    if near_bases(
        observation,
        memory,
        &depots,
        WAVE_TILES,
        tick.saturating_sub(config::TICK_HZ * 5),
    ) >= WAVE_VALUE
    {
        memory.jeff_v1_1.counter.wave = Some(tick);
    }
    {
        let state = &mut memory.jeff_v1_1.counter;
        state.hot.retain(|_, until| tick < *until);
        state.rifles.retain(|id| by_id.contains_key(id));
        state.tanks.retain(|id| by_id.contains_key(id));
        state.aimed.retain(|id, _| by_id.contains_key(id));
        if state.rifles.is_empty() && state.tanks.is_empty() && state.phase.is_some() {
            state.phase = None;
            state.why = "wiped";
            state.rest_until = tick + REST_TICKS;
        }
    }
    if memory.jeff_v1_1.counter.phase.is_none() {
        launch(observation, analysis, memory, held, &by_id, &depots);
        if memory.jeff_v1_1.counter.phase.is_none() {
            return;
        }
    }
    let state = &memory.jeff_v1_1.counter;
    let rifles: Vec<&AiEntitySummary> = state
        .rifles
        .iter()
        .filter_map(|id| by_id.get(id).copied())
        .collect();
    let tanks: Vec<&AiEntitySummary> = state
        .tanks
        .iter()
        .filter_map(|id| by_id.get(id).copied())
        .collect();
    let party: Vec<&AiEntitySummary> = rifles.iter().chain(tanks.iter()).copied().collect();
    let mid = center(&party);
    let ours = strength(&party);
    let danger: f32 = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && is_fighter(enemy.kind))
        .filter(|enemy| {
            party
                .iter()
                .any(|unit| dist2(unit.x, unit.y, enemy.x, enemy.y) <= squared(DANGER_TILES * ts))
        })
        .map(|enemy| weight(enemy.kind) * hp_share(enemy))
        .sum();
    let alarm: u32 = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && is_fighter(enemy.kind))
        .filter(|enemy| {
            depots
                .iter()
                .any(|d| dist2(d.0, d.1, enemy.x, enemy.y) <= squared(ALARM_TILES * ts))
        })
        .map(|enemy| unit_value(enemy.kind))
        .fold(0, u32::saturating_add);
    // Riflemen cannot hurt Tanks: more enemy Tanks near the party than it has send it home.
    let enemy_tanks = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && enemy.kind == EntityKind::Tank)
        .filter(|enemy| {
            party
                .iter()
                .any(|unit| dist2(unit.x, unit.y, enemy.x, enemy.y) <= squared(DANGER_TILES * ts))
        })
        .count();
    let fighting = |unit: &AiEntitySummary| {
        observation.visible_enemies.iter().any(|enemy| {
            enemy.hp > 0
                && is_fighter(enemy.kind)
                && dist2(enemy.x, enemy.y, unit.x, unit.y) <= squared(FIGHT_TILES * ts)
        })
    };
    let state = &mut memory.jeff_v1_1.counter;
    state.weighed = (ours.round() as u32, danger.round() as u32);
    let phase = state.phase.unwrap_or(Phase::Home);
    // Outmatched, worn down, bare, too long, or a base attacked: home, the target left alone a while.
    if phase != Phase::Home {
        let why = if danger > ours * param("crun", RUN_RATIO) {
            Some("outmatched")
        } else if (party.len() as f32) < state.start as f32 * LOSS_SHARE {
            Some("losses")
        } else if rifles.is_empty() {
            Some("bare")
        } else if param("ctank", 1.0) > 0.5 && enemy_tanks > tanks.len() {
            Some("tanks")
        } else if alarm >= param("calarm", ALARM_VALUE as f32) as u32 {
            Some("alarm")
        } else if phase == Phase::Out && tick.saturating_sub(state.since) > OUT_TICKS {
            Some("slow")
        } else if phase == Phase::Hit && tick.saturating_sub(state.since) > HIT_TICKS {
            Some("time")
        } else {
            None
        };
        if let Some(why) = why {
            if let Some(at) = state.target {
                state.hot.insert(at, tick + HOT_TICKS);
            }
            state.phase = Some(Phase::Home);
            state.why = why;
            state.since = tick;
            state.ordered = 0;
            state.aimed.clear();
        }
    }
    let phase = state.phase.unwrap_or(Phase::Home);
    let target = state.target.map(point);
    match (phase, target) {
        (Phase::Out, Some(at)) => {
            if dist2(mid.0, mid.1, at.0, at.1) <= squared(ARRIVE_TILES * ts)
                || rifles
                    .iter()
                    .any(|unit| dist2(unit.x, unit.y, at.0, at.1) <= squared(SIGHT_TILES * ts))
            {
                state.phase = Some(Phase::Hit);
                state.since = tick;
                state.ordered = 0;
                state.depot_seen = false;
            } else {
                // Together: a point `STEP_TILES` ahead of the Riflemen's centre, the target once close.
                let front = center(&rifles);
                let step = param("cstep", STEP_TILES) * ts;
                let ahead = if dist2(front.0, front.1, at.0, at.1) <= squared(step) {
                    at
                } else {
                    let dir = crate::ai_core::decision::geometry::normalized_direction(front, at)
                        .unwrap_or((0.0, 0.0));
                    clamp_to_map(
                        (front.0 + dir.0 * step, front.1 + dir.1 * step),
                        observation.map,
                    )
                };
                for unit in rifles.iter().filter(|unit| !fighting(unit)) {
                    aim(actions, intents, state, observation, unit, ahead, true);
                }
                let lead = follow_point(observation, &rifles, at);
                for unit in &tanks {
                    aim(actions, intents, state, observation, unit, lead, true);
                }
            }
        }
        (Phase::Hit, Some(at)) => hit(
            actions,
            observation,
            analysis,
            memory,
            intents,
            (&rifles, &tanks),
            at,
        ),
        _ => {
            // Home: to the nearest Jeff Depot, moving, not fighting the way back.
            let depot = depots
                .iter()
                .copied()
                .min_by(|a, b| {
                    dist2(a.0, a.1, mid.0, mid.1).total_cmp(&dist2(b.0, b.1, mid.0, mid.1))
                })
                .unwrap_or_else(|| {
                    tile_center(observation.own_start_tile, observation.map.tile_size)
                });
            let ids: Vec<u32> = party.iter().map(|unit| unit.id).collect();
            let state = &mut memory.jeff_v1_1.counter;
            if ids.is_empty() || dist2(mid.0, mid.1, depot.0, depot.1) <= squared(HOME_TILES * ts) {
                state.rifles.clear();
                state.tanks.clear();
                state.aimed.clear();
                state.phase = None;
                state.target = None;
                state.rest_until = tick + REST_TICKS;
                if !ids.is_empty() {
                    // Clears the live adapter's cached staging so the stations place them again.
                    intents.push(AiIntent::Assemble { units: ids });
                }
            } else if tick.saturating_sub(state.ordered) >= REORDER_TICKS * 2 {
                if let Some(units) = actions::move_units(actions, ids, depot.0, depot.1) {
                    intents.push(AiIntent::Assemble { units });
                }
                state.ordered = tick;
            }
        }
    }
}

/// The party at its target: the guards, then the Depot, then the rest of the base; cleared, on to
/// the next target or home.
fn hit(
    actions: &mut AiActionContext<'_>,
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    intents: &mut Vec<AiIntent>,
    (rifles, tanks): (&[&AiEntitySummary], &[&AiEntitySummary]),
    at: (f32, f32),
) {
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    let near = |x: f32, y: f32, tiles: f32| dist2(x, y, at.0, at.1) <= squared(tiles * ts);
    let rifle_ids: Vec<u32> = rifles.iter().map(|unit| unit.id).collect();
    let all_ids: Vec<u32> = rifles
        .iter()
        .chain(tanks.iter())
        .map(|unit| unit.id)
        .collect();
    let guards = observation
        .visible_enemies
        .iter()
        .any(|enemy| enemy.hp > 0 && is_fighter(enemy.kind) && near(enemy.x, enemy.y, GUARD_TILES));
    let depot = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.hp > 0 && enemy.kind == EntityKind::ResourceDepot)
        .find(|enemy| near(enemy.x, enemy.y, DEPOT_TILES));
    let lead = follow_point(observation, rifles, at);
    let state = &mut memory.jeff_v1_1.counter;
    state.depot_seen |= depot.is_some();
    let reorder = tick.saturating_sub(state.ordered) >= REORDER_TICKS;
    if guards || (depot.is_none() && !rifles.iter().any(|unit| near(unit.x, unit.y, SIGHT_TILES))) {
        // The guards first, or on until the site is in sight: the Riflemen in front.
        if reorder {
            if let Some(units) = actions::attack_move_units(actions, rifle_ids, at.0, at.1) {
                intents.push(AiIntent::Attack { units });
            }
            state.ordered = tick;
        }
        for unit in tanks {
            aim(actions, intents, state, observation, unit, lead, true);
        }
        return;
    }
    if let Some(depot) = depot {
        if reorder {
            if let Some(units) = actions::attack_units(actions, all_ids, depot.id) {
                intents.push(AiIntent::Attack { units });
            }
            state.ordered = tick;
            state.aimed.clear();
        }
        return;
    }
    // The Depot is down or gone: the extractors, foundations and Engineers left.
    if state.depot_seen {
        state.kills += 1;
        state.depot_seen = false;
        super::deny::note_kill(memory, at, tick);
    }
    let party: Vec<&AiEntitySummary> = rifles.iter().chain(tanks.iter()).copied().collect();
    let mid = center(&party);
    let rest = observation
        .visible_enemies
        .iter()
        .filter(|enemy| {
            enemy.hp > 0
                && (enemy.kind.is_building() || enemy.kind == EntityKind::Worker)
                && near(enemy.x, enemy.y, SITE_TILES)
        })
        .min_by(|a, b| {
            dist2(a.x, a.y, mid.0, mid.1)
                .total_cmp(&dist2(b.x, b.y, mid.0, mid.1))
                .then(a.id.cmp(&b.id))
        });
    let state = &mut memory.jeff_v1_1.counter;
    if let Some(rest) = rest {
        if reorder {
            if let Some(units) = actions::attack_units(actions, all_ids, rest.id) {
                intents.push(AiIntent::Attack { units });
            }
            state.ordered = tick;
            state.aimed.clear();
        }
        return;
    }
    // Cleared: on to the next target that passes before `END_SECS`, or home.
    if let Some(cleared) = state.target {
        state.hot.insert(cleared, tick + HOT_TICKS);
    }
    let ours = strength(&party);
    let late = tick as f32 >= param("cend", END_SECS) * config::TICK_HZ as f32;
    let next = (!late)
        .then(|| pick_target(observation, analysis, memory, mid, ours))
        .flatten();
    let state = &mut memory.jeff_v1_1.counter;
    state.since = tick;
    state.ordered = 0;
    state.aimed.clear();
    if let Some(next) = next {
        state.target = Some(stored(next));
        state.phase = Some(Phase::Out);
    } else {
        state.phase = Some(Phase::Home);
        state.why = "cleared";
    }
}

/// Sets out in the window after a wave, when the army leads and a target passes.
fn launch(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
    held: &BTreeSet<u32>,
    by_id: &BTreeMap<u32, &AiEntitySummary>,
    depots: &[(f32, f32)],
) {
    let tick = observation.tick;
    let secs = tick as f32 / config::TICK_HZ as f32;
    let state = &mut memory.jeff_v1_1.counter;
    if tick < state.rest_until || tick.saturating_sub(state.checked) < REORDER_TICKS {
        return;
    }
    state.checked = tick;
    if secs < param("cfrom", FROM_SECS) || secs > param("cto", TO_SECS) {
        state.look = "time".to_string();
        return;
    }
    // After a wave, with none near the bases now.
    let wave = state.wave;
    if param("cwave", 1.0) > 0.5 && wave.is_none_or(|at| tick.saturating_sub(at) > WAVE_TICKS) {
        state.look = "nowave".to_string();
        return;
    }
    let lately = near_bases(
        observation,
        memory,
        depots,
        WAVE_TILES,
        tick.saturating_sub(QUIET_TICKS),
    );
    if lately > QUIET_VALUE {
        memory.jeff_v1_1.counter.look = format!("busy{lately}");
        return;
    }
    // The army leads.
    let ours: u32 = observation
        .owned
        .iter()
        .filter(|unit| unit.is_complete && unit.hp > 0 && is_fighter(unit.kind))
        .map(|unit| unit_value(unit.kind))
        .fold(0, u32::saturating_add);
    let theirs = super::push::remembered_army(memory);
    if (ours as f32) < param("carmy", ARMY_RATIO) * theirs as f32 {
        memory.jeff_v1_1.counter.look = format!("army{ours}/{theirs}");
        return;
    }
    // The party: Riflemen past each post's keep, the newest first, and the free Tanks past the
    // home's keep.
    let reserved = memory.squad_reserved();
    let free = |unit: &AiEntitySummary| {
        unit.is_complete
            && unit.hp > 0
            && unit.free_for_combat
            && hp_share(unit) >= SET_OUT_HP
            && !held.contains(&unit.id)
            && !memory.stays_out_of_home_defense(unit.id)
            && !reserved.contains(&unit.id)
            && !memory.later_bases.guards.contains(&unit.id)
            && !memory.containment.active_tanks.contains(&unit.id)
            && !memory.containment.active_riflemen.contains(&unit.id)
            && memory.containment.active_scout != Some(unit.id)
            && memory.home_defensive_tank != Some(unit.id)
    };
    let stations = &memory.jeff_v1_1.stations;
    let mut by_post: BTreeMap<RiflePost, Vec<&AiEntitySummary>> = BTreeMap::new();
    for unit in by_id.values() {
        if unit.kind != EntityKind::Rifleman || !free(unit) {
            continue;
        }
        if let Some(post) = stations.rifle_post(unit.id) {
            by_post.entry(post).or_default().push(unit);
        }
    }
    let mut rifles: Vec<&AiEntitySummary> = Vec::new();
    for (post, mut units) in by_post {
        let keep = match post {
            RiflePost::Main => param("ckeepm", KEEP_MAIN as f32),
            RiflePost::Natural => param("ckeepn", KEEP_NATURAL as f32),
            RiflePost::Base(_) => param("ckeepb", KEEP_BASE as f32),
        } as usize;
        units.sort_by_key(|unit| unit.id);
        rifles.extend(units.into_iter().skip(keep));
    }
    rifles.sort_by_key(|unit| std::cmp::Reverse(unit.id));
    rifles.truncate(param("cmaxr", MAX_RIFLES as f32) as usize);
    let main = tile_center(observation.own_start_tile, observation.map.tile_size);
    let mut tanks: Vec<&AiEntitySummary> = by_id
        .values()
        .copied()
        .filter(|unit| unit.kind == EntityKind::Tank && free(unit))
        .collect();
    // The home Tank counts toward the keep; the rest kept are those nearest the main.
    let home_tank = memory
        .home_defensive_tank
        .is_some_and(|id| by_id.contains_key(&id));
    let keep_tanks =
        (param("ckeept", KEEP_TANKS as f32) as usize).saturating_sub(usize::from(home_tank));
    tanks.sort_by(|a, b| {
        dist2(a.x, a.y, main.0, main.1)
            .total_cmp(&dist2(b.x, b.y, main.0, main.1))
            .then(a.id.cmp(&b.id))
    });
    let tanks: Vec<&AiEntitySummary> = tanks
        .into_iter()
        .skip(keep_tanks)
        .take(param("cmaxt", MAX_TANKS as f32) as usize)
        .collect();
    let min_rifles = param("cminr", MIN_RIFLES as f32) as usize;
    let min_tanks = param("cmint", MIN_TANKS as f32) as usize;
    if rifles.len() < min_rifles || tanks.len() < min_tanks {
        memory.jeff_v1_1.counter.look = format!("party{}r{}t", rifles.len(), tanks.len());
        return;
    }
    let party: Vec<&AiEntitySummary> = rifles.iter().chain(tanks.iter()).copied().collect();
    let from = center(&rifles);
    let power = strength(&party);
    let Some(target) = pick_target(observation, analysis, memory, from, power) else {
        memory.jeff_v1_1.counter.look = format!("notarget{}r{}t", rifles.len(), tanks.len());
        return;
    };
    let state = &mut memory.jeff_v1_1.counter;
    state.rifles = rifles.iter().map(|unit| unit.id).collect();
    state.tanks = tanks.iter().map(|unit| unit.id).collect();
    state.start = party.len();
    state.target = Some(stored(target));
    state.phase = Some(Phase::Out);
    state.since = tick;
    state.ordered = 0;
    state.aimed.clear();
    state.sent += 1;
    state.why = "";
    let ts = observation.map.tile_size as f32;
    state.look = format!("@{:.0},{:.0}", target.0 / ts, target.1 / ts);
}

/// Puts the strike's token on the matchup line, near the top of the capped trace.
pub(in crate::ai_core::decision) fn finish(decision: &mut AiDecision, memory: &AiDecisionMemory) {
    if !active(memory) {
        return;
    }
    let token = memory.jeff_v1_1.counter.token();
    match decision.trace.matchup.as_mut() {
        Some(line) => line.push_str(&token),
        None => decision.trace.matchup = Some(format!("v1_1_mm{token}")),
    }
}
