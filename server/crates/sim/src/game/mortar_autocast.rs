//! Research-gated automatic fire. Aim points never track a moving target.
use super::{rotate_mortar_for_fire, MortarShellStore};
use crate::config;
use crate::game::entity::{EntityKind, EntityStore, Order};
use crate::game::{fog::Fog, map::Map, smoke::SmokeCloudStore, teams::TeamRelations};
use crate::protocol::Event;
use crate::rules::{faction::AbilityKind, projection};
use rts_rules::math::GameplayMath as _;
use std::collections::HashMap;

fn safe(entities: &EntityStore, teams: &TeamRelations, owner: u32, x: f32, y: f32) -> bool {
    let radius = config::MORTAR_OUTER_RADIUS_TILES * config::TILE_SIZE as f32;
    !entities.iter().any(|e| {
        e.hp > 0
            && e.is_targetable()
            && teams.same_team_or_same_owner(owner, e.owner)
            && (e.pos_x() - x).powi(2) + (e.pos_y() - y).powi(2) <= radius * radius
    })
}

#[allow(clippy::too_many_arguments)]
pub(in crate::game) fn advance(
    entities: &mut EntityStore,
    researched: &dyn Fn(u32) -> bool,
    teams: &TeamRelations,
    map: &Map,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    shells: &mut MortarShellStore,
    events: &mut HashMap<u32, Vec<Event>>,
    tick: u32,
) {
    for id in entities.ids() {
        let Some(e) = entities
            .get(id)
            .filter(|e| e.kind == EntityKind::MortarTeam)
        else {
            continue;
        };
        let (owner, ox, oy) = (e.owner, e.pos_x(), e.pos_y());
        let enabled = e.hp > 0
            && e.combat.as_ref().is_some_and(|c| c.autocast_enabled)
            && researched(owner)
            && matches!(
                e.order(),
                Order::Idle | Order::HoldPosition | Order::AttackMove(_)
            )
            // Future intents do not change the current attack-move's engagement policy.
            // Idle/hold must still yield to an order waiting for promotion this tick.
            && (matches!(e.order(), Order::AttackMove(_)) || e.queued_orders().is_empty());
        let aim = e.combat.as_ref().and_then(|c| c.mortar_aim);
        if !enabled {
            if let Some(e) = entities.get_mut(id) {
                if let Some(c) = e.combat.as_mut() {
                    c.mortar_aim = None;
                }
                e.set_target_id(None);
            }
            continue;
        }
        let min = config::MORTAR_MIN_RANGE_TILES as f32 * config::TILE_SIZE as f32;
        let max = config::MORTAR_RANGE_TILES as f32 * config::TILE_SIZE as f32;
        let mut candidate: Option<(f32, u32, f32, f32)> = None;
        if aim.is_none() {
            for target in entities.iter() {
                if target.hp == 0
                    || target.owner == 0
                    || teams.same_team_or_same_owner(owner, target.owner)
                {
                    continue;
                }
                let distance = (target.pos_x() - ox).powi(2) + (target.pos_y() - oy).powi(2);
                if distance < min * min
                    || distance > max * max
                    || candidate.is_some_and(|best| {
                        distance
                            .total_cmp(&best.0)
                            .then(target.id.cmp(&best.1))
                            .is_ge()
                    })
                {
                    continue;
                }
                let visible_enemy =
                    crate::game::services::world_query::unit_explicit_attack_target_valid(
                        crate::game::services::world_query::ExplicitAttackQuery {
                            map,
                            entities,
                            teams,
                            fog,
                            smokes: Some(smokes),
                            attacker_owner: owner,
                        },
                        id,
                        target.id,
                    );
                if visible_enemy && safe(entities, teams, owner, target.pos_x(), target.pos_y()) {
                    candidate = Some((distance, target.id, target.pos_x(), target.pos_y()));
                }
            }
        }
        let ready = e.attack_cd() == 0 && e.ability_cooldown_ticks(AbilityKind::MortarFire) == 0;
        if aim.is_none() {
            if let Some(e) = entities.get_mut(id) {
                e.set_target_id(candidate.map(|c| c.1));
            }
        }
        let (x, y, from_x, from_y, started) = match aim {
            Some(aim) => aim,
            None => {
                let Some((_, _, x, y)) = candidate.filter(|_| ready) else {
                    continue;
                };
                if let Some(e) = entities.get_mut(id) {
                    if let Some(c) = e.combat.as_mut() {
                        c.mortar_aim = Some((x, y, ox, oy, tick));
                    }
                }
                (x, y, ox, oy, tick)
            }
        };
        let d = (x - ox).powi(2) + (y - oy).powi(2);
        if ox != from_x
            || oy != from_y
            || d < min * min
            || d > max * max
            || !ready
            || !safe(entities, teams, owner, x, y)
        {
            if let Some(c) = entities.get_mut(id).and_then(|e| e.combat.as_mut()) {
                c.mortar_aim = None;
            }
            continue;
        }
        let facing_ready = entities
            .get_mut(id)
            .is_some_and(|e| rotate_mortar_for_fire(e, (y - oy).det_atan2(x - ox)));
        if tick.saturating_sub(started) >= config::TICK_HZ && facing_ready {
            let Some(e) = entities.get_mut(id) else {
                continue;
            };
            let reload = crate::rules::combat::randomized_attack_reload(
                e.kind,
                id,
                crate::rules::combat::WeaponKind::MortarTeamMortar.stable_id(),
                tick,
                e.shop_item_reload(config::MORTAR_FIRE_COOLDOWN_TICKS),
            );
            e.set_attack_cd(reload);
            e.start_ability_cooldown(AbilityKind::MortarFire, reload.min(u16::MAX as u32) as u16);
            if let Some(c) = e.combat.as_mut() {
                c.mortar_aim = None;
            }
            let double = e.shop_item_active(AbilityKind::DoubleDamage);
            shells.schedule_manual(events, teams, owner, id, ox, oy, x, y, tick, double);
        } else {
            // Short refreshed markers expire promptly on cancellation, without revealing a shooter id.
            for (&pid, out) in events.iter_mut() {
                if teams.same_team_or_same_owner(pid, owner)
                    || projection::team_visible_world(pid, x, y, fog, teams)
                {
                    out.push(Event::MortarWarning {
                        x,
                        y,
                        radius_tiles: config::MORTAR_OUTER_RADIUS_TILES,
                        delay_ticks: 3,
                        tentative: true,
                    });
                }
            }
        }
    }
}

pub(in crate::game) fn set_autocast(
    entities: &mut EntityStore,
    owner: u32,
    ids: &[u32],
    enabled: bool,
) {
    for id in ids {
        if let Some(e) = entities
            .get_mut(*id)
            .filter(|e| e.owner == owner && e.hp > 0 && e.kind == EntityKind::MortarTeam)
        {
            if let Some(c) = e.combat.as_mut() {
                c.autocast_enabled = enabled;
                if !enabled {
                    c.mortar_aim = None;
                }
            }
        }
    }
}
