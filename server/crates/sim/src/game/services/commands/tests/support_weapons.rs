use super::*;

#[test]
fn artillery_fire_samples_uniformly_inside_selected_circle() {
    let center = (640.0, 480.0);
    let radius_tiles = 6.0;
    let radius_px = radius_tiles * config::TILE_SIZE as f32;
    let mut squared_radius_sum = 0.0;
    let sample_count = 2_000;

    for tick in 0..sample_count {
        let sampled = artillery_blanket_point(17, 1, tick, center, tick as u16, radius_tiles);
        let dx = sampled.0 - center.0;
        let dy = sampled.1 - center.1;
        let squared_radius = dx * dx + dy * dy;
        assert!(
            squared_radius <= radius_px * radius_px + 0.5,
            "sampled artillery target must remain inside the selected circle"
        );
        squared_radius_sum += squared_radius;
    }

    let mean_squared_radius = squared_radius_sum / sample_count as f32;
    let expected = radius_px * radius_px / 2.0;
    assert!(
        (mean_squared_radius - expected).abs() < expected * 0.08,
        "uniform area sampling should have E[r²] = R²/2"
    );
}

#[test]
fn setup_anti_tank_guns_filters_mixed_selection_and_records_facing() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let at = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    let rifle = entities
        .spawn_unit(1, EntityKind::Rifleman, 120.0, 100.0)
        .expect("rifleman should spawn");
    let enemy_at = entities
        .spawn_unit(2, EntityKind::AntiTankGun, 140.0, 100.0)
        .expect("enemy at gun should spawn");

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: vec![at, rifle, enemy_at, at],
                x: 100.0,
                y: 140.0,
                queued: false,
            },
        )],
    );

    let at = entities.get(at).expect("at gun should exist");
    assert_eq!(at.weapon_setup(), WeaponSetup::Packed);
    assert!(
        (at.emplacement_facing().unwrap_or_default() - std::f32::consts::FRAC_PI_2).abs() < 0.001,
        "setup command should store a finite facing toward the target point"
    );
    assert!(
        at.facing().abs() < 0.001,
        "setup command should not snap the anti-tank gun body to the target facing"
    );
    assert_eq!(
        entities
            .get(rifle)
            .expect("rifleman should exist")
            .weapon_setup(),
        WeaponSetup::Packed,
        "non-setup-capable units in the selected list are ignored"
    );
    assert_eq!(
        entities
            .get(enemy_at)
            .expect("enemy at gun should exist")
            .weapon_setup(),
        WeaponSetup::Packed,
        "enemy anti-tank guns are ignored"
    );
}

#[test]
fn queued_setup_anti_tank_guns_filters_to_anti_tank_guns_and_preserves_later_attack_move() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let at = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    let rifle = entities
        .spawn_unit(1, EntityKind::Rifleman, 120.0, 100.0)
        .expect("rifleman should spawn");

    apply(
        &map,
        &mut entities,
        vec![
            (
                1,
                SimCommand::SetupAntiTankGuns {
                    units: vec![at, rifle],
                    x: 100.0,
                    y: 140.0,
                    queued: true,
                },
            ),
            (
                1,
                SimCommand::AttackMove {
                    units: vec![at, rifle],
                    x: 220.0,
                    y: 100.0,
                    queued: true,
                },
            ),
        ],
    );

    assert!(matches!(
        entities.get(at).unwrap().queued_orders()[0],
        OrderIntent::SetupAntiTankGuns(_)
    ));
    assert_eq!(entities.get(at).unwrap().queued_orders().len(), 2);
    assert_eq!(
        entities.get(rifle).unwrap().queued_orders().len(),
        1,
        "non-setup-capable units skip setup but keep later compatible stages"
    );
}

#[test]
fn teardown_anti_tank_guns_only_affects_setting_up_or_deployed_anti_tank_guns() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let deployed = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    let packed = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 130.0, 100.0)
        .expect("at gun should spawn");
    entities
        .get_mut(deployed)
        .unwrap()
        .set_weapon_setup(WeaponSetup::Deployed);
    entities
        .get_mut(packed)
        .unwrap()
        .set_emplacement_facing(Some(1.0));

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::TearDownAntiTankGuns {
                units: vec![deployed, packed],
            },
        )],
    );

    assert_eq!(
        entities.get(deployed).unwrap().weapon_setup(),
        WeaponSetup::TearingDown {
            ticks: config::ANTI_TANK_GUN_TEARDOWN_TICKS
        }
    );
    assert_eq!(
        entities.get(packed).unwrap().weapon_setup(),
        WeaponSetup::Packed
    );
    assert_eq!(
        entities.get(packed).unwrap().emplacement_facing(),
        None,
        "teardown should cancel a packed anti-tank gun's staged setup facing"
    );
}

#[test]
fn move_order_tears_down_deployed_anti_tank_guns_before_moving() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let deployed = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    let packed = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 130.0, 100.0)
        .expect("at gun should spawn");
    {
        let at = entities.get_mut(deployed).unwrap();
        at.set_weapon_setup(WeaponSetup::Deployed);
        at.set_emplacement_facing(Some(0.25));
        at.set_facing(0.25);
        at.set_weapon_facing(0.25);
    }

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Move {
                units: vec![deployed, packed],
                x: 220.0,
                y: 100.0,
                queued: false,
            },
        )],
    );

    let deployed = entities.get(deployed).expect("at gun should exist");
    assert_eq!(
        deployed.weapon_setup(),
        WeaponSetup::TearingDown {
            ticks: config::ANTI_TANK_GUN_TEARDOWN_TICKS
        }
    );
    assert_eq!(
        deployed.facing(),
        0.25,
        "move order should not instantly rotate a deployed anti-tank gun before it moves"
    );
    assert!(
        matches!(deployed.order(), Order::Move(_)),
        "move should replace the deployed anti-tank gun order"
    );
    assert!(
        deployed.path_goal().is_some(),
        "move should preserve the movement destination while the anti-tank gun tears down"
    );
    assert_eq!(deployed.emplacement_facing(), None);
    assert_eq!(deployed.pending_redeploy_facing(), None);

    let packed = entities.get(packed).expect("packed at gun should exist");
    assert!(
        matches!(packed.order(), Order::Move(_)),
        "packed anti-tank guns should still accept move orders"
    );
}

#[test]
fn move_cancels_staged_support_weapon_setup() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let support_weapons = [EntityKind::AntiTankGun, EntityKind::Artillery].map(|kind| {
        entities
            .spawn_unit(1, kind, 100.0, 100.0)
            .expect("support weapon should spawn")
    });

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: support_weapons.to_vec(),
                x: 100.0,
                y: 220.0,
                queued: false,
            },
        )],
    );
    for id in support_weapons {
        assert!(
            entities
                .get(id)
                .expect("support weapon should exist")
                .emplacement_facing()
                .is_some(),
            "setup command should stage a facing"
        );
    }

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Move {
                units: support_weapons.to_vec(),
                x: 220.0,
                y: 100.0,
                queued: false,
            },
        )],
    );

    for id in support_weapons {
        let weapon = entities.get(id).expect("support weapon should exist");
        assert_eq!(weapon.weapon_setup(), WeaponSetup::Packed);
        assert_eq!(weapon.emplacement_facing(), None);
        assert_eq!(weapon.pending_redeploy_facing(), None);
    }
}

#[test]
fn replacement_move_preserves_support_weapon_teardown_progress() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let support_weapons = [
        (EntityKind::MachineGunner, 100.0),
        (EntityKind::AntiTankGun, 120.0),
        (EntityKind::Artillery, 140.0),
    ]
    .map(|(kind, y)| {
        let id = entities
            .spawn_unit(1, kind, 100.0, y)
            .expect("support weapon should spawn");
        entities
            .get_mut(id)
            .expect("support weapon should exist")
            .set_weapon_setup(WeaponSetup::Deployed);
        id
    });

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Move {
                units: support_weapons.to_vec(),
                x: 220.0,
                y: 100.0,
                queued: false,
            },
        )],
    );
    for _ in 0..5 {
        for id in support_weapons {
            entities
                .get_mut(id)
                .expect("support weapon should exist")
                .tick_weapon_setup();
        }
    }
    let teardown_states = support_weapons.map(|id| {
        let weapon = entities.get(id).expect("support weapon should exist");
        (weapon.weapon_setup(), weapon.path_goal())
    });

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Move {
                units: support_weapons.to_vec(),
                x: 260.0,
                y: 120.0,
                queued: false,
            },
        )],
    );

    for (id, (teardown_state, first_goal)) in support_weapons.into_iter().zip(teardown_states) {
        let weapon = entities.get(id).expect("support weapon should exist");
        assert!(matches!(teardown_state, WeaponSetup::TearingDown { .. }));
        assert_eq!(
            weapon.weapon_setup(),
            teardown_state,
            "replacement movement should not restart an in-progress teardown for {:?}",
            weapon.kind
        );
        assert!(
            matches!(weapon.order(), Order::Move(_)),
            "replacement movement should still update the active destination"
        );
        assert_ne!(
            weapon.path_goal(),
            first_goal,
            "replacement movement should still update the path goal"
        );
    }
}

#[test]
fn move_preserves_redeploy_teardown_progress_and_cancels_redeploy() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let anti_tank_gun = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("anti-tank gun should spawn");
    entities
        .get_mut(anti_tank_gun)
        .expect("anti-tank gun should exist")
        .set_weapon_setup(WeaponSetup::Deployed);

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: vec![anti_tank_gun],
                x: 100.0,
                y: 220.0,
                queued: false,
            },
        )],
    );
    for _ in 0..5 {
        entities
            .get_mut(anti_tank_gun)
            .expect("anti-tank gun should exist")
            .tick_weapon_setup();
    }
    let remaining_ticks = match entities
        .get(anti_tank_gun)
        .expect("anti-tank gun should exist")
        .weapon_setup()
    {
        WeaponSetup::TearingDownToRedeploy { ticks } => ticks,
        setup => panic!("expected redeploy teardown, got {setup:?}"),
    };

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Move {
                units: vec![anti_tank_gun],
                x: 220.0,
                y: 100.0,
                queued: false,
            },
        )],
    );

    let anti_tank_gun = entities
        .get(anti_tank_gun)
        .expect("anti-tank gun should exist");
    assert_eq!(
        anti_tank_gun.weapon_setup(),
        WeaponSetup::TearingDown {
            ticks: remaining_ticks
        }
    );
    assert_eq!(anti_tank_gun.pending_redeploy_facing(), None);
}

#[test]
fn attack_move_order_tears_down_deployed_anti_tank_guns_before_moving() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let deployed = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    {
        let at = entities.get_mut(deployed).unwrap();
        at.set_weapon_setup(WeaponSetup::Deployed);
        at.set_emplacement_facing(Some(-0.5));
        at.set_facing(-0.5);
        at.set_weapon_facing(-0.5);
    }

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::AttackMove {
                units: vec![deployed],
                x: 220.0,
                y: 100.0,
                queued: false,
            },
        )],
    );

    let deployed = entities.get(deployed).expect("at gun should exist");
    assert!(matches!(
        deployed.weapon_setup(),
        WeaponSetup::TearingDown { .. }
    ));
    assert_eq!(
        deployed.facing(),
        -0.5,
        "attack-move should not instantly rotate a deployed anti-tank gun before it moves"
    );
    assert!(
        matches!(deployed.order(), Order::AttackMove(_)),
        "attack-move should replace the deployed anti-tank gun order"
    );
    assert!(
        deployed.path_goal().is_some(),
        "attack-move should preserve the movement destination while the anti-tank gun tears down"
    );
    assert_eq!(deployed.emplacement_facing(), None);
    assert_eq!(deployed.pending_redeploy_facing(), None);
}

#[test]
fn deployed_anti_tank_gun_rejects_explicit_attack_outside_field_of_fire() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let at = entities
        .spawn_unit(1, EntityKind::AntiTankGun, 100.0, 100.0)
        .expect("at gun should spawn");
    let front_target = entities
        .spawn_unit(2, EntityKind::Tank, 220.0, 100.0)
        .expect("target should spawn");
    let side_target = entities
        .spawn_unit(2, EntityKind::Tank, 100.0, 220.0)
        .expect("target should spawn");
    {
        let at = entities.get_mut(at).unwrap();
        at.set_weapon_setup(WeaponSetup::Deployed);
        at.set_emplacement_facing(Some(0.0));
    }

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Attack {
                units: vec![at],
                target: side_target,
                queued: false,
            },
        )],
    );
    assert!(
        !matches!(entities.get(at).unwrap().order(), Order::Attack(_)),
        "out-of-arc attack should be ignored for the deployed anti-tank gun"
    );

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::Attack {
                units: vec![at],
                target: front_target,
                queued: false,
            },
        )],
    );
    assert!(
        matches!(entities.get(at).unwrap().order(), Order::Attack(_)),
        "in-arc attack should still be accepted"
    );
}
