use super::*;
use crate::sdk::actions::AiActionRequest;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::{Game, PlayerInit};
use rts_sim::protocol::{Snapshot, StartPayload};
pub(in crate::shared_tactics::response) fn fixture(
    infantry: usize,
    tanks: usize,
    enemy_tanks: usize,
) -> (StartPayload, Snapshot) {
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: format!("P{id}"),
        color: "#ffffff".into(),
        is_ai: true,
    });
    let game = Game::new_without_ai_controllers(&players, 7);
    let mut start = game.start_payload();
    let mut s = game.snapshot_for(1);
    start.map.terrain.fill(0);
    start.map.unwalkable_tiles.clear();
    start.map.no_vehicle_tiles.clear();
    start.map.doodads.clear();
    start.map.resources.clear();
    let template = s
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == "rifleman")
        .unwrap()
        .clone();
    s.entities.clear();
    for (index, kind) in (0..infantry)
        .map(|i| (i, "rifleman"))
        .chain((0..tanks).map(|i| (100 + i, "tank")))
        .chain(
            (0..enemy_tanks.max(1))
                .map(|i| (900 + i, if enemy_tanks > 0 { "tank" } else { "rifleman" })),
        )
    {
        let mut e = template.clone();
        e.id = index as u32;
        e.owner = if index >= 900 { 2 } else { 1 };
        e.kind = kind.into();
        e.x = if e.owner == 2 { 70.5 * 32. } else { 66.5 * 32. };
        e.y = 60.5 * 32.;
        e.hp = 100;
        e.max_hp = 100;
        e.state = "idle".into();
        e.target_id = None;
        s.entities.push(e);
    }
    (start, s)
}
pub(in crate::shared_tactics::response) fn run(
    response: &mut IncidentResponse,
    start: &StartPayload,
    s: &Snapshot,
) -> Vec<AiActionRequest> {
    let f = AiFrame::from_host(start, s, 1, [], Some(&[1, 2])).unwrap();
    let eligible = f.owned().iter().map(|e| e.id).collect();
    let area = DefendedArea {
        anchor: (66.5 * 32., 60.5 * 32.),
        radius_tiles: None,
        members: BTreeSet::from([0, 100]),
    };
    let mut a = AiActions::for_frame(&f);
    response.step_defended(&f, &eligible, &[area], &mut a);
    a.into_requests()
}
#[test]
fn distant_reinforcements_do_not_authorize_feeding_and_arrival_releases_attack() {
    let (start, mut s) = fixture(3, 0, 0);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1 && e.id != 0) {
        e.x = 30. * 32.;
    }
    s.entities
        .iter_mut()
        .find(|e| e.owner == 1 && e.id == 0)
        .unwrap()
        .hp = 89;
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    assert!(!orders.iter().any(|a|matches!(a,AiActionRequest::AttackMove{units,..} if units.contains(&0))),"the89%-strength isolated guard still retreats even when a distant equal-strength unit may advance");
    let local = orders
        .iter()
        .find_map(|a| match a {
            AiActionRequest::Move { units, x, y, .. } if units.contains(&0) => Some((*x, *y)),
            _ => None,
        })
        .expect("outnumbered local guard must retreat");
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    assert!(
        distance(local, (70.5 * 32., 60.5 * 32.))
            >= weapon_reach(&f, &f.visible_enemies()[0]) + 2. * 32.
    );
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 66.5 * 32.;
    }
    s.tick += 9;
    assert!(
        run(&mut response, &start, &s)
            .iter()
            .any(|a| matches!(a,AiActionRequest::AttackMove{units,..} if units.contains(&0))),
        "reinforcement arrival must replace retreat immediately"
    );
}
#[test]
fn infantry_raids_leave_tanks_in_reserve() {
    let (start, s) = fixture(10, 8, 0);
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    assert!(response
        .responders
        .iter()
        .all(|id| !(100..108).contains(id)));
}
#[test]
fn low_health_local_value_does_not_count_as_full_strength() {
    let (start, mut s) = fixture(3, 0, 0);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.hp = 10;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    assert!(!run(&mut response, &start, &s)
        .iter()
        .any(|a| matches!(a, AiActionRequest::AttackMove { .. })));
}

#[test]
fn assembled_force_can_advance_from_beyond_the_contact_radius() {
    let (start, mut s) = fixture(4, 0, 0);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40. * 32.;
    }
    let mut response = IncidentResponse::with_cohesive_reserve();
    assert!(
        run(&mut response, &start, &s)
            .iter()
            .any(|a| matches!(a, AiActionRequest::AttackMove { .. })),
        "a locally ready force must be able to advance from outside fifteen tiles of the target"
    );
}

#[test]
fn infantry_commits_at_ninety_percent_and_retreats_below_it() {
    for (hp, should_fight) in [(89, false), (90, true), (100, true)] {
        let (start, mut s) = fixture(1, 0, 0);
        s.entities.iter_mut().find(|e| e.owner == 1).unwrap().hp = hp;
        let mut response = IncidentResponse::with_cohesive_reserve();
        let orders = run(&mut response, &start, &s);
        assert_eq!(
            orders
                .iter()
                .any(|a| matches!(a, AiActionRequest::AttackMove { .. })),
            should_fight,
            "local infantry HP parity{hp}%"
        );
    }
}
#[test]
fn infantry_still_recruits_a_fifty_percent_overmatch() {
    let (start, s) = fixture(5, 0, 0);
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    assert_eq!(
        response.responders.len(),
        2,
        "one equal-value enemy still recruits two infantry even though one may now fight"
    );
}

#[test]
fn a_scout_car_alone_does_not_mobilize_tanks() {
    let (start, mut s) = fixture(8, 10, 0);
    s.entities.iter_mut().find(|e| e.owner == 2).unwrap().kind = "scout_car".into();
    let mut response = IncidentResponse::with_cohesive_reserve();
    let orders = run(&mut response, &start, &s);
    assert!(!orders.iter().any(|r|matches!(r,AiActionRequest::AttackMove{units,..}|AiActionRequest::Move{units,..} if units.iter().any(|id| (100..110).contains(id)))));
}
#[test]
fn cleared_incident_releases_tanks_without_waiting_for_regrouping() {
    let (start, mut s) = fixture(0, 4, 4);
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &s);
    assert!(!response.responders.is_empty());
    s.entities.retain(|e| e.owner == 1);
    s.visible_tiles.fill(1);
    s.tick += 9;
    run(&mut response, &start, &s);
    assert!(response.responders.is_empty());
}

#[test]
fn public_tags_report_strength_gate_and_accepted_response_transitions() {
    let (start, mut s) = fixture(1, 0, 0);
    s.entities.iter_mut().find(|e| e.owner == 1).unwrap().hp = 89;
    let mut response = IncidentResponse::with_cohesive_reserve();
    let tags = |response: &mut IncidentResponse, s: &Snapshot| {
        let f = AiFrame::from_host(&start, s, 1, [], Some(&[1, 2])).unwrap();
        let mut actions = AiActions::for_frame(&f);
        let eligible = f.owned().iter().map(|e| e.id).collect();
        let areas = [DefendedArea {
            anchor: (66.5 * 32., 60.5 * 32.),
            radius_tiles: None,
            members: BTreeSet::from([0]),
        }];
        response.step_defended(&f, &eligible, &areas, &mut actions);
        actions.take_chat_tags()
    };
    assert_eq!(
        tags(&mut response, &s),
        BTreeSet::from([
            crate::sdk::AiChatTag::RetreatOverwhelmed,
            crate::sdk::AiChatTag::InsufficientForces
        ])
    );
    s.tick = 9;
    s.entities.iter_mut().find(|e| e.owner == 1).unwrap().hp = 100;
    assert_eq!(
        tags(&mut response, &s),
        BTreeSet::from([crate::sdk::AiChatTag::Counterattacking])
    );
    s.tick = 18;
    assert!(tags(&mut response, &s).is_empty());
}
#[test]
fn ready_distant_tanks_form_point_then_advance_through_the_enemy() {
    let (start, mut s) = fixture(0, 6, 2);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.x = 40.5 * 32.;
    }
    let enemy = (70.5 * 32., 60.5 * 32.);
    let mut response = IncidentResponse::with_cohesive_reserve();
    let moves: Vec<_> = run(&mut response, &start, &s)
        .into_iter()
        .filter_map(|a| match a {
            AiActionRequest::Move { units, x, y, .. } => Some((units[0], (x, y))),
            _ => None,
        })
        .collect();
    assert_eq!(
        moves.len(),
        4,
        "two Tanks per enemy Tank are recruited and lined up"
    );
    // Every Tank reaches its slot: the line points at the enemy.
    for (id, (x, y)) in &moves {
        let e = s.entities.iter_mut().find(|e| e.id == *id).unwrap();
        (e.x, e.y) = (*x, *y);
    }
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    assert_eq!(
        orders
            .iter()
            .filter(|a| matches!(a, AiActionRequest::PointTanks { .. }))
            .count(),
        4,
        "{orders:?}"
    );
    // Facing the enemy, the line attack-moves past it.
    for (id, (x, y)) in &moves {
        let e = s.entities.iter_mut().find(|e| e.id == *id).unwrap();
        e.facing = Some((enemy.1 - y).det_atan2(enemy.0 - x));
    }
    s.tick += 9;
    let orders = run(&mut response, &start, &s);
    let advances: Vec<_> = orders
        .iter()
        .filter_map(|a| match a {
            AiActionRequest::AttackMove { x, .. } => Some(*x),
            _ => None,
        })
        .collect();
    assert_eq!(advances.len(), 4, "{orders:?}");
    assert!(
        advances.iter().all(|x| *x > enemy.0),
        "lanes end past the enemy Tanks"
    );
    assert_eq!(response.attacking_ids().len(), 4);
}
