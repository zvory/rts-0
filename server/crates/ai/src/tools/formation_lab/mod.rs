//! `ai-formation-lab`: a headless obstacle course for Tank line-formation algorithms.
//!
//! The candidate (player 1) gets N Tanks at its main on Classic and must take them through an
//! ordered course of legs. Each leg gives the algorithm a goal and an enemy point to face. The
//! lab writes a per-tick trace, static map info, per-leg metrics and a normal replay, so
//! `scripts/formation-lab/render.py` can turn a run into a top-down WebM.
//!
//! Usage: ai-formation-lab --algo naive [--tanks 16] [--out target/formation-lab/naive]
//!
//! Adding an algorithm: write `algos/<name>.rs` implementing `formation::Formation`, add
//! `pub mod <name>;` to `algos` below, and one arm to `make_algo`.

mod formation;

mod algos {
    pub mod column_deploy;
    pub mod bounding_line;
    pub mod naive;
    pub mod rally_line;
}

use std::collections::{BTreeMap, BTreeSet};
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use rts_rules::math::GameplayMath as _;
use rts_sim::game::entity::EntityKind;
use rts_sim::game::lab::{LabOp, LabSetPlayerResources, LabSpawnEntity};
use rts_sim::game::map::Map;
use rts_sim::game::replay::ReplayStartComposition;
use rts_sim::game::{Game, PlayerInit};
use rts_sim::protocol::Event;
use serde_json::json;

pub use formation::Formation;

use crate::live::{AiAlivePolicy, AiController, CanonicalAiTickDriver};
use crate::sdk::actions::AiActionRequest;
use crate::sdk::{AiActions, AiFrame, AiStrategy, UnitGroup};
use crate::selfplay::server_build_sha;

const TILE: f32 = rts_rules::balance::TILE_SIZE as f32;
const MAP: &str = "Classic";
const CANDIDATE: u32 = 1;
const ENEMY: u32 = 2;

fn make_algo(name: &str) -> Option<Box<dyn Formation>> {
    match name {
        "naive" => Some(Box::new(algos::naive::Naive::default())),
        "rally_line" => Some(Box::new(algos::rally_line::RallyLine::default())),
        "column_deploy" => Some(Box::new(algos::column_deploy::ColumnDeploy::default())),
        "bounding_line" => Some(Box::new(algos::bounding_line::BoundingLine::default())),
        _ => None,
    }
}

fn px(tile: (f32, f32)) -> (f32, f32) {
    ((tile.0 + 0.5) * TILE, (tile.1 + 0.5) * TILE)
}

/// One course leg, in tiles. `enemy` is only a direction marker except on the fight leg.
struct Leg {
    name: &'static str,
    goal: (f32, f32),
    enemy: (f32, f32),
    timeout: u32,
    fight: bool,
}

/// Where the enemy's six parked Tanks stand on the fight leg (tiles), and where they face.
const ENEMY_LINE: (f32, f32) = (96.0, 92.0);
const ENEMY_FACES: (f32, f32) = (58.0, 75.0);

// The course on Classic (155x126 tiles; candidate main at (23,9), top left):
// 1. "lake gap": from the main south to (40,38), facing east. The north-west lake blocks
//    x 0-36 at y 20-30; an own building wall at y 24 from x 42 east leaves a ~5-tile choke
//    between the lake and the wall (or a long detour around the wall's east end).
// 2. "wall gap": from (40,38) south to (58,80), facing the enemy group to the south-east. An
//    own building wall at y 62 from the west shore to x 60 leaves one ~5-tile gap against the
//    central lake's west shore; an own Depot at base site (48,73) sits beside the exit.
// 3. "fight": six enemy Tanks park abreast at (96,92) facing the approach and hold. The goal is
//    seven tiles behind them, so the line must form, point, then attack-move through.
fn course() -> Vec<Leg> {
    let enemy = ENEMY_LINE;
    let (dx, dy) = (enemy.0 - ENEMY_FACES.0, enemy.1 - ENEMY_FACES.1);
    let len = (dx * dx + dy * dy).det_sqrt();
    vec![
        Leg {
            name: "lake gap",
            goal: (40.0, 38.0),
            enemy: (75.0, 38.0),
            timeout: 3000,
            fight: false,
        },
        Leg {
            name: "wall gap",
            goal: (58.0, 80.0),
            enemy,
            timeout: 3000,
            fight: false,
        },
        Leg {
            name: "fight",
            goal: (enemy.0 + dx / len * 7.0, enemy.1 + dy / len * 7.0),
            enemy,
            timeout: 3600,
            fight: true,
        },
    ]
}

/// What the harness and the candidate strategy share.
#[derive(Default)]
struct Shared {
    leg: usize,
    goal: (f32, f32),
    enemy: (f32, f32),
    done: bool,
    phase: String,
    orders: Vec<serde_json::Value>,
}

struct Candidate {
    algo: String,
    shared: Arc<Mutex<Shared>>,
    current: Option<(usize, Box<dyn Formation>)>,
}

fn order_json(request: &AiActionRequest) -> Option<serde_json::Value> {
    let (kind, units, x, y, queued) = match request {
        AiActionRequest::Move {
            units,
            x,
            y,
            queued,
        } => ("move", units, *x, *y, *queued),
        AiActionRequest::AttackMove {
            units,
            x,
            y,
            queued,
        } => ("attack_move", units, *x, *y, *queued),
        AiActionRequest::PointTanks {
            units,
            x,
            y,
            queued,
        } => ("point", units, *x, *y, *queued),
        AiActionRequest::HoldPosition { units, queued } => {
            ("hold", units, f32::NAN, f32::NAN, *queued)
        }
        _ => return Some(json!({"kind": "other"})),
    };
    Some(
        json!({"kind": kind, "units": units, "x": x.is_finite().then_some(x), "y": y.is_finite().then_some(y), "queued": queued}),
    )
}

impl AiStrategy for Candidate {
    fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
        let Ok(mut shared) = self.shared.lock() else {
            return;
        };
        let leg = shared.leg;
        if self.current.as_ref().is_none_or(|(index, _)| *index != leg) {
            self.current = make_algo(&self.algo).map(|algo| (leg, algo));
        }
        let Some((_, algo)) = self.current.as_mut() else {
            return;
        };
        let tanks: Vec<u32> = frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::Tank && e.health.current > 0)
            .map(|e| e.id)
            .collect();
        let before = actions.requests().len();
        let done = algo.step(frame, actions, &tanks, shared.goal, shared.enemy);
        let emitted: Vec<_> = actions.requests()[before..]
            .iter()
            .filter_map(order_json)
            .collect();
        shared.orders.extend(emitted);
        shared.done |= done;
        shared.phase = algo.phase();
    }
}

/// The enemy: point its Tanks at the approach, then hold position.
struct ParkedEnemy {
    ordered: bool,
}

impl AiStrategy for ParkedEnemy {
    fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
        if self.ordered {
            return;
        }
        let tanks = frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::Tank)
            .map(|e| e.id);
        if let Ok(group) = UnitGroup::new(tanks) {
            let face = px(ENEMY_FACES);
            let pointed = actions.point_tanks(&group, face.0, face.1, false).is_ok();
            let held = actions.hold_position(&group, true).is_ok();
            self.ordered = pointed && held;
        }
    }
}

fn spawn(game: &mut Game, owner: u32, kind: EntityKind, tile: (f32, f32)) -> bool {
    let (x, y) = px(tile);
    game.apply_lab_op(LabOp::SpawnEntity(LabSpawnEntity {
        owner,
        kind,
        x,
        y,
        completed: true,
        dao: None,
        dao_master: false,
        faction_id: None,
    }))
    .is_ok()
}

/// Spawns at the first nearby tile that accepts the entity.
fn spawn_near(game: &mut Game, owner: u32, kind: EntityKind, tile: (f32, f32)) -> bool {
    for r in 0..4 {
        for (dx, dy) in [(0, 0), (1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, -1)] {
            let at = (tile.0 + (dx * r) as f32, tile.1 + (dy * r) as f32);
            if spawn(game, owner, kind, at) {
                return true;
            }
        }
    }
    eprintln!("formation-lab: could not place {kind:?} near {tile:?}");
    false
}

fn setup(game: &mut Game, tanks: usize) -> Result<(), String> {
    for id in [CANDIDATE, ENEMY] {
        let units: Vec<u32> = game
            .lab_owned_units(id)
            .map_err(|e| format!("{e:?}"))?
            .into_iter()
            .map(|(unit, _)| unit)
            .collect();
        game.apply_lab_op(LabOp::DeleteEntities(units))
            .map_err(|e| format!("{e:?}"))?;
        game.apply_lab_op(LabOp::SetPlayerResources(LabSetPlayerResources {
            player_id: id,
            steel: 0,
            oil: 0,
        }))
        .map_err(|e| format!("{e:?}"))?;
    }
    // Populated bases (starting Depots stay).
    for site in [(53.0, 14.0), (53.0, 43.0), (21.0, 51.0), (48.0, 73.0)] {
        spawn_near(game, CANDIDATE, EntityKind::ResourceDepot, site);
    }
    for site in [(133.0, 74.0), (105.0, 52.0)] {
        spawn_near(game, ENEMY, EntityKind::ResourceDepot, site);
    }
    // Leg 1 wall at y 24 from x 42 east; leg 2 wall at y 62 from the west shore to x 60.
    for x in (42..=60).step_by(3) {
        spawn_near(game, CANDIDATE, EntityKind::Barracks, (x as f32, 24.0));
    }
    for x in (18..=60).step_by(3) {
        spawn_near(game, CANDIDATE, EntityKind::Barracks, (x as f32, 62.0));
    }
    // Candidate Tanks in rows of four east of the main's resource field.
    for i in 0..tanks {
        let tile = (31.0 + (i % 4) as f32 * 2.5, 6.0 + (i / 4) as f32 * 2.5);
        spawn_near(game, CANDIDATE, EntityKind::Tank, tile);
    }
    // Six enemy Tanks abreast, perpendicular to their facing.
    let (dx, dy) = (ENEMY_LINE.0 - ENEMY_FACES.0, ENEMY_LINE.1 - ENEMY_FACES.1);
    let len = (dx * dx + dy * dy).det_sqrt();
    let side = (-dy / len, dx / len);
    for i in 0..6 {
        let s = (i as f32 - 2.5) * 2.5;
        spawn_near(
            game,
            ENEMY,
            EntityKind::Tank,
            (ENEMY_LINE.0 + side.0 * s, ENEMY_LINE.1 + side.1 * s),
        );
    }
    Ok(())
}

fn tank_ids(game: &Game, owner: u32) -> BTreeSet<u32> {
    game.lab_owned_units(owner)
        .unwrap_or_default()
        .into_iter()
        .filter(|(_, kind)| *kind == EntityKind::Tank)
        .map(|(id, _)| id)
        .collect()
}

#[derive(Clone, Copy)]
struct TankPose {
    owner: u32,
    x: f32,
    y: f32,
    facing: f32,
    hp: u32,
}

fn poses(game: &Game) -> BTreeMap<u32, TankPose> {
    let mut out = BTreeMap::new();
    for owner in [CANDIDATE, ENEMY] {
        for e in game.snapshot_full_for(owner).entities {
            if e.owner == owner && e.kind == "tank" {
                out.insert(
                    e.id,
                    TankPose {
                        owner,
                        x: e.x,
                        y: e.y,
                        facing: e.facing.unwrap_or(0.0),
                        hp: e.hp,
                    },
                );
            }
        }
    }
    out
}

fn round1(value: f32) -> f64 {
    (f64::from(value) * 10.0).round() / 10.0
}

fn angle_diff(a: f32, b: f32) -> f32 {
    let mut d = (a - b) % std::f32::consts::TAU;
    if d > std::f32::consts::PI {
        d -= std::f32::consts::TAU;
    } else if d < -std::f32::consts::PI {
        d += std::f32::consts::TAU;
    }
    d.abs()
}

/// Mean |hull - bearing to enemy| in degrees, and the line's depth along the enemy axis in tiles.
fn line_shape(tanks: &[TankPose], enemy: (f32, f32)) -> (f32, f32) {
    if tanks.is_empty() {
        return (0.0, 0.0);
    }
    let n = tanks.len() as f32;
    let (cx, cy) = tanks
        .iter()
        .fold((0.0, 0.0), |(x, y), t| (x + t.x / n, y + t.y / n));
    let (ax, ay) = (enemy.0 - cx, enemy.1 - cy);
    let alen = (ax * ax + ay * ay).det_sqrt().max(1.0);
    let mut lo = f32::MAX;
    let mut hi = f32::MIN;
    let mut err = 0.0;
    for t in tanks {
        let along = ((t.x - cx) * ax + (t.y - cy) * ay) / alen;
        lo = lo.min(along);
        hi = hi.max(along);
        let bearing = (enemy.1 - t.y).det_atan2(enemy.0 - t.x);
        err += angle_diff(t.facing, bearing).to_degrees() / n;
    }
    (err, (hi - lo) / TILE)
}

/// Per-leg measurements. A Tank has "arrived" once it is within 2 + N/2 tiles of the goal (N =
/// Tanks at leg start), or has reached the line through the goal perpendicular to the leg's
/// travel direction (within two tiles) no more than 1.5 N + 5 tiles to the side.
#[derive(Default)]
struct LegStats {
    start: u32,
    travel: (f32, f32),
    tanks_at_start: usize,
    enemy_at_start: usize,
    arrived: BTreeMap<u32, u32>,
    launch: Option<(u32, f32, f32)>,
    all_arrived: Option<(u32, f32, f32)>,
    first_shot: Option<u32>,
    first_fire: BTreeMap<u32, u32>,
}

impl LegStats {
    fn arrived_at(&self, pose: &TankPose, goal: (f32, f32)) -> bool {
        let (dx, dy) = (pose.x - goal.0, pose.y - goal.1);
        let along = dx * self.travel.0 + dy * self.travel.1;
        let side = (dx * self.travel.1 - dy * self.travel.0).abs();
        let near =
            (dx * dx + dy * dy).det_sqrt() <= (2.0 + 0.5 * self.tanks_at_start as f32) * TILE;
        near || (along >= -2.0 * TILE && side <= (1.5 * self.tanks_at_start as f32 + 5.0) * TILE)
    }

    fn live(&self, tick: u32) -> serde_json::Value {
        json!({
            "ticks": tick - self.start,
            "arrived": format!("{}/{}", self.arrived.len(), self.tanks_at_start),
            "launch_align_deg": self.launch.map(|l| round1(l.1)),
            "launch_depth_tiles": self.launch.map(|l| round1(l.2)),
        })
    }
}

struct Config {
    algo: String,
    tanks: usize,
    out: PathBuf,
}

fn parse_args() -> Result<Config, String> {
    let mut config = Config {
        algo: "naive".into(),
        tanks: 16,
        out: PathBuf::new(),
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let mut value = || args.next().ok_or(format!("{arg} needs a value"));
        match arg.as_str() {
            "--algo" => config.algo = value()?,
            "--tanks" => config.tanks = value()?.parse().map_err(|_| "bad --tanks")?,
            "--out" => config.out = PathBuf::from(value()?),
            other => return Err(format!("unknown argument {other}")),
        }
    }
    if make_algo(&config.algo).is_none() {
        return Err(format!("unknown --algo {}", config.algo));
    }
    if config.out.as_os_str().is_empty() {
        config.out = PathBuf::from(format!("target/formation-lab/{}", config.algo));
    }
    Ok(config)
}

fn write_map(game: &Game, map: &Map, out: &std::path::Path) -> Result<(), String> {
    let no_vehicle: BTreeSet<(u32, u32)> = map.no_vehicle_tiles.iter().copied().collect();
    let rows: Vec<String> = (0..map.height)
        .map(|y| {
            (0..map.width)
                .map(|x| {
                    if map.is_passable(x as i32, y as i32) && !no_vehicle.contains(&(x, y)) {
                        '.'
                    } else {
                        '#'
                    }
                })
                .collect()
        })
        .collect();
    let mut buildings = Vec::new();
    for owner in [CANDIDATE, ENEMY] {
        for e in game.snapshot_full_for(owner).entities {
            let Ok(kind) = e.kind.parse::<EntityKind>() else {
                continue;
            };
            if e.owner != owner || !kind.is_building() {
                continue;
            }
            if let Some(def) = rts_rules::defs::building_def(kind) {
                buildings.push(json!({"owner": owner, "kind": e.kind, "x": e.x, "y": e.y,
                    "w": def.stats.foot_w as f32 * TILE, "h": def.stats.foot_h as f32 * TILE}));
            }
        }
    }
    let resources: Vec<_> = game
        .start_payload()
        .map
        .resources
        .iter()
        .map(|r| json!({"kind": r.kind, "x": r.x, "y": r.y}))
        .collect();
    let value = json!({"width": map.width, "height": map.height, "tile": TILE,
        "rows": rows, "buildings": buildings, "resources": resources});
    std::fs::write(out.join("map.json"), value.to_string()).map_err(|e| e.to_string())
}

pub fn run_from_env() {
    if let Err(err) = run(parse_args().unwrap_or_else(|err| {
        eprintln!("ai-formation-lab: {err}");
        std::process::exit(2);
    })) {
        eprintln!("ai-formation-lab: {err}");
        std::process::exit(1);
    }
}

fn run(config: Config) -> Result<(), String> {
    std::fs::create_dir_all(&config.out).map_err(|e| e.to_string())?;
    let player = |id: u32| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: if id == CANDIDATE {
            "formation"
        } else {
            "parked"
        }
        .into(),
        color: if id == CANDIDATE {
            "#4cc9f0"
        } else {
            "#f72585"
        }
        .into(),
        is_ai: true,
    };
    let players = vec![player(CANDIDATE), player(ENEMY)];
    let map = Map::load_for_players(MAP, &[(1, 1), (2, 2)], 1)?;
    let mut game = Game::new_lab(&players, 7, map.clone(), Map::metadata_for_name(MAP)?);
    setup(&mut game, config.tanks)?;
    write_map(&game, &map, &config.out)?;
    let replay = ReplayStartComposition::capture(&game, server_build_sha())?;

    let course = course();
    let shared = Arc::new(Mutex::new(Shared::default()));
    let mut controllers = vec![
        AiController::with_strategy(
            CANDIDATE,
            Box::new(Candidate {
                algo: config.algo.clone(),
                shared: shared.clone(),
                current: None,
            }),
        ),
        AiController::with_strategy(ENEMY, Box::new(ParkedEnemy { ordered: false })),
    ];
    let mut trace = std::io::BufWriter::new(
        std::fs::File::create(config.out.join("trace.jsonl")).map_err(|e| e.to_string())?,
    );
    let mut known: BTreeMap<u32, TankPose> = BTreeMap::new();
    let mut leg = 0;
    let mut results = Vec::new();
    let start_leg = |shared: &Arc<Mutex<Shared>>, index: usize, game: &Game| -> LegStats {
        let leg = &course[index];
        let (goal, enemy) = (px(leg.goal), px(leg.enemy));
        if let Ok(mut s) = shared.lock() {
            s.leg = index;
            s.goal = goal;
            s.enemy = enemy;
            s.done = false;
            s.phase.clear();
        }
        let own: Vec<TankPose> = poses(game)
            .into_values()
            .filter(|p| p.owner == CANDIDATE)
            .collect();
        let n = own.len().max(1) as f32;
        let (cx, cy) = own
            .iter()
            .fold((0.0, 0.0), |(x, y), t| (x + t.x / n, y + t.y / n));
        let (tx, ty) = (goal.0 - cx, goal.1 - cy);
        let tlen = (tx * tx + ty * ty).det_sqrt().max(1.0);
        LegStats {
            start: game.tick_count(),
            travel: (tx / tlen, ty / tlen),
            tanks_at_start: own.len(),
            enemy_at_start: tank_ids(game, ENEMY).len(),
            ..Default::default()
        }
    };
    let mut stats = start_leg(&shared, 0, &game);

    loop {
        CanonicalAiTickDriver::run(&mut game, &mut controllers, AiAlivePolicy::Normal);
        let mut shooters = BTreeSet::new();
        for (_, events) in game.tick() {
            for event in events {
                if let Event::Attack { from, .. } = event {
                    shooters.insert(from);
                }
            }
        }
        let tick = game.tick_count();
        let now = poses(&game);
        for (id, pose) in &now {
            known.insert(*id, *pose);
        }
        let (goal, enemy, phase, orders, done) = {
            let mut s = shared.lock().map_err(|_| "lock poisoned")?;
            (
                s.goal,
                s.enemy,
                s.phase.clone(),
                std::mem::take(&mut s.orders),
                s.done,
            )
        };
        let own: Vec<TankPose> = now
            .values()
            .filter(|p| p.owner == CANDIDATE)
            .copied()
            .collect();
        for (id, pose) in &now {
            if pose.owner == CANDIDATE
                && !stats.arrived.contains_key(id)
                && stats.arrived_at(pose, goal)
            {
                stats.arrived.insert(*id, tick);
            }
        }
        if stats.launch.is_none() && phase.to_lowercase().contains("advancing") {
            let (align, depth) = line_shape(&own, enemy);
            stats.launch = Some((tick, align, depth));
        }
        if stats.all_arrived.is_none()
            && !own.is_empty()
            && own.len() == stats.arrived.len().min(own.len())
            && now
                .iter()
                .filter(|(_, p)| p.owner == CANDIDATE)
                .all(|(id, _)| stats.arrived.contains_key(id))
        {
            let (align, depth) = line_shape(&own, enemy);
            stats.all_arrived = Some((tick, align, depth));
        }
        for id in shooters.iter().filter(|id| known.contains_key(id)) {
            stats.first_shot.get_or_insert(tick);
            if known.get(id).is_some_and(|p| p.owner == CANDIDATE) {
                stats.first_fire.entry(*id).or_insert(tick);
            }
        }
        let tanks: Vec<_> = known
            .iter()
            .map(|(id, p)| {
                let alive = now.contains_key(id);
                json!({"id": id, "owner": p.owner, "x": p.x.round(), "y": p.y.round(),
                    "f": (f64::from(p.facing) * 1000.0).round() / 1000.0, "hp": if alive { p.hp } else { 0 }, "alive": alive})
            })
            .collect();
        let line = json!({"tick": tick, "leg": leg, "leg_name": course[leg].name, "phase": phase,
            "goal": [goal.0, goal.1], "enemy": [enemy.0, enemy.1], "tanks": tanks,
            "orders": orders, "metrics": stats.live(tick)});
        writeln!(trace, "{line}").map_err(|e| e.to_string())?;

        let elapsed = tick - stats.start;
        let leg_def = &course[leg];
        let enemy_alive = tank_ids(&game, ENEMY).len();
        let fight_over = leg_def.fight && (enemy_alive == 0 || own.is_empty());
        if done || fight_over || elapsed >= leg_def.timeout || own.is_empty() {
            let result = finish_leg(&stats, leg_def, tick, &own, enemy, enemy_alive, done);
            println!("{}", result);
            results.push(result);
            leg += 1;
            if leg == course.len() || own.is_empty() {
                break;
            }
            stats = start_leg(&shared, leg, &game);
        }
    }
    trace.flush().map_err(|e| e.to_string())?;
    let metrics = json!({"algo": config.algo, "tanks": config.tanks, "legs": results});
    std::fs::write(
        config.out.join("metrics.json"),
        serde_json::to_string_pretty(&metrics).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let artifact = replay.finalize(&game, None, game.scores());
    std::fs::write(
        config.out.join("replay.json"),
        serde_json::to_vec(&artifact).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    println!("formation-lab: wrote {}", config.out.display());
    Ok(())
}

fn finish_leg(
    stats: &LegStats,
    leg: &Leg,
    tick: u32,
    own: &[TankPose],
    enemy: (f32, f32),
    enemy_alive: usize,
    reported_done: bool,
) -> serde_json::Value {
    let first = stats.arrived.values().min().copied();
    let last = stats.arrived.values().max().copied();
    // Shape at launch, else when every Tank arrived, else at the end of the leg.
    let (source, shape) = match (stats.launch, stats.all_arrived) {
        (Some((t, a, d)), _) => ("launch", (t, a, d)),
        (None, Some((t, a, d))) => ("arrival", (t, a, d)),
        (None, None) => {
            let (a, d) = line_shape(own, enemy);
            ("leg_end", (tick, a, d))
        }
    };
    let mut value = json!({
        "leg": leg.name,
        "ticks": tick - stats.start,
        "ended_by": if reported_done { "algorithm" } else if tick - stats.start >= leg.timeout { "timeout" } else { "fight_over" },
        "arrived": format!("{}/{}", stats.arrived.len(), stats.tanks_at_start),
        "arrival_spread_ticks": first.zip(last).map(|(a, b)| b - a),
        "shape_measured_at": source,
        "shape_tick_in_leg": shape.0 - stats.start,
        "alignment_deg": round1(shape.1),
        "line_depth_tiles": round1(shape.2),
    });
    if leg.fight {
        let engage = stats
            .first_shot
            .zip(stats.first_fire.values().max())
            .map(|(a, b)| b - a);
        value["tanks_lost"] = json!(stats.tanks_at_start - own.len());
        value["enemy_killed"] = json!(stats.enemy_at_start - enemy_alive);
        value["first_shot_to_last_engaging_ticks"] = json!(engage);
        value["tanks_that_fired"] = json!(stats.first_fire.len());
    }
    value
}
