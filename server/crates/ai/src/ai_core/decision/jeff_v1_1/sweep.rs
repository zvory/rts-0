//! `sweep` (Jeff's AI V1.1, on by default): finishing a beaten enemy. Against a human the game ends
//! only with the enemy's last building, and nothing else in Jeff looks for one: once the main
//! falls the push circles the dead main 8-16 tiles out, and a push still re-forming never takes
//! the main for dead at all. On The River against Pressure AI (s90 p1, the normal match rule) the
//! main fell at 17:06 with no enemy army left, and 7 Tanks stood in it to the 40:00 cap while the
//! last Depot stood 60 tiles west.
//!
//! Once the enemy main is gone and no enemy army has been remembered for `QUIET_TICKS`, every Tank
//! but the home guards hunts, `swgroup` (3) to a place: first the enemy buildings remembered, then
//! the resource fields and starts not looked at since the sweep began, then the rest of the map in
//! `CELL_TILES` cells. A place is looked at once a Jeff unit comes within `CHECK_TILES`; with none
//! left the sweep starts over. It stops when an enemy army of `RESUME_VALUE` is remembered again.
//! The sweep's Tanks lose every other movement order.
//!
//! `swratio` (`JEFF_V1_1_LINE` plays 4; 0 = off): it also starts, the main gone, once Jeff's army
//! has been worth this many times the enemy army remembered for `QUIET_TICKS`, and does not stop
//! while that holds. With an enemy army about it goes as one group to the place nearest its
//! Tanks. Under the normal match rule 11 of 31 games with the enemy main dead ended drawn with the
//! enemy keeping 1,700-24,000 of army against Jeff's 16,000-28,000 (seed 90, 2026-12-26).

use super::*;
use crate::ai_core::decision::geometry::dist2;
use crate::ai_core::map_analysis::AiTile;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::command::SimCommand as Command;

/// No enemy army (at most this much remembered) for this long, with the main gone, starts it.
const QUIET_TICKS: u32 = config::TICK_HZ * 20;
const QUIET_VALUE: f32 = 400.0;
/// This much enemy army remembered again ends it.
const RESUME_VALUE: f32 = 1500.0;
/// A place is looked at once a Jeff unit is this close.
const CHECK_TILES: f32 = 5.0;
/// The open map is looked at in cells this many tiles wide.
const CELL_TILES: u32 = 16;
/// An unchanged order is sent again this often (or at once when the Tank stands idle).
const ORDER_TICKS: u32 = config::TICK_HZ * 4;
/// A place not reached in this long is passed over for `SKIP_TICKS`. On Doppelganger against
/// Pressure AI (s90 p2) 16 sweeping Tanks stood wedged on their way from 20:00 to the cap.
const PLACE_TICKS: u32 = config::TICK_HZ * 90;
const SKIP_TICKS: u32 = config::TICK_HZ * 180;
/// A sweeping Tank in move state that has not moved a tile in this long steps 3 tiles aside from
/// the own units about it, for `ASIDE_TICKS`.
const STUCK_TICKS: u32 = config::TICK_HZ * 10;
const ASIDE_TICKS: u32 = config::TICK_HZ * 2;

/// A sweeping Tank's place (tiles), when it was last ordered there and since when it has gone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Goal {
    place: (i32, i32),
    ordered: u32,
    since: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct SweepMemory {
    /// The enemy mains seen gone: every living enemy's start seen with no Depot there, or the
    /// push's own word with one enemy left. Counting one empty start among several enemies sent
    /// every Tank sweeping in team and free-for-all games while another enemy still stood.
    main_gone: bool,
    /// Enemy starts seen with no Depot by them.
    empty_starts: BTreeSet<(u32, u32)>,
    quiet_since: Option<u32>,
    strong_since: Option<u32>,
    active: bool,
    started: u32,
    /// Places looked at since the sweep began, in tiles.
    checked: BTreeSet<(i32, i32)>,
    /// Each sweeping Tank's place.
    goals: BTreeMap<u32, Goal>,
    /// Places passed over, until which tick.
    skipped: BTreeMap<(i32, i32), u32>,
    /// Each sweeping Tank's last spot (tenths of tiles) and since when; Tanks stepping aside.
    moved: BTreeMap<u32, ((i32, i32), u32)>,
    aside: BTreeMap<u32, u32>,
    passed: u32,
    asides: u32,
    /// Sweeps begun, places looked at, for the trace.
    sweeps: u32,
    looked: u32,
}

impl SweepMemory {
    /// The Tanks sweeping now.
    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.goals.keys().copied()
    }
}

fn on(profile_id: &str) -> bool {
    is_jeff_v1_1(profile_id) && !super::off("sweep")
}

fn sq(x: f32) -> f32 {
    x * x
}

fn tile_of(at: (f32, f32), ts: f32) -> (i32, i32) {
    ((at.0 / ts).floor() as i32, (at.1 / ts).floor() as i32)
}

fn centre((x, y): (i32, i32), ts: f32) -> (f32, f32) {
    ((x as f32 + 0.5) * ts, (y as f32 + 0.5) * ts)
}

/// The places to look at: resource fields, enemy starts and open-map cells Jeff can drive to.
fn places(observation: &AiObservation, map_analysis: Option<&AiMapAnalysis>) -> Vec<(i32, i32)> {
    let mut out: Vec<(i32, i32)> = Vec::new();
    for player in observation
        .players
        .iter()
        .filter(|player| observation.is_enemy_player(player.id))
    {
        out.push((player.start_tile.0 as i32, player.start_tile.1 as i32));
    }
    let Some(analysis) = map_analysis else {
        return out;
    };
    let own = analysis.component_id_at(AiTile {
        x: observation.own_start_tile.0,
        y: observation.own_start_tile.1,
    });
    let reachable = |x: u32, y: u32| {
        analysis.tile_is_passable(x, y) && analysis.component_id_at(AiTile { x, y }) == own
    };
    for cluster in analysis.resource_clusters() {
        out.push((cluster.center_tile.x as i32, cluster.center_tile.y as i32));
    }
    let (w, h) = (observation.map.width, observation.map.height);
    let mut y = CELL_TILES / 2;
    while y < h {
        let mut x = CELL_TILES / 2;
        while x < w {
            // The cell's centre, or the nearest reachable tile within its middle.
            let spot = (0..=4u32)
                .flat_map(|r| {
                    let r = r as i32;
                    (-r..=r).flat_map(move |dx| (-r..=r).map(move |dy| (dx, dy)))
                })
                .map(|(dx, dy)| (x as i32 + dx, y as i32 + dy))
                .find(|(tx, ty)| {
                    *tx >= 0
                        && *ty >= 0
                        && (*tx as u32) < w
                        && (*ty as u32) < h
                        && reachable(*tx as u32, *ty as u32)
                });
            if let Some(spot) = spot {
                out.push(spot);
            }
            x += CELL_TILES;
        }
        y += CELL_TILES;
    }
    out
}

/// Runs the sweep over the finished decision (see the module docs).
pub(in crate::ai_core::decision) fn finish(
    decision: &mut crate::ai_core::decision::AiDecision,
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
) {
    if !on(decision.profile_id) {
        return;
    }
    let tick = observation.tick;
    let ts = observation.map.tile_size as f32;
    // The enemy mains gone: every living enemy's start seen with no enemy Depot by it, or the
    // push's word with one enemy left.
    let enemy_starts: Vec<(u32, u32)> = observation
        .players
        .iter()
        .filter(|player| observation.is_enemy_player(player.id) && player.is_alive)
        .map(|player| player.start_tile)
        .collect();
    let mut sweep = std::mem::take(&mut memory.jeff_v1_1.sweep);
    if let Some(views) = memory.jeff_v1_1.start_views.as_ref() {
        for start in &enemy_starts {
            let at = centre((start.0 as i32, start.1 as i32), ts);
            if views.contains(start)
                && !observation.visible_enemies.iter().any(|enemy| {
                    enemy.kind == EntityKind::ResourceDepot
                        && enemy.hp > 0
                        && dist2(enemy.x, enemy.y, at.0, at.1) <= sq(4.0 * ts)
                })
            {
                sweep.empty_starts.insert(*start);
            }
        }
    }
    let all_empty = !enemy_starts.is_empty()
        && enemy_starts
            .iter()
            .all(|start| sweep.empty_starts.contains(start));
    sweep.main_gone |= (memory.enemy_main_destroyed && enemy_starts.len() <= 1) || all_empty;
    let enemy = push::remembered_enemy_value(memory);
    if enemy <= QUIET_VALUE {
        sweep.quiet_since.get_or_insert(tick);
    } else {
        sweep.quiet_since = None;
    }
    let ratio = super::param("swratio", 0.0);
    let ours: f32 = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.hp > 0
                && unit.is_complete
                && unit.kind.is_unit()
                && unit.kind != EntityKind::Worker
        })
        .map(|unit| push::unit_value(unit.kind) as f32)
        .sum();
    let dominant = ratio > 0.0 && ours >= ratio * enemy.max(1.0);
    if dominant {
        sweep.strong_since.get_or_insert(tick);
    } else {
        sweep.strong_since = None;
    }
    if sweep.active && enemy > RESUME_VALUE && !dominant {
        sweep.active = false;
        sweep.goals.clear();
    }
    let held_long =
        |since: Option<u32>| since.is_some_and(|since| tick.saturating_sub(since) >= QUIET_TICKS);
    if !sweep.active
        && sweep.main_gone
        && (held_long(sweep.quiet_since) || held_long(sweep.strong_since))
    {
        sweep.active = true;
        sweep.started = tick;
        sweep.checked.clear();
        sweep.goals.clear();
        sweep.sweeps += 1;
    }
    if !sweep.active {
        memory.jeff_v1_1.sweep = sweep;
        return;
    }
    // Places looked at.
    let all_places = places(observation, map_analysis);
    let units: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.hp > 0 && !unit.kind.is_building())
        .map(|unit| (unit.x, unit.y))
        .collect();
    for place in &all_places {
        let at = centre(*place, ts);
        if !sweep.checked.contains(place)
            && units
                .iter()
                .any(|own| dist2(own.0, own.1, at.0, at.1) <= sq(CHECK_TILES * ts))
        {
            sweep.checked.insert(*place);
            sweep.looked += 1;
        }
    }
    let buildings: Vec<(i32, i32)> = push::remembered_buildings(memory)
        .into_iter()
        .filter(|(kind, _)| {
            !matches!(
                kind,
                EntityKind::TankTrap
                    | EntityKind::BarbedWire
                    | EntityKind::SteelMine
                    | EntityKind::PumpJack
                    | EntityKind::HealingSeal
            )
        })
        .map(|(_, at)| tile_of(at, ts))
        .collect();
    sweep.skipped.retain(|_, until| *until > tick);
    let skipped = sweep.skipped.clone();
    let buildings: Vec<(i32, i32)> = buildings
        .into_iter()
        .filter(|place| !skipped.contains_key(place))
        .collect();
    let mut open: Vec<(i32, i32)> = all_places
        .iter()
        .copied()
        .filter(|place| !sweep.checked.contains(place) && !skipped.contains_key(place))
        .collect();
    if open.is_empty() && buildings.is_empty() {
        // Everything looked at and nothing found: start over.
        sweep.checked.clear();
        open = all_places
            .iter()
            .copied()
            .filter(|place| !skipped.contains_key(place))
            .collect();
        if open.is_empty() {
            open = all_places.clone();
        }
    }
    // The sweep's Tanks: every Tank but the home guards and the Tanks answering a home raid.
    let guards: BTreeSet<u32> = memory
        .home_defensive_tank
        .into_iter()
        .chain(memory.later_bases.guards.iter().copied())
        .chain(memory.jeff_v1_1.home_duel.units())
        .chain(memory.jeff_v1_1.tree_fire.units())
        .collect();
    let tanks: Vec<&AiEntitySummary> = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.kind == EntityKind::Tank
                && unit.hp > 0
                && unit.is_complete
                && !guards.contains(&unit.id)
        })
        .collect();
    let ids: BTreeSet<u32> = tanks.iter().map(|unit| unit.id).collect();
    sweep.goals.retain(|id, _| ids.contains(id));
    sweep.moved.retain(|id, _| ids.contains(id));
    sweep.aside.retain(|id, _| ids.contains(id));
    // A goal stays while its place is still to look at (or its building still remembered), for
    // `PLACE_TICKS` at most: a place not reached by then is passed over for `SKIP_TICKS`.
    let live = |place: &(i32, i32)| buildings.contains(place) || open.contains(place);
    let mut timed_out: BTreeSet<(i32, i32)> = BTreeSet::new();
    sweep.goals.retain(|_, goal| {
        let keep = live(&goal.place) && tick.saturating_sub(goal.since) < PLACE_TICKS;
        if !keep && live(&goal.place) {
            timed_out.insert(goal.place);
        }
        keep
    });
    for place in &timed_out {
        sweep.skipped.insert(*place, tick + SKIP_TICKS);
        sweep.passed += 1;
    }
    let buildings: Vec<(i32, i32)> = buildings
        .into_iter()
        .filter(|place| !timed_out.contains(place))
        .collect();
    let open: Vec<(i32, i32)> = open
        .into_iter()
        .filter(|place| !timed_out.contains(place))
        .collect();
    let group = super::param("swgroup", 3.0).max(1.0) as usize;
    let fresh = |place: (i32, i32)| Goal {
        place,
        ordered: 0,
        since: tick,
    };
    // With an enemy army about, one group: every Tank to the place nearest the Tanks' centre.
    if enemy > QUIET_VALUE && !tanks.is_empty() {
        let n = tanks.len() as f32;
        let mid = tanks.iter().fold((0.0, 0.0), |acc, unit| {
            (acc.0 + unit.x / n, acc.1 + unit.y / n)
        });
        let near = |targets: &[(i32, i32)]| {
            targets.iter().copied().min_by(|a, b| {
                let (pa, pb) = (centre(*a, ts), centre(*b, ts));
                dist2(pa.0, pa.1, mid.0, mid.1).total_cmp(&dist2(pb.0, pb.1, mid.0, mid.1))
            })
        };
        let kept = sweep
            .goals
            .values()
            .next()
            .map(|goal| (goal.place, goal.since));
        let place = kept
            .or_else(|| near(&buildings).map(|place| (place, tick)))
            .or_else(|| near(&open).map(|place| (place, tick)));
        if let Some((place, since)) = place {
            for tank in &tanks {
                let goal = sweep.goals.entry(tank.id).or_insert(fresh(place));
                if goal.place != place {
                    *goal = fresh(place);
                }
                goal.since = since;
            }
        }
    }
    let mut taken: BTreeMap<(i32, i32), usize> = BTreeMap::new();
    for goal in sweep.goals.values() {
        *taken.entry(goal.place).or_default() += 1;
    }
    for tank in &tanks {
        if sweep.goals.contains_key(&tank.id) {
            continue;
        }
        let pick = |targets: &[(i32, i32)], taken: &BTreeMap<(i32, i32), usize>| {
            targets
                .iter()
                .copied()
                .filter(|place| taken.get(place).copied().unwrap_or(0) < group)
                .min_by(|a, b| {
                    let (pa, pb) = (centre(*a, ts), centre(*b, ts));
                    dist2(pa.0, pa.1, tank.x, tank.y).total_cmp(&dist2(pb.0, pb.1, tank.x, tank.y))
                })
        };
        // Buildings first; every place full, the nearest place whatever its count.
        let place = pick(&buildings, &taken)
            .or_else(|| pick(&open, &taken))
            .or_else(|| {
                buildings.iter().chain(open.iter()).copied().min_by(|a, b| {
                    let (pa, pb) = (centre(*a, ts), centre(*b, ts));
                    dist2(pa.0, pa.1, tank.x, tank.y).total_cmp(&dist2(pb.0, pb.1, tank.x, tank.y))
                })
            });
        if let Some(place) = place {
            *taken.entry(place).or_default() += 1;
            sweep.goals.insert(tank.id, fresh(place));
        }
    }
    // Orders: the sweep's Tanks lose every other movement order and attack-move to their place.
    let held: BTreeSet<u32> = sweep.goals.keys().copied().collect();
    decision
        .commands
        .retain_mut(|command| super::matchup::strip(command, &held));
    let map_px = (
        observation.map.width as f32 * ts,
        observation.map.height as f32 * ts,
    );
    let mut by_place: BTreeMap<(i32, i32), Vec<u32>> = BTreeMap::new();
    for tank in &tanks {
        let Some(goal) = sweep.goals.get_mut(&tank.id) else {
            continue;
        };
        // A Tank wedged on its way (no tile in `STUCK_TICKS`) steps aside, then goes on.
        let spot = ((tank.x / ts * 10.0) as i32, (tank.y / ts * 10.0) as i32);
        let mark = sweep.moved.entry(tank.id).or_insert((spot, tick));
        let (dx, dy) = (spot.0 - mark.0 .0, spot.1 - mark.0 .1);
        if dx * dx + dy * dy > 100 {
            *mark = (spot, tick);
        }
        if let Some(until) = sweep.aside.get(&tank.id).copied() {
            if tick < until {
                continue;
            }
            sweep.aside.remove(&tank.id);
            goal.ordered = 0;
        } else if tank.state == AiEntityState::Move && tick.saturating_sub(mark.1) >= STUCK_TICKS {
            let pos = (tank.x, tank.y);
            let near: Vec<(f32, f32)> = observation
                .owned
                .iter()
                .filter(|own| {
                    own.id != tank.id
                        && own.hp > 0
                        && !own.kind.is_building()
                        && dist2(own.x, own.y, pos.0, pos.1) <= sq(4.0 * ts)
                })
                .map(|own| (own.x, own.y))
                .collect();
            let angle = (tank.id % 8) as f32 * std::f32::consts::FRAC_PI_4;
            let spread = (angle.det_cos(), angle.det_sin());
            let dir = if near.is_empty() {
                spread
            } else {
                let n = near.len() as f32;
                let mid = near
                    .iter()
                    .fold((0.0, 0.0), |acc, at| (acc.0 + at.0 / n, acc.1 + at.1 / n));
                let (ax, ay) = (pos.0 - mid.0, pos.1 - mid.1);
                let len = (ax * ax + ay * ay).det_sqrt();
                if len > 0.01 {
                    (ax / len, ay / len)
                } else {
                    spread
                }
            };
            decision.commands.push(Command::Move {
                units: vec![tank.id],
                x: (pos.0 + dir.0 * 3.0 * ts).clamp(ts, map_px.0 - ts),
                y: (pos.1 + dir.1 * 3.0 * ts).clamp(ts, map_px.1 - ts),
                queued: false,
            });
            sweep.aside.insert(tank.id, tick + ASIDE_TICKS);
            *mark = (spot, tick);
            sweep.asides += 1;
            continue;
        }
        let due = goal.ordered == 0
            || tick.saturating_sub(goal.ordered) >= ORDER_TICKS
            || tank.state == AiEntityState::Idle;
        if due {
            goal.ordered = tick.max(1);
            by_place.entry(goal.place).or_default().push(tank.id);
        }
    }
    for (place, units) in by_place {
        let at = centre(place, ts);
        decision.commands.push(Command::AttackMove {
            units,
            x: at.0,
            y: at.1,
            queued: false,
        });
    }
    decision.trace.notes.push(format!(
        "v1_1_sweep since={} tanks={} buildings={} open={} checked={} sweeps={} looked={} passed={} asides={}",
        sweep.started,
        sweep.goals.len(),
        buildings.len(),
        open.len(),
        sweep.checked.len(),
        sweep.sweeps,
        sweep.looked,
        sweep.passed,
        sweep.asides
    ));
    memory.jeff_v1_1.sweep = sweep;
}
