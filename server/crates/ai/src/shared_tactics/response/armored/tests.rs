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
fn distance_band_reforms_infantry_only_after_enemy_moves_far_enough() {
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
        for e in s.entities.iter_mut().filter(|e| e.owner == 2) {
            e.x += (shift - 2.) * 32.;
        }
        s.tick += 9;
        let changed = run(&mut response, &start, &s);
        let next =
            formation(&changed, false).expect("crossing the band moves the infantry concave");
        assert_ne!(next, points.as_slice());
        assert_eq!(
            response.rally.anchor(),
            tank_anchor,
            "tanks keep their first planned line"
        );
    }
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
    let later = run(&mut response, &start, &s);
    assert!(response.rally.launched());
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
fn a_large_infantry_launch_keeps_broad_spaced_ranks_instead_of_collapsing() {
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
    assert_eq!(
        rows.len(),
        5,
        "100 infantry use five spaced ranks: {orders:?}"
    );
    for (ids, points) in &rows {
        assert!(ids.len() <= 24);
        let length: f32 = points.windows(2).map(|p| distance(p[0], p[1])).sum();
        assert!(
            length / (ids.len().max(2) - 1) as f32 >= 2. * 32.,
            "launch preserves splash spacing along each row"
        );
        assert!(
            points
                .iter()
                .any(|p| distance(*p, rows[0].1[8]) > 20. * 32.),
            "launch is broad, not a tiny arc"
        );
    }
    for pair in rows.windows(2) {
        assert!(distance(pair[0].1[8], pair[1].1[8]) >= 2. * 32. - 0.01);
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
    assert!(response.armored.held.contains(&11));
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
        response.armored.held.contains(&11),
        "initially held defenders keep their position"
    );
}

#[test]
fn a_distinct_defended_incident_cannot_reuse_a_previous_launch() {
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
    assert!(!response.rally.launched());
    assert!(response.armored.infantry.is_empty());
    let mut actions = AiActions::for_frame(&f);
    response.step_defended(
        &f,
        &f.owned().iter().map(|e| e.id).collect(),
        &areas,
        &mut actions,
    );
    assert!(
        !response.rally.launched(),
        "the new encounter needs fresh assembly and readiness"
    );
    assert!(!actions.into_requests().iter().any(|a| matches!(
        a,
        AiActionRequest::FormationMove {
            attack_move: true,
            ..
        }
    )));
}
