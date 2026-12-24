use rts_rules::math::GameplayMath as _;
use std::cmp::Ordering;

use super::geometry::{
    building_center, dist2, footprint_top_left_for_center, squared, tile_center,
};
use super::policies::active_expansion_policy;
use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum ExpansionBlocker {
    NotDue,
    DefensivePanic,
    MissingRequiredBuilding,
    MissingDefensiveUnits,
    RequirementNotMet,
    AlreadyAtTarget,
    MaxPending,
    NoCandidateResources,
    NoValidSite,
    SiteNotSecured,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct ExpansionPlan {
    pub(super) policy: Option<ExpansionPolicy>,
    pub(super) should_save: bool,
    pub(super) blocks_tech_path: bool,
    pub(super) blockers: Vec<ExpansionBlocker>,
}

pub(super) fn plan_expansion(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
    defensive_panic_active: bool,
) -> ExpansionPlan {
    if defensive_panic_active {
        return ExpansionPlan {
            policy: None,
            should_save: false,
            blocks_tech_path: false,
            blockers: vec![ExpansionBlocker::DefensivePanic],
        };
    }
    let Some(expansion) = active_expansion(observation, profile) else {
        return ExpansionPlan {
            policy: None,
            should_save: false,
            blocks_tech_path: false,
            blockers: vec![ExpansionBlocker::NotDue],
        };
    };

    let building_count = facts.building_count(EntityKind::ResourceDepot);
    let blocks_tech_path =
        expansion.blocks_tech_path && building_count < expansion.target_resource_depots;
    let mut blockers = Vec::new();
    if building_count >= expansion.target_resource_depots {
        blockers.push(ExpansionBlocker::AlreadyAtTarget);
    }
    let counts = facts.building_counts(EntityKind::ResourceDepot);
    if counts.incomplete + counts.intended >= profile.buildings.max_pending_per_kind {
        blockers.push(ExpansionBlocker::MaxPending);
    }
    if facts.complete_building_count(expansion.required_complete_building) == 0 {
        blockers.push(ExpansionBlocker::MissingRequiredBuilding);
    }
    if !has_expansion_defenders(facts, expansion) {
        blockers.push(ExpansionBlocker::MissingDefensiveUnits);
    }
    if !armored_production_reserve_met(observation, facts, profile) {
        blockers.push(ExpansionBlocker::RequirementNotMet);
    }
    if !rts_rules::economy::build_requirement_met(
        EntityKind::ResourceDepot,
        facts.complete_building_kinds(),
    ) {
        blockers.push(ExpansionBlocker::RequirementNotMet);
    }
    if expansion_candidate_resources(observation).is_empty() {
        blockers.push(ExpansionBlocker::NoCandidateResources);
    }
    blockers.sort();
    blockers.dedup();
    let should_save = blockers.is_empty();

    ExpansionPlan {
        policy: Some(expansion),
        should_save,
        blocks_tech_path,
        blockers,
    }
}

pub(super) fn active_expansion(
    observation: &AiObservation,
    profile: &AiProfile,
) -> Option<ExpansionPolicy> {
    let expansion = profile
        .production_expansion
        .filter(|policy| {
            observation.owned.iter().any(|entity| {
                entity.kind == policy.required_complete_building && entity.is_complete
            })
        })
        .or_else(|| active_expansion_policy(profile))?;
    if observation.economy.steel >= expansion.trigger_steel
        || observation.economy.supply_used >= expansion.trigger_supply_used
    {
        Some(expansion)
    } else {
        None
    }
}

pub(super) fn expansion_blocks_tech_path(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
) -> bool {
    let Some(expansion) = active_expansion(observation, profile) else {
        return false;
    };
    expansion.blocks_tech_path
        && facts.building_count(EntityKind::ResourceDepot) < expansion.target_resource_depots
}

pub(super) fn should_save_for_expansion(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
) -> bool {
    let Some(expansion) = active_expansion(observation, profile) else {
        return false;
    };
    facts.building_count(EntityKind::ResourceDepot) < expansion.target_resource_depots
        && expansion_prerequisites_met(facts, expansion)
}

pub(super) fn expansion_prerequisites_met(facts: &AiFacts, expansion: ExpansionPolicy) -> bool {
    facts.complete_building_count(expansion.required_complete_building) > 0
        && facts.unit_count(expansion.defensive_unit) >= expansion.defensive_unit_count
}

fn has_expansion_defenders(facts: &AiFacts, expansion: ExpansionPolicy) -> bool {
    facts.unit_count(expansion.defensive_unit) >= expansion.defensive_unit_count
}

fn armored_production_reserve_met(
    observation: &AiObservation,
    facts: &AiFacts,
    profile: &AiProfile,
) -> bool {
    if super::expansion_security::expansion_is_next(observation, facts, profile) {
        let (steel, oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
        return observation.economy.steel >= steel && observation.economy.oil >= oil;
    }
    let Some(timing) = profile.fast_tank_timing else {
        return true;
    };
    let (depot_steel, depot_oil) = rts_rules::economy::cost(EntityKind::ResourceDepot);
    // A queued Factory unit has already paid its cost. Do not require Jeff to
    // bank that same armored reserve a second time or continuous production
    // would make the expansion gate unreachable.
    let armored_unit_already_queued = facts
        .production_buildings(EntityKind::Factory)
        .iter()
        .any(|factory| factory.queue_len > 0);
    let (unit_steel, unit_oil) = if armored_unit_already_queued {
        (0, 0)
    } else {
        let next_unit = if facts.unit_count(EntityKind::Tank) < timing.tanks_before_scout_car {
            EntityKind::Tank
        } else if facts.unit_count(EntityKind::ScoutCar) < timing.scout_car_target {
            EntityKind::ScoutCar
        } else {
            EntityKind::Tank
        };
        rts_rules::economy::cost(next_unit)
    };
    observation.economy.steel >= depot_steel.saturating_add(unit_steel)
        && observation.economy.oil >= depot_oil.saturating_add(unit_oil)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn try_build_expansion_resource_depot<F>(
    observation: &AiObservation,
    facts: &AiFacts,
    actions: &mut AiActionContext<'_>,
    builder_pools: &[&[u32]],
    profile: &AiProfile,
    secured_site: Option<(u32, u32)>,
    retrying_stalled_order: bool,
    on_credit: bool,
    placeable: &mut F,
) -> Option<actions::BuildAction>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    let expansion = active_expansion(observation, profile)?;
    let kind = EntityKind::ResourceDepot;
    config::building_stats(kind)?;
    if !rts_rules::economy::build_requirement_met(kind, facts.complete_building_kinds()) {
        return None;
    }
    if facts.building_count(kind) >= expansion.target_resource_depots {
        return None;
    }
    let counts = facts.building_counts(kind);
    if !retrying_stalled_order
        && counts.incomplete + counts.intended >= profile.buildings.max_pending_per_kind
    {
        return None;
    }
    let (tile_x, tile_y) = if profile.id == crate::ai_core::profiles::PRESSURE_AI_ID {
        pressure_economy::checked_site(observation, secured_site, placeable)?
    } else if uses_current_jeffs_ai_policy(profile.id) {
        let site = secured_site?;
        if !expansion_site_is_separate(observation, site) || !placeable(kind, site.0, site.1) {
            return None;
        }
        site
    } else {
        expansion_resource_depot_site(observation, expansion, kind, profile.id, None, placeable)?
    };
    let river_approach = (uses_current_jeffs_ai_policy(profile.id)
        && observation.own_start_tile == (9, 9)
        && uses_jeff_river_layout(observation))
    .then(|| tile_center((15, 27), observation.map.tile_size));
    // The live Jeff's spend plan sends the builder ahead of the money (`on_credit`).
    if on_credit && !actions.budget().can_afford_building(kind) {
        return actions::try_build_at_on_credit(
            actions,
            builder_pools,
            kind,
            tile_x,
            tile_y,
            river_approach,
        );
    }
    if let Some(approach) = river_approach {
        return actions::try_move_then_build_at(
            actions,
            builder_pools,
            kind,
            tile_x,
            tile_y,
            approach,
        );
    }
    actions::try_build_at(actions, builder_pools, kind, tile_x, tile_y)
}

pub(super) fn expansion_resource_depot_site<F>(
    observation: &AiObservation,
    expansion: ExpansionPolicy,
    kind: EntityKind,
    profile_id: &str,
    analysis: Option<&AiMapAnalysis>,
    placeable: &mut F,
) -> Option<(u32, u32)>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    let resources = expansion_candidate_resources(observation);
    if resources.is_empty() {
        return None;
    }
    // Jeff's AI V1.1 (`depot4`): the hand-placed naturals refit to the 4x4 Depot, on the maps whose
    // hand-placed site this is (the full base in reach).
    if let Some(tile) = super::jeff_v1_1::refit_natural(profile_id, observation) {
        let full = expansion_site_candidate(observation, kind, tile.0, tile.1, &resources)
            .is_some_and(|candidate| {
                candidate.steel_in_range >= config::STEEL_PATCHES_PER_BASE as usize
                    && candidate.oil_in_range >= config::OIL_PATCHES_PER_BASE as usize
            });
        if full {
            return (expansion_site_is_separate(observation, tile)
                && placeable(kind, tile.0, tile.1))
            .then_some(tile);
        }
    }
    if uses_current_jeffs_ai_policy(profile_id) {
        if let Some(instruction) = instructed_river_expansion_site(observation, kind, &resources) {
            // The River's natural has one known good footprint per side. Do not
            // fall back to the surrounding search when that exact footprint is
            // temporarily blocked; retry the same instruction on the next pass.
            let tile = instruction.tile;
            return (expansion_site_is_separate(observation, tile)
                && placeable(kind, tile.0, tile.1))
            .then_some(tile);
        }
    }
    if uses_current_jeffs_ai_policy(profile_id) {
        if let Some(tile) = instructed_schone_tage_expansion_site(observation, kind, &resources) {
            return placeable(kind, tile.0, tile.1).then_some(tile);
        }
    }
    if runs_live_jeff(profile_id) {
        if let Some(analysis) = analysis {
            return defensible_expansion_depot_site_adjusted(
                observation,
                Some(analysis),
                expansion,
                kind,
                &resources,
                placeable,
                |tile| {
                    let far = super::jeff_v1_1::far_site_tiles(profile_id, FAR_SITE_TILES);
                    if far_site_on_enemy_route(observation, analysis, kind, tile, far) {
                        -ON_ROUTE_PENALTY
                    } else {
                        0
                    }
                },
            );
        }
    }
    if uses_current_jeffs_ai_policy(profile_id) {
        return defensible_expansion_depot_site(
            observation,
            analysis,
            expansion,
            kind,
            &resources,
            placeable,
        );
    }
    generic_expansion_depot_site(observation, expansion, kind, &resources, placeable)
}

/// The shared best-site search over every free resource cluster, without any profile's
/// hand-placed natural.
pub(super) fn generic_expansion_depot_site<F>(
    observation: &AiObservation,
    expansion: ExpansionPolicy,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
    placeable: &mut F,
) -> Option<(u32, u32)>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    expansion_site_candidates(observation, expansion, kind, resources, placeable)
        .into_iter()
        .fold(None, |best, candidate| {
            if expansion_site_candidate_better(candidate, best) {
                Some(candidate)
            } else {
                best
            }
        })
        .map(|candidate| candidate.tile)
}

/// Each tile a site is farther to walk from the main costs this many tiles of head start: a site
/// far behind the main is out of the enemy's way but stretches the defenders across two bases.
const EXPANSION_WALK_COST: f32 = 0.5;
/// A site is on the enemy's way in when walking to it and on to Jeff's HQ is at most this much
/// longer than walking straight to the HQ.
const ROUTE_SLACK_TILES: f32 = 12.0;
/// Sites farther than this walk from the main are out of reach of the main's defence.
pub(super) const FAR_SITE_TILES: f32 = 30.0;
/// The live Jeff ranks a far site on the enemy's way in below every site off it.
const ON_ROUTE_PENALTY: i32 = 1_000;

/// Whether the enemy walks past a `kind` building at `tile` on its way to Jeff's HQ; `None`
/// without walking distances.
pub(super) fn site_on_enemy_route(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    kind: EntityKind,
    tile: (u32, u32),
) -> Option<bool> {
    let center = building_center(tile, kind, observation.map.tile_size)?;
    let ts = observation.map.tile_size.max(1) as f32;
    let center_tile = ((center.0 / ts) as u32, (center.1 / ts) as u32);
    let own = analysis.ground_distance_from_start(observation.player_id, center_tile)?;
    observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .filter_map(|player| {
            let to_site = analysis.ground_distance_from_start(player.id, center_tile)?;
            let to_hq =
                analysis.ground_distance_from_start(player.id, observation.own_start_tile)?;
            Some(to_site + own <= to_hq + ROUTE_SLACK_TILES)
        })
        .reduce(|left, right| left || right)
}

/// A site beyond `FAR_SITE_TILES` of walking from the main that the enemy walks past on its way
/// in. On Doppelganger the nearest site, 45 tiles out on the diagonal, had AI 2.1's units on it 63-72%
/// of the time from 2:40 to 7:00 and was destroyed every time it went down; the two edge sites,
/// 64-67 tiles out, saw none.
fn far_site_on_enemy_route(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    kind: EntityKind,
    tile: (u32, u32),
    far_tiles: f32,
) -> bool {
    let far = building_center(tile, kind, observation.map.tile_size).is_some_and(|center| {
        let ts = observation.map.tile_size.max(1) as f32;
        let center_tile = ((center.0 / ts) as u32, (center.1 / ts) as u32);
        analysis
            .ground_distance_from_start(observation.player_id, center_tile)
            .is_some_and(|own| own > far_tiles)
    });
    far && site_on_enemy_route(observation, analysis, kind, tile) == Some(true)
}

/// Jeff's expansions: the site the defenders reach furthest ahead of the enemy. Straight-line
/// distance from the main favours sites out toward the enemy's side, which are raided in passing
/// and reached by the enemy first; walking distances show which sites the enemy has to come past
/// the main to reach. Falls back to the shared search without walking distances.
pub(super) fn defensible_expansion_depot_site<F>(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    expansion: ExpansionPolicy,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
    placeable: &mut F,
) -> Option<(u32, u32)>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    defensible_expansion_depot_site_adjusted(
        observation,
        analysis,
        expansion,
        kind,
        resources,
        placeable,
        |_| 0,
    )
}

/// `defensible_expansion_depot_site` with `adjust(tile)` added to each candidate's score.
pub(super) fn defensible_expansion_depot_site_adjusted<F, A>(
    observation: &AiObservation,
    analysis: Option<&AiMapAnalysis>,
    expansion: ExpansionPolicy,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
    placeable: &mut F,
    adjust: A,
) -> Option<(u32, u32)>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
    A: Fn((u32, u32)) -> i32,
{
    // In team games score bases against each other, without rewarding a shift away
    // from the center toward home or into the neighboring resource field.
    let mut candidates = Vec::new();
    if let Some(map) = analysis.filter(|_| {
        observation
            .players
            .iter()
            .any(|p| p.id != observation.player_id && !observation.is_enemy_player(p.id))
    }) {
        for base in map.resource_clusters() {
            let center = (base.center_tile.x, base.center_tile.y);
            if observation.players.iter().any(|p| p.start_tile == center)
                || map
                    .ground_distance_from_start(observation.player_id, center)
                    .is_none()
            {
                continue;
            }
            let patches: Vec<_> = resources
                .iter()
                .copied()
                .filter(|r| base.resource_ids.contains(&r.id))
                .collect();
            if !patches.iter().any(|r| r.kind == EntityKind::Steel) {
                continue;
            }
            let Some((x, y)) = footprint_top_left_for_center(center, kind) else {
                continue;
            };
            if let Some(site) = expansion_site_candidate(observation, kind, x, y, &patches) {
                if site.steel_in_range + site.oil_in_range == patches.len() && placeable(kind, x, y)
                {
                    candidates.push(site);
                }
            }
        }
    }
    if candidates.is_empty() {
        candidates = expansion_site_candidates(observation, expansion, kind, resources, placeable);
    }
    let defended = analysis.and_then(|analysis| {
        candidates
            .iter()
            .filter_map(|candidate| {
                expansion_site_defensibility(observation, analysis, kind, candidate.tile)
                    .map(|score| (score + adjust(candidate.tile), *candidate))
            })
            .fold(None, |best, (score, candidate)| match best {
                Some((best_score, best_candidate))
                    if best_score > score
                        || (best_score == score
                            && !expansion_site_candidate_better(
                                candidate,
                                Some(best_candidate),
                            )) =>
                {
                    Some((best_score, best_candidate))
                }
                _ => Some((score, candidate)),
            })
    });
    if let Some((_, candidate)) = defended {
        return Some(candidate.tile);
    }
    candidates
        .into_iter()
        .fold(None, |best, candidate| {
            if expansion_site_candidate_better(candidate, best) {
                Some(candidate)
            } else {
                best
            }
        })
        .map(|candidate| candidate.tile)
}

/// How many whole tiles of head start defenders walking from the main have over the nearest enemy
/// walking from its start, less `EXPANSION_WALK_COST` per tile of the walk from the main. A site
/// the enemy must pass the main to reach keeps the main's whole head start; one out toward the
/// enemy loses it from both ends, being nearer them and farther from us.
pub(super) fn expansion_site_defensibility(
    observation: &AiObservation,
    analysis: &AiMapAnalysis,
    kind: EntityKind,
    tile: (u32, u32),
) -> Option<i32> {
    let center = building_center(tile, kind, observation.map.tile_size)?;
    let tile_size = observation.map.tile_size.max(1) as f32;
    let center_tile = ((center.0 / tile_size) as u32, (center.1 / tile_size) as u32);
    let own = analysis.ground_distance_from_start(observation.player_id, center_tile)?;
    let enemy = observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .filter_map(|player| analysis.ground_distance_from_start(player.id, center_tile))
        .min_by(f32::total_cmp)?;
    Some((enemy - own - EXPANSION_WALK_COST * own).round() as i32)
}

/// Every placeable Depot footprint that reaches its cluster's full resources, in search order.
fn expansion_site_candidates<F>(
    observation: &AiObservation,
    expansion: ExpansionPolicy,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
    placeable: &mut F,
) -> Vec<ExpansionSiteCandidate>
where
    F: FnMut(EntityKind, u32, u32) -> bool,
{
    let mut candidates = Vec::new();
    let Some(stats) = config::building_stats(kind) else {
        return candidates;
    };
    for anchor in expansion_anchor_tiles(observation, resources) {
        let cluster_resources =
            expansion_cluster_resources_for_anchor(observation, anchor, resources);
        if cluster_resources.is_empty() {
            continue;
        }
        let required_steel = cluster_resources
            .iter()
            .filter(|resource| resource.kind == EntityKind::Steel)
            .count()
            .min(config::STEEL_PATCHES_PER_BASE as usize);
        let required_oil = cluster_resources
            .iter()
            .filter(|resource| resource.kind == EntityKind::Oil)
            .count()
            .min(config::OIL_PATCHES_PER_BASE as usize);
        let mut seen = BTreeSet::new();
        let Some(start_tile) = footprint_top_left_for_center(anchor, kind) else {
            continue;
        };
        let (sx, sy) = (start_tile.0 as i32, start_tile.1 as i32);
        for dy in -expansion.search_radius_tiles..=expansion.search_radius_tiles {
            for dx in -expansion.search_radius_tiles..=expansion.search_radius_tiles {
                if dx.abs().max(dy.abs()) > expansion.search_radius_tiles {
                    continue;
                }
                let tx = sx + dx;
                let ty = sy + dy;
                if tx < 0 || ty < 0 {
                    continue;
                }
                let (tx, ty) = (tx as u32, ty as u32);
                if tx > observation.map.width.saturating_sub(stats.foot_w)
                    || ty > observation.map.height.saturating_sub(stats.foot_h)
                    || !seen.insert((tx, ty))
                {
                    continue;
                }
                let Some(candidate) =
                    expansion_site_candidate(observation, kind, tx, ty, &cluster_resources)
                else {
                    continue;
                };
                if candidate.steel_in_range < required_steel
                    || candidate.oil_in_range < required_oil
                {
                    continue;
                }
                if !placeable(kind, tx, ty) {
                    continue;
                }
                candidates.push(candidate);
            }
        }
    }
    candidates
}

fn instructed_schone_tage_expansion_site(
    observation: &AiObservation,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
) -> Option<(u32, u32)> {
    if observation.map.width != 166 || observation.map.height != 166 {
        return None;
    }
    let tile = match observation.own_start_tile {
        (157, 47) => (144, 24),
        (8, 47) => (19, 24),
        _ => return None,
    };
    let candidate = expansion_site_candidate(observation, kind, tile.0, tile.1, resources)?;
    let required_steel = config::STEEL_PATCHES_PER_BASE as usize;
    let required_oil = config::OIL_PATCHES_PER_BASE as usize;
    (candidate.steel_in_range >= required_steel && candidate.oil_in_range >= required_oil)
        .then_some(tile)
}

fn instructed_river_expansion_site(
    observation: &AiObservation,
    kind: EntityKind,
    resources: &[&AiResourceSummary],
) -> Option<RiverExpansionInstruction> {
    let instruction = river_expansion_instruction(observation.map, observation.own_start_tile)?;
    let tile = instruction.tile;
    let candidate = expansion_site_candidate(observation, kind, tile.0, tile.1, resources)?;
    let required_steel = config::STEEL_PATCHES_PER_BASE as usize;
    let required_oil = config::OIL_PATCHES_PER_BASE as usize;
    (candidate.steel_in_range >= required_steel && candidate.oil_in_range >= required_oil)
        .then_some(instruction)
}

pub(super) fn uses_jeff_river_layout(observation: &AiObservation) -> bool {
    let resources = expansion_candidate_resources(observation);
    instructed_river_expansion_site(observation, EntityKind::ResourceDepot, &resources).is_some()
}

pub(super) fn has_jeff_river_expansion_site(observation: &AiObservation) -> bool {
    let Some(instruction) =
        river_expansion_instruction(observation.map, observation.own_start_tile)
    else {
        return false;
    };
    let Some(stats) = config::building_stats(EntityKind::ResourceDepot) else {
        return false;
    };
    let tile_size = observation.map.tile_size as f32;
    let expected_center = (
        (instruction.tile.0 as f32 + stats.foot_w as f32 * 0.5) * tile_size,
        (instruction.tile.1 as f32 + stats.foot_h as f32 * 0.5) * tile_size,
    );
    observation.pending_builds.iter().any(|intent| {
        intent.kind == EntityKind::ResourceDepot
            && (intent.tile_x, intent.tile_y) == instruction.tile
    }) || observation.owned.iter().any(|entity| {
        entity.kind == EntityKind::ResourceDepot
            && dist2(entity.x, entity.y, expected_center.0, expected_center.1)
                <= (0.5 * tile_size).det_powi(2)
    }) || uses_jeff_river_layout(observation)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct RiverExpansionInstruction {
    tile: (u32, u32),
}

fn river_expansion_instruction(
    map: AiMapSummary,
    own_start_tile: (u32, u32),
) -> Option<RiverExpansionInstruction> {
    if map.width != 126 || map.height != 126 {
        return None;
    }
    match own_start_tile {
        (9, 9) => Some(RiverExpansionInstruction { tile: (15, 30) }),
        (116, 116) => Some(RiverExpansionInstruction { tile: (108, 93) }),
        _ => None,
    }
}

pub(super) fn expansion_candidate_resources(
    observation: &AiObservation,
) -> Vec<&AiResourceSummary> {
    let start_resource_radius =
        (config::START_RESOURCE_MAX_DIST_TILES + 1.5) * observation.map.tile_size as f32;
    let start_resource_radius2 = squared(start_resource_radius);
    observation
        .resources
        .iter()
        .filter(|resource| matches!(resource.kind, EntityKind::Steel | EntityKind::Oil))
        .filter(|resource| resource.remaining > 0)
        .filter(|resource| {
            !near_known_depot(
                observation,
                (resource.x, resource.y),
                config::MINING_ANCHOR_RANGE_TILES,
            )
        })
        .filter(|resource| {
            !resource_is_near_player_start(observation, resource, start_resource_radius2)
        })
        .collect()
}

pub(super) fn expansion_anchor_tiles(
    observation: &AiObservation,
    resources: &[&AiResourceSummary],
) -> Vec<(u32, u32)> {
    let tile_size = observation.map.tile_size as f32;
    if tile_size <= 0.0 {
        return Vec::new();
    }
    let own = tile_center(observation.own_start_tile, observation.map.tile_size);
    let map_center_tiles = (
        observation.map.width as f32 * 0.5,
        observation.map.height as f32 * 0.5,
    );
    let mut anchors: Vec<((u32, u32), f32, u32)> = Vec::new();

    for resource in resources
        .iter()
        .copied()
        .filter(|resource| resource.kind == EntityKind::Steel)
    {
        let Some(tile) =
            estimated_expansion_center_tile(observation, resource, map_center_tiles, tile_size)
        else {
            continue;
        };
        let center = tile_center(tile, observation.map.tile_size);
        let distance2 = dist2(center.0, center.1, own.0, own.1);
        anchors.push((tile, distance2, resource.id));
    }

    anchors.sort_by(
        |(left_tile, left_distance, left_id), (right_tile, right_distance, right_id)| {
            left_distance
                .total_cmp(right_distance)
                .then_with(|| left_id.cmp(right_id))
                .then_with(|| left_tile.cmp(right_tile))
        },
    );
    anchors.dedup_by_key(|(tile, _, _)| *tile);
    anchors.into_iter().map(|(tile, _, _)| tile).collect()
}

pub(super) fn expansion_cluster_resources_for_anchor<'a>(
    observation: &AiObservation,
    anchor: (u32, u32),
    resources: &[&'a AiResourceSummary],
) -> Vec<&'a AiResourceSummary> {
    let center = tile_center(anchor, observation.map.tile_size);
    let radius = (config::MINING_ANCHOR_RANGE_TILES + config::START_RESOURCE_MAX_DIST_TILES)
        * observation.map.tile_size as f32;
    let radius2 = squared(radius);
    resources
        .iter()
        .copied()
        .filter(|resource| dist2(resource.x, resource.y, center.0, center.1) <= radius2)
        .collect()
}

pub(super) fn estimated_expansion_center_tile(
    observation: &AiObservation,
    resource: &AiResourceSummary,
    _map_center_tiles: (f32, f32),
    tile_size: f32,
) -> Option<(u32, u32)> {
    crate::sdk::base_placement::resource_base_anchor(
        (resource.x, resource.y),
        tile_size,
        observation.map.width,
        observation.map.height,
    )
}

#[derive(Clone, Copy, Debug)]
pub(super) struct ExpansionSiteCandidate {
    tile: (u32, u32),
    steel_in_range: usize,
    oil_in_range: usize,
    max_resource_distance2: f32,
    sum_resource_distance2: f32,
    own_distance2: f32,
    approach_exposure: Option<f32>,
}

// Keep each expansion at a distinct base, including sites still under construction
// or submitted by this controller. Only owned and currently visible depots are known.
const MIN_EXPANSION_DEPOT_DISTANCE_TILES: f32 = 10.0;

fn near_known_depot(observation: &AiObservation, point: (f32, f32), radius_tiles: f32) -> bool {
    let radius2 = squared(radius_tiles * observation.map.tile_size as f32);
    observation
        .owned
        .iter()
        .chain(&observation.visible_allies)
        .chain(&observation.visible_enemies)
        .filter(|entity| entity.kind == EntityKind::ResourceDepot && entity.hp > 0)
        .map(|entity| (entity.x, entity.y))
        .chain(
            observation
                .pending_builds
                .iter()
                .filter(|intent| intent.kind == EntityKind::ResourceDepot)
                .filter_map(|intent| {
                    building_center(
                        (intent.tile_x, intent.tile_y),
                        intent.kind,
                        observation.map.tile_size,
                    )
                }),
        )
        .any(|center| dist2(point.0, point.1, center.0, center.1) <= radius2)
}

pub(super) fn expansion_site_is_separate(observation: &AiObservation, tile: (u32, u32)) -> bool {
    building_center(tile, EntityKind::ResourceDepot, observation.map.tile_size).is_some_and(
        |center| !near_known_depot(observation, center, MIN_EXPANSION_DEPOT_DISTANCE_TILES),
    )
}

pub(super) fn expansion_site_candidate(
    observation: &AiObservation,
    kind: EntityKind,
    tile_x: u32,
    tile_y: u32,
    resources: &[&AiResourceSummary],
) -> Option<ExpansionSiteCandidate> {
    if !expansion_site_is_separate(observation, (tile_x, tile_y)) {
        return None;
    }
    let (cx, cy) = building_center((tile_x, tile_y), kind, observation.map.tile_size)?;
    let coverage = crate::sdk::base_placement::resource_coverage(
        (cx, cy),
        observation.map.tile_size,
        resources
            .iter()
            .map(|resource| (resource.kind, (resource.x, resource.y))),
    );
    let steel_in_range = coverage.steel;
    let oil_in_range = coverage.oil;
    let max_resource_distance2 = coverage.max_distance2;
    let sum_resource_distance2 = coverage.sum_distance2;
    if steel_in_range == 0 && oil_in_range == 0 {
        return None;
    }
    let own = tile_center(observation.own_start_tile, observation.map.tile_size);
    let own_distance2 = dist2(cx, cy, own.0, own.1);
    let enemy_distance2 = nearest_enemy_start_distance2(observation, cx, cy);
    Some(ExpansionSiteCandidate {
        tile: (tile_x, tile_y),
        steel_in_range,
        oil_in_range,
        max_resource_distance2,
        sum_resource_distance2,
        own_distance2,
        approach_exposure: expansion_approach_exposure(own_distance2, enemy_distance2),
    })
}

pub(super) fn expansion_site_candidate_better(
    candidate: ExpansionSiteCandidate,
    current: Option<ExpansionSiteCandidate>,
) -> bool {
    let Some(current) = current else {
        return true;
    };
    expansion_approach_exposure_order(candidate.approach_exposure, current.approach_exposure)
        .then_with(|| {
            current
                .max_resource_distance2
                .total_cmp(&candidate.max_resource_distance2)
        })
        .then_with(|| {
            current
                .sum_resource_distance2
                .total_cmp(&candidate.sum_resource_distance2)
        })
        .then_with(|| current.own_distance2.total_cmp(&candidate.own_distance2))
        .then_with(|| current.tile.cmp(&candidate.tile))
        == Ordering::Greater
}

pub(super) fn expansion_approach_exposure(
    own_distance2: f32,
    enemy_distance2: Option<f32>,
) -> Option<f32> {
    enemy_distance2
        .filter(|distance2| distance2.is_finite() && *distance2 > f32::EPSILON)
        .map(|distance2| own_distance2 / distance2)
}

pub(super) fn expansion_approach_exposure_order(
    candidate: Option<f32>,
    current: Option<f32>,
) -> Ordering {
    match (candidate, current) {
        (Some(candidate), Some(current)) => current.total_cmp(&candidate),
        (Some(_), None) => Ordering::Greater,
        (None, Some(_)) => Ordering::Less,
        (None, None) => Ordering::Equal,
    }
}

pub(super) fn nearest_enemy_start_distance2(
    observation: &AiObservation,
    x: f32,
    y: f32,
) -> Option<f32> {
    observation
        .players
        .iter()
        .filter(|player| player.is_alive && observation.is_enemy_player(player.id))
        .map(|player| {
            let center = tile_center(player.start_tile, observation.map.tile_size);
            dist2(x, y, center.0, center.1)
        })
        .min_by(|left, right| left.total_cmp(right))
}

pub(super) fn resource_is_near_player_start(
    observation: &AiObservation,
    resource: &AiResourceSummary,
    radius2: f32,
) -> bool {
    observation.players.iter().any(|player| {
        let center = tile_center(player.start_tile, observation.map.tile_size);
        dist2(resource.x, resource.y, center.0, center.1) <= radius2
    })
}

pub(super) fn resource_depot_to_resume(
    observation: &AiObservation,
    memory: &AiDecisionMemory,
) -> Option<(u32, u32)> {
    observation
        .owned
        .iter()
        .filter(|site| site.kind == EntityKind::ResourceDepot && !site.is_complete)
        .find_map(|site| {
            if !memory.resource_depot_is_safe_to_resume(site.id, observation.tick) {
                return None;
            }
            let (tile_x, tile_y) = resource_depot_site_tile(observation, site)?;
            if resource_depot_has_assigned_builder(observation, site.id, tile_x, tile_y) {
                None
            } else {
                Some((tile_x, tile_y))
            }
        })
}

fn resource_depot_has_assigned_builder(
    observation: &AiObservation,
    site_id: u32,
    tile_x: u32,
    tile_y: u32,
) -> bool {
    observation.owned.iter().any(|entity| {
        entity.kind == EntityKind::Worker
            && entity.state == AiEntityState::Build
            && entity.target_id == Some(site_id)
    }) || observation.pending_builds.iter().any(|intent| {
        intent.kind == EntityKind::ResourceDepot
            && intent.tile_x == tile_x
            && intent.tile_y == tile_y
    })
}

fn resource_depot_site_tile(
    observation: &AiObservation,
    site: &AiEntitySummary,
) -> Option<(u32, u32)> {
    let tile_size = observation.map.tile_size as f32;
    if tile_size <= 0.0
        || !site.x.is_finite()
        || !site.y.is_finite()
        || site.x < 0.0
        || site.y < 0.0
    {
        return None;
    }
    let center_tile = (
        (site.x / tile_size).floor() as u32,
        (site.y / tile_size).floor() as u32,
    );
    let (tile_x, tile_y) = footprint_top_left_for_center(center_tile, EntityKind::ResourceDepot)?;
    let stats = config::building_stats(EntityKind::ResourceDepot)?;
    (tile_x <= observation.map.width.saturating_sub(stats.foot_w)
        && tile_y <= observation.map.height.saturating_sub(stats.foot_h))
    .then_some((tile_x, tile_y))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai_core::observation::AiEconomy;

    #[test]
    fn river_expansion_instruction_mirrors_the_verified_footprint() {
        let map = AiMapSummary {
            width: 126,
            height: 126,
            tile_size: 32,
        };

        assert_eq!(
            river_expansion_instruction(map, (9, 9)),
            Some(RiverExpansionInstruction { tile: (15, 30) })
        );
        assert_eq!(
            river_expansion_instruction(map, (116, 116)),
            Some(RiverExpansionInstruction { tile: (108, 93) })
        );
        assert_eq!(river_expansion_instruction(map, (47, 8)), None);
    }

    #[test]
    fn lower_left_start_without_river_natural_does_not_use_river_layout() {
        let observation = AiObservation {
            player_id: 1,
            tick: 0,
            map: AiMapSummary {
                width: 126,
                height: 126,
                tile_size: 32,
            },
            economy: AiEconomy {
                steel: 0,
                oil: 0,
                supply_used: 0,
                supply_cap: 100,
            },
            own_start_tile: (9, 9),
            players: Vec::new(),
            owned: Vec::new(),
            resources: Vec::new(),
            visible_allies: Vec::new(),
            visible_enemies: Vec::new(),
            ability_states: Vec::new(),
            spent_panzerfausts: Vec::new(),
            smokes: Vec::new(),
            visible_tank_traps: Vec::new(),
            pending_builds: Vec::new(),
            upgrades: Vec::new(),
        };

        assert!(!uses_jeff_river_layout(&observation));
    }

    fn site_candidate(
        tile: (u32, u32),
        steel_in_range: usize,
        oil_in_range: usize,
        own_distance2: f32,
        approach_exposure: f32,
    ) -> ExpansionSiteCandidate {
        ExpansionSiteCandidate {
            tile,
            steel_in_range,
            oil_in_range,
            max_resource_distance2: 100.0,
            sum_resource_distance2: 500.0,
            own_distance2,
            approach_exposure: Some(approach_exposure),
        }
    }

    #[test]
    fn jeff_scores_centered_team_expansions() {
        use rts_sim::game::{map::Map, Game, PlayerInit};
        let players = [1, 2, 3, 4].map(|id| PlayerInit {
            id,
            team_id: if id <= 2 { 1 } else { 2 },
            faction_id: "kriegsia".into(),
            name: format!("P{id}"),
            color: "#ffffff".into(),
            is_ai: true,
        });
        let map =
            Map::load_for_players("Afrika (2v2)", &[(1, 1), (2, 1), (3, 2), (4, 2)], 7).unwrap();
        let centers = map.base_sites.clone();
        let game = Game::new_with_random_ai_profiles_and_map(&players, 7, map);
        let start = game.start_payload();
        let analysis = AiMapAnalysis::analyze(&start);
        let profile = crate::ai_core::profiles::profile_by_id("jeffs_ai_v1_1").unwrap();
        for player in 1..=4 {
            let snapshot = game.snapshot_for(player);
            let obs = AiObservation::from_snapshot_with_alive(&start, &snapshot, player, [], None)
                .unwrap();
            let tile = expansion_resource_depot_site(
                &obs,
                profile.expansion.unwrap(),
                EntityKind::ResourceDepot,
                profile.id,
                Some(&analysis),
                &mut |_, _, _| true,
            )
            .unwrap();
            assert!(
                centers.contains(&(tile.0 + 2, tile.1 + 2)),
                "player {player} picked {tile:?}"
            );
        }
    }

    /// Local probe (run with `--ignored --nocapture`): on Schone Tage and The River, whether the
    /// hand-placed natural footprints still place a Resource Depot with the full base in reach, and
    /// the footprints near them that do.
    #[test]
    #[ignore]
    fn probe_instructed_natural_footprints() {
        use crate::selfplay::player_view::{
            footprint_placeable_from_snapshot, occupied_tiles_from_snapshot,
        };
        use rts_sim::game::map::Map;
        use rts_sim::game::{Game, PlayerInit};
        let players: Vec<_> = (1..=2)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: "kriegsia".into(),
                name: format!("P{id}"),
                color: "#ffffff".into(),
                is_ai: true,
            })
            .collect();
        let kind = EntityKind::ResourceDepot;
        let stats = config::building_stats(kind).unwrap();
        println!("depot footprint {}x{}", stats.foot_w, stats.foot_h);
        for name in ["Schone Tage", "The River"] {
            let map = Map::load_for_players(name, &[(1, 1), (2, 2)], 0x1234_5678).unwrap();
            let game = Game::new_with_random_ai_profiles_and_map_metadata(
                &players,
                0x1234_5678,
                map,
                Map::metadata_for_name(name).unwrap(),
            );
            let start = game.start_payload();
            for player in [1, 2] {
                let snapshot = game.snapshot_for(player);
                let obs =
                    AiObservation::from_snapshot_with_alive(&start, &snapshot, player, [], None)
                        .unwrap();
                let occupied = occupied_tiles_from_snapshot(&start.map, &snapshot);
                let place = |x: u32, y: u32| {
                    footprint_placeable_from_snapshot(
                        &start.map, &snapshot, player, kind, x, y, &occupied,
                    ) && !super::super::jeff::resource_body_blocks_site(&obs, kind, x, y)
                };
                let resources = expansion_candidate_resources(&obs);
                let tile = match (name, obs.own_start_tile) {
                    ("Schone Tage", (157, 47)) => (144, 24),
                    ("Schone Tage", (8, 47)) => (19, 24),
                    (_, start) => river_expansion_instruction(obs.map, start)
                        .map_or((0, 0), |instruction| instruction.tile),
                };
                let full = |x: u32, y: u32| {
                    expansion_site_candidate(&obs, kind, x, y, &resources)
                        .map(|candidate| (candidate.steel_in_range, candidate.oil_in_range))
                };
                println!(
                    "{name} player {player} start {:?}: instructed {:?} placeable {} resources {:?}",
                    obs.own_start_tile,
                    tile,
                    place(tile.0, tile.1),
                    full(tile.0, tile.1)
                );
                let old_center = (tile.0 as f32 + 1.5, tile.1 as f32 + 1.5);
                let mut good = Vec::new();
                for dy in -5i32..=5 {
                    for dx in -5i32..=5 {
                        let (x, y) = ((tile.0 as i32 + dx) as u32, (tile.1 as i32 + dy) as u32);
                        let Some((steel, oil)) = full(x, y) else {
                            continue;
                        };
                        if steel < config::STEEL_PATCHES_PER_BASE as usize
                            || oil < config::OIL_PATCHES_PER_BASE as usize
                            || !place(x, y)
                        {
                            continue;
                        }
                        let center = (
                            x as f32 + stats.foot_w as f32 * 0.5,
                            y as f32 + stats.foot_h as f32 * 0.5,
                        );
                        let shift = ((center.0 - old_center.0).det_powi(2)
                            + (center.1 - old_center.1).det_powi(2))
                        .det_sqrt();
                        good.push((shift, (x, y), steel, oil));
                    }
                }
                good.sort_by(|a, b| a.0.total_cmp(&b.0));
                for (shift, at, steel, oil) in good.iter().take(6) {
                    println!("    {at:?} centre shift {shift:.2} tiles, steel {steel} oil {oil}");
                }
                if good.is_empty() {
                    println!("    no full placeable footprint within 5 tiles");
                }
            }
        }
    }

    /// Local probe (run with `--ignored --nocapture`, `PROBE_MAP` to pick the map, Classic by
    /// default): every natural candidate the live Jeff's search sees from each start, with its
    /// walk from the main and from the enemy, its defensibility score and on-route penalty, and the
    /// site V1.1 picks.
    #[test]
    #[ignore]
    fn probe_natural_candidates() {
        use crate::ai_core::map_analysis::AiMapAnalysis;
        use crate::selfplay::player_view::{
            footprint_placeable_from_snapshot, occupied_tiles_from_snapshot,
        };
        use rts_sim::game::map::Map;
        use rts_sim::game::{Game, PlayerInit};
        let name = std::env::var("PROBE_MAP").unwrap_or_else(|_| "Classic".to_string());
        let players: Vec<_> = (1..=2)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: "kriegsia".into(),
                name: format!("P{id}"),
                color: "#ffffff".into(),
                is_ai: true,
            })
            .collect();
        let kind = EntityKind::ResourceDepot;
        let map = Map::load_for_players(&name, &[(1, 1), (2, 2)], 0x1234_5678).unwrap();
        let game = Game::new_with_random_ai_profiles_and_map_metadata(
            &players,
            0x1234_5678,
            map,
            Map::metadata_for_name(&name).unwrap(),
        );
        let start = game.start_payload();
        let analysis = AiMapAnalysis::analyze(&start);
        let profile = crate::ai_core::profiles::profile_by_id("jeffs_ai_v1_1").unwrap();
        let policy = profile.expansion.unwrap();
        println!("{name} {}x{}", start.map.width, start.map.height);
        for player in [1, 2] {
            let snapshot = game.snapshot_for(player);
            let obs = AiObservation::from_snapshot_with_alive(&start, &snapshot, player, [], None)
                .unwrap();
            let occupied = occupied_tiles_from_snapshot(&start.map, &snapshot);
            let mut place = |k: EntityKind, x: u32, y: u32| {
                footprint_placeable_from_snapshot(&start.map, &snapshot, player, k, x, y, &occupied)
                    && !super::super::jeff::resource_body_blocks_site(&obs, k, x, y)
            };
            let resources = expansion_candidate_resources(&obs);
            println!("player {player} start {:?}", obs.own_start_tile);
            let mut candidates =
                expansion_site_candidates(&obs, policy, kind, &resources, &mut place);
            candidates.sort_by_key(|candidate| candidate.tile);
            for candidate in &candidates {
                let center = building_center(candidate.tile, kind, obs.map.tile_size).unwrap();
                let ts = obs.map.tile_size as f32;
                let ct = ((center.0 / ts) as u32, (center.1 / ts) as u32);
                let own = analysis.ground_distance_from_start(player, ct);
                let enemy = analysis.ground_distance_from_start(3 - player, ct);
                let straight = ((ct.0 as f32 - obs.own_start_tile.0 as f32).det_powi(2)
                    + (ct.1 as f32 - obs.own_start_tile.1 as f32).det_powi(2))
                .det_sqrt();
                println!(
                    "  {:?} steel {} oil {} straight {:.0} walk own {:?} enemy {:?} score {:?} far+on-route {}",
                    candidate.tile,
                    candidate.steel_in_range,
                    candidate.oil_in_range,
                    straight,
                    own.map(|d| d.round()),
                    enemy.map(|d| d.round()),
                    expansion_site_defensibility(&obs, &analysis, kind, candidate.tile),
                    far_site_on_enemy_route(
                        &obs,
                        &analysis,
                        kind,
                        candidate.tile,
                        super::super::jeff_v1_1::far_site_tiles("jeffs_ai_v1_1", FAR_SITE_TILES),
                    ),
                );
            }
            let picked = expansion_resource_depot_site(
                &obs,
                policy,
                kind,
                "jeffs_ai_v1_1",
                Some(&analysis),
                &mut place,
            );
            println!("  V1.1 picks {picked:?}");
        }
    }

    #[test]
    fn extra_resource_patches_do_not_beat_a_safer_closer_expansion() {
        let safer_closer = site_candidate((20, 20), 8, 2, 400.0, 0.2);
        let aggressive_richer = site_candidate((80, 80), 12, 3, 3_600.0, 0.8);

        assert!(expansion_site_candidate_better(
            safer_closer,
            Some(aggressive_richer)
        ));
        assert!(!expansion_site_candidate_better(
            aggressive_richer,
            Some(safer_closer)
        ));
    }
}
