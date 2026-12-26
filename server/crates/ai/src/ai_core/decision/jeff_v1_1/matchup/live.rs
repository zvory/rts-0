//! The matchup micro's in-game hook (Jeff's AI V1.1 with the `mm` switch): run over the finished
//! decision, it takes the units it steers out of every other movement order and orders them.

use super::*;
use rts_sim::game::command::SimCommand as Command;

/// The live parameters: `JEFF_V1_1_MM` (`key=value,...`, or `JEFF_V11_MM` in local testing) over
/// the tuned defaults.
fn live_params() -> Params {
    static PARAMS: std::sync::OnceLock<Params> = std::sync::OnceLock::new();
    *PARAMS.get_or_init(|| {
        let spec = std::env::var("JEFF_V11_MM")
            .unwrap_or_else(|_| crate::ai_core::profiles::JEFF_V1_1_MM.to_string());
        let mut params = Params::parse(&spec).unwrap_or_default();
        // `standfire` as a V1.1 switch too.
        params.stand_fire |= !crate::ai_core::profiles::jeff_v1_1_feature_off("standfire");
        params
    })
}

/// The units a command orders, for the commands that order units.
fn units_of(command: &Command) -> &[u32] {
    match command {
        Command::Move { units, .. }
        | Command::FormationMove { units, .. }
        | Command::AttackMove { units, .. }
        | Command::ClearObstacleArea { units, .. }
        | Command::Attack { units, .. }
        | Command::AttackTankTrapCluster { units, .. }
        | Command::UseAbility { units, .. }
        | Command::RecastAbility { units, .. }
        | Command::PointTanks { units, .. }
        | Command::Stop { units }
        | Command::HoldPosition { units, .. } => units,
        _ => &[],
    }
}

/// Takes `held` out of a movement or attack order; abilities (smoke) and economy orders stay.
/// Returns false when the order no longer orders anyone.
pub(in crate::ai_core::decision) fn strip(command: &mut Command, held: &BTreeSet<u32>) -> bool {
    match command {
        // A squad line (`ctlnat`, testing) is a drawn line, not one point per unit: the units left
        // keep the line, and the squad seats them again on its next order.
        Command::FormationMove { units, points, .. }
            if points.len() != units.len() && super::super::squad::on("ctlnat") =>
        {
            units.retain(|unit| !held.contains(unit));
            !units.is_empty()
        }
        Command::FormationMove { units, points, .. } => {
            let pairs: Vec<(u32, (f32, f32))> = units
                .iter()
                .copied()
                .zip(points.iter().copied())
                .filter(|(unit, _)| !held.contains(unit))
                .collect();
            if pairs.len() != units.len() {
                *units = pairs.iter().map(|(unit, _)| *unit).collect();
                *points = pairs.iter().map(|(_, point)| *point).collect();
            }
            !units.is_empty()
        }
        Command::Move { units, .. }
        | Command::AttackMove { units, .. }
        | Command::ClearObstacleArea { units, .. }
        | Command::Attack { units, .. }
        | Command::AttackTankTrapCluster { units, .. }
        | Command::PointTanks { units, .. }
        | Command::Stop { units }
        | Command::HoldPosition { units, .. } => {
            units.retain(|unit| !held.contains(unit));
            !units.is_empty()
        }
        _ => true,
    }
}

/// Remembers where this decision's orders send each unit.
fn note_goals(commands: &[Command], memory: &mut MatchupMemory) {
    for command in commands {
        match command {
            Command::Move { units, x, y, .. } | Command::AttackMove { units, x, y, .. } => {
                let attack = matches!(command, Command::AttackMove { .. });
                for unit in units {
                    memory.goals.insert(
                        *unit,
                        Goal {
                            attack,
                            x: *x,
                            y: *y,
                        },
                    );
                }
            }
            Command::FormationMove {
                units,
                points,
                attack_move,
                ..
            } => {
                for (unit, point) in units.iter().zip(points) {
                    memory.goals.insert(
                        *unit,
                        Goal {
                            attack: *attack_move,
                            x: point.0,
                            y: point.1,
                        },
                    );
                }
            }
            _ => {}
        }
    }
}

/// Marks the units this decision sends at a building, worker or obstacle (raids, trap clearing),
/// and forgets marks that ran out (a mark lasts `eco` ticks, or while the unit still shoots it).
fn note_directed(
    commands: &[Command],
    observation: &AiObservation,
    params: &Params,
    memory: &mut MatchupMemory,
) {
    let tick = observation.tick;
    if params.eco == 0 {
        memory.directed.clear();
        return;
    }
    let soft = |target: u32| {
        observation
            .visible_enemies
            .iter()
            .find(|enemy| enemy.id == target)
            .is_none_or(|enemy| !fights(enemy.kind))
    };
    for command in commands {
        match command {
            Command::Attack { units, target, .. } if soft(*target) => {
                for unit in units {
                    memory
                        .directed
                        .insert(*unit, (tick + params.eco, Some(*target)));
                }
            }
            Command::ClearObstacleArea { units, .. }
            | Command::AttackTankTrapCluster { units, .. } => {
                for unit in units {
                    memory.directed.insert(*unit, (tick + params.eco, None));
                }
            }
            _ => {}
        }
    }
    let shooting: BTreeMap<u32, Option<u32>> = observation
        .owned
        .iter()
        .map(|unit| (unit.id, unit.target_id))
        .collect();
    memory.directed.retain(|unit, (until, target)| {
        shooting
            .get(unit)
            .is_some_and(|now| tick < *until || (target.is_some() && *now == *target))
    });
}

fn to_command(unit: u32, order: Order) -> Command {
    match order {
        Order::Move(x, y) => Command::Move {
            units: vec![unit],
            x,
            y,
            queued: false,
        },
        Order::Attack(target) => Command::Attack {
            units: vec![unit],
            target,
            queued: false,
        },
        Order::Point(x, y) => Command::PointTanks {
            units: vec![unit],
            x,
            y,
            queued: false,
        },
        Order::Hold => Command::HoldPosition {
            units: vec![unit],
            queued: false,
        },
    }
}

/// Runs the matchup micro over V1.1's finished decision: the units it steers lose every other
/// movement order, it adds its own, and units it lets go get their last other order back.
pub(in crate::ai_core::decision) fn finish(
    decision: &mut crate::ai_core::decision::AiDecision,
    observation: &AiObservation,
    memory: &mut MatchupMemory,
    reserved: &BTreeSet<u32>,
) {
    if !crate::ai_core::profiles::is_jeff_v1_1(decision.profile_id)
        || crate::ai_core::profiles::jeff_v1_1_feature_off("mm")
    {
        return;
    }
    let params = live_params();
    let ts = observation.map.tile_size.max(1) as f32;
    let home = (
        (observation.own_start_tile.0 as f32 + 0.5) * ts,
        (observation.own_start_tile.1 as f32 + 0.5) * ts,
    );
    note_goals(&decision.commands, memory);
    note_directed(&decision.commands, observation, &params, memory);
    let directed: BTreeSet<u32> = memory.directed.keys().copied().collect();
    let kinds: BTreeMap<u32, EntityKind> = observation
        .owned
        .iter()
        .map(|unit| (unit.id, unit.kind))
        .collect();
    memory.goals.retain(|id, _| kinds.contains_key(id));
    // Units on another system's errand that an enemy is about to fight: the micro takes them.
    let broken: BTreeSet<u32> = if params.tank_break > 0.0 || params.unit_break > 0.0 {
        observation
            .owned
            .iter()
            .filter(|unit| {
                unit.hp > 0 && (reserved.contains(&unit.id) || directed.contains(&unit.id))
            })
            .filter(|unit| {
                let (range, tanks_only) = if unit.kind == EntityKind::Tank {
                    (params.tank_break, true)
                } else {
                    (params.unit_break, false)
                };
                range > 0.0
                    && observation.visible_enemies.iter().any(|enemy| {
                        enemy.hp > 0
                            && if tanks_only {
                                enemy.kind == EntityKind::Tank
                            } else {
                                fights(enemy.kind)
                            }
                            && dist((unit.x, unit.y), (enemy.x, enemy.y)) <= range * ts
                    })
            })
            .map(|unit| unit.id)
            .collect()
    } else {
        BTreeSet::new()
    };
    let newly_freed = let_go_stalled(observation, &params, memory, ts);
    let freed: BTreeSet<u32> = memory.freed.keys().copied().collect();
    let eligible = |id: u32| {
        kinds.get(&id).is_some_and(|kind| params.steers_kind(*kind))
            && !freed.contains(&id)
            && (broken.contains(&id) || (!reserved.contains(&id) && !directed.contains(&id)))
    };
    let plan = plan(observation, &params, memory, &eligible, home);
    if !plan.held.is_empty() {
        decision
            .commands
            .retain_mut(|command| strip(command, &plan.held));
    }
    for (unit, order) in &plan.orders {
        decision.commands.push(to_command(*unit, *order));
    }
    let ordered: BTreeSet<u32> = decision
        .commands
        .iter()
        .flat_map(|command| units_of(command).iter().copied())
        .collect();
    for unit in plan.released.iter().chain(&newly_freed) {
        if ordered.contains(unit) {
            continue;
        }
        if let Some(goal) = memory.goals.get(unit) {
            decision.commands.push(if goal.attack {
                Command::AttackMove {
                    units: vec![*unit],
                    x: goal.x,
                    y: goal.y,
                    queued: false,
                }
            } else {
                Command::Move {
                    units: vec![*unit],
                    x: goal.x,
                    y: goal.y,
                    queued: false,
                }
            });
        }
    }
    unjam(decision, observation, &params, memory, ts);
    decision.trace.matchup = Some(memory.trace());
}

/// `stall`: lets go of held units with no fight about them for `stall` ticks (see `Params`), for
/// `stallfree` ticks. Returns the units let go now, which get their other orders back.
fn let_go_stalled(
    observation: &AiObservation,
    params: &Params,
    memory: &mut MatchupMemory,
    ts: f32,
) -> Vec<u32> {
    let tick = observation.tick;
    memory.freed.retain(|_, until| *until > tick);
    if params.stall == 0 {
        return Vec::new();
    }
    if !far_ahead(observation, params, memory) {
        memory.quiet.clear();
        return Vec::new();
    }
    let hit: Vec<(f32, f32)> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| {
            memory
                .foe_hp
                .get(&enemy.id)
                .is_some_and(|before| enemy.hp < *before)
        })
        .map(|enemy| (enemy.x, enemy.y))
        .collect();
    memory.foe_hp = observation
        .visible_enemies
        .iter()
        .map(|enemy| (enemy.id, enemy.hp))
        .collect();
    let ring = (params.contact + 4.0) * ts;
    let mut freed = Vec::new();
    for unit in observation
        .owned
        .iter()
        .filter(|unit| unit.hp > 0 && memory.held.contains_key(&unit.id))
    {
        let pos = (unit.x, unit.y);
        let fight = hit.iter().any(|at| dist(*at, pos) <= ring);
        let entry = memory.quiet.entry(unit.id).or_insert((tick, pos, unit.hp));
        if fight || unit.hp != entry.2 || dist(entry.1, pos) > 0.5 * ts {
            *entry = (tick, pos, unit.hp);
        } else if tick.saturating_sub(entry.0) >= params.stall {
            freed.push(unit.id);
        }
    }
    for id in &freed {
        memory.held.remove(id);
        memory.freed.insert(*id, tick + params.stall_free);
        memory.stalls += 1;
    }
    let held: BTreeSet<u32> = memory.held.keys().copied().collect();
    memory.quiet.retain(|id, _| held.contains(id));
    freed
}

/// `stallr`: Jeff's army worth that many times the enemy army the push remembers (always true
/// at 0). Gates `stall` and `unjam`: ungated, both changed even games from 5:51 on (Schone
/// Tage against Rush AI s93 p1 turned from a win into a loss).
fn far_ahead(observation: &AiObservation, params: &Params, memory: &MatchupMemory) -> bool {
    if params.stall_ratio <= 0.0 && params.stall_min <= 0.0 {
        return true;
    }
    let ours: f32 = observation
        .owned
        .iter()
        .filter(|unit| {
            unit.hp > 0
                && unit.is_complete
                && unit.kind.is_unit()
                && unit.kind != EntityKind::Worker
        })
        .map(|unit| {
            let (steel, oil) = rts_rules::economy::cost(unit.kind);
            (steel + oil * 2) as f32
        })
        .sum();
    ours >= params.stall_min && ours >= params.stall_ratio * memory.foe_value.max(1.0)
}

/// `unjam`: a Tank wedged in move state (no half tile in `unjam` ticks) steps 3 tiles away from
/// the own units around it, and two seconds later gets its last move order back.
fn unjam(
    decision: &mut crate::ai_core::decision::AiDecision,
    observation: &AiObservation,
    params: &Params,
    memory: &mut MatchupMemory,
    ts: f32,
) {
    if params.unjam == 0 {
        return;
    }
    let tick = observation.tick;
    let alive: BTreeSet<u32> = observation.owned.iter().map(|unit| unit.id).collect();
    memory.moving.retain(|id, _| alive.contains(id));
    memory.unjamming.retain(|id, _| alive.contains(id));
    let ordered: BTreeSet<u32> = decision
        .commands
        .iter()
        .flat_map(|command| units_of(command).iter().copied())
        .collect();
    let map = (
        observation.map.width as f32 * ts,
        observation.map.height as f32 * ts,
    );
    let ahead = far_ahead(observation, params, memory);
    let mut steps: Vec<Command> = Vec::new();
    for unit in observation
        .owned
        .iter()
        .filter(|unit| unit.kind == EntityKind::Tank && unit.hp > 0 && unit.is_complete)
    {
        let pos = (unit.x, unit.y);
        if let Some(until) = memory.unjamming.get(&unit.id).copied() {
            if tick >= until {
                memory.unjamming.remove(&unit.id);
                memory.moving.remove(&unit.id);
                if !ordered.contains(&unit.id) && !memory.held.contains_key(&unit.id) {
                    if let Some(goal) = memory.goals.get(&unit.id) {
                        steps.push(if goal.attack {
                            Command::AttackMove {
                                units: vec![unit.id],
                                x: goal.x,
                                y: goal.y,
                                queued: false,
                            }
                        } else {
                            Command::Move {
                                units: vec![unit.id],
                                x: goal.x,
                                y: goal.y,
                                queued: false,
                            }
                        });
                    }
                }
            }
            continue;
        }
        if unit.state != AiEntityState::Move || memory.held.contains_key(&unit.id) || !ahead {
            memory.moving.remove(&unit.id);
            continue;
        }
        let entry = memory.moving.entry(unit.id).or_insert((pos, tick));
        if dist(entry.0, pos) > 0.5 * ts {
            *entry = (pos, tick);
            continue;
        }
        if tick.saturating_sub(entry.1) < params.unjam || ordered.contains(&unit.id) {
            continue;
        }
        let near: Vec<(f32, f32)> = observation
            .owned
            .iter()
            .filter(|own| {
                own.id != unit.id
                    && own.hp > 0
                    && !own.kind.is_building()
                    && dist((own.x, own.y), pos) <= 4.0 * ts
            })
            .map(|own| (own.x, own.y))
            .collect();
        let spread = {
            // A fixed direction per Tank when nothing is around or the crowd is centred on it.
            let angle = (unit.id % 8) as f32 * std::f32::consts::FRAC_PI_4;
            (angle.det_cos(), angle.det_sin())
        };
        let dir = if near.is_empty() {
            spread
        } else {
            let n = near.len() as f32;
            let centre = near
                .iter()
                .fold((0.0, 0.0), |acc, at| (acc.0 + at.0 / n, acc.1 + at.1 / n));
            let away = unit_dir(centre, pos);
            if away == (0.0, 0.0) {
                spread
            } else {
                away
            }
        };
        let to = (
            (pos.0 + dir.0 * 3.0 * ts).clamp(ts, map.0 - ts),
            (pos.1 + dir.1 * 3.0 * ts).clamp(ts, map.1 - ts),
        );
        steps.push(Command::Move {
            units: vec![unit.id],
            x: to.0,
            y: to.1,
            queued: false,
        });
        memory.unjamming.insert(unit.id, tick + 60);
        memory.unjams += 1;
    }
    decision.commands.extend(steps);
}
