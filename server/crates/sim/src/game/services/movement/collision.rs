mod vehicle_yield;

use crate::config;
use crate::game::entity::{EntityKind, EntityStore};
use crate::game::map::Map;
use crate::game::services::geometry::{unit_body_for_entity, unit_body_overlap, UnitBody};
use crate::game::services::occupancy::Occupancy;
use crate::game::services::spatial::{SpatialIndex, SpatialScratch};
use rts_rules::math::GameplayMath as _;

use super::standability::UnitBlockers;
use crate::game::teams::TeamRelations;

use super::standability::{footing_profile, footing_resistance, FootingProfile};
use super::MAX_UNIT_BOUNDING_RADIUS_PX;

/// Extra slack added to the broad-phase query so small per-pass position drift never causes a
/// missed pair. One tile is generous: the largest per-tick displacement is bounded by speed
/// (~2 px) plus a single push (<= overlap distance), both well under a tile.
const COLLISION_SEARCH_SLACK_PX: f32 = config::TILE_SIZE as f32;

/// Maximum number of pair-resolution passes per tick. Each pass pushes overlapping pairs apart
/// by the full violation; two-body cases converge in one pass and dense clusters typically
/// converge in 2-3.
const COLLISION_PASSES: usize = 8;

/// Pairs whose center distance is at least `sum_radii - COLLISION_EPS_PX` are considered
/// non-overlapping. Avoids endless micro-pushes from floating-point noise.
pub(super) const COLLISION_EPS_PX: f32 = 0.001;

/// Scale for the extra lateral step shared by a mover and a stationary blocker.
const CENTERLINE_LATERAL_PUSH_SCALE: f32 = 0.5;

/// Separate friendly bodies along their contact normal by mass and stance.
/// Workers on gather, build, repair or deconstruct orders pass through allies.
/// Terrain can transfer a blocked share to the other unit. Enemies never exchange
/// pushes, and a sweep that deepens an enemy intersection is rejected even when
/// that leaves friendly bodies overlapping.
///
/// Pair iteration is deterministic (sorted ids, then spatial-index order, both stable per
/// tick), which is required by the replay harness.
pub(crate) fn resolve_collisions(
    entities: &mut EntityStore,
    spatial: &SpatialIndex,
    map: &Map,
    occ: &Occupancy,
    teams: &TeamRelations,
) {
    let world_max_x = map.world_width_px() - 0.01;
    let world_max_y = map.world_height_px() - 0.01;
    // Pushes change positions only. Unit membership and work orders stay fixed
    // throughout the passes, but the pass grid must reflect all previous pushes.
    let ids: Vec<_> = entities
        .iter()
        .filter(|e| e.is_unit() && footing_profile(e) != FootingProfile::Ghost)
        .map(|e| e.id)
        .collect();
    let mut scratch = None;
    let mut blockers = UnitBlockers::new(entities);
    let mut candidates = Vec::new();

    for pass in 0..COLLISION_PASSES {
        let mut moved_any = false;
        let pass_spatial = if pass == 0 {
            spatial
        } else {
            scratch
                .get_or_insert_with(|| SpatialScratch::new(map.width, map.height))
                .rebuild(entities, &ids)
        };

        for &a in &ids {
            let Some(entity) = entities.get(a) else {
                continue;
            };
            let Some(body) = unit_body_for_entity(entity) else {
                continue;
            };
            let ar = body.bounding_radius();
            let (ax_idx, ay_idx) = (entity.pos_x(), entity.pos_y());

            // Broad-phase: collect candidate neighbor ids using the (possibly stale) spatial
            // index plus a one-tile slack so small intra-tick drift never hides an overlap.
            let search_r = ar + MAX_UNIT_BOUNDING_RADIUS_PX + COLLISION_SEARCH_SLACK_PX;
            candidates.clear();
            candidates.extend(
                pass_spatial
                    .ids_in_circle_bbox(ax_idx, ay_idx, search_r)
                    .filter(|&b| b > a),
            );
            candidates.sort_unstable();

            for &b in &candidates {
                // Opponents block admission; contact never transfers displacement.
                if entities
                    .get(a)
                    .zip(entities.get(b))
                    .is_some_and(|(a, b)| !teams.same_team_or_same_owner(a.owner, b.owner))
                {
                    continue;
                }
                let (b_kind, b_profile, b_facing, bx, by, b_path_empty, b_body) =
                    match entities.get(b) {
                        Some(e) if e.is_unit() => {
                            let profile = footing_profile(e);
                            if profile == FootingProfile::Ghost {
                                continue;
                            }
                            let Some(body) = unit_body_for_entity(e) else {
                                continue;
                            };
                            (
                                e.kind,
                                profile,
                                e.facing(),
                                e.pos_x(),
                                e.pos_y(),
                                e.path_is_empty(),
                                body,
                            )
                        }
                        _ => continue,
                    };
                // Re-read A so we account for displacement applied by earlier pairs in this pass.
                let (a_kind, a_profile_now, a_facing, ax, ay, a_path_empty, a_body) =
                    match entities.get(a) {
                        Some(e) => {
                            let Some(body) = unit_body_for_entity(e) else {
                                break;
                            };
                            (
                                e.kind,
                                footing_profile(e),
                                e.facing(),
                                e.pos_x(),
                                e.pos_y(),
                                e.path_is_empty(),
                                body,
                            )
                        }
                        None => break,
                    };

                let Some((nx, ny, overlap)) =
                    collision_axis_and_depth(a_body, b_body, ax, ay, bx, by)
                else {
                    continue;
                };
                let a_side = CollisionSide {
                    id: a,
                    kind: a_kind,
                    radius: a_body.bounding_radius(),
                    profile: a_profile_now,
                    facing: a_facing,
                    x: ax,
                    y: ay,
                    path_empty: a_path_empty,
                };
                let b_side = CollisionSide {
                    id: b,
                    kind: b_kind,
                    radius: b_body.bounding_radius(),
                    profile: b_profile,
                    facing: b_facing,
                    x: bx,
                    y: by,
                    path_empty: b_path_empty,
                };
                if let Some(moved) = vehicle_yield::resolve(
                    entities,
                    &mut blockers,
                    map,
                    occ,
                    teams,
                    (a_side, a_body, b_side, b_body),
                    (nx, ny, overlap),
                ) {
                    moved_any |= moved;
                    continue;
                }
                let (a_share, b_share) = collision_push_shares(a_side, b_side);
                let (a_lateral, b_lateral) =
                    centerline_lateral_offsets(a_side, b_side, overlap, a_share, b_share);
                // Both sides are non-ghost at this point: split overlap by resistance. If one
                // side's weighted push lands on impassable terrain or a building footprint, the
                // other side tries to absorb the blocked side's remaining share.
                let a_base_target = (ax - nx * overlap * a_share, ay - ny * overlap * a_share);
                let b_base_target = (bx + nx * overlap * b_share, by + ny * overlap * b_share);
                let a_target = legal_lateral_target(occ, map, a_side, a_base_target, a_lateral);
                let b_target = legal_lateral_target(occ, map, b_side, b_base_target, b_lateral);
                let a_ok =
                    unit_static_standable(occ, map, a_side, a_target.0, a_target.1, a_facing);
                let b_ok =
                    unit_static_standable(occ, map, b_side, b_target.0, b_target.1, b_facing);

                let (a_push, b_push) = match (a_ok, b_ok) {
                    (true, true) => (Some(a_target), Some(b_target)),
                    (true, false) => {
                        let a_full = (ax - nx * overlap, ay - ny * overlap);
                        (
                            if unit_static_standable(occ, map, a_side, a_full.0, a_full.1, a_facing)
                            {
                                Some(a_full)
                            } else {
                                Some(a_target)
                            },
                            None,
                        )
                    }
                    (false, true) => {
                        let b_full = (bx + nx * overlap, by + ny * overlap);
                        (
                            None,
                            if unit_static_standable(occ, map, b_side, b_full.0, b_full.1, b_facing)
                            {
                                Some(b_full)
                            } else {
                                Some(b_target)
                            },
                        )
                    }
                    (false, false) => {
                        // Both line-of-centers pushes land on impassable terrain or a building
                        // footprint. Happens when two units meet head-on inside a 1-tile-wide
                        // corridor with a slight lateral offset: the diagonal connecting line has
                        // a perpendicular component that clips into the corridor wall on both
                        // sides. The line-of-centers nudge is hopeless, but a pure axial slide
                        // (along ±X or ±Y by the full overlap) typically frees one side along the
                        // corridor's open axis. Try both axes and accept the first push that
                        // works for each side, so subsequent passes can finish the separation.
                        let need = overlap + COLLISION_EPS_PX;
                        // Push along the cardinal axis whose component most aligns with the
                        // line-of-centers, so the axial slide actually increases separation
                        // instead of accidentally driving the unit toward its partner.
                        let a_sx = if nx >= 0.0 { -need } else { need };
                        let a_sy = if ny >= 0.0 { -need } else { need };
                        let (a_primary, a_secondary) = if nx.abs() >= ny.abs() {
                            ((ax + a_sx, ay), (ax, ay + a_sy))
                        } else {
                            ((ax, ay + a_sy), (ax + a_sx, ay))
                        };
                        let b_sx = -a_sx;
                        let b_sy = -a_sy;
                        let (b_primary, b_secondary) = if nx.abs() >= ny.abs() {
                            ((bx + b_sx, by), (bx, by + b_sy))
                        } else {
                            ((bx, by + b_sy), (bx + b_sx, by))
                        };
                        let a_candidates = [a_primary, a_secondary];
                        let b_candidates = [b_primary, b_secondary];
                        let a_alt = a_candidates.into_iter().find(|&(x, y)| {
                            unit_static_standable(occ, map, a_side, x, y, a_facing)
                        });
                        let b_alt = b_candidates.into_iter().find(|&(x, y)| {
                            unit_static_standable(occ, map, b_side, x, y, b_facing)
                        });
                        (a_alt, b_alt)
                    }
                };

                for (side, push, target, base) in [
                    (a_side, a_push, a_target, a_base_target),
                    (b_side, b_push, b_target, b_base_target),
                ] {
                    let (Some(mut pos), Some(e)) = (push, entities.get_mut(side.id)) else {
                        continue;
                    };
                    if pos == (side.x, side.y) {
                        continue;
                    }
                    // An enemy can block the optional passing step while leaving
                    // the normal separation clear. Never bypass either clearance check.
                    if !blockers.motion_clear(e, pos, side.facing, teams) {
                        if pos != target
                            || target == base
                            || !unit_static_standable(occ, map, side, base.0, base.1, side.facing)
                            || !blockers.motion_clear(e, base, side.facing, teams)
                        {
                            continue;
                        }
                        pos = base;
                    }
                    e.set_position(pos.0.clamp(0.0, world_max_x), pos.1.clamp(0.0, world_max_y));
                    blockers.update(e);
                    moved_any = true;
                }
            }
        }

        if !moved_any {
            break;
        }
    }
}

#[derive(Clone, Copy)]
struct CollisionSide {
    id: u32,
    kind: EntityKind,
    radius: f32,
    profile: FootingProfile,
    facing: f32,
    x: f32,
    y: f32,
    path_empty: bool,
}

fn centerline_lateral_offsets(
    a: CollisionSide,
    b: CollisionSide,
    overlap: f32,
    a_share: f32,
    b_share: f32,
) -> ((f32, f32), (f32, f32)) {
    // Preserve the full passing nudge for equal peers. Redirect the portion a
    // heavier blocker resists back onto the mover in the opposite direction.
    let (offset, share, reverse) = if let Some(offset) = lateral_offset_one_way(a, b, overlap) {
        (offset, b_share, false)
    } else if let Some(offset) = lateral_offset_one_way(b, a, overlap) {
        (offset, a_share, true)
    } else {
        return ((0.0, 0.0), (0.0, 0.0));
    };
    let yield_fraction = (2.0 * share).min(1.0);
    let blocker = (offset.0 * yield_fraction, offset.1 * yield_fraction);
    let mover = (blocker.0 - offset.0, blocker.1 - offset.1);
    if reverse {
        (blocker, mover)
    } else {
        (mover, blocker)
    }
}

fn lateral_offset_one_way(
    pusher: CollisionSide,
    blocker: CollisionSide,
    overlap: f32,
) -> Option<(f32, f32)> {
    if pusher.path_empty
        || !blocker.path_empty
        || !pusher.facing.is_finite()
        || !overlap.is_finite()
        || overlap <= COLLISION_EPS_PX
    {
        return None;
    }
    if matches!(
        blocker.profile,
        FootingProfile::Ghost | FootingProfile::Rooted
    ) {
        return None;
    }

    let forward = (pusher.facing.det_cos(), pusher.facing.det_sin());
    let side = (-forward.1, forward.0);
    if !forward.0.is_finite() || !forward.1.is_finite() {
        return None;
    }
    let dx = blocker.x - pusher.x;
    let dy = blocker.y - pusher.y;
    let ahead = dx * forward.0 + dy * forward.1;
    if ahead < -COLLISION_EPS_PX {
        return None;
    }

    let lateral = dx * side.0 + dy * side.1;
    let side_sign = if lateral.abs() <= 1.0e-4 {
        if pusher.id < blocker.id {
            1.0
        } else {
            -1.0
        }
    } else {
        lateral.signum()
    };
    let shift = overlap
        .max(config::TILE_SIZE as f32 * 0.125)
        .min(config::TILE_SIZE as f32 * 0.5)
        * CENTERLINE_LATERAL_PUSH_SCALE;
    Some((side.0 * side_sign * shift, side.1 * side_sign * shift))
}

fn legal_lateral_target(
    occ: &Occupancy,
    map: &Map,
    side: CollisionSide,
    base_target: (f32, f32),
    lateral: (f32, f32),
) -> (f32, f32) {
    if lateral.0.abs() <= 1.0e-4 && lateral.1.abs() <= 1.0e-4 {
        return base_target;
    }
    let target = (base_target.0 + lateral.0, base_target.1 + lateral.1);
    if unit_static_standable(occ, map, side, target.0, target.1, side.facing) {
        target
    } else {
        base_target
    }
}

fn collision_axis_and_depth(
    a_body: UnitBody,
    b_body: UnitBody,
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
) -> Option<(f32, f32, f32)> {
    if let (UnitBody::Circle(a_circle), UnitBody::Circle(b_circle)) = (a_body, b_body) {
        let dx = bx - ax;
        let dy = by - ay;
        let min_d = a_circle.radius + b_circle.radius;
        let d2 = dx * dx + dy * dy;
        if d2 + COLLISION_EPS_PX >= min_d * min_d {
            return None;
        }
        if d2 < 1.0e-4 {
            return Some((1.0, 0.0, min_d));
        }
        let d = d2.det_sqrt();
        return Some((dx / d, dy / d, min_d - d));
    }

    let overlap = unit_body_overlap(a_body, b_body)?;
    (overlap.depth > COLLISION_EPS_PX).then_some((
        overlap.normal_x,
        overlap.normal_y,
        overlap.depth,
    ))
}

// Representative loaded masses in kg. Heavy already has its equipment
// included. Only stance bonuses multiply mass, leaving steering and spells
// on their existing footing scale.
fn collision_weight(kind: EntityKind, profile: FootingProfile) -> f32 {
    let kg = kind.collision_mass_kg();
    match profile {
        FootingProfile::Heavy => kg,
        _ => kg * footing_resistance(profile),
    }
}

fn collision_push_shares(a: CollisionSide, b: CollisionSide) -> (f32, f32) {
    let a = collision_weight(a.kind, a.profile);
    let b = collision_weight(b.kind, b.profile);
    // At a full order of magnitude of advantage, discard the small
    // residual share so repeated contacts cannot walk the blocker away.
    const HOLD_RATIO: f32 = 10.0;
    if a >= HOLD_RATIO * b {
        (0.0, 1.0)
    } else if b >= HOLD_RATIO * a {
        (1.0, 0.0)
    } else {
        (b / (a + b), a / (a + b))
    }
}

fn unit_static_standable(
    occ: &Occupancy,
    map: &Map,
    side: CollisionSide,
    x: f32,
    y: f32,
    facing: f32,
) -> bool {
    crate::game::services::standability::unit_static_standable_with_radius(
        map,
        occ,
        side.kind,
        x,
        y,
        facing,
        Some(side.radius),
    )
}
