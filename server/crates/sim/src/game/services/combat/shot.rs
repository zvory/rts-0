//! Common immediate-fire lifecycle. Acquisition/aiming belongs to the caller; geometry may
//! specialize, but weapon readiness, reaction gates, reveal effects and reload live here.
use std::collections::HashMap;

use rand::Rng;

use crate::game::entity::EntityStore;
use crate::game::firing_reveal::{record_firing_reveals_for_victim_team, FiringRevealSource};
use crate::game::fog::Fog;
use crate::game::map::Map;
use crate::game::smoke::SmokeCloudStore;
use crate::game::teams::TeamRelations;
use crate::protocol::Event;
use crate::rules::combat::WeaponProfile;

use super::{
    damage, machine_gun, weapons, LineOfSight, ShotBlockerIndex, SpatialIndex,
    FIRING_REVEAL_RESPONSE_DELAY_TICKS,
};

/// Called only after the caller has established target legality, range and weapon alignment.
/// Returns whether a shot was committed (including a miss).
#[allow(clippy::too_many_arguments)]
pub(super) fn try_fire(
    map: &Map,
    entities: &mut EntityStore,
    blockers: &ShotBlockerIndex,
    teams: &TeamRelations,
    spatial: &SpatialIndex,
    los: &LineOfSight<'_>,
    fog: &Fog,
    smokes: &SmokeCloudStore,
    direct_shots: &mut crate::game::direct_shot::DirectShotStore,
    rng: &mut impl Rng,
    events: &mut HashMap<u32, Vec<Event>>,
    firing_reveals: &mut Vec<FiringRevealSource>,
    attacker: u32,
    target: u32,
    weapon: &WeaponProfile,
    range: f32,
    damage: u32,
    cooldown: u32,
    tick: u32,
) -> bool {
    let Some(source) = entities.get(attacker) else {
        return false;
    };
    if source.hp == 0 {
        return false;
    }
    let kind = source.kind;
    let (owner, start, is_unit, miss_chance) = (
        source.owner,
        (source.pos_x(), source.pos_y()),
        source.is_unit(),
        weapons::moving_fire_miss_chance(source),
    );
    let Some(victim) = entities.get(target) else {
        return false;
    };
    if victim.hp == 0 || !victim.is_targetable() {
        return false;
    }
    let end = (victim.pos_x(), victim.pos_y());
    if let Some(episode) = fog.team_firing_reveal_only_source(owner, end, teams) {
        if !entities.get_mut(attacker).is_some_and(|source| {
            source.weapon_firing_reveal_reaction_ready(
                weapon.id,
                target,
                episode,
                tick,
                FIRING_REVEAL_RESPONSE_DELAY_TICKS,
            )
        }) {
            return false;
        }
    }
    // Observe the reveal episode during reload, as the primary combat path always has.
    if !entities
        .get(attacker)
        .is_some_and(|source| source.weapon_cooldown(weapon.id) == 0)
    {
        return false;
    }
    let (outcome, reload) = if machine_gun::is_machine_gun(weapon.id) {
        machine_gun::fire(
            map, entities, teams, spatial, los, fog, smokes, rng, events, attacker, target, weapon,
            range, damage, cooldown, tick,
        )
    } else {
        let outcome = damage::apply_damage(
            map,
            entities,
            blockers,
            teams,
            events,
            fog,
            direct_shots,
            rng,
            attacker,
            target,
            weapon,
            damage,
            owner,
            start.0,
            start.1,
            end.0,
            end.1,
            miss_chance,
            tick,
        );
        (
            outcome,
            crate::rules::combat::randomized_attack_reload(
                kind,
                attacker,
                weapon.id.stable_id(),
                tick,
                cooldown,
            ),
        )
    };
    if is_unit {
        if let Some(outcome) = outcome.filter(|shot| shot.reveals_attacker) {
            record_firing_reveals_for_victim_team(
                firing_reveals,
                events.keys().copied().collect::<Vec<_>>(),
                fog,
                map,
                teams,
                outcome.victim_owner,
                owner,
                attacker,
                start,
                tick,
            );
        }
    }
    if let Some(source) = entities.get_mut(attacker) {
        source.set_weapon_cooldown(weapon.id, reload);
        if source.default_weapon_kind() == Some(weapon.id) {
            source.end_war_charge();
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
pub(super) fn resolve_impacts_due(
    map: &Map,
    entities: &mut EntityStore,
    teams: &TeamRelations,
    fog: &Fog,
    events: &mut HashMap<u32, Vec<Event>>,
    store: &mut crate::game::direct_shot::DirectShotStore,
    tick: u32,
) {
    let shots = std::mem::take(&mut store.shots);
    for shot in shots {
        if shot.impact_tick > tick {
            store.shots.push(shot);
            continue;
        }
        let valid = entities.get(shot.target).is_some_and(|target| {
            target.hp > 0
                && target.is_targetable()
                && (target.owner == shot.owner
                    || teams.is_enemy_owner(shot.owner, target.owner)
                    || target.is_neutral_obstacle())
        });
        use crate::game::direct_shot::Flight;
        let source = (shot.source[0].to_world(), shot.source[1].to_world());
        if !valid && !matches!(shot.flight, Flight::TankHe { .. }) {
            continue;
        }
        use crate::rules::combat::WeaponKind;
        let kind = match shot.flight {
            Flight::AntiTankGun => WeaponKind::AntiTankGun,
            Flight::TankCannon | Flight::TankHe { .. } => WeaponKind::TankCannon,
            Flight::Orb => WeaponKind::DiscipleOrb,
            Flight::Rifle => WeaponKind::RiflemanRifle,
        };
        if valid {
            let Some(mut weapon) = crate::rules::combat::weapon_profile(kind).copied() else {
                continue;
            };
            weapon.armor_penetration = shot.penetration;
            damage::apply_direct_hit(
                map,
                entities,
                teams,
                events,
                fog,
                shot.attacker,
                shot.target,
                &weapon,
                shot.damage,
                shot.owner,
                source,
                None,
                tick,
            );
        }
        if let Flight::TankHe { doubled } = shot.flight {
            damage::apply_tank_he_splash(
                map,
                entities,
                teams,
                events,
                fog,
                shot.attacker,
                shot.target,
                shot.owner,
                source,
                (shot.endpoint[0].to_world(), shot.endpoint[1].to_world()),
                tick,
                doubled,
            );
        }
    }
}

#[cfg(test)]
mod tests;
