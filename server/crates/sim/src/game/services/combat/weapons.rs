use crate::config;
use crate::game::entity::{
    supports_manual_emplacement, Entity, EntityKind, EntityStore, MovePhase, Order, WeaponSetup,
};
use crate::game::entrenchment_combat;
use crate::game::services::movement::{angle_delta, rotate_toward};
use crate::rules::combat as combat_rules;
use rts_rules::math::GameplayMath as _;

use super::projection::tank_effective_range_tiles;
use super::{
    ANTI_TANK_GUN_FIRE_TOLERANCE_RAD, ANTI_TANK_GUN_TURN_RATE_RAD_PER_TICK,
    TANK_TURRET_FIRE_TOLERANCE_RAD, TANK_TURRET_TURN_RATE_RAD_PER_TICK,
};

const SUPPORT_WEAPON_ATTACK_MOVE_NO_TARGET_TICKS: u16 = config::TICK_HZ as u16;
const TANK_STATIONARY_RANGE_RAMP_TICKS: u16 = config::TICK_HZ as u16 * 3;
const ARTILLERY_SETUP_TURN_RATE_RAD_PER_TICK: f32 = 0.035;

pub(super) fn tick_tank_stationary_range(e: &mut Entity) {
    if e.kind != EntityKind::Tank || e.hp == 0 {
        return;
    }
    let increment = if e.tank_plus() { 2 } else { 1 };
    let Some(c) = e.combat.as_mut() else {
        return;
    };
    if c.tank_stationary_range_reset_this_tick {
        c.tank_stationary_range_reset_this_tick = false;
    } else {
        c.tank_stationary_range_ticks = c
            .tank_stationary_range_ticks
            .saturating_add(increment)
            .min(TANK_STATIONARY_RANGE_RAMP_TICKS);
    }
}

pub(super) fn rotate_vehicle_weapon_for_combat(e: &mut Entity, target_angle: f32) -> bool {
    if !target_angle.is_finite() {
        return false;
    }
    e.set_desired_weapon_facing(target_angle);
    let current = e
        .weapon_facing()
        .filter(|facing| facing.is_finite())
        .unwrap_or_else(|| e.facing());
    let rotated = rotate_toward(
        current,
        target_angle,
        TANK_TURRET_TURN_RATE_RAD_PER_TICK * e.tank_turn_multiplier(),
    );
    if rotated.is_finite() {
        e.set_weapon_facing(rotated);
    }
    angle_delta(rotated, target_angle).abs() <= TANK_TURRET_FIRE_TOLERANCE_RAD
}

pub(super) fn rotate_tank_commander_weapon(
    tank: &mut Entity,
    target: Option<u32>,
    target_angle: Option<f32>,
) -> bool {
    let turret_facing = tank.weapon_facing().unwrap_or(tank.facing());
    let Some(combat) = tank.combat.as_mut() else {
        return false;
    };
    combat.commander_target_id = target;
    let desired = target_angle.unwrap_or(turret_facing);
    if !desired.is_finite() {
        return false;
    }
    let current = if combat.commander_facing.is_finite() {
        combat.commander_facing
    } else {
        turret_facing
    };
    combat.commander_facing = rotate_toward(current, desired, TANK_TURRET_TURN_RATE_RAD_PER_TICK);
    angle_delta(combat.commander_facing, desired).abs() <= TANK_TURRET_FIRE_TOLERANCE_RAD
}

pub(super) fn relax_vehicle_weapon_toward_body(e: &mut Entity) {
    let body = e.facing();
    if !body.is_finite() {
        return;
    }
    e.set_desired_weapon_facing(body);
    let current = e
        .weapon_facing()
        .filter(|facing| facing.is_finite())
        .unwrap_or(body);
    let rotated = rotate_toward(
        current,
        body,
        TANK_TURRET_TURN_RATE_RAD_PER_TICK * e.tank_turn_multiplier(),
    );
    if rotated.is_finite() {
        e.set_weapon_facing(rotated);
    }
}

pub(super) fn mirror_weapon_to_body(e: &mut Entity, angle: f32) {
    if !angle.is_finite() {
        return;
    }
    e.set_desired_weapon_facing(angle);
    e.set_weapon_facing(angle);
}

pub(super) fn rotate_anti_tank_gun_for_combat(
    e: &mut Entity,
    target_angle: f32,
    turn_allowed: impl Fn(&Entity, f32) -> bool,
) -> bool {
    if !target_angle.is_finite() || !anti_tank_gun_target_inside_field_of_fire(e, target_angle) {
        return false;
    }
    e.set_desired_weapon_facing(target_angle);
    let current = e
        .weapon_facing()
        .filter(|facing| facing.is_finite())
        .unwrap_or_else(|| {
            let facing = e.facing();
            if facing.is_finite() {
                facing
            } else {
                0.0
            }
        });
    let rotated = rotate_toward(current, target_angle, ANTI_TANK_GUN_TURN_RATE_RAD_PER_TICK);
    if rotated.is_finite() && turn_allowed(e, rotated) {
        e.set_facing(rotated);
        e.set_weapon_facing(rotated);
    } else {
        return false;
    }
    angle_delta(rotated, target_angle).abs() <= ANTI_TANK_GUN_FIRE_TOLERANCE_RAD
}

pub(super) fn tick_deployed_weapon_setup(
    e: &mut Entity,
    turn_allowed: impl Fn(&Entity, f32) -> bool,
) {
    if !requires_weapon_setup(e.kind) {
        return;
    }
    if e.kind == EntityKind::Binoculars {
        e.tick_weapon_setup();
        if e.weapon_setup() == WeaponSetup::Packed {
            if let Some(facing) = e.emplacement_facing() {
                e.set_facing(facing);
                e.set_weapon_facing(facing);
                e.set_weapon_setup(WeaponSetup::SettingUp {
                    ticks: config::BINOCULARS_TRANSITION_TICKS,
                });
            }
        }
        return;
    }
    rotate_support_weapon_toward_setup_facing(e, turn_allowed);
    maybe_begin_support_weapon_setup_after_alignment(e);
    e.tick_weapon_setup();
}

pub(super) fn begin_idle_deployed_weapon_setup(e: &mut Entity) {
    if e.kind != EntityKind::MachineGunner {
        return;
    }
    if !e.path_is_empty() {
        return;
    }
    if !matches!(
        e.order(),
        Order::Idle
            | Order::HoldPosition
            | Order::Point { .. }
            | Order::Attack(_)
            | Order::AttackMove(_)
    ) {
        return;
    }
    if matches!(e.order(), Order::AttackMove(_)) && e.move_phase() != Some(MovePhase::Arrived) {
        return;
    }
    if matches!(e.weapon_setup(), WeaponSetup::Packed) {
        // No target chose an aim direction: deploy along the last walking heading instead
        // of exposing a stale weapon bearing when presentation switches to the setup pose.
        mirror_weapon_to_body(e, e.facing());
        e.set_weapon_setup(WeaponSetup::SettingUp {
            ticks: config::MACHINE_GUNNER_SETUP_TICKS,
        });
    }
}

pub(super) fn deployed_weapon_ready_to_fire(entities: &mut EntityStore, id: u32) -> bool {
    let Some(e) = entities.get_mut(id) else {
        return false;
    };
    if e.kind == EntityKind::AntiTankGun {
        return matches!(e.weapon_setup(), WeaponSetup::Deployed);
    }
    if e.shop_item_active(crate::game::ability::AbilityKind::Haste)
        || !requires_weapon_setup(e.kind)
    {
        return true;
    }
    match e.weapon_setup() {
        WeaponSetup::Deployed => true,
        WeaponSetup::Packed => {
            let Some(ticks) = config::support_weapon_setup_ticks(e.kind) else {
                return false;
            };
            e.set_weapon_setup(WeaponSetup::SettingUp { ticks });
            false
        }
        WeaponSetup::SettingUp { .. }
        | WeaponSetup::TearingDown { .. }
        | WeaponSetup::TearingDownToRedeploy { .. } => false,
    }
}

pub(super) fn deployed_weapon_ready_to_move(entities: &mut EntityStore, id: u32) -> bool {
    entities
        .get_mut(id)
        .is_some_and(Entity::begin_weapon_teardown_for_movement)
}

pub(super) fn update_attack_move_no_target_teardown(entities: &mut EntityStore, id: u32) {
    let teardown_due = entities
        .get_mut(id)
        .map(|e| {
            if support_weapon_attack_move_waiting_without_target(e) {
                e.increment_attack_move_no_target_ticks()
                    >= SUPPORT_WEAPON_ATTACK_MOVE_NO_TARGET_TICKS
            } else {
                e.reset_attack_move_no_target_ticks();
                false
            }
        })
        .unwrap_or(false);
    if teardown_due {
        deployed_weapon_ready_to_move(entities, id);
    }
}

fn requires_weapon_setup(kind: EntityKind) -> bool {
    kind == EntityKind::MachineGunner || supports_manual_emplacement(kind)
}

pub(super) fn can_fire_while_moving(e: &Entity, methamphetamines_researched: bool) -> bool {
    crate::game::entity::fires_while_moving(e.kind)
        || e.shop_item_active(crate::game::ability::AbilityKind::Haste)
        || e.kind == EntityKind::WindAdept
        || (crate::rules::is_rifle_infantry(e.kind) && methamphetamines_researched)
        || breakthrough_moving_fire_active(e)
}

pub(super) fn breakthrough_moving_fire_active(e: &Entity) -> bool {
    let (dx, dy) = e.movement_delta();
    e.breakthrough_ticks() > 0 && dx.det_mul_add(dx, dy * dy) > f32::EPSILON
}

pub(super) fn moving_attack_cooldown(e: &Entity, cooldown: u32) -> u32 {
    if breakthrough_moving_fire_active(e) {
        cooldown.saturating_mul(config::BREAKTHROUGH_MOVING_ATTACK_COOLDOWN_NUMERATOR)
            / config::BREAKTHROUGH_MOVING_ATTACK_COOLDOWN_DENOMINATOR
    } else {
        cooldown
    }
}

pub(super) fn uses_vehicle_weapon_policy(e: &Entity) -> bool {
    crate::game::entity::fires_while_moving(e.kind)
}

pub(super) fn moving_fire_move_order_holds_path(e: &Entity, can_fire_while_moving: bool) -> bool {
    can_fire_while_moving
        && matches!(e.order(), Order::Move(_))
        && !matches!(e.move_phase(), Some(MovePhase::Arrived))
}

pub(super) fn moving_fire_miss_chance(_e: &Entity) -> f32 {
    0.0
}

fn support_weapon_attack_move_waiting_without_target(e: &Entity) -> bool {
    matches!(e.kind, EntityKind::MachineGunner | EntityKind::AntiTankGun)
        && matches!(e.order(), Order::AttackMove(_))
        && e.move_phase() != Some(MovePhase::Arrived)
        && matches!(
            e.weapon_setup(),
            WeaponSetup::SettingUp { .. } | WeaponSetup::Deployed
        )
}

#[derive(Clone, Copy, Debug)]
pub(super) struct EffectiveAttackProfile {
    pub weapon: Option<combat_rules::WeaponProfile>,
    pub min_range_tiles: f32,
    pub range_tiles: f32,
    pub dmg: u32,
    pub cooldown: u32,
}

pub(super) fn effective_attack_profile(e: &Entity) -> EffectiveAttackProfile {
    let weapon = combat_rules::ranked_primary_weapon_profile(e.kind, e.dao_master);
    let base = combat_rules::attack_profile(e.kind);
    let mut profile = EffectiveAttackProfile {
        weapon,
        min_range_tiles: if e.kind == EntityKind::MortarTeam {
            config::MORTAR_MIN_RANGE_TILES as f32
        } else {
            0.0
        },
        range_tiles: entrenchment_combat::attack_range_tiles(
            e,
            tank_effective_range_tiles(e, base.range_tiles),
        ),
        dmg: base.dmg,
        cooldown: base.cooldown,
    };
    profile.dmg = combat_rules::ranked_primary_damage(e.kind, e.dao_master, profile.dmg);
    if e.shop_item_active(crate::game::ability::AbilityKind::DoubleDamage) {
        profile.dmg = profile.dmg.saturating_mul(2);
    }
    if e.kind != EntityKind::AntiTankGun {
        return profile;
    }
    if matches!(e.weapon_setup(), WeaponSetup::Deployed) {
        profile.range_tiles = config::ANTI_TANK_GUN_DEPLOYED_RANGE_TILES as f32;
    } else {
        profile.dmg = 0;
    }
    profile
}

pub(super) fn anti_tank_gun_target_inside_field_of_fire(e: &Entity, target_angle: f32) -> bool {
    if !matches!(e.weapon_setup(), WeaponSetup::Deployed) {
        return true;
    }
    let Some(center) = anti_tank_gun_field_center(e) else {
        return true;
    };
    angle_delta(center, target_angle).abs() <= config::ANTI_TANK_GUN_FIELD_OF_FIRE_RAD * 0.5
}

/// Automatic retention only constrains deployed anti-tank guns to their fixed firing field.
pub(super) fn auto_retention_target_inside_field_of_fire(e: &Entity, target_angle: f32) -> bool {
    e.kind != EntityKind::AntiTankGun || anti_tank_gun_target_inside_field_of_fire(e, target_angle)
}

fn anti_tank_gun_field_center(e: &Entity) -> Option<f32> {
    e.emplacement_facing()
        .or_else(|| e.weapon_facing())
        .filter(|facing| facing.is_finite())
}

fn rotate_support_weapon_toward_setup_facing(
    e: &mut Entity,
    turn_allowed: impl Fn(&Entity, f32) -> bool,
) {
    if !supports_manual_emplacement(e.kind) {
        return;
    }
    let target = match e.weapon_setup() {
        WeaponSetup::Packed => e.emplacement_facing(),
        WeaponSetup::SettingUp { .. } => e.emplacement_facing(),
        _ => None,
    };
    let Some(target) = target.filter(|facing| facing.is_finite()) else {
        return;
    };
    let turn_rate = match e.kind {
        EntityKind::AntiTankGun => ANTI_TANK_GUN_TURN_RATE_RAD_PER_TICK,
        EntityKind::Artillery => ARTILLERY_SETUP_TURN_RATE_RAD_PER_TICK,
        _ => return,
    };
    e.set_desired_weapon_facing(target);
    let current = e.facing();
    let rotated = rotate_toward(current, target, turn_rate);
    if rotated.is_finite() && turn_allowed(e, rotated) {
        e.set_facing(rotated);
        e.set_weapon_facing(rotated);
    }
}

fn maybe_begin_support_weapon_setup_after_alignment(e: &mut Entity) {
    if !supports_manual_emplacement(e.kind) || !matches!(e.weapon_setup(), WeaponSetup::Packed) {
        return;
    }
    if !e.path_is_empty()
        || !(matches!(
            e.order(),
            Order::Idle | Order::ArtilleryPointFire(_) | Order::ArtilleryBlanketFire { .. }
        ) || (e.kind == EntityKind::Artillery && matches!(e.order(), Order::AttackMove(_))))
    {
        return;
    }
    let Some(target) = e.emplacement_facing().filter(|facing| facing.is_finite()) else {
        return;
    };
    let current = e
        .weapon_facing()
        .filter(|facing| facing.is_finite())
        .unwrap_or_else(|| e.facing());
    if angle_delta(current, target).abs() <= ANTI_TANK_GUN_FIRE_TOLERANCE_RAD {
        let Some(ticks) = config::support_weapon_setup_ticks(e.kind) else {
            return;
        };
        e.set_weapon_setup(WeaponSetup::SettingUp { ticks });
    }
}

#[cfg(test)]
mod tank_plus_tests {
    use super::*;

    #[test]
    fn tank_plus_turret_tracks_and_relaxes_fifty_percent_faster() {
        let mut entities = EntityStore::new();
        let id = entities
            .spawn_unit(1, EntityKind::Tank, 500.0, 500.0)
            .unwrap();
        let tank = entities.get_mut(id).unwrap();
        tank.combat.as_mut().unwrap().tank_plus = true;
        rotate_vehicle_weapon_for_combat(tank, std::f32::consts::PI);
        assert!(
            (tank.weapon_facing().unwrap().abs() - TANK_TURRET_TURN_RATE_RAD_PER_TICK * 1.5).abs()
                < 0.0001
        );
        tank.set_weapon_facing(1.0);
        relax_vehicle_weapon_toward_body(tank);
        assert!(
            (tank.weapon_facing().unwrap() - (1.0 - TANK_TURRET_TURN_RATE_RAD_PER_TICK * 1.5))
                .abs()
                < 0.0001
        );
    }
}

#[cfg(test)]
mod shop_item_tests {
    use super::*;
    use crate::game::ability::AbilityKind;

    #[test]
    fn attack_items_modify_primary_damage_and_final_reload_on_delivery_permanently() {
        let mut warrior = Entity::new_unit(1, EntityKind::Warrior, 320.0, 320.0).unwrap();
        let base = effective_attack_profile(&warrior);
        warrior.receive_shop_item(AbilityKind::DoubleDamage);
        assert_eq!(effective_attack_profile(&warrior).dmg, base.dmg * 2);
        // Both attack effects coexist without replacing one another.
        warrior.receive_shop_item(AbilityKind::Haste);
        assert!(warrior.shop_item_active(AbilityKind::Haste));
        assert_eq!(effective_attack_profile(&warrior).dmg, base.dmg * 2);
        assert_eq!(warrior.shop_item_reload(30), 24);
        for _ in 0..1000 {
            warrior.tick_ability_cooldowns();
        }
        assert_eq!(warrior.shop_item_reload(30), 24);
        assert_eq!(warrior.shop_item_reload(1), 1);
    }
}
