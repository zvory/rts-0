//! First-hit MG geometry and fog-safe ray presentation; impact effects belong to `damage`.
use rts_rules::math::GameplayMath as _;
use std::collections::HashMap;

use rand::Rng;

use crate::game::entity::{blocks_line_of_sight, EntityKind, EntityStore};
use crate::game::fog::Fog;
use crate::game::map::Map;
use crate::game::services::geometry::{
    building_rect_for_entity, closest_combat_target_point, segment_intersects_rect,
    segment_intersects_unit_body, unit_body_for_entity, RectBody,
};
use crate::game::services::line_of_sight::LineOfSight;
use crate::game::services::spatial::SpatialIndex;
use crate::game::smoke::SmokeCloudStore;
use crate::game::teams::TeamRelations;
use crate::protocol::Event;
use crate::rules::{combat as rules, projection};

use super::damage::{apply_direct_hit, ShotOutcome};
use super::events::attack_reveal_for;

pub(super) fn is_machine_gun(kind: rules::WeaponKind) -> bool {
    matches!(
        kind,
        rules::WeaponKind::MachineGunnerMg
            | rules::WeaponKind::ScoutCarMg
            | rules::WeaponKind::TankCoax
    )
}

/// A bounded ray query for one bullet. Friendly infantry is transparent;
/// friendly tanks and opaque buildings absorb bullets without taking damage.
#[allow(clippy::too_many_arguments)]
fn first_hit(
    map: &Map,
    entities: &EntityStore,
    teams: &TeamRelations,
    candidates: impl IntoIterator<Item = u32>,
    attacker: u32,
    owner: u32,
    intended: u32,
    start: (f32, f32),
    end: (f32, f32),
) -> Option<(u32, f32)> {
    candidates
        .into_iter()
        .filter_map(|id| {
            let entity = entities.get(id)?;
            if id == attacker || entity.hp == 0 || entity.is_node() || !entity.is_targetable() {
                return None;
            }
            let hard = entity.kind == EntityKind::Tank
                || (entity.is_building() && blocks_line_of_sight(entity.kind));
            if id != intended && !teams.is_enemy_owner(owner, entity.owner) && !hard {
                return None;
            }
            let hit = if entity.is_building() {
                segment_intersects_rect(start, end, building_rect_for_entity(map, entity)?)
            } else {
                segment_intersects_unit_body(start, end, unit_body_for_entity(entity)?)
            }?;
            Some((id, hit))
        })
        .min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)))
}

fn clear_endpoint(los: &LineOfSight<'_>, start: (f32, f32), end: (f32, f32)) -> (f32, f32) {
    if los.clear_between_world_points(start, end) {
        return end;
    }
    let (mut low, mut high) = (0.0, 1.0);
    for _ in 0..12 {
        let mid = (low + high) * 0.5;
        let point = (
            start.0 + (end.0 - start.0) * mid,
            start.1 + (end.1 - start.1) * mid,
        );
        if los.clear_between_world_points(start, point) {
            low = mid;
        } else {
            high = mid;
        }
    }
    (
        start.0 + (end.0 - start.0) * low,
        start.1 + (end.1 - start.1) * low,
    )
}

// Short weapon rays have a bounded tile rectangle. Test tile intersections instead of sampling
// points: a diagonal can cross an arbitrarily short hidden sliver near a tile corner.
fn ray_visible(
    map: &Map,
    fog: &Fog,
    teams: &TeamRelations,
    viewer: u32,
    start: (f32, f32),
    end: (f32, f32),
) -> bool {
    if !map.contains_world_point(start.0, start.1) || !map.contains_world_point(end.0, end.1) {
        return false;
    }
    let (sx, sy) = map.tile_of(start.0, start.1);
    let (ex, ey) = map.tile_of(end.0, end.1);
    let ts = crate::config::TILE_SIZE as f32;
    for y in sy.min(ey)..=sy.max(ey) {
        for x in sx.min(ex)..=sx.max(ex) {
            let rect = RectBody {
                min_x: x as f32 * ts,
                min_y: y as f32 * ts,
                max_x: (x + 1) as f32 * ts,
                max_y: (y + 1) as f32 * ts,
            };
            let center = map.tile_center(x, y);
            if segment_intersects_rect(start, end, rect).is_some()
                && !projection::team_visible_world(viewer, center.0, center.1, fog, teams)
            {
                return false;
            }
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
pub(super) fn fire(
    map: &Map,
    entities: &mut EntityStore,
    teams: &TeamRelations,
    spatial: &SpatialIndex,
    los: &LineOfSight<'_>,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    rng: &mut impl Rng,
    events: &mut HashMap<u32, Vec<Event>>,
    attacker: u32,
    intended: u32,
    profile: &rules::WeaponProfile,
    range: f32,
    damage: u32,
    cooldown: u32,
    tick: u32,
) -> (Option<ShotOutcome>, u32) {
    let Some(source) = entities.get(attacker) else {
        return (None, cooldown);
    };
    let (owner, start) = (source.owner, (source.pos_x(), source.pos_y()));
    let Some(target) = entities.get(intended) else {
        return (None, cooldown);
    };
    // Match acquisition distance: a building surface can be in range while its center is not.
    let aim = closest_combat_target_point(map, start, target);
    let angle = (aim.1 - start.1).det_atan2(aim.0 - start.0);
    if !range.is_finite() || range <= 0.0 {
        return (None, cooldown);
    }
    // Buildings are indexed by center; pad enough for their attackable footprint.
    let padding = super::projection::max_building_combat_extent_px().max(64.0);
    let candidates = spatial.ids_in_circle_bbox(start.0, start.1, range + padding);
    let mut cycle = source
        .combat
        .as_ref()
        .and_then(|c| c.mg_cycle)
        .unwrap_or_default();
    let ray = usize::from(cycle.fired);
    if ray == 0 {
        cycle.ticks = rules::randomized_attack_reload(
            source.kind,
            attacker,
            profile.id.stable_id(),
            tick,
            cooldown,
        );
    }
    // The aimed ray always follows the selected target; the other two scatter.
    let spread = if ray == 0 {
        0.0
    } else {
        rng.gen_range(-rules::MG_HALF_SPREAD_RAD..=rules::MG_HALF_SPREAD_RAD)
    };
    let direction = angle + spread;
    let end = clear_endpoint(
        los,
        start,
        (
            start.0 + direction.det_cos() * range,
            start.1 + direction.det_sin() * range,
        ),
    );
    let hit = first_hit(
        map, entities, teams, candidates, attacker, owner, intended, start, end,
    );
    let (victim, end) = if let Some((id, t)) = hit {
        (
            id,
            (
                start.0 + (end.0 - start.0) * t,
                start.1 + (end.1 - start.1) * t,
            ),
        )
    } else {
        (0, end)
    };
    // Divide the old reload into nearly equal gaps. Roll jitter only once per cycle.
    let count = rules::MG_CYCLE_BULLETS as u32;
    let gap = cycle.ticks / count + u32::from(u32::from(cycle.fired) < cycle.ticks % count);
    let prior = cycle.victims.iter().filter(|&&id| id == victim).count();
    let outcome = if entities
        .get(victim)
        .is_some_and(|v| teams.is_enemy_owner(owner, v.owner) || victim == intended)
    {
        let total = |hits: usize| {
            (damage as f32 * hits as f32 * rules::MG_RAY_DAMAGE_MULTIPLIER).round() as u32
        };
        apply_direct_hit(
            map,
            entities,
            teams,
            events,
            fog,
            attacker,
            victim,
            profile,
            total(prior + 1),
            owner,
            start,
            Some(total(prior)),
            tick,
        )
    } else {
        None
    };
    if let Some(source) = entities.get_mut(attacker) {
        if let Some(combat) = source.combat.as_mut() {
            combat.mg_cycle = if let Some(slot) = cycle.victims.get_mut(ray) {
                // A friendly blocker stops the ray but earns no damage toward a later ordered hit.
                if outcome.is_some() {
                    *slot = victim;
                }
                cycle.fired += 1;
                Some(cycle)
            } else {
                None
            };
        }
    }
    let reveals_attacker = outcome.as_ref().is_some_and(|shot| shot.reveals_attacker);
    let source = entities.get(attacker);
    let reveal = reveals_attacker
        .then(|| attack_reveal_for(source))
        .flatten();
    for (viewer, output) in events.iter_mut() {
        // Ground visibility alone does not expose a concealed shooter. Trap clearing and
        // missed shots must not create a transient reveal when no hit grants one.
        if !teams.same_team_or_same_owner(*viewer, owner)
            && (smokes.point_inside(start.0, start.1)
                || (!reveals_attacker
                    && source.is_some_and(|source| {
                        projection::entity_hidden_by_concealment_from_team(
                            *viewer, source, map, fog, teams,
                        )
                    })))
        {
            continue;
        }

        // Do not expose an incidental hidden victim or its impact position. Require the
        // entire ray to be currently visible, preventing trajectories across hidden gaps.
        if !ray_visible(map, fog, teams, *viewer, start, end) {
            continue;
        }
        // A visible impact can still belong to a hidden body whose edge crosses into
        // visible space. Withholding only its id would disclose that body's position.
        if let Some(v) = entities.get(victim) {
            let visible = teams.same_team_or_same_owner(*viewer, v.owner)
                || (projection::team_visible_world(*viewer, v.pos_x(), v.pos_y(), fog, teams)
                    && !smokes.point_inside(v.pos_x(), v.pos_y())
                    && !projection::entity_hidden_by_concealment_from_team(
                        *viewer, v, map, fog, teams,
                    ));
            if !visible {
                continue;
            }
        }
        output.push(Event::Attack {
            from: attacker,
            to: victim,
            reveal: reveal.clone(),
            to_pos: Some([end.0, end.1]),
            weapon_kind: Some(profile.id.stable_id().to_string()),
            shot_origin: Some([start.0, start.1]),
        });
    }
    (outcome, gap.max(1))
}

#[cfg(test)]
mod tests;
