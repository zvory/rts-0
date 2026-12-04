use super::*;

fn gun(entities: &mut EntityStore, x: f32, y: f32) -> u32 {
    let id = entities.spawn_unit(1, EntityKind::Artillery, x, y).unwrap();
    let unit = entities.get_mut(id).unwrap();
    unit.set_weapon_setup(WeaponSetup::Deployed);
    unit.set_emplacement_facing(Some(0.0));
    unit.set_weapon_facing(0.0);
    unit.set_facing(0.0);
    id
}

#[test]
fn big_gun_has_full_ap_double_at_damage_and_exact_five_second_reload() {
    let profile = combat_rules::default_weapon_profile(EntityKind::Artillery).unwrap();
    assert_eq!(
        profile.dmg,
        combat_rules::attack_profile(EntityKind::AntiTankGun).dmg * 2
    );
    assert_eq!(profile.range_tiles, 35.0);
    assert_eq!(profile.armor_penetration, 1.0);
    assert_eq!(profile.cooldown, config::TICK_HZ * 5);
    for seed in 0..12 {
        let mut entities = EntityStore::new();
        let gun = gun(&mut entities, 320.0, 320.0);
        let tank = entities
            .spawn_unit(2, EntityKind::Tank, 480.0, 320.0)
            .unwrap();
        let nearby = entities
            .spawn_unit(2, EntityKind::Worker, 480.0, 360.0)
            .unwrap();
        let tank_hp = entities.get(tank).unwrap().hp;
        let nearby_hp = entities.get(nearby).unwrap().hp;
        run_combat_tick_on_map_with_seed(
            &mut entities,
            &[player_state(1, false), player_state(2, false)],
            &open_map(64),
            seed,
        );
        assert_eq!(entities.get(tank).unwrap().hp, tank_hp.saturating_sub(200));
        assert_eq!(entities.get(nearby).unwrap().hp, nearby_hp, "no splash");
        assert_eq!(entities.get(gun).unwrap().attack_cd(), 150);
    }
}

#[test]
fn big_gun_auto_selects_only_tanks_and_buildings_but_manual_attack_overrides() {
    for kind in [
        EntityKind::Worker,
        EntityKind::Rifleman,
        EntityKind::ScoutCar,
        EntityKind::WindAdept,
        EntityKind::Tank,
        EntityKind::Barracks,
    ] {
        let mut entities = EntityStore::new();
        let gun = gun(&mut entities, 320.0, 320.0);
        let target = if kind.is_building() {
            entities
                .spawn_building(2, kind, 480.0, 320.0, true)
                .unwrap()
        } else {
            entities.spawn_unit(2, kind, 480.0, 320.0).unwrap()
        };
        let map = open_map(64);
        let expected = kind == EntityKind::Tank || kind.is_building();
        assert_eq!(
            resolve_test_target(&map, &entities, &default_team_relations(), gun, 1200.0),
            expected.then_some(target),
            "{}",
            kind.stable_id()
        );
        entities
            .get_mut(gun)
            .unwrap()
            .set_order(Order::attack(target));
        let hp = entities.get(target).unwrap().hp;
        run_combat_tick_on_map(
            &mut entities,
            &[player_state(1, false), player_state(2, false)],
            &map,
        );
        assert!(
            entities.get(target).unwrap().hp < hp,
            "manual {}",
            kind.stable_id()
        );
    }
}

#[test]
fn big_gun_needs_vision_and_reaches_35_tiles_with_a_spotter() {
    for (distance, spotter, hits) in [
        (34, false, false),
        (34, true, true),
        (35, true, true),
        (36, true, false),
    ] {
        let map = open_map(64);
        let mut entities = EntityStore::new();
        let gun = gun(&mut entities, 160.0, 320.0);
        let target_x = 160.0 + distance as f32 * config::TILE_SIZE as f32;
        let target = entities
            .spawn_building(2, EntityKind::TankTrap, target_x, 320.0, true)
            .unwrap();
        if spotter {
            entities
                .spawn_unit(1, EntityKind::Worker, target_x, 400.0)
                .unwrap();
        }
        entities
            .get_mut(gun)
            .unwrap()
            .set_order(Order::attack(target));
        let hp = entities.get(target).unwrap().hp;
        run_combat_tick_on_map(
            &mut entities,
            &[player_state(1, false), player_state(2, false)],
            &map,
        );
        assert_eq!(
            entities.get(target).unwrap().hp < hp,
            hits,
            "distance={distance} spotter={spotter}"
        );
    }
}

#[test]
fn big_gun_cannot_fire_packed_or_outside_its_deployed_arc() {
    for (setup, y) in [(WeaponSetup::Packed, 320.0), (WeaponSetup::Deployed, 480.0)] {
        let mut entities = EntityStore::new();
        let gun = gun(&mut entities, 320.0, 320.0);
        entities.get_mut(gun).unwrap().set_weapon_setup(setup);
        let target = entities.spawn_unit(2, EntityKind::Tank, 480.0, y).unwrap();
        let hp = entities.get(target).unwrap().hp;
        run_combat_tick_on_map(
            &mut entities,
            &[player_state(1, false), player_state(2, false)],
            &open_map(64),
        );
        assert_eq!(entities.get(target).unwrap().hp, hp);
        assert_eq!(entities.get(gun).unwrap().attack_cd(), 0);
    }
}

#[test]
fn big_gun_automatic_setup_keeps_its_original_arc_while_tracking() {
    let mut entities = EntityStore::new();
    let gun = entities
        .spawn_unit(1, EntityKind::Artillery, 320.0, 320.0)
        .unwrap();
    let target = entities
        .spawn_unit(2, EntityKind::Tank, 480.0, 320.0)
        .unwrap();
    let players = [player_state(1, false), player_state(2, false)];
    let map = open_map(64);
    for _ in 0..config::ARTILLERY_SETUP_TICKS + 1 {
        run_combat_tick_on_map(&mut entities, &players, &map);
    }
    assert_eq!(
        entities.get(gun).unwrap().weapon_setup(),
        WeaponSetup::Deployed
    );

    // Successive small target movements must not drag the fixed cone around with the barrel.
    for degrees in [15.0_f32, 30.0] {
        let angle = degrees.to_radians();
        entities.get_mut(target).unwrap().set_position(
            320.0 + angle.det_cos() * 160.0,
            320.0 + angle.det_sin() * 160.0,
        );
        for _ in 0..10 {
            run_combat_tick_on_map(&mut entities, &players, &map);
        }
    }
    let unit = entities.get(gun).unwrap();
    assert!(unit.weapon_facing().unwrap().abs() <= 20.0_f32.to_radians());
    assert_eq!(unit.emplacement_facing(), Some(0.0));
    assert_eq!(
        unit.target_id(),
        None,
        "target outside original arc is released"
    );
}

#[test]
fn big_gun_requires_a_clear_direct_line_of_fire_even_with_spotter_vision() {
    let mut map = open_map(64);
    map.terrain[10 * 64 + 12] = terrain::ROCK;
    let mut entities = EntityStore::new();
    let gun = gun(&mut entities, 336.0, 336.0);
    let target = entities
        .spawn_unit(2, EntityKind::Tank, 496.0, 336.0)
        .unwrap();
    entities
        .spawn_unit(1, EntityKind::Worker, 496.0, 400.0)
        .unwrap();
    entities
        .get_mut(gun)
        .unwrap()
        .set_order(Order::attack(target));
    let hp = entities.get(target).unwrap().hp;
    run_combat_tick_on_map(
        &mut entities,
        &[player_state(1, false), player_state(2, false)],
        &map,
    );
    assert_eq!(entities.get(target).unwrap().hp, hp);
    assert_eq!(entities.get(gun).unwrap().attack_cd(), 0);
}
