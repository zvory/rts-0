//! Jeff's AI V1.1 keeps a Scout Car looking at the enemy's bases. V1.0's Scout Car went with the
//! push or stood at home: against Pressure AI, which ran five bases, it never saw one of them, so
//! the push had nothing to raid but the natural it marched at. The scout visits the enemy bases
//! seen and the resource fields nearer the enemy start, longest unvisited first, passing over those
//! with a remembered army at them, and backs off `FLEE_BACK_TILES` from enemy fighters that come
//! within `FLEE_TILES`. What it sees feeds the push's memory of enemy bases and armies (`push`).

use super::*;
use crate::ai_core::decision::geometry::{dist2, squared};
use rts_rules::math::GameplayMath as _;

/// Enemy fighters this close (Tanks, which hit from 14 tiles once parked, this close) send the
/// scout back this far, and it holds there this long.
const FLEE_TILES: f32 = 9.0;
const FLEE_TANK_TILES: f32 = 15.0;
const FLEE_BACK_TILES: f32 = 12.0;
const FLEE_HOLD_TICKS: u32 = config::TICK_HZ * 6;
/// The scout has seen a point once this close to it.
const ARRIVED_TILES: f32 = 5.0;
/// Two points this close are the same place.
const SAME_PLACE_TILES: f32 = 6.0;
/// A point with this much remembered enemy strength within `DANGER_TILES` is passed over.
const DANGER_VALUE: f32 = 400.0;
const DANGER_TILES: f32 = 10.0;
/// The scout's move is sent again this often, or as soon as it stands idle.
const REORDER_TICKS: u32 = config::TICK_HZ * 5;
/// `scoutkeep` (testing, off): the way is sent again only when the scout stands idle, its vantage
/// point moved this far, or the safest way swung to another side. Every 5 s it got the whole way
/// again (a Move and a queued Move per leg), 29 of Jeff's 510 commands a minute after 7:00 in 10
/// traced games (2026-12-05), though the way had not changed.
const KEEP_VANTAGE_TILES: f32 = 3.0;
/// `scoutsafe`: a Scout Car sees 15 tiles, a Tank 9 and hits from 14 once parked, so the scout
/// keeps this far from Tanks and `SAFE_OTHER_TILES` from other fighters, backing off until
/// `SAFE_MARGIN_TILES` clear. It looks at a place from `VANTAGE_TILES` off rather than driving in
/// (it died moving in 17 of 33 losses against Pressure AI and Rush AI, Tanks within 14 tiles), and
/// drives there by the way past the least remembered enemy strength, straight or swung out to
/// either side by `DETOUR_SHARE` of the way.
const SAFE_TANK_TILES: f32 = 16.0;
const SAFE_OTHER_TILES: f32 = 11.0;
const SAFE_MARGIN_TILES: f32 = 4.0;
const VANTAGE_TILES: f32 = 11.0;
const DETOUR_SHARE: f32 = 0.35;
/// Remembered enemy strength within this of a path point counts against the path.
const PATH_THREAT_TILES: f32 = 12.0;
const PATH_STRIDE_TILES: f32 = 8.0;
/// `scoutmeet` (on in Jeff's AI with `scoutcare` and `meetonly`): the scout's Scout Car is left out of the waiting push's staging, so it
/// scouts until the push leaves; staged with the wave it stood parked at home, its way dropped as a
/// staged unit's (Classic seed 5 against Eco AI: 3:15 to 5:49). Once the push is out with a Rifleman
/// spotter (79% of launched decisions, 48 games, 2026-12-09), the car ends its current look, drives to
/// the push's Tanks and leads the push from within this many tiles of their centre; the Rifleman
/// stays with the push as an escort.
/// A car this close to the push's Tanks joins at once, its look or not (436 of 963 rifle-led
/// decisions with the car still on a look had it within 10 tiles of them, 8 games, v203).
const MEET_TILES: f32 = 12.0;

/// `scoutmeet` (see `MEET_TILES`).
pub(in crate::ai_core::decision) fn meet_on() -> bool {
    !super::off("scoutmeet")
}

/// `meetonly` (on in Jeff's AI; with `scoutmeet`): the car stands staged with the waiting push as before
/// and only goes to the push once it is out. Scouting while the push waited, it died early: Scout
/// Car deaths before 6:00 rose from 13 to 93 in 312 games even with `scoutcare` (2026-12-10).
pub(in crate::ai_core::decision) fn meet_only() -> bool {
    !super::off("meetonly")
}

/// `scoutcare` (on in Jeff's AI): with `scoutmeet` the car scouts while the push waits instead of
/// standing staged at home, and it died there twice as often (8 games: 11 of 16 lost cars died
/// fleeing, 10 to Tanks or guns, mostly before the push left). Careful, it passes over places with
/// any remembered fighter (`CARE_DANGER_VALUE`, a Steel + 2 Oil value) within a parked Tank's reach
/// and some (`CARE_DANGER_TILES`), weighs its way's danger as far out, backs off `CARE_MARGIN_TILES`
/// clear, and flees as soon as it is hit, even by a shooter it cannot see.
fn care_on() -> bool {
    !super::off("scoutcare")
}
const CARE_DANGER_VALUE: f32 = 100.0;
const CARE_DANGER_TILES: f32 = 16.0;
const CARE_PATH_THREAT_TILES: f32 = 16.0;
const CARE_MARGIN_TILES: f32 = 8.0;

/// `scoutmeet`: the centre of the launched push's Tanks, while no Scout Car leads it.
fn push_to_meet(observation: &AiObservation, memory: &AiDecisionMemory) -> Option<(f32, f32)> {
    let push = &memory.containment;
    if !meet_on() || !push.wave_launched || push.recovery_active || push.active_tanks.is_empty() {
        return None;
    }
    let car_leads = push.active_scout.is_some_and(|id| {
        observation
            .owned
            .iter()
            .any(|unit| unit.id == id && unit.kind == EntityKind::ScoutCar)
    });
    if car_leads {
        return None;
    }
    let tanks: Vec<u32> = push.active_tanks.iter().copied().collect();
    super::super::frontal::group_center(observation, &tanks)
}

/// `scoutmeet`: hands the car `car` to the push, which it leads from now on; the push's Rifleman
/// spotter stays with the push as an escort.
fn join(observation: &AiObservation, memory: &mut AiDecisionMemory, car: u32) {
    let spotter = memory.containment.active_scout.replace(car);
    let rifleman = spotter.filter(|id| {
        observation
            .owned
            .iter()
            .any(|other| other.id == *id && other.kind == EntityKind::Rifleman && other.hp > 0)
    });
    memory.containment.active_riflemen.extend(rifleman);
    let state = &mut memory.jeff_v1_1.scout;
    state.unit = None;
    state.target = None;
    state.way = None;
    state.ordered = 0;
    state.mode = 'j';
}

/// `scoutmeet`: drives `unit` to the push's Tanks at `center` by the safest way.
fn meet(
    (actions, observation, map_analysis, intents): opening_rush::LiveStep<'_, '_, '_, '_>,
    memory: &mut AiDecisionMemory,
    unit: &AiEntitySummary,
    center: (f32, f32),
) {
    let Some(analysis) = map_analysis else {
        return;
    };
    let tick = observation.tick;
    let at = (unit.x, unit.y);
    memory.jeff_v1_1.scout.mode = 'm';
    let state = &memory.jeff_v1_1.scout;
    if tick.saturating_sub(state.ordered) < REORDER_TICKS && unit.state != AiEntityState::Idle {
        return;
    }
    let (_, way, swing) = safe_way(observation, analysis, memory, at, center);
    let way: Vec<(f32, f32)> = if super::off("scoutlean") {
        way
    } else {
        swing.into_iter().chain([center]).collect()
    };
    for (index, leg) in way.iter().enumerate() {
        if let Some(units) =
            actions::move_units_with_queue(actions, [unit.id], leg.0, leg.1, index > 0)
        {
            intents.push(AiIntent::Move { units });
        }
    }
    let state = &mut memory.jeff_v1_1.scout;
    state.ordered = tick;
    state.way = None;
}

/// V1.1's scout.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct ScoutMemory {
    pub(in crate::ai_core::decision) unit: Option<u32>,
    target: Option<(i32, i32)>,
    /// When each place was last seen.
    visited: BTreeMap<(i32, i32), u32>,
    ordered: u32,
    fleeing_until: u32,
    /// `scoutkeep`: the vantage point and side (0 straight, 1 and 2 swung out) of the way sent.
    way: Option<((i32, i32), usize)>,
    /// Decision trace only: what the scout did last decision (`-` nothing, `f` fled, `s` scouted,
    /// `m` went to meet the push, `j` joined it).
    pub(in crate::ai_core::decision) mode: char,
    /// `scoutcare`: the car and its health last decision, to see it being hit.
    health: Option<(u32, u32)>,
}

impl ScoutMemory {
    fn last_visit(&self, at: (f32, f32), ts: f32) -> u32 {
        self.visited
            .iter()
            .filter(|(place, _)| {
                dist2(place.0 as f32, place.1 as f32, at.0, at.1) <= squared(SAME_PLACE_TILES * ts)
            })
            .map(|(_, tick)| *tick)
            .max()
            .unwrap_or(0)
    }
}

fn stored((x, y): (f32, f32)) -> (i32, i32) {
    (x.round() as i32, y.round() as i32)
}

/// Moves V1.1's scout (see the module docs). `held`: units other systems ordered or keep this
/// decision.
pub(in crate::ai_core::decision) fn scout(
    (actions, observation, map_analysis, intents): opening_rush::LiveStep<'_, '_, '_, '_>,
    memory: &mut AiDecisionMemory,
    profile_id: &str,
    held: &BTreeSet<u32>,
) {
    if !is_jeff_v1_1(profile_id) || super::off("scout") {
        return;
    }
    memory.jeff_v1_1.scout.mode = '-';
    let Some(analysis) = map_analysis else {
        return;
    };
    let ts = observation.map.tile_size as f32;
    let tick = observation.tick;
    let usable = |unit: &&AiEntitySummary| {
        unit.kind == EntityKind::ScoutCar
            && unit.is_complete
            && unit.hp > 0
            && !held.contains(&unit.id)
            && memory.containment.active_scout != Some(unit.id)
            && !memory.third_pressure.is_reserved(unit.id)
            && !memory.trap_breach.is_reserved(unit.id)
            // The raid borrows the Scout Car while it is out.
            && !memory.jeff_v1_1.tank_raid.holds(unit.id)
    };
    let current = memory.jeff_v1_1.scout.unit;
    let scout = observation
        .owned
        .iter()
        .filter(usable)
        .find(|unit| Some(unit.id) == current)
        .or_else(|| {
            observation
                .owned
                .iter()
                .filter(usable)
                .min_by_key(|unit| unit.id)
        })
        .cloned();
    memory.jeff_v1_1.scout.unit = scout.as_ref().map(|unit| unit.id);
    let Some(unit) = scout else {
        return;
    };
    let at = (unit.x, unit.y);
    let care = care_on();
    let hit = care
        && memory
            .jeff_v1_1
            .scout
            .health
            .is_some_and(|(id, hp)| id == unit.id && unit.hp < hp);
    if care {
        memory.jeff_v1_1.scout.health = Some((unit.id, unit.hp));
    }
    // `scoutmeet`: a car already beside the launched push leads it.
    if let Some(push) = push_to_meet(observation, memory) {
        if dist2(at.0, at.1, push.0, push.1) <= squared(MEET_TILES * ts) {
            join(observation, memory, unit.id);
            return;
        }
    }
    let home = tile_center(observation.own_start_tile, observation.map.tile_size);
    // `scoutcare`: hit, the car runs from the nearest enemy fighter in sight (else for home) a
    // parked Tank's keep-off and margin, seen shooter or not.
    if hit {
        let from = observation
            .visible_enemies
            .iter()
            .filter(|enemy| {
                enemy.kind.is_unit()
                    && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                    && enemy.hp > 0
            })
            .min_by(|a, b| dist2(a.x, a.y, at.0, at.1).total_cmp(&dist2(b.x, b.y, at.0, at.1)))
            .map(|enemy| (enemy.x, enemy.y));
        let away = from
            .and_then(|from| normalized_direction(from, at))
            .or_else(|| normalized_direction(at, home))
            .unwrap_or((0.0, 0.0));
        let back_tiles = SAFE_TANK_TILES + CARE_MARGIN_TILES;
        let back = clamp_to_map(
            (
                at.0 + away.0 * back_tiles * ts,
                at.1 + away.1 * back_tiles * ts,
            ),
            observation.map,
        );
        let state = &mut memory.jeff_v1_1.scout;
        if let Some(target) = state.target.take() {
            state.visited.insert(target, tick);
        }
        if let Some(units) = actions::move_units(actions, [unit.id], back.0, back.1) {
            intents.push(AiIntent::Move { units });
        }
        state.fleeing_until = tick + FLEE_HOLD_TICKS;
        state.way = None;
        state.mode = 'f';
        return;
    }
    let safe = !super::off("scoutsafe");
    let margin_tiles = if care {
        CARE_MARGIN_TILES
    } else {
        SAFE_MARGIN_TILES
    };
    let keep_off = |kind: EntityKind| match (safe, kind == EntityKind::Tank) {
        (true, true) => SAFE_TANK_TILES,
        (true, false) => SAFE_OTHER_TILES,
        (false, true) => FLEE_TANK_TILES,
        (false, false) => FLEE_TILES,
    };
    // `scoutmeet`: on its way to the push (no look under way), the car leaves enemies nearer the
    // push's Tanks than itself to the push; it fled them for 21% of the launched push's decisions.
    let meeting = memory
        .jeff_v1_1
        .scout
        .target
        .is_none()
        .then(|| push_to_meet(observation, memory))
        .flatten();
    let threats: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| {
            enemy.kind.is_unit()
                && !matches!(enemy.kind, EntityKind::Worker | EntityKind::Golem)
                && enemy.hp > 0
                && dist2(enemy.x, enemy.y, at.0, at.1) <= squared(keep_off(enemy.kind) * ts)
                && meeting.is_none_or(|push| {
                    dist2(enemy.x, enemy.y, at.0, at.1) < dist2(enemy.x, enemy.y, push.0, push.1)
                })
        })
        .collect();
    let state = &mut memory.jeff_v1_1.scout;
    if !threats.is_empty() {
        let n = threats.len() as f32;
        let threat = (
            threats.iter().map(|enemy| enemy.x).sum::<f32>() / n,
            threats.iter().map(|enemy| enemy.y).sum::<f32>() / n,
        );
        if let Some(target) = state.target.take() {
            state.visited.insert(target, tick);
        }
        let away = normalized_direction(threat, at)
            .or_else(|| normalized_direction(at, home))
            .unwrap_or((0.0, 0.0));
        // `scoutsafe`: back far enough to stand `SAFE_MARGIN_TILES` clear of the nearest threat's
        // keep-off distance.
        let back_tiles = if safe {
            threats
                .iter()
                .map(|enemy| {
                    keep_off(enemy.kind) + margin_tiles
                        - dist2(enemy.x, enemy.y, at.0, at.1).det_sqrt() / ts
                })
                .fold(margin_tiles, f32::max)
        } else {
            FLEE_BACK_TILES
        };
        let back = clamp_to_map(
            (
                at.0 + away.0 * back_tiles * ts,
                at.1 + away.1 * back_tiles * ts,
            ),
            observation.map,
        );
        if state.fleeing_until <= tick {
            if let Some(units) = actions::move_units(actions, [unit.id], back.0, back.1) {
                intents.push(AiIntent::Move { units });
            }
        }
        state.fleeing_until = tick + FLEE_HOLD_TICKS;
        state.way = None;
        state.mode = 'f';
        return;
    }
    if tick < state.fleeing_until {
        state.mode = 'f';
        return;
    }
    let arrived_tiles = if safe {
        VANTAGE_TILES + 2.0
    } else {
        ARRIVED_TILES
    };
    if let Some(target) = state.target {
        if dist2(at.0, at.1, target.0 as f32, target.1 as f32) <= squared(arrived_tiles * ts) {
            state.visited.insert(target, tick);
            state.target = None;
        }
    }
    // `scoutmeet`: with the current look done, the car goes to the launched push.
    if state.target.is_none() {
        if let Some(center) = push_to_meet(observation, memory) {
            meet(
                (actions, observation, map_analysis, intents),
                memory,
                &unit,
                center,
            );
            return;
        }
    }
    let state = &mut memory.jeff_v1_1.scout;
    if state.target.is_none() {
        let enemy_main = observation
            .players
            .iter()
            .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
            .map(|player| tile_center(player.start_tile, observation.map.tile_size))
            .min_by(|a, b| {
                dist2(a.0, a.1, home.0, home.1).total_cmp(&dist2(b.0, b.1, home.0, home.1))
            });
        let Some(enemy_main) = enemy_main else {
            return;
        };
        let points = super::push::scout_points(observation, analysis, memory, enemy_main);
        let (danger_tiles, danger_value) = if care {
            (CARE_DANGER_TILES, CARE_DANGER_VALUE)
        } else {
            (DANGER_TILES, DANGER_VALUE)
        };
        let next = points
            .into_iter()
            .filter(|point| {
                super::push::threat_near(observation, memory, *point, danger_tiles) < danger_value
            })
            .min_by(|a, b| {
                let state = &memory.jeff_v1_1.scout;
                state
                    .last_visit(*a, ts)
                    .cmp(&state.last_visit(*b, ts))
                    .then(dist2(a.0, a.1, at.0, at.1).total_cmp(&dist2(b.0, b.1, at.0, at.1)))
            });
        let state = &mut memory.jeff_v1_1.scout;
        state.target = next.map(stored);
        state.ordered = 0;
    }
    memory.jeff_v1_1.scout.mode = 's';
    let state = &memory.jeff_v1_1.scout;
    let Some(target) = state.target else {
        return;
    };
    if tick.saturating_sub(state.ordered) < REORDER_TICKS && unit.state != AiEntityState::Idle {
        return;
    }
    let target = (target.0 as f32, target.1 as f32);
    if !safe {
        if let Some(units) = actions::move_units(actions, [unit.id], target.0, target.1) {
            memory.jeff_v1_1.scout.ordered = tick;
            intents.push(AiIntent::Move { units });
        }
        return;
    }
    // `scoutsafe`: to a vantage point short of the place, by the safest way.
    let toward = normalized_direction(target, at).unwrap_or((0.0, 0.0));
    let vantage = clamp_to_map(
        (
            target.0 + toward.0 * VANTAGE_TILES * ts,
            target.1 + toward.1 * VANTAGE_TILES * ts,
        ),
        observation.map,
    );
    let vantage = analysis
        .open_ground_near(at, vantage, 1, 3)
        .unwrap_or(vantage);
    let (side, way, swing) = safe_way(observation, analysis, memory, at, vantage);
    // `scoutlean` (testing, off): only the swing point (on a swung way) and the vantage; the game
    // finds the path between them. Every leg was a command: 4.5 per way, 9 of Jeff's commands a
    // minute at 4:30-6:00 against Pressure AI with the cap (2026-12-05), when its first wave hits.
    let way = if super::off("scoutlean") {
        way
    } else {
        swing.into_iter().chain([vantage]).collect()
    };
    if !super::off("scoutkeep") && unit.state != AiEntityState::Idle {
        let same = memory.jeff_v1_1.scout.way.is_some_and(|(sent, sent_side)| {
            sent_side == side
                && dist2(sent.0 as f32, sent.1 as f32, vantage.0, vantage.1)
                    <= squared(KEEP_VANTAGE_TILES * ts)
        });
        if same {
            memory.jeff_v1_1.scout.ordered = tick;
            return;
        }
    }
    memory.jeff_v1_1.scout.way = Some((stored(vantage), side));
    for (index, leg) in way.iter().enumerate() {
        if let Some(units) =
            actions::move_units_with_queue(actions, [unit.id], leg.0, leg.1, index > 0)
        {
            intents.push(AiIntent::Move { units });
        }
    }
    memory.jeff_v1_1.scout.ordered = tick;
}

/// A way's side (0 straight, 1 or 2 swung out), its route points, and its swing point.
type Way = (usize, Vec<(f32, f32)>, Option<(f32, f32)>);

/// The way from `from` to `to` past the least remembered enemy strength: straight (side 0), or
/// swung out to either side (1, 2) by `DETOUR_SHARE` of the way at its middle, as route points
/// about `PATH_STRIDE_TILES` apart, and the swing point of a swung way.
fn safe_way(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    memory: &AiDecisionMemory,
    from: (f32, f32),
    to: (f32, f32),
) -> Way {
    let ts = observation.map.tile_size as f32;
    let distance = dist2(from.0, from.1, to.0, to.1).det_sqrt();
    let mut options = vec![analysis.compact_group_route(from, to, 4)];
    let mut swings = [None, None, None];
    if let Some(direction) = normalized_direction(from, to) {
        let across = (-direction.1, direction.0);
        for side in [-1.0, 1.0] {
            let swing = clamp_to_map(
                (
                    (from.0 + to.0) * 0.5 + across.0 * side * distance * DETOUR_SHARE,
                    (from.1 + to.1) * 0.5 + across.1 * side * distance * DETOUR_SHARE,
                ),
                observation.map,
            );
            let mut way = analysis.compact_group_route(from, swing, 4);
            way.extend(analysis.compact_group_route(swing, to, 4));
            if let Some(slot) = swings.get_mut(options.len()) {
                *slot = Some(swing);
            }
            options.push(way);
        }
    }
    let path_threat_tiles = if care_on() {
        CARE_PATH_THREAT_TILES
    } else {
        PATH_THREAT_TILES
    };
    let (side, way) = options
        .into_iter()
        .enumerate()
        .filter(|(_, way)| !way.is_empty())
        .map(|(side, way)| {
            let threat = way
                .iter()
                .map(|at| super::push::threat_near(observation, memory, *at, path_threat_tiles))
                .fold(0.0, f32::max);
            (threat, side, way)
        })
        .min_by(|a, b| a.0.total_cmp(&b.0).then(a.2.len().cmp(&b.2.len())))
        .map(|(_, side, way)| (side, way))
        .unwrap_or_else(|| (0, vec![to]));
    let mut kept: Vec<(f32, f32)> = Vec::new();
    for at in &way {
        if kept
            .last()
            .is_none_or(|last| dist2(last.0, last.1, at.0, at.1) >= squared(PATH_STRIDE_TILES * ts))
        {
            kept.push(*at);
        }
    }
    if let (Some(last), Some(end)) = (kept.last(), way.last()) {
        if last != end {
            kept.push(*end);
        }
    }
    let swing = swings.get(side).copied().flatten();
    (side, kept, swing)
}
