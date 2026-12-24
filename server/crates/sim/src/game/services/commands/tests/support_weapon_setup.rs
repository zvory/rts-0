use super::*;

#[test]
fn setup_anti_tank_gun_group_fans_authoritatively_from_one_command() {
    let map = flat_map(64);
    let tile = config::TILE_SIZE as f32;
    let mut entities = EntityStore::new();
    let guns: Vec<u32> = [-10.0_f32, -5.0, 5.0, 10.0]
        .into_iter()
        .map(|y_tiles| {
            entities
                .spawn_unit(
                    1,
                    EntityKind::AntiTankGun,
                    1_000.0,
                    1_000.0 + y_tiles * tile,
                )
                .expect("anti-tank gun should spawn")
        })
        .collect();

    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: guns.clone(),
                x: 1_000.0 + 25.0 * tile,
                y: 1_000.0,
                queued: false,
            },
        )],
    );

    let expected = [
        -std::f32::consts::FRAC_PI_4,
        -std::f32::consts::FRAC_PI_4 / 3.0,
        std::f32::consts::FRAC_PI_4 / 3.0,
        std::f32::consts::FRAC_PI_4,
    ];
    for (id, expected_facing) in guns.into_iter().zip(expected) {
        let facing = entities
            .get(id)
            .and_then(|entity| entity.emplacement_facing())
            .expect("group setup should stage every gun's facing");
        assert!(
            (facing - expected_facing).abs() < 0.0001,
            "expected {expected_facing:.4}, got {facing:.4}"
        );
    }
}

#[test]
fn binoculars_focus_and_lower_take_thirty_ticks_without_side_vision() {
    let map = flat_map(80);
    let mut entities = EntityStore::new();
    let (x, y) = map.tile_center(36, 36);
    let id = entities
        .spawn_unit(1, EntityKind::Binoculars, x, y)
        .unwrap();
    let mut fog = crate::game::fog::Fog::new(80, 80);
    let mut check = |entities: &EntityStore, range: Option<u32>| {
        fog.recompute(&[1], entities, &map);
        let focused = range.is_some();
        let reach = range.unwrap_or(14);
        assert!(fog.is_visible(1, 36 + reach, 36));
        assert!(!fog.is_visible(1, 37 + reach, 36));
        assert!(fog.is_visible(1, 33, 36));
        assert_eq!(fog.is_visible(1, 22, 36), !focused);
        assert_eq!(fog.is_visible(1, 32, 36), !focused);
        assert_eq!(fog.is_visible(1, 64, 36), reach == 28);
        assert!(!fog.is_visible(1, 65, 36));
        assert_eq!(fog.is_visible(1, 56, 41), reach >= 21);
        assert!(!fog.is_visible(1, 56, 42));
        assert!(!entities.get(id).unwrap().can_attack());
    };
    check(&entities, None);
    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: vec![id],
                x: x + 200.0,
                y,
                queued: false,
            },
        )],
    );
    for tick in 1..=30 {
        entities.get_mut(id).unwrap().tick_weapon_setup();
        check(&entities, Some(14 + 14 * tick / 30));
    }
    for tick in 1..=30 {
        if tick == 1 || tick == 15 {
            apply(
                &map,
                &mut entities,
                vec![(1, SimCommand::Stop { units: vec![id] })],
            );
        }
        entities.get_mut(id).unwrap().tick_weapon_setup();
        check(&entities, (tick < 30).then_some(28));
    }

    assert_eq!(
        entities.get(id).unwrap().weapon_setup(),
        WeaponSetup::Packed
    );
    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units: vec![id],
                x: x + 200.0,
                y,
                queued: false,
            },
        )],
    );
    assert!(matches!(
        entities.get(id).unwrap().weapon_setup(),
        WeaponSetup::SettingUp { .. }
    ));
}

#[test]
fn mixed_setup_matches_five_headings_across_thirty_tiles_in_place() {
    let map = flat_map(80);
    let mut entities = EntityStore::new();
    let mut ranks = Vec::new();
    for i in -2..=2 {
        let x = 1200.0 + i as f32 * 240.0;
        let gun = entities
            .spawn_unit(1, EntityKind::AntiTankGun, x, 1500.0)
            .unwrap();
        let observer = entities
            .spawn_unit(1, EntityKind::Binoculars, x + 16.0, 1550.0)
            .unwrap();
        ranks.push((gun, observer, x));
    }
    let units = ranks.iter().rev().flat_map(|&(g, b, _)| [b, g]).collect();
    apply(
        &map,
        &mut entities,
        vec![(
            1,
            SimCommand::SetupAntiTankGuns {
                units,
                x: 1200.0,
                y: 700.0,
                queued: false,
            },
        )],
    );
    for (index, (gun, observer, x)) in ranks.into_iter().enumerate() {
        let expected =
            -std::f32::consts::FRAC_PI_2 + (index as f32 - 2.0) * std::f32::consts::FRAC_PI_8;
        for (id, position) in [(gun, (x, 1500.0)), (observer, (x + 16.0, 1550.0))] {
            let unit = entities.get(id).unwrap();
            assert_eq!((unit.pos_x(), unit.pos_y()), position);
            assert!(unit.move_intent().is_none());
            assert!((unit.emplacement_facing().unwrap() - expected).abs() < 0.001);
        }
    }
}
