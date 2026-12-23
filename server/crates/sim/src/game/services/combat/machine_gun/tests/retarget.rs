use super::*;

#[test]
fn later_shots_pass_a_dead_blocker_and_round_against_the_new_victim() {
    let map = open_map(16);
    let mut entities = EntityStore::new();
    let attacker = entities
        .spawn_unit(1, EntityKind::MachineGunner, 100.0, 100.0)
        .unwrap();
    let front = entities
        .spawn_unit(2, EntityKind::Rifleman, 145.0, 100.0)
        .unwrap();
    entities.get_mut(front).unwrap().set_spawn_health(1);
    let rear = entities
        .spawn_unit(2, EntityKind::Tank, 190.0, 100.0)
        .unwrap();
    let hp = entities.get(rear).unwrap().hp;
    let fog = visible_fog(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    let mut events = HashMap::from([(1, vec![]), (2, vec![])]);
    fire(
        &map,
        &mut entities,
        &TeamRelations::from_player_teams([(1, 1), (2, 2)]),
        &spatial,
        &LineOfSight::new(&map),
        &fog,
        &SmokeCloudStore::new(),
        &mut rand::rngs::mock::StepRng::new(1 << 63, 0),
        &mut events,
        &mut vec![],
        attacker,
        rear,
        rules::weapon_profile(rules::WeaponKind::MachineGunnerMg).unwrap(),
        210.0,
        1,
    );
    let hits: Vec<_> = events[&1]
        .iter()
        .filter_map(|event| match event {
            Event::Attack { to, .. } => Some(*to),
            _ => None,
        })
        .collect();
    assert_eq!(hits, [front, rear, rear]);
    assert_eq!(entities.get(front).unwrap().hp, 0);
    // Two hits total five before tank armor. The one-point floor applies once.
    assert_eq!(entities.get(rear).unwrap().hp, hp - 1);
    assert!(entities
        .get(attacker)
        .unwrap()
        .combat
        .as_ref()
        .unwrap()
        .mg_cycle
        .is_none());
}

#[test]
fn friendly_interception_does_not_consume_the_first_ordered_hit() {
    let map = open_map(16);
    let mut entities = EntityStore::new();
    let attacker = entities
        .spawn_unit(1, EntityKind::MachineGunner, 100.0, 100.0)
        .unwrap();
    let tank = entities
        .spawn_unit(1, EntityKind::Tank, 260.0, 128.0)
        .unwrap();
    let enemy = entities
        .spawn_unit(2, EntityKind::Rifleman, 210.0, 100.0)
        .unwrap();
    let hp = entities.get(tank).unwrap().hp;
    let fog = visible_fog(&map, &entities);
    let spatial = SpatialIndex::build(&entities, map.width, map.height);
    let mut events = HashMap::from([(1, vec![]), (2, vec![])]);
    let profile = rules::weapon_profile(rules::WeaponKind::MachineGunnerMg).unwrap();
    // Aim at the enemy, scatter past it into the friendly tank, then order fire on the tank.
    let mut tick = 1;
    for (target, random, expected_hp) in [
        (enemy, 0, hp),
        (enemy, u64::MAX, hp),
        (tank, 1 << 31, hp - 1),
    ] {
        let (_, gap) = super::super::fire(
            &map,
            &mut entities,
            &TeamRelations::from_player_teams([(1, 1), (2, 2)]),
            &spatial,
            &LineOfSight::new(&map),
            &fog,
            &SmokeCloudStore::new(),
            &mut rand::rngs::mock::StepRng::new(random, 0),
            &mut events,
            attacker,
            target,
            profile,
            210.0,
            profile.dmg,
            profile.cooldown,
            tick,
        );
        assert_eq!(entities.get(tank).unwrap().hp, expected_hp);
        tick += gap;
    }
    let hits: Vec<_> = events[&1]
        .iter()
        .filter_map(|event| match event {
            Event::Attack { to, .. } => Some(*to),
            _ => None,
        })
        .collect();
    assert_eq!(hits, [enemy, tank, tank]);
}
