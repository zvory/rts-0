//! `treefire`: Jeff's AI V1.1's home Tanks that cannot shoot an enemy Tank shelling a base through
//! forest drive to where they can.
//!
//! A shot may leave the forest it starts in, but it cannot cross more than four forest tiles, nor
//! leave forest it entered from open ground (`LineOfSight::clear_between_world_points`); and trees
//! stop Tanks. Every other Tank rule (the local defense's parking, the Tank micro, the matchup
//! micro's Stand and Face) checks only distance and stone, so a Tank 12 tiles from an enemy Tank with
//! a forest between them is told to stand and fire, and never does. On Wald des Todes vs Pressure AI
//! as player 1 (one opening, 5 of 5 games lost at 7:20-7:50 in the combined build and 4 of 5 in the
//! live one) two Pressure Tanks stood at (81,31) shelling the main from below its forest wall while
//! 4-7 Jeff Tanks stood 12 tiles west of it behind the trees, on hold, for 70 s, until the main Depot
//! fell; in those games 80-90% of Jeff Tank time near an enemy Tank had no line of fire.
//!
//! Each Jeff Tank within `HOME_TILES` of a Depot and `RESPOND_TILES` of an enemy Tank shelling a base
//! (within `RAID_TILES` of a Jeff building) that has no clear shot at any enemy Tank within
//! `REACH_TILES` is taken over: it drives to the nearest open spot (by Tank path round the trees)
//! `SPOT_MIN_TILES`-`SPOT_MAX_TILES` from the raider with a clear shot at it, and holds once it has a
//! shot. It is let go when no raider is in sight for `LOST_TICKS`, below `MIN_HP_SHARE`, or once enemy
//! infantry comes within `INFANTRY_TILES` (the micro takes that). Tanks on raids, strikes, the
//! counter, denial, spotting, the fall-back and the home duel keep their own orders.

use std::collections::VecDeque;

use super::*;
use crate::ai_core::decision::geometry::{clamp_to_map, dist2, squared};
use crate::ai_core::map_analysis::AiMapAnalysis;
use crate::ai_core::observation::{AiEntityState, AiMapSummary};
use rts_sim::game::command::SimCommand as Command;

const RAID_TILES: f32 = 16.0;
const RESPOND_TILES: f32 = 28.0;
const HOME_TILES: f32 = 30.0;
/// A standing Tank's cannon reaches 14 tiles.
const REACH_TILES: f32 = 13.5;
const SPOT_MIN_TILES: f32 = 8.0;
const SPOT_MAX_TILES: f32 = 12.0;
const LOST_TICKS: u32 = config::TICK_HZ * 5;
const MIN_HP_SHARE: f32 = 0.35;
const INFANTRY_TILES: f32 = 7.0;
/// A spot is picked again when the raider moved this far from where it was when the spot was
/// picked, or after `RESPOT_TICKS`.
const RESPOT_TILES: f32 = 3.0;
const RESPOT_TICKS: u32 = config::TICK_HZ * 6;
/// The path search gives up past this many tiles.
const MAX_PATH_TILES: u32 = 90;
/// A spot this close counts as reached.
const ARRIVED_TILES: f32 = 1.5;
/// Forest shot rule (`rts_rules::terrain::CONCEALMENT_SIGHT_DEPTH_TILES`).
const FOREST_DEPTH_TILES: u32 = rts_rules::terrain::CONCEALMENT_SIGHT_DEPTH_TILES;
/// `tfnear=1` (testing): only a Tank this close to the raider whose shot at it the trees block.
const TREE_TILES: f32 = 16.0;

fn param(name: &str, default: f32) -> f32 {
    crate::ai_core::profiles::jeff_v1_1_param(name).unwrap_or(default)
}

/// `treefire`: each Tank taken over, by id.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(in crate::ai_core::decision) struct TreeFireMemory {
    tanks: BTreeMap<u32, Taken>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Taken {
    raider: u32,
    /// When a raider was last in sight.
    seen: u32,
    /// The spot (world pixels), where the raider stood when it was picked, and when.
    spot: Option<(i32, i32)>,
    picked_at: (i32, i32),
    picked: u32,
    /// Whether the last order was the Move to `spot` (else a Hold, or nothing yet).
    moving: bool,
}

impl TreeFireMemory {
    pub(in crate::ai_core::decision) fn units(&self) -> impl Iterator<Item = u32> + '_ {
        self.tanks.keys().copied()
    }
}

pub(in crate::ai_core::decision) fn active(profile_id: &str) -> bool {
    is_jeff_v1_1(profile_id) && !super::off("treefire")
}

/// The map's forest and stone, and the building footprints, for the shot and path rules.
struct Ground<'a> {
    analysis: &'a AiMapAnalysis,
    map: AiMapSummary,
    buildings: BTreeSet<(u32, u32)>,
}

impl Ground<'_> {
    fn tile(&self, point: (f32, f32)) -> (i32, i32) {
        let ts = self.map.tile_size.max(1) as f32;
        ((point.0 / ts).floor() as i32, (point.1 / ts).floor() as i32)
    }

    fn inside(&self, (x, y): (i32, i32)) -> bool {
        x >= 0 && y >= 0 && x < self.map.width as i32 && y < self.map.height as i32
    }

    fn forest(&self, (x, y): (i32, i32)) -> bool {
        self.inside((x, y)) && self.analysis.tile_is_concealment(x as u32, y as u32)
    }

    fn opaque(&self, (x, y): (i32, i32)) -> bool {
        !self.inside((x, y))
            || self.analysis.tile_blocks_line_of_sight(x as u32, y as u32)
            || self.buildings.contains(&(x as u32, y as u32))
    }

    /// A Tank can drive here: passable open ground (trees stop Tanks) off building footprints.
    fn drivable(&self, (x, y): (i32, i32)) -> bool {
        self.inside((x, y))
            && self.analysis.tile_is_passable(x as u32, y as u32)
            && !self.forest((x, y))
            && !self.buildings.contains(&(x as u32, y as u32))
    }

    /// A Tank can stand here: drivable with no forest or building next to it.
    fn standable(&self, (x, y): (i32, i32)) -> bool {
        (-1..=1).all(|dy| {
            (-1..=1).all(|dx| {
                let tile = (x + dx, y + dy);
                self.drivable(tile)
            })
        })
    }

    /// The simulation's shot rule (`raycast_clear` with `block_forest_exit`): stone and buildings
    /// block; a shot may leave its starting forest but crosses at most `FOREST_DEPTH_TILES` forest
    /// tiles and never leaves forest it entered from open ground. The target tile may be forest.
    fn clear_shot(&self, from: (f32, f32), to: (f32, f32)) -> bool {
        self.shot(from, to, true)
    }

    /// Whether trees are what stop the shot: clear over bare ground, blocked with the forest.
    fn tree_blocked(&self, from: (f32, f32), to: (f32, f32)) -> bool {
        self.shot(from, to, false) && !self.shot(from, to, true)
    }

    fn shot(&self, from: (f32, f32), to: (f32, f32), trees: bool) -> bool {
        let ts = self.map.tile_size.max(1) as f32;
        let start = self.tile(from);
        let target = self.tile(to);
        if start == target {
            return true;
        }
        let (x0, y0) = (from.0 / ts, from.1 / ts);
        let (dx, dy) = (to.0 / ts - x0, to.1 / ts - y0);
        let step_x = if dx > 0.0 {
            1
        } else if dx < 0.0 {
            -1
        } else {
            0
        };
        let step_y = if dy > 0.0 {
            1
        } else if dy < 0.0 {
            -1
        } else {
            0
        };
        let t_delta_x = if step_x == 0 {
            f32::INFINITY
        } else {
            1.0 / dx.abs()
        };
        let t_delta_y = if step_y == 0 {
            f32::INFINITY
        } else {
            1.0 / dy.abs()
        };
        let first = |origin: f32, tile: i32, step: i32, delta: f32| match step {
            1 => (tile as f32 + 1.0 - origin) * delta,
            -1 => (origin - tile as f32) * delta,
            _ => f32::INFINITY,
        };
        let mut t_max_x = first(x0, start.0, step_x, t_delta_x);
        let mut t_max_y = first(y0, start.1, step_y, t_delta_y);
        let (mut tx, mut ty) = start;
        let forest = |tile: (i32, i32)| trees && self.forest(tile);
        let mut was_forest = forest(start);
        let mut entered_from_open = false;
        let mut depth = 0u32;
        for _ in 0..512 {
            if (tx, ty) == target {
                return true;
            }
            if t_max_x < t_max_y {
                tx += step_x;
                t_max_x += t_delta_x;
            } else if t_max_y < t_max_x {
                ty += step_y;
                t_max_y += t_delta_y;
            } else {
                // Corner neighbours block opaque ground but are not forest crossed.
                for side in [(tx + step_x, ty), (tx, ty + step_y)] {
                    if side != target && self.opaque(side) {
                        return false;
                    }
                }
                tx += step_x;
                ty += step_y;
                t_max_x += t_delta_x;
                t_max_y += t_delta_y;
            }
            if (tx, ty) != target && self.opaque((tx, ty)) {
                return false;
            }
            let in_forest = forest((tx, ty));
            if in_forest {
                entered_from_open |= !was_forest;
                depth += 1;
                if depth > FOREST_DEPTH_TILES {
                    return false;
                }
            } else if entered_from_open {
                return false;
            }
            was_forest = in_forest;
        }
        false
    }

    /// The nearest standable tile (by 8-way Tank path from `from`) whose centre is
    /// `SPOT_MIN_TILES`-`SPOT_MAX_TILES` from `raider` with a clear shot at it.
    fn spot(&self, from: (f32, f32), raider: (f32, f32)) -> Option<(f32, f32)> {
        let ts = self.map.tile_size.max(1) as f32;
        let center = |(x, y): (i32, i32)| ((x as f32 + 0.5) * ts, (y as f32 + 0.5) * ts);
        let rt = self.tile(raider);
        let reach = SPOT_MAX_TILES.ceil() as i32;
        let mut wanted: BTreeSet<(i32, i32)> = BTreeSet::new();
        for y in rt.1 - reach..=rt.1 + reach {
            for x in rt.0 - reach..=rt.0 + reach {
                let tile = (x, y);
                let at = center(tile);
                let range = dist2(at.0, at.1, raider.0, raider.1);
                if range < squared(SPOT_MIN_TILES * ts) || range > squared(SPOT_MAX_TILES * ts) {
                    continue;
                }
                if self.standable(tile) && self.clear_shot(at, raider) {
                    wanted.insert(tile);
                }
            }
        }
        if wanted.is_empty() {
            return None;
        }
        let start = self.tile(from);
        let width = self.map.width as i32;
        let mut seen: BTreeSet<i32> = BTreeSet::new();
        let mut queue: VecDeque<((i32, i32), u32)> = VecDeque::new();
        seen.insert(start.1 * width + start.0);
        queue.push_back((start, 0));
        while let Some((tile, steps)) = queue.pop_front() {
            if wanted.contains(&tile) {
                return Some(center(tile));
            }
            if steps >= MAX_PATH_TILES {
                continue;
            }
            for (dx, dy) in [
                (1, 0),
                (-1, 0),
                (0, 1),
                (0, -1),
                (1, 1),
                (1, -1),
                (-1, 1),
                (-1, -1),
            ] {
                let next = (tile.0 + dx, tile.1 + dy);
                // The start may sit at a forest edge; beyond it only drivable ground, and no
                // diagonal squeeze between two blocked tiles.
                if !self.drivable(next)
                    || (dx != 0
                        && dy != 0
                        && !self.drivable((tile.0 + dx, tile.1))
                        && !self.drivable((tile.0, tile.1 + dy)))
                {
                    continue;
                }
                if seen.insert(next.1 * width + next.0) {
                    queue.push_back((next, steps + 1));
                }
            }
        }
        None
    }
}

fn px(point: (f32, f32)) -> (i32, i32) {
    (point.0.round() as i32, point.1.round() as i32)
}

fn fl(point: (i32, i32)) -> (f32, f32) {
    (point.0 as f32, point.1 as f32)
}

fn footprint(map: AiMapSummary, entity: &AiEntitySummary, into: &mut BTreeSet<(u32, u32)>) {
    let Some(stats) = config::building_stats(entity.kind) else {
        return;
    };
    let ts = map.tile_size.max(1) as f32;
    let cx = (entity.x / ts).floor() as i32;
    let cy = (entity.y / ts).floor() as i32;
    let (ox, oy) = (cx - stats.foot_w as i32 / 2, cy - stats.foot_h as i32 / 2);
    for dy in 0..stats.foot_h as i32 {
        for dx in 0..stats.foot_w as i32 {
            let (x, y) = (ox + dx, oy + dy);
            if x >= 0 && y >= 0 && x < map.width as i32 && y < map.height as i32 {
                into.insert((x as u32, y as u32));
            }
        }
    }
}

/// Every building footprint in sight, Jeff's and the enemy's: they block shots as stone does.
pub(in crate::ai_core::decision) fn building_tiles(
    observation: &AiObservation,
) -> BTreeSet<(u32, u32)> {
    let mut buildings = BTreeSet::new();
    for entity in observation
        .owned
        .iter()
        .chain(observation.visible_enemies.iter())
        .filter(|entity| entity.hp > 0 && entity.kind.is_building())
    {
        footprint(observation.map, entity, &mut buildings);
    }
    buildings
}

/// The simulation's shot rule between two world points (see `Ground::clear_shot`), for any unit:
/// stone and `buildings` block, and a shot never crosses a forest it entered from open ground.
pub(in crate::ai_core::decision) fn clear_shot(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    buildings: &BTreeSet<(u32, u32)>,
    from: (f32, f32),
    to: (f32, f32),
) -> bool {
    Ground {
        analysis,
        map: observation.map,
        buildings: buildings.clone(),
    }
    .clear_shot(from, to)
}

/// Takes over Jeff's home Tanks that have no shot at a raiding enemy Tank (see the module docs);
/// runs after the matchup micro and the home duel and replaces their orders.
pub(in crate::ai_core::decision) fn finish(
    decision: &mut AiDecision,
    observation: &AiObservation,
    map_analysis: Option<&AiMapAnalysis>,
    memory: &mut AiDecisionMemory,
) {
    let Some(analysis) = map_analysis.filter(|_| memory.profile_id().is_some_and(active)) else {
        memory.jeff_v1_1.tree_fire = TreeFireMemory::default();
        return;
    };
    let ts = observation.map.tile_size.max(1) as f32;
    let tick = observation.tick;
    let within =
        |a: (f32, f32), b: (f32, f32), tiles: f32| dist2(a.0, a.1, b.0, b.1) <= squared(tiles * ts);
    let at = |unit: &AiEntitySummary| (unit.x, unit.y);
    let mut buildings = BTreeSet::new();
    for entity in observation
        .owned
        .iter()
        .chain(observation.visible_enemies.iter())
        .filter(|entity| entity.hp > 0 && entity.kind.is_building())
    {
        footprint(observation.map, entity, &mut buildings);
    }
    let ground = Ground {
        analysis,
        map: observation.map,
        buildings,
    };
    let own_buildings: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind.is_building() && unit.hp > 0)
        .map(at)
        .collect();
    let depots: Vec<(f32, f32)> = observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::ResourceDepot && unit.is_complete && unit.hp > 0)
        .map(at)
        .collect();
    let enemy_tanks: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.kind == EntityKind::Tank && enemy.hp > 0)
        .collect();
    let raiders: Vec<&AiEntitySummary> = enemy_tanks
        .iter()
        .copied()
        .filter(|tank| {
            own_buildings
                .iter()
                .any(|b| within(*b, at(tank), RAID_TILES))
        })
        .collect();
    let tank_hp = rts_rules::defs::unit_def(EntityKind::Tank).map_or(292, |def| def.stats.hp);
    let healthy = |unit: &AiEntitySummary| unit.hp as f32 >= MIN_HP_SHARE * tank_hp as f32;
    let infantry_near = |unit: &AiEntitySummary| {
        observation.visible_enemies.iter().any(|enemy| {
            enemy.hp > 0
                && matches!(
                    enemy.kind,
                    EntityKind::Rifleman | EntityKind::MachineGunner | EntityKind::Panzerfaust
                )
                && within(at(enemy), at(unit), INFANTRY_TILES)
        })
    };
    let has_shot = |unit: &AiEntitySummary| {
        enemy_tanks.iter().any(|enemy| {
            within(at(enemy), at(unit), REACH_TILES) && ground.clear_shot(at(unit), at(enemy))
        })
    };
    let reserved: BTreeSet<u32> = memory
        .jeff_v1_1
        .tank_raid
        .units()
        .chain(memory.jeff_v1_1.meth_strike.units())
        .chain(memory.jeff_v1_1.counter.units())
        .chain(memory.jeff_v1_1.nest_crush.units())
        .chain(memory.jeff_v1_1.deny.units())
        .chain(memory.jeff_v1_1.spotters.units())
        .chain(memory.jeff_v1_1.rifle_raid.units())
        .chain(memory.jeff_v1_1.home_duel.units())
        .chain(super::fb_face::kept(memory))
        .collect();
    let trees_only = param("tfnear", 0.0) > 0.5;
    // `tfmax=N` (testing): more raiders than this is an attack for the army, not a raid.
    let max_raiders = param("tfmax", 0.0).max(0.0) as usize;
    let attack = max_raiders > 0 && raiders.len() > max_raiders;
    let mut fire = std::mem::take(&mut memory.jeff_v1_1.tree_fire);

    // Let go of Tanks whose raid is over or that the micro should take.
    if !raiders.is_empty() {
        for taken in fire.tanks.values_mut() {
            taken.seen = tick;
        }
    }
    fire.tanks.retain(|id, taken| {
        observation
            .owned
            .iter()
            .find(|unit| unit.id == *id)
            .is_some_and(|unit| {
                healthy(unit)
                    && !infantry_near(unit)
                    && !reserved.contains(id)
                    && tick.saturating_sub(taken.seen) <= LOST_TICKS
            })
    });
    if attack {
        fire.tanks.clear();
    }

    // Tanks with no shot at any enemy Tank near a raider they could answer.
    let taken_now: BTreeSet<u32> = fire.tanks.keys().copied().collect();
    for unit in observation.owned.iter().filter(|unit| {
        unit.kind == EntityKind::Tank
            && unit.is_complete
            && unit.hp > 0
            && !attack
            && !taken_now.contains(&unit.id)
            && !reserved.contains(&unit.id)
    }) {
        if !healthy(unit)
            || infantry_near(unit)
            || !depots
                .iter()
                .any(|depot| within(*depot, at(unit), HOME_TILES))
        {
            continue;
        }
        let Some(raider) = raiders
            .iter()
            .filter(|raider| within(at(raider), at(unit), RESPOND_TILES))
            .min_by(|a, b| {
                dist2(a.x, a.y, unit.x, unit.y)
                    .total_cmp(&dist2(b.x, b.y, unit.x, unit.y))
                    .then(a.id.cmp(&b.id))
            })
        else {
            continue;
        };
        if has_shot(unit) {
            continue;
        }
        if trees_only
            && !(within(at(raider), at(unit), TREE_TILES)
                && ground.tree_blocked(at(unit), at(raider)))
        {
            continue;
        }
        fire.tanks.insert(
            unit.id,
            Taken {
                raider: raider.id,
                seen: tick,
                spot: None,
                picked_at: px(at(raider)),
                picked: 0,
                moving: false,
            },
        );
    }

    let held: BTreeSet<u32> = fire.tanks.keys().copied().collect();
    if !held.is_empty() {
        decision
            .commands
            .retain_mut(|command| super::matchup::strip(command, &held));
    }
    let mut orders: Vec<Command> = Vec::new();
    for (id, taken) in fire.tanks.iter_mut() {
        let Some(unit) = observation.owned.iter().find(|unit| unit.id == *id) else {
            continue;
        };
        // The raider it answers, or the nearest one now.
        let raider = raiders
            .iter()
            .find(|raider| raider.id == taken.raider)
            .or_else(|| {
                raiders.iter().min_by(|a, b| {
                    dist2(a.x, a.y, unit.x, unit.y)
                        .total_cmp(&dist2(b.x, b.y, unit.x, unit.y))
                        .then(a.id.cmp(&b.id))
                })
            });
        if has_shot(unit) || raider.is_none() {
            // A shot (or no raider in sight just now): stand and fire.
            if taken.moving || unit.state == AiEntityState::Move {
                orders.push(Command::HoldPosition {
                    units: vec![unit.id],
                    queued: false,
                });
            }
            taken.moving = false;
            continue;
        }
        let Some(raider) = raider else {
            continue;
        };
        taken.raider = raider.id;
        let stale = taken.spot.is_none()
            || !within(fl(taken.picked_at), at(raider), RESPOT_TILES)
            || tick.saturating_sub(taken.picked) >= RESPOT_TICKS
                && taken
                    .spot
                    .is_some_and(|spot| within(fl(spot), at(unit), ARRIVED_TILES));
        if stale {
            let spot = ground.spot(at(unit), at(raider)).map(px);
            if spot != taken.spot {
                taken.moving = false;
            }
            taken.spot = spot;
            taken.picked_at = px(at(raider));
            taken.picked = tick;
        }
        let Some(spot) = taken.spot.map(fl) else {
            continue;
        };
        if taken.moving && unit.state == AiEntityState::Move {
            continue;
        }
        if within(spot, at(unit), ARRIVED_TILES) && !taken.moving {
            continue;
        }
        let place = clamp_to_map(spot, observation.map);
        orders.push(Command::Move {
            units: vec![unit.id],
            x: place.0,
            y: place.1,
            queued: false,
        });
        taken.moving = true;
    }
    decision.trace.notes.push(format!(
        "treefire raiders={} tanks={}",
        raiders.len(),
        fire.tanks
            .iter()
            .map(|(own, taken)| format!(
                "{own}>{}{}{}",
                taken.raider,
                if taken.moving { "m" } else { "h" },
                taken.spot.map_or(String::new(), |spot| format!(
                    "@{},{}",
                    (spot.0 as f32 / ts) as i32,
                    (spot.1 as f32 / ts) as i32
                ))
            ))
            .collect::<Vec<_>>()
            .join(" ")
    ));
    decision.commands.extend(orders);
    memory.jeff_v1_1.tree_fire = fire;
}

#[cfg(test)]
mod tests {
    use super::*;
    use rts_rules::math::GameplayMath as _;

    const TS: f32 = config::TILE_SIZE as f32;
    const SIZE: u32 = 64;

    /// A 64x64 grass map whose analysis marks `forest` tiles as forest.
    fn analysis_with_forest(forest: &[(u32, u32)]) -> AiMapAnalysis {
        use rts_sim::protocol::{terrain, MapInfo, MapTile, PlayerStart, StartPayload};
        let tiles = (SIZE * SIZE) as usize;
        let start = StartPayload {
            player_id: 1,
            spectator: false,
            prediction_build_id: None,
            prediction_version: 0,
            match_run_id: None,
            capabilities: Default::default(),
            diagnostics: Default::default(),
            replay: None,
            lab: None,
            observer_view: None,
            tick: 0,
            map: MapInfo {
                width: SIZE,
                height: SIZE,
                tile_size: config::TILE_SIZE,
                elevation: vec![0; tiles],
                sun: None,
                night: false,
                weather: Default::default(),
                weather_cycle: None,
                moon_direction: rts_contract::default_moon_direction(),
                terrain: vec![terrain::GRASS; tiles],
                resources: Vec::new(),
                doodads: Vec::new(),
                concealment_tiles: forest.iter().map(|&(x, y)| MapTile { x, y }).collect(),
                no_vehicle_tiles: Vec::new(),
                no_building_tiles: Vec::new(),
                no_entrenchment_tiles: Vec::new(),
                damage_reduction_tiles: Vec::new(),
                slow_movement_tiles: Vec::new(),
                unwalkable_tiles: Vec::new(),
            },
            players: [(1, (8, 8)), (2, (56, 56))]
                .into_iter()
                .map(|(id, (x, y))| PlayerStart {
                    id,
                    team_id: id,
                    faction_id: "kriegsia".to_string(),
                    name: format!("P{id}"),
                    color: "#111111".to_string(),
                    is_ai: true,
                    start_tile_x: x,
                    start_tile_y: y,
                })
                .collect(),
        };
        AiMapAnalysis::analyze(&start)
    }

    fn ground(analysis: &AiMapAnalysis) -> Ground<'_> {
        Ground {
            analysis,
            map: AiMapSummary {
                width: SIZE,
                height: SIZE,
                tile_size: config::TILE_SIZE,
            },
            buildings: BTreeSet::new(),
        }
    }

    fn at(x: f32, y: f32) -> (f32, f32) {
        (x * TS, y * TS)
    }

    /// A wall of forest three tiles thick at x = 30..=32, y = 10..=50.
    fn wall() -> Vec<(u32, u32)> {
        (10..=50)
            .flat_map(|y| (30..=32).map(move |x| (x, y)))
            .collect()
    }

    #[test]
    fn a_shot_into_and_out_of_a_forest_is_blocked() {
        let open = analysis_with_forest(&[]);
        assert!(ground(&open).clear_shot(at(25.5, 30.5), at(37.5, 30.5)));
        let walled = analysis_with_forest(&wall());
        assert!(!ground(&walled).clear_shot(at(25.5, 30.5), at(37.5, 30.5)));
        // Into the forest is fine: the target stands in it.
        assert!(ground(&walled).clear_shot(at(25.5, 30.5), at(31.5, 30.5)));
        // `tfnear`: the trees are what block it; open ground blocks nothing.
        assert!(ground(&walled).tree_blocked(at(25.5, 30.5), at(37.5, 30.5)));
        assert!(!ground(&open).tree_blocked(at(25.5, 30.5), at(37.5, 30.5)));
        assert!(!ground(&walled).tree_blocked(at(25.5, 30.5), at(31.5, 30.5)));
    }

    #[test]
    fn a_shot_may_leave_its_starting_forest_but_not_too_deep() {
        let walled = analysis_with_forest(&wall());
        // From the wall's far edge: one more forest tile, then open ground.
        assert!(ground(&walled).clear_shot(at(31.5, 30.5), at(40.5, 30.5)));
        // A forest six tiles deep stops it.
        let deep: Vec<(u32, u32)> = (10..=50)
            .flat_map(|y| (30..=36).map(move |x| (x, y)))
            .collect();
        let deep = analysis_with_forest(&deep);
        assert!(!ground(&deep).clear_shot(at(30.5, 30.5), at(42.5, 30.5)));
    }

    #[test]
    fn the_spot_has_a_shot_and_is_reached_round_the_trees() {
        let walled = analysis_with_forest(&wall());
        let g = ground(&walled);
        let raider = at(37.5, 30.5);
        let spot = g
            .spot(at(25.5, 30.5), raider)
            .expect("a spot round the wall");
        assert!(g.clear_shot(spot, raider));
        let range = dist2(spot.0, spot.1, raider.0, raider.1).det_sqrt() / TS;
        assert!(
            (SPOT_MIN_TILES..=SPOT_MAX_TILES).contains(&range),
            "{range}"
        );
        // Not behind the wall: east of it, or past either end.
        let tile = g.tile(spot);
        assert!(tile.0 > 33 || tile.1 < 9 || tile.1 > 51, "{tile:?}");
    }
}
