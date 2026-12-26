//! What the push knows to hit: enemy bases seen and likely base sites with their worth, the
//! enemy buildings and army it remembers (`sweep`), and the base the launched push raids.

use super::*;

/// A place the push might raid: where, and what is there.
pub(super) struct Candidate {
    at: (f32, f32),
    worth: f32,
}

/// Every enemy base seen, the enemy main, and the resource fields nearer the enemy start that have
/// not been seen empty.
pub(super) fn candidates(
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

/// Where the scout looks (`jeff_v1_1::scout`): the enemy bases seen and the resource fields nearer the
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
pub(super) fn raid_target(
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
    let analysis = map_analysis.filter(|_| !super::super::off("raid"))?;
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
