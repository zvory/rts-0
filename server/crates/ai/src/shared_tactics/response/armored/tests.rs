use super::*;
use crate::sdk::actions::AiActionRequest;
use crate::shared_tactics::response::cohesion::tests::{fixture, run};

fn staged_fixture() -> (rts_sim::protocol::StartPayload, rts_sim::protocol::Snapshot) {
    let (start, mut s) = fixture(12, 4, 2);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    (start, s)
}
fn formation(orders: &[AiActionRequest], attack: bool) -> Option<&[Point]> {
    orders.iter().find_map(|a| match a {
        AiActionRequest::FormationMove {
            points,
            attack_move,
            ..
        } if *attack_move == attack => Some(points.as_slice()),
        _ => None,
    })
}
#[test]
fn infantry_stage_on_a_broad_concave_while_tanks_form() {
    let (start, s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    let points = formation(&orders, false).expect("infantry stage with a native formation order");
    let enemy = (70.5 * 32., 60.5 * 32.);
    assert!(points
        .iter()
        .all(|p| (distance(*p, enemy) / 32. - 20.).abs() < 0.01));
    let ys = points.iter().map(|p| p.1).collect::<Vec<_>>();
    let width = ys.iter().copied().max_by(f32::total_cmp).unwrap()
        - ys.iter().copied().min_by(f32::total_cmp).unwrap();
    assert!(width > 30. * 32., "concave must span a broad frontage");
    assert!(!orders
        .iter()
        .any(|a| matches!(a, AiActionRequest::AttackMove { .. })));
    assert_eq!(
        orders
            .iter()
            .filter(|a| matches!(a, AiActionRequest::Move { .. }))
            .count(),
        4
    );
}
#[test]
fn distance_band_reforms_both_arms_together_when_enemy_moves() {
    for shift in [-9., 9.] {
        let (start, mut s) = staged_fixture();
        let mut response = IncidentResponse::with_cohesive_reserve();
        let initial = run(&mut response, &start, &s);
        let points = formation(&initial, false).unwrap().to_vec();
        let tank_anchor = response.rally.anchor();
        for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
            e.x += 2. * 32.;
        }
        s.tick += 9;
        assert!(
            formation(&run(&mut response, &start, &s), false).is_none(),
            "small movement stays in the band"
        );
        assert_eq!(
            response.rally.anchor(),
            tank_anchor,
            "small shifts preserve the shared cached geometry"
        );
        assert!(response.rally.anchor().unwrap().0 .0 < points[8].0 - 2.9 * 32.);
        for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
            e.x += (shift - 2.) * 32.;
        }
        s.tick += 9;
        let changed = run(&mut response, &start, &s);
        let next =
            formation(&changed, false).expect("crossing the band moves the infantry concave");
        assert_ne!(next, points.as_slice());
        let anchor = response.rally.anchor().unwrap().0;
        assert_ne!(
            response.rally.anchor(),
            tank_anchor,
            "tank line moves with infantry"
        );
        let enemy = ((70.5 + shift) * 32., 60.5 * 32.);
        assert!(distance(anchor, enemy) >= 23. * 32. - 0.1);
        assert!(
            anchor.0 < next[8].0 - 2.9 * 32.,
            "tank front rank stays behind infantry"
        );
        assert!(changed
            .iter()
            .filter_map(|a| match a {
                AiActionRequest::Move { x, y, .. } => Some((*x, *y)),
                _ => None,
            })
            .all(|p| distance(p, enemy) > 17. * 32.));
        assert_eq!(response.rally.phase(), RallyPhase::Forming);
        // A second large movement must reposition again; this is not a one-shot replan.
        for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
            e.x -= shift * 32.;
        }
        s.tick += 9;
        run(&mut response, &start, &s);
        assert_ne!(response.rally.anchor().unwrap().0, anchor);
    }
}
#[test]
fn infantry_membership_changes_reuse_the_same_shared_cached_staging_geometry() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    let first = run(&mut response, &start, &s);
    let points = formation(&first, false).unwrap().to_vec();
    let anchor = response.rally.anchor();
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.x -= 4. * 32.;
    }
    s.entities.retain(|e| e.id != 0);
    s.tick += 9;
    let changed = run(&mut response, &start, &s);
    assert_eq!(response.rally.anchor(), anchor);
    assert_eq!(
        formation(&changed, false).unwrap(),
        points,
        "new infantry orders must not independently chase the shifted target"
    );
    assert!(anchor.unwrap().0 .0 < points[8].0 - 2.9 * 32.);
}

#[test]
fn tank_line_stays_outside_the_front_of_a_visible_enemy_cluster() {
    let (start, mut s) = staged_fixture();
    s.entities.iter_mut().find(|e| e.id == 901).unwrap().x -= 8. * 32.;
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    let infantry = formation(&orders, false).unwrap();
    assert!(response.rally.anchor().unwrap().0 .0 < infantry[8].0 - 2.9 * 32.);
    for order in &orders {
        if let AiActionRequest::Move { x, y, .. } = order {
            assert!(s
                .entities
                .iter()
                .filter(|e| e.owner == 2)
                .all(|e| distance((*x, *y), (e.x, e.y)) >= 18. * 32. - 0.1));
        }
    }
    // If the front Tank disappears into fog, its last observed firing position still matters
    // when the visible cluster anchor moves away and both staging lines recalculate.
    let hidden = s.entities.iter().find(|e| e.id == 901).unwrap().clone();
    s.visible_tiles.fill(0);
    s.entities.retain(|e| e.id != 901);
    s.entities.iter_mut().find(|e| e.id == 900).unwrap().x += 6. * 32.;
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    assert!(formation(&orders, false).is_some());
    assert!(
        distance(response.rally.anchor().unwrap().0, (hidden.x, hidden.y)) >= 18. * 32. - 0.1,
        "replanning must respect the remembered front Tank too"
    );
}

#[test]
fn approaching_tanks_restart_pointing_as_safe_joint_assembly() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    for a in run(&mut response, &start, &s) {
        if let AiActionRequest::Move { units, x, y, .. } = a {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some(0.);
        }
    }
    s.tick += 9;
    run(&mut response, &start, &s);
    assert_eq!(response.rally.phase(), RallyPhase::Pointing);
    let old = response.rally.anchor().unwrap().0;
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.x -= 9. * 32.;
    }
    s.tick += 3 * rts_rules::balance::TICK_HZ;
    let orders = run(&mut response, &start, &s);
    assert_eq!(
        response.rally.phase(),
        RallyPhase::Forming,
        "expired pointing clock must not launch after relocating"
    );
    let anchor = response.rally.anchor().unwrap().0;
    assert!(
        anchor.0 < old.0,
        "tanks back away from the approaching enemy"
    );
    let points = formation(&orders, false).unwrap();
    assert!(anchor.0 < points[8].0 - 2.9 * 32.);
    assert!(orders
        .iter()
        .any(|a| matches!(a, AiActionRequest::Move{x,..} if *x < old.0)));
    assert!(!orders
        .iter()
        .any(|a| matches!(a, AiActionRequest::AttackMove { .. })));
}

#[test]
fn exposed_infantry_hold_instead_of_joining_the_staging_line() {
    let (start, mut s) = staged_fixture();
    let infantry = s.entities.iter_mut().find(|e| e.id == 0).unwrap();
    infantry.x = 66.5 * 32.;
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    assert!(orders
        .iter()
        .any(|a| matches!(a,AiActionRequest::HoldPosition{units,..} if units.contains(&0))));
    assert!(!orders
        .iter()
        .any(|a| matches!(a,AiActionRequest::FormationMove{units,..} if units.contains(&0))));
    s.tick += 9;
    assert!(
        !run(&mut response, &start, &s)
            .iter()
            .any(|a| matches!(a,AiActionRequest::HoldPosition{units,..} if units.contains(&0))),
        "do not repeatedly reset entrenched defenders"
    );
}
#[test]
fn tank_launch_releases_the_same_infantry_force_and_does_not_reverse_it_independently() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    for a in orders {
        if let AiActionRequest::Move { units, x, y, .. } = a {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some((60.5 * 32. - y).det_atan2(70.5 * 32. - x));
        }
    }
    s.tick += 9;
    run(&mut response, &start, &s);
    s.tick += 9;
    let launched = run(&mut response, &start, &s);
    assert!(
        formation(&launched, true).is_some(),
        "infantry launch in an attack formation on the same decision"
    );
    assert_eq!(
        launched
            .iter()
            .filter(|a| matches!(a, AiActionRequest::AttackMove { .. }))
            .count(),
        4
    );
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.hp = 1;
    }
    s.tick += 9;
    let anchor = response.rally.anchor();
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.x -= 9. * 32.;
    }
    let later = run(&mut response, &start, &s);
    assert!(response.rally.launched());
    assert_eq!(
        response.rally.anchor(),
        anchor,
        "committed tanks never rebuild assembly after enemy movement"
    );
    assert!(
        !later.iter().any(|a| matches!(
            a,
            AiActionRequest::FormationMove {
                attack_move: false,
                ..
            }
        )),
        "infantry cannot separately veto a committed army launch"
    );
}
#[test]
fn weak_army_can_form_but_cannot_launch_until_shared_strength_is_ready() {
    let (start, mut s) = fixture(0, 1, 3);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    for a in orders {
        if let AiActionRequest::Move { units, x, y, .. } = a {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some((60.5 * 32. - y).det_atan2(70.5 * 32. - x));
        }
    }
    for tick in [9, 18, 900] {
        s.tick = tick;
        run(&mut response, &start, &s);
    }
    assert!(
        !response.rally.launched(),
        "timeouts cannot bypass the shared army strength decision"
    );
}

#[test]
fn a_large_infantry_launch_keeps_compact_spaced_ranks_around_the_same_target() {
    let (start, mut s) = fixture(100, 8, 10);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    let first = run(&mut response, &start, &s);
    for a in first {
        if let AiActionRequest::Move { units, x, y, .. } = a {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some((60.5 * 32. - y).det_atan2(70.5 * 32. - x));
        }
    }
    for e in s
        .entities
        .iter_mut()
        .filter(|e| e.owner == 1 && e.kind != "tank")
    {
        e.x = 50.5 * 32.;
    }
    s.tick += 9;
    run(&mut response, &start, &s);
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    let rows = orders
        .iter()
        .filter_map(|a| match a {
            AiActionRequest::FormationMove {
                units,
                points,
                attack_move: true,
                ..
            } => Some((units, points)),
            _ => None,
        })
        .collect::<Vec<_>>();
    assert_eq!(rows.iter().map(|(ids, _)| ids.len()).sum::<usize>(), 100);
    let enemy = (70.5 * 32., 60.5 * 32.);
    for (ids, points) in &rows {
        assert!(ids.len() <= 8);
        assert!(
            points.iter().all(|p| distance(*p, enemy) <= 10. * 32.),
            "compact shared target, not distant flanks"
        );
        let length: f32 = points.windows(2).map(|p| distance(p[0], p[1])).sum();
        assert!(ids.len() < 2 || length / (ids.len() - 1) as f32 >= 1.25 * 32. - 0.01);
    }
}

#[test]
fn infantry_wait_for_tanks_even_when_their_shared_strength_is_sufficient() {
    let (start, mut s) = fixture(30, 0, 1);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    for tick in [0, 9, 900] {
        s.tick = tick;
        let orders = run(&mut response, &start, &s);
        assert!(
            response.armored.ready,
            "this is the tank-ready trigger, not insufficient infantry strength"
        );
        assert!(!response.rally.launched());
        assert!(!orders.iter().any(|a| matches!(
            a,
            AiActionRequest::FormationMove {
                attack_move: true,
                ..
            }
        )));
    }
}

#[test]
fn losing_tanks_before_launch_keeps_staging_infantry_waiting() {
    let (start, mut s) = fixture(50, 4, 2);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    s.entities.retain(|e| e.owner != 1 || e.kind != "tank");
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 50.5 * 32.;
    }
    for tick in [9, 900] {
        s.tick = tick;
        let orders = run(&mut response, &start, &s);
        assert!(response.armored.ready);
        assert!(!response.rally.launched());
        assert!(!orders.iter().any(|a| matches!(
            a,
            AiActionRequest::FormationMove {
                attack_move: true,
                ..
            }
        )));
    }
}

fn launch_fixture(
    response: &mut IncidentResponse,
    start: &rts_sim::protocol::StartPayload,
    s: &mut rts_sim::protocol::Snapshot,
) {
    let first = run(response, start, s);
    for a in first {
        if let AiActionRequest::Move { units, x, y, .. } = a {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some((60.5 * 32. - y).det_atan2(70.5 * 32. - x));
        }
    }
    s.tick += 9;
    run(response, start, s);
    s.tick += 9;
    run(response, start, s);
    assert!(response.rally.launched());
}

#[test]
fn committed_infantry_are_not_repinned_when_they_enter_enemy_tank_reach() {
    let (start, mut s) = staged_fixture();
    // This original defender holds while the other infantry form the attacking cohort.
    s.entities.iter_mut().find(|e| e.id == 11).unwrap().x = 66.5 * 32.;
    let mut response = IncidentResponse::with_cohesive_reserve();
    launch_fixture(&mut response, &start, &mut s);
    assert!(!response.armored.held.contains(&11));
    assert!(response.armored.infantry.contains(&11));
    assert!(response.armored.infantry.contains(&0));
    s.entities.iter_mut().find(|e| e.id == 0).unwrap().x = 60.5 * 32.;
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    assert!(
        response.armored.infantry.contains(&0),
        "the launch owns this unit even inside the14tile envelope"
    );
    assert!(!response.armored.held.contains(&0));
    assert!(!orders
        .iter()
        .any(|a| matches!(a,AiActionRequest::HoldPosition{units,..} if units.contains(&0))));
    assert!(
        response.armored.infantry.contains(&11),
        "initially held defenders join the shared launch"
    );
}

#[test]
fn protected_role_handoff_cannot_revoke_an_active_launch() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    launch_fixture(&mut response, &start, &mut s);
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.x = 100.5 * 32.;
    }
    s.tick += 9;
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    let areas = [
        DefendedArea {
            anchor: (66.5 * 32., 60.5 * 32.),
            radius_tiles: None,
            members: BTreeSet::from([0, 100]),
        },
        DefendedArea {
            anchor: (100.5 * 32., 60.5 * 32.),
            radius_tiles: None,
            members: BTreeSet::from([1]),
        },
    ];
    response.prepare_defended(&f, &areas);
    assert!(
        response.defended.changed_incident,
        "the enemy reached a different protected role"
    );
    assert!(response.rally.launched());
    assert!(!response.armored.infantry.is_empty());
    let mut actions = AiActions::for_frame(&f);
    response.step_defended(
        &f,
        &f.owned().iter().map(|e| e.id).collect(),
        &areas,
        &mut actions,
    );
    assert!(
        response.rally.launched(),
        "protected role handoff during the same battle preserves commitment"
    );
    assert!(!actions.into_requests().iter().any(|a| matches!(
        a,
        AiActionRequest::Move { .. }
            | AiActionRequest::FormationMove {
                attack_move: false,
                ..
            }
    )));
    // Only observable completion releases the commitment. A later incident forms afresh.
    s.entities.retain(|e| e.owner != 2);
    s.visible_tiles.fill(1);
    s.tick += 31 * rts_rules::balance::TICK_HZ;
    run(&mut response, &start, &s);
    assert!(!response.rally.launched());
}

#[test]
fn launched_targets_crossing_the_original_role_leash_remain_committed_until_cleared() {
    let (mut start, mut s) = staged_fixture();
    start.map.concealment_tiles.clear();
    let mut response = IncidentResponse::with_cohesive_reserve();
    launch_fixture(&mut response, &start, &mut s);
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.x = 100.5 * 32.;
    }
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    assert!(
        response.rally.launched(),
        "visible tracked Tanks cannot revoke go-time by crossing the original leash"
    );
    assert_eq!(response.contacts.len(), 2);
    assert!(response
        .contacts
        .values()
        .all(|c| c.position.0 == 100.5 * 32.));
    assert!(!orders.iter().any(|a| matches!(
        a,
        AiActionRequest::Move { .. }
            | AiActionRequest::FormationMove {
                attack_move: false,
                ..
            }
    )));
    // An unrelated visible enemy outside the defended roles is not newly acquired by this latch.
    let mut stranger = s.entities.iter().find(|e| e.owner == 2).unwrap().clone();
    stranger.id = 9999;
    stranger.x += 10. * 32.;
    s.entities.push(stranger);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(!response.contacts.contains_key(&9999));
    // Hidden contacts retain only last observed position and ordinary bounded memory.
    s.entities.retain(|e| e.owner != 2);
    s.visible_tiles.fill(0);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(response.rally.launched());
    s.visible_tiles.fill(1);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(
        !response.rally.launched(),
        "observably clear last-known positions end the battle"
    );
}

#[test]
fn shared_launch_releases_every_exposed_entrenched_infantry_responder() {
    let (start, mut s) = staged_fixture();
    for e in s
        .entities
        .iter_mut()
        .filter(|e| e.owner == 1 && e.kind != "tank")
    {
        e.x = 66.5 * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    let first = run(&mut response, &start, &s);
    assert_eq!(response.armored.held.len(), 12);
    for order in first {
        if let AiActionRequest::Move { units, x, y, .. } = order {
            let tank = s.entities.iter_mut().find(|e| e.id == units[0]).unwrap();
            (tank.x, tank.y) = (x, y);
            tank.facing = Some(0.);
        }
    }
    s.tick += 9;
    run(&mut response, &start, &s);
    s.tick += 9;
    let launch = run(&mut response, &start, &s);
    assert!(response.rally.launched());
    assert!(response.armored.held.is_empty());
    let attacking = launch
        .iter()
        .filter_map(|a| match a {
            AiActionRequest::FormationMove {
                units,
                attack_move: true,
                ..
            } => Some(units.iter().copied()),
            _ => None,
        })
        .flatten()
        .collect::<BTreeSet<_>>();
    assert_eq!(
        attacking,
        (0..12).collect(),
        "every previously held infantry responder receives the launch order"
    );
    assert!(!response.recorded_rules.contains(&"exposed"));
    assert!(response.recorded_rules.contains(&"launch"));
}

#[test]
fn launched_force_stays_committed_when_enemy_tanks_are_lost_but_battle_continues() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    launch_fixture(&mut response, &start, &mut s);
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.kind = "rifleman".into();
    }
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.hp = 5;
    }
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    assert!(response.rally.launched());
    assert!(
        response.responders.contains(&100),
        "own Tanks remain in the launched force"
    );
    assert!(!orders.iter().any(|a| matches!(
        a,
        AiActionRequest::Move { .. }
            | AiActionRequest::HoldPosition { .. }
            | AiActionRequest::FormationMove {
                attack_move: false,
                ..
            }
    )));
}

#[test]
fn recorded_rules_follow_actual_formation_and_reform_decisions() {
    let (start, mut snapshot) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &snapshot);
    let first = response.recorded_state(snapshot.tick, 1);
    assert_eq!(first.phase, "Forming");
    assert!(first.active_nodes.iter().any(|id| id == "tanks"));
    assert!(!first.active_nodes.iter().any(|id| id == "reform"));
    for enemy in snapshot
        .entities
        .iter_mut()
        .filter(|entity| entity.owner == 2)
    {
        enemy.x -= 9. * 32.;
    }
    snapshot.tick += 9;
    run(&mut response, &start, &snapshot);
    let next = response.recorded_state(snapshot.tick, 1);
    assert_eq!(next.tick, snapshot.tick);
    assert_eq!(next.phase, "Reforming");
    assert!(next.active_nodes.iter().any(|id| id == "reform"));
    assert!(!next.active_nodes.iter().any(|id| id == "launch"));
}

#[test]
fn prelaunch_counterattack_keeps_tanks_when_last_enemy_tank_is_gone_but_battle_remains() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    assert!(!response.rally.launched());
    let tanks = response
        .responders
        .iter()
        .filter(|id| **id >= 100 && **id < 200)
        .copied()
        .collect::<BTreeSet<_>>();
    assert_eq!(tanks.len(), 4);
    for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
        e.kind = "rifleman".into();
    }
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(tanks.iter().all(|id| response.responders.contains(id)));
    assert!(response.armored_response);
    assert_ne!(response.recorded_phase, "Local response");
    s.entities.retain(|e| e.owner != 2);
    s.visible_tiles.fill(0);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(
        tanks.iter().all(|id| response.responders.contains(id)),
        "remembered non-Tank contact still owns the staged cohort"
    );
}

#[test]
fn shared_target_stays_with_known_contact_and_replacement_stays_near_previous_target() {
    let (start, mut s) = staged_fixture();
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    assert_eq!(response.armored.target_id, Some(900));
    // A lower-ID distant contact must not teleport the force's target.
    let mut distant = s.entities.iter().find(|e| e.id == 900).unwrap().clone();
    distant.id = 800;
    distant.x = 55.5 * 32.;
    s.entities.push(distant);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert_eq!(response.armored.target_id, Some(900));
    s.entities.retain(|e| e.id != 900);
    s.visible_tiles = vec![1; (start.map.width * start.map.height) as usize];
    s.tick += 9;
    run(&mut response, &start, &s);
    assert_eq!(response.armored.target_id, Some(901));
}
