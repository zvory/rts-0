use super::checkpoint_helpers::{restore_checkpoint_and_assert_equivalent, tick_pair_for};
use super::fixtures::*;
use super::*;

fn fixture(kind: EntityKind) -> (Game, u32, u32) {
    let mut game = empty_flat_game(&[PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".into(),
        name: "Mechanic".into(),
        color: "#fff".into(),
        is_ai: false,
    }]);
    game.state.players[0].set_resources(10_000, 10_000);
    game.state
        .entities
        .spawn_building(1, EntityKind::ResourceDepot, 320.0, 320.0, true)
        .unwrap();
    let worker = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Worker, 560.0, 600.0)
        .unwrap();
    let target = game
        .state
        .entities
        .spawn_unit(1, kind, 600.0, 600.0)
        .unwrap();
    let t = game.state.entities.get_mut(target).unwrap();
    t.apply_damage(20, None);
    t.set_order(Order::HoldPosition);
    game.rebuild_final_spatial();
    game.state
        .fog
        .recompute(&[1], &game.state.entities, &game.state.map);
    (game, worker, target)
}

fn issue(game: &mut Game, worker: u32, target: u32, queued: bool) {
    game.enqueue(
        1,
        Command::Repair {
            units: vec![worker],
            target,
            queued,
        },
    );
}

#[test]
fn vehicle_repair_all_mobile_targets_share_rate_price_and_queue_completion() {
    for kind in crate::rules::target::REPAIRABLE_UNIT_KINDS {
        let (mut game, worker, target) = fixture(kind);
        let before = game.state.entities.get(target).unwrap().hp;
        issue(&mut game, worker, target, true);
        game.enqueue(
            1,
            Command::Move {
                units: vec![worker],
                x: 440.0,
                y: 600.0,
                queued: true,
            },
        );
        for _ in 0..30 {
            game.tick();
        }
        assert_eq!(
            game.state.entities.get(target).unwrap().hp,
            before + 2,
            "{kind:?}"
        );
        for _ in 0..271 {
            game.tick();
        }
        let t = game.state.entities.get(target).unwrap();
        assert_eq!(t.hp, t.max_hp, "{kind:?}");
        let price = crate::rules::economy::resource_cost(kind);
        let charge = |amount: u32| (20 * amount).div_ceil(4 * t.max_hp);
        assert_eq!(
            (game.state.players[0].steel, game.state.players[0].oil),
            (10_000 - charge(price.steel), 10_000 - charge(price.oil)),
            "{kind:?}"
        );
        assert!(!matches!(
            game.state.entities.get(worker).unwrap().order(),
            Order::Repair(_)
        ));
    }
}

#[test]
fn vehicle_repair_follows_moving_target_and_preserves_billing_through_checkpoint() {
    let (mut game, worker, target) = fixture(EntityKind::Tank);
    issue(&mut game, worker, target, false);
    for _ in 0..20 {
        game.tick();
    }
    let hp = game.state.entities.get(target).unwrap().hp;
    game.enqueue(
        1,
        Command::Move {
            units: vec![target],
            x: 950.0,
            y: 600.0,
            queued: false,
        },
    );
    let start_worker_x = game.state.entities.get(worker).unwrap().pos_x();
    for _ in 0..180 {
        game.tick();
    }
    assert!(game.state.entities.get(worker).unwrap().pos_x() > start_worker_x + 100.0);
    let t = game.state.entities.get(target).unwrap();
    assert!((t.pos_x() - 950.0).abs() < 40.0);
    assert!(
        t.hp < t.max_hp,
        "escaping the worker must pause repair progress"
    );
    for _ in 0..180 {
        game.tick();
    }
    assert!(
        game.state.entities.get(target).unwrap().hp > hp,
        "repairs resume after catching up"
    );
    let mut restored = restore_checkpoint_and_assert_equivalent(&game, "mobile repair");
    tick_pair_for(&mut game, &mut restored, 30, "mobile repair checkpoint");
}

#[test]
fn vehicle_repair_rejects_all_unlisted_mobile_kinds() {
    for kind in EntityKind::ALL
        .into_iter()
        .filter(|k| k.is_unit() && !crate::rules::target::is_repairable_unit(*k))
    {
        let Some(mut t) = Entity::new_unit(1, kind, 600.0, 600.0) else {
            continue;
        };
        t.apply_damage(1, None);
        assert!(!t.can_be_repaired_by(1), "{kind:?}");
    }
    for kind in crate::rules::target::REPAIRABLE_UNIT_KINDS {
        let mut t = Entity::new_unit(2, kind, 600.0, 600.0).unwrap();
        t.apply_damage(10, None);
        assert!(!t.can_be_repaired_by(1));
    }
}

#[test]
fn vehicle_repair_stacks_workers_and_waits_for_funds() {
    let (mut game, worker, target) = fixture(EntityKind::Tank);
    let second = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Worker, 600.0, 560.0)
        .unwrap();
    let hp = game.state.entities.get(target).unwrap().hp;
    game.state.players[0].set_resources(0, 0);
    game.enqueue(
        1,
        Command::Repair {
            units: vec![worker, second],
            target,
            queued: false,
        },
    );
    for _ in 0..30 {
        game.tick();
    }
    assert_eq!(game.state.entities.get(target).unwrap().hp, hp);
    game.state.players[0].set_resources(100, 100);
    game.tick();
    assert_eq!(game.state.entities.get(target).unwrap().hp, hp + 2);
    for _ in 0..29 {
        game.tick();
    }
    assert_eq!(game.state.entities.get(target).unwrap().hp, hp + 4);
    let mut restored =
        restore_checkpoint_and_assert_equivalent(&game, "active vehicle repair billing");
    tick_pair_for(
        &mut game,
        &mut restored,
        20,
        "active vehicle repair billing",
    );
}

fn toggle(game: &mut Game, worker: u32, enabled: bool) {
    game.enqueue(
        1,
        Command::from_protocol(crate::protocol::Command::SetAutocast {
            units: vec![worker],
            ability: "repair".into(),
            enabled,
        }),
    );
}

#[test]
fn auto_repair_prefers_nearest_then_continues_to_building_and_can_be_disabled() {
    let (mut game, worker, target) = fixture(EntityKind::CommandCar);
    let building = game
        .state
        .entities
        .spawn_building(1, EntityKind::Barracks, 416.0, 608.0, true)
        .unwrap();
    game.state
        .entities
        .get_mut(building)
        .unwrap()
        .apply_damage(50, None);
    game.state.entities.get_mut(target).unwrap().restore_hp(19);
    for _ in 0..12 {
        game.tick();
    }
    assert!(matches!(
        game.state.entities.get(worker).unwrap().order(),
        Order::Idle
    ));
    toggle(&mut game, worker, true);
    for _ in 0..10 {
        game.tick();
    }
    assert!(
        matches!(game.state.entities.get(worker).unwrap().order(), Order::Repair(o) if o.automatic && o.intent.target == target)
    );
    assert!(game.snapshot_for(1).entities.iter().any(|e| e.id == worker
        && e.abilities
            .iter()
            .any(|a| a.ability == "repair" && a.autocast_enabled == Some(true))));
    let mut restored = restore_checkpoint_and_assert_equivalent(&game, "auto repair");
    tick_pair_for(&mut game, &mut restored, 40, "auto repair continues");
    assert!(
        matches!(game.state.entities.get(worker).unwrap().order(), Order::Repair(o) if o.automatic && o.intent.target == building)
    );
    toggle(&mut game, worker, false);
    for _ in 0..15 {
        game.tick();
    }
    assert!(matches!(
        game.state.entities.get(worker).unwrap().order(),
        Order::Idle
    ));
}

#[test]
fn auto_repair_respects_range_ownership_and_manual_work() {
    let (mut game, worker, target) = fixture(EntityKind::Tank);
    let far = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Worker, 900.0, 600.0)
        .unwrap();
    let other = game
        .state
        .entities
        .spawn_unit(2, EntityKind::Worker, 630.0, 600.0)
        .unwrap();
    for id in [worker, far, other, target] {
        toggle(&mut game, id, true);
    }
    game.enqueue(
        1,
        Command::HoldPosition {
            units: vec![worker],
            queued: false,
        },
    );
    for _ in 0..30 {
        game.tick();
    }
    assert!(matches!(
        game.state.entities.get(worker).unwrap().order(),
        Order::HoldPosition
    ));
    assert!(matches!(
        game.state.entities.get(far).unwrap().order(),
        Order::Idle
    ));
    for id in [other, target] {
        assert!(!game.state.entities.get(id).unwrap().auto_repair_enabled());
    }
    issue(&mut game, worker, target, false);
    toggle(&mut game, worker, false);
    game.tick();
    assert!(
        matches!(game.state.entities.get(worker).unwrap().order(), Order::Repair(o) if !o.automatic)
    );
}

#[test]
fn leaving_auto_repair_range_releases_worker_for_queued_manual_repair() {
    let (mut game, worker, target) = fixture(EntityKind::Tank);
    toggle(&mut game, worker, true);
    for _ in 0..10 {
        game.tick();
    }
    assert!(matches!(game.state.entities.get(worker).unwrap().order(),
        Order::Repair(order) if order.automatic));
    issue(&mut game, worker, target, true);
    game.state
        .entities
        .get_mut(target)
        .unwrap()
        .set_position(900.0, 600.0);
    game.tick();
    assert!(matches!(
        game.state.entities.get(worker).unwrap().order(),
        Order::Idle
    ));
    game.tick();
    assert!(matches!(game.state.entities.get(worker).unwrap().order(),
        Order::Repair(order) if !order.automatic && order.intent.target == target));
}

#[test]
fn auto_repair_breaks_distance_ties_by_id_and_ignores_closer_enemy() {
    let (mut game, worker, first) = fixture(EntityKind::Tank);
    // The newer friendly target is to the left, earlier in spatial traversal.
    for (owner, x, y) in [(1, 520.0, 600.0), (2, 560.0, 630.0)] {
        let id = game
            .state
            .entities
            .spawn_unit(owner, EntityKind::ScoutCar, x, y)
            .unwrap();
        let unit = game.state.entities.get_mut(id).unwrap();
        unit.apply_damage(20, None);
        unit.set_order(Order::HoldPosition);
    }
    toggle(&mut game, worker, true);
    for _ in 0..10 {
        game.tick();
    }
    assert!(matches!(game.state.entities.get(worker).unwrap().order(),
        Order::Repair(order) if order.automatic && order.intent.target == first));
}
