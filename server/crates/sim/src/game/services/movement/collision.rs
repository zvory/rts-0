use crate::config;
use crate::game::entity::{
    uses_oriented_vehicle_body, EntityKind, EntityStore, Order, WeaponSetup,
};
use crate::game::map::Map;
use crate::game::services::geometry::{unit_body_for_entity, unit_body_overlap, UnitBody};
use crate::game::services::occupancy::Occupancy;
use crate::game::services::spatial::SpatialIndex;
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

/// Scale applied to the extra lateral nudge that moves stationary blockers away from a moving
/// unit's centerline. The normal overlap-resolution push is unchanged.
const CENTERLINE_LATERAL_PUSH_SCALE: f32 = 0.5;

/// Resolve friendly unit-unit overlaps with iterative pair-wise pushes so units do not stack on top of
/// each other. Push direction and depth come from the shared body geometry: infantry resolve as
/// circles while tanks resolve as oriented hulls. Non-ghost units split the overlap by footing
/// resistance, so lower-resistance units move more. Enemies never exchange pushes; every friendly
/// displacement is rejected if its sweep would deepen an enemy intersection. Enemy-pinned
/// friendly traffic may retain overlap.
///
/// **Friendly ghost pass-through exception.** Workers on gather or build orders are exempt
/// from friendly collision: they neither push nor are pushed. This is intentional — work orders must
/// keep moving through traffic, and walking units must be able to pass through active workers
/// without kicking them backward each tick, which would deadlock the economy or strand
/// construction.
///
/// Pushes that would land on impassable terrain or a building footprint are skipped, so a
/// unit cornered by terrain or enemies may retain friendly overlap. Enemy admission remains
/// independent of footing and friendly overlap cleanup.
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
    let ids = entities.ids();
    let mut blockers = UnitBlockers::new(entities);
    let mut candidates = Vec::new();

    for pass in 0..COLLISION_PASSES {
        let mut moved_any = false;
        let rebuilt_spatial;
        let pass_spatial = if pass == 0 {
            spatial
        } else {
            rebuilt_spatial = SpatialIndex::build(entities, map.width, map.height);
            &rebuilt_spatial
        };

        for &a in &ids {
            // Ghost units neither push nor are pushed. Other units can transit through their
            // position freely.
            let (ar, a_profile) = match entities.get(a) {
                Some(e) if e.is_unit() => {
                    let profile = footing_profile(e);
                    if profile == FootingProfile::Ghost {
                        continue;
                    }
                    let Some(body) = unit_body_for_entity(e) else {
                        continue;
                    };
                    (body.bounding_radius(), profile)
                }
                _ => continue,
            };
            let (ax_idx, ay_idx) = match entities.get(a) {
                Some(e) => (e.pos_x(), e.pos_y()),
                None => continue,
            };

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
                if let Some((driver, parked, parked_body, away)) = match (
                    firing_vehicle(entities, a_side),
                    firing_vehicle(entities, b_side),
                ) {
                    (true, false) if passing_vehicle(b_side) => {
                        Some((b_side, a_side, a_body, (nx, ny)))
                    }
                    (false, true) if passing_vehicle(a_side) => {
                        Some((a_side, b_side, b_body, (-nx, -ny)))
                    }
                    _ => None,
                } {
                    let side = (-parked.facing.det_sin(), parked.facing.det_cos());
                    let offset = (driver.x - parked.x) * side.0 + (driver.y - parked.y) * side.1;
                    let sign = if offset.abs() > COLLISION_EPS_PX {
                        offset.signum()
                    } else if driver.id < parked.id {
                        -1.0
                    } else {
                        1.0
                    };
                    let separation = overlap + 2.0 * COLLISION_EPS_PX;
                    let retreat = (
                        driver.x + away.0 * separation,
                        driver.y + away.1 * separation,
                    );
                    let slide = (side.0 * sign, side.1 * sign);
                    // Give the passing vehicle a small lateral step even for square rear contact.
                    // Falling back to the separation step makes it queue in a narrow gap.
                    let drift = separation.clamp(0.5, 2.0);
                    let candidates = [
                        (retreat.0 + slide.0 * drift, retreat.1 + slide.1 * drift),
                        retreat,
                    ];
                    if let Some(entity) = entities.get_mut(driver.id) {
                        for target in candidates {
                            let start = (driver.x, driver.y);
                            let travel = (target.0 - start.0).det_hypot(target.1 - start.1);
                            let steps = (travel / 0.5).ceil().max(1.0) as u32;
                            let clear = (1..=steps).all(|step| {
                                let fraction = step as f32 / steps as f32;
                                let x = start.0 + (target.0 - start.0) * fraction;
                                let y = start.1 + (target.1 - start.1) * fraction;
                                unit_static_standable(occ, map, driver, x, y, driver.facing)
                            });
                            if !clear
                                || !blockers.motion_clear(entity, target, driver.facing, teams)
                            {
                                continue;
                            }
                            entity.set_position(target.0, target.1);
                            let separated = unit_body_for_entity(entity).is_some_and(|body| {
                                unit_body_overlap(body, parked_body)
                                    .is_none_or(|contact| contact.depth <= COLLISION_EPS_PX)
                            });
                            if separated {
                                blockers.update(entity);
                                moved_any = true;
                                break;
                            }
                            entity.set_position(start.0, start.1);
                        }
                    }
                    continue;
                }
                let (a_lateral, b_lateral) = centerline_lateral_offsets(a_side, b_side, overlap);
                // Both sides are non-ghost at this point: split overlap by resistance. If one
                // side's weighted push lands on impassable terrain or a building footprint, the
                // other side tries to absorb the blocked side's remaining share.
                let (a_share, b_share) = collision_push_shares(a_profile, b_profile);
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

                let a_push = a_push.filter(|&pos| {
                    entities
                        .get(a)
                        .is_some_and(|e| blockers.motion_clear(e, pos, e.facing(), teams))
                });
                if let Some((nax, nay)) = a_push {
                    if let Some(e) = entities.get_mut(a) {
                        e.set_position(nax.clamp(0.0, world_max_x), nay.clamp(0.0, world_max_y));
                        blockers.update(e);
                        moved_any = true;
                    }
                }
                let b_push = b_push.filter(|&pos| {
                    entities
                        .get(b)
                        .is_some_and(|e| blockers.motion_clear(e, pos, e.facing(), teams))
                });
                if let Some((nbx, nby)) = b_push {
                    if let Some(e) = entities.get_mut(b) {
                        e.set_position(nbx.clamp(0.0, world_max_x), nby.clamp(0.0, world_max_y));
                        blockers.update(e);
                        moved_any = true;
                    }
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

fn passing_vehicle(side: CollisionSide) -> bool {
    uses_oriented_vehicle_body(side.kind) && !side.path_empty
}

fn firing_vehicle(entities: &EntityStore, side: CollisionSide) -> bool {
    uses_oriented_vehicle_body(side.kind)
        && side.path_empty
        && entities.get(side.id).is_some_and(|entity| {
            entity.target_id().is_some()
                || entity
                    .movement
                    .as_ref()
                    .is_some_and(|movement| movement.barrage_unload_ticks > 0)
                || (entity.weapon_setup() == WeaponSetup::Deployed
                    && matches!(
                        entity.order(),
                        Order::ArtilleryPointFire(_) | Order::ArtilleryBlanketFire { .. }
                    ))
        })
}

fn centerline_lateral_offsets(
    a: CollisionSide,
    b: CollisionSide,
    overlap: f32,
) -> ((f32, f32), (f32, f32)) {
    (
        lateral_offset_one_way(b, a, overlap).unwrap_or((0.0, 0.0)),
        lateral_offset_one_way(a, b, overlap).unwrap_or((0.0, 0.0)),
    )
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

fn collision_push_shares(a_profile: FootingProfile, b_profile: FootingProfile) -> (f32, f32) {
    match (a_profile, b_profile) {
        (FootingProfile::Heavy, FootingProfile::Soft) => (0.0, 1.0),
        (FootingProfile::Soft, FootingProfile::Heavy) => (1.0, 0.0),
        (FootingProfile::Heavy, FootingProfile::Firm) => (0.1, 0.9),
        (FootingProfile::Firm, FootingProfile::Heavy) => (0.9, 0.1),
        _ => {
            let a_resistance = footing_resistance(a_profile);
            let b_resistance = footing_resistance(b_profile);
            let total_resistance = a_resistance + b_resistance;
            (
                b_resistance / total_resistance,
                a_resistance / total_resistance,
            )
        }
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
