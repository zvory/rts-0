use super::*;

#[test]
fn slots_form_ranks_of_six_perpendicular_to_the_enemy() {
    let tanks: Vec<_> = (0..8u32).map(|i| (i, (i as f32 * 10., 0.))).collect();
    let slots = line_slots(&tanks, (0., 0.), (0., 1.), 64.);
    assert_eq!(slots.len(), 8);
    // Facing +y: the front rank lies on y = 0, the second rank one gap behind it.
    let front = slots.iter().filter(|(_, p)| p.1.abs() < 0.01).count();
    let back = slots
        .iter()
        .filter(|(_, p)| (p.1 + 64.).abs() < 0.01)
        .count();
    assert_eq!((front, back), (6, 2));
    // Every slot in a rank is one gap from its neighbour along the side axis.
    let mut xs: Vec<f32> = slots
        .iter()
        .filter(|(_, p)| p.1.abs() < 0.01)
        .map(|(_, p)| p.0)
        .collect();
    xs.sort_by(f32::total_cmp);
    assert!(xs.windows(2).all(|w| (w[1] - w[0] - 64.).abs() < 0.01));
}

#[test]
fn slot_assignment_keeps_left_to_right_order_so_paths_do_not_cross() {
    // Tanks facing +x: the side axis is +y. Shuffle ids against their y order.
    let tanks = vec![
        (7, (0., 300.)),
        (2, (0., -100.)),
        (5, (0., 100.)),
        (1, (0., 0.)),
    ];
    let slots: BTreeMap<_, _> = line_slots(&tanks, (500., 0.), (1., 0.), 64.)
        .into_iter()
        .collect();
    let mut by_tank: Vec<_> = tanks.iter().map(|(id, p)| (p.1, slots[id].1)).collect();
    by_tank.sort_by(|a, b| a.0.total_cmp(&b.0));
    assert!(
        by_tank.windows(2).all(|w| w[0].1 < w[1].1),
        "slot order follows tank order: {by_tank:?}"
    );
}

#[test]
fn front_rank_goes_to_the_tanks_nearest_the_enemy() {
    let tanks: Vec<_> = (0..7u32).map(|i| (i, (i as f32 * 100., 0.))).collect();
    let slots: BTreeMap<_, _> = line_slots(&tanks, (1000., 0.), (1., 0.), 64.)
        .into_iter()
        .collect();
    // Tank 0 is farthest from the enemy (+x): it alone forms the second rank.
    assert!((slots[&0].0 - (1000. - 64.)).abs() < 0.01);
    assert!((1..7).all(|id| (slots[&id].0 - 1000.).abs() < 0.01));
}

#[test]
fn gates_open_at_three_quarters_or_on_the_clock() {
    assert!(!gate(5, 8, None, 450));
    assert!(gate(6, 8, None, 450));
    assert!(!gate(1, 8, Some(449), 450));
    assert!(gate(1, 8, Some(450), 450));
    assert!(gate(3, 4, Some(0), 90));
}

#[test]
fn depot_in_centroid_and_original_line_cannot_create_blocked_rally_orders() {
    use crate::sdk::actions::AiActionRequest;
    use crate::shared_tactics::response::test_fixture as fixture;
    let (start, mut s) = fixture(0, 4, 2);
    for (i, e) in s.entities.iter_mut().filter(|e| e.owner == 1).enumerate() {
        e.x = 53.5 * 32.;
        e.y = (if i < 2 { 37.5 } else { 48.5 }) * 32.;
    }
    let mut depot = s.entities.iter().find(|e| e.owner == 1).unwrap().clone();
    depot.id = 311;
    depot.kind = "resource_depot".into();
    depot.x = 53.5 * 32.;
    depot.y = 43.5 * 32.;
    s.entities.push(depot);
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    let q = WorldQueries::new(&f);
    assert!(q
        .ground_reachability(
            q.world_point(53.5 * 32., 43. * 32.).unwrap(),
            EntityKind::Tank
        )
        .is_none());
    let mut rally = RallyLine::fixed();
    rally.stage(
        (53.5 * 32., 43.5 * 32.),
        (76.5 * 32., 43.5 * 32.),
        (83.5 * 32., 43.5 * 32.),
    );
    let mut actions = AiActions::for_frame(&f);
    rally.step_with_launch_gate(
        &f,
        &mut actions,
        &[100, 101, 102, 103],
        (76.5 * 32., 43.5 * 32.),
        (83.5 * 32., 43.5 * 32.),
        false,
    );
    assert_eq!(rally.slots.len(), 4);
    let anchor = rally.anchor().unwrap().0;
    assert!(anchor.0 <= 53.5 * 32.);
    assert!(q.unit_staging_clear(q.world_point(anchor.0, anchor.1).unwrap(), EntityKind::Tank));
    let moves = actions
        .into_requests()
        .into_iter()
        .filter_map(|a| match a {
            AiActionRequest::Move { x, y, .. } => Some((x, y)),
            _ => None,
        })
        .collect::<Vec<_>>();
    assert_eq!(moves.len(), 4);
    for p in &moves {
        assert!(q.unit_staging_clear(q.world_point(p.0, p.1).unwrap(), EntityKind::Tank));
        assert!(p.0 <= 53.5 * 32.);
    }
    for (i, p) in moves.iter().enumerate() {
        assert!(moves
            .iter()
            .skip(i + 1)
            .all(|other| distance(*p, *other) >= 64. - 0.01));
    }
}

#[test]
fn disconnected_known_straggler_does_not_reset_main_formation_and_new_members_replan() {
    use crate::sdk::actions::AiActionRequest;
    use crate::shared_tactics::response::test_fixture as fixture;
    let (mut start, mut s) = fixture(0, 4, 2);
    for y in 0..start.map.height {
        start.map.terrain[(y * start.map.width + 60) as usize] = 1;
    }
    for (i, e) in s.entities.iter_mut().filter(|e| e.owner == 1).enumerate() {
        e.x = if i == 3 { 80.5 * 32. } else { 25.5 * 32. };
        e.y = (38.5 + i.min(2) as f32 * 2.) * 32.;
        e.facing = Some(((40.5 * 32.) - e.y).det_atan2(48.5 * 32. - e.x));
        e.state = "move".into();
    }
    let mut rally = RallyLine::fixed();
    rally.stage(
        (25.5 * 32., 40.5 * 32.),
        (48.5 * 32., 40.5 * 32.),
        (55.5 * 32., 40.5 * 32.),
    );
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    let mut a = AiActions::for_frame(&f);
    rally.step_with_launch_gate(
        &f,
        &mut a,
        &[100, 101, 102, 103],
        (48.5 * 32., 40.5 * 32.),
        (55.5 * 32., 40.5 * 32.),
        false,
    );
    assert_eq!(rally.slots.len(), 3);
    assert_eq!(rally.phase(), RallyPhase::Pointing);
    assert!(a
        .into_requests()
        .iter()
        .any(|a| matches!(a,AiActionRequest::HoldPosition{units,..} if units.contains(&103))));
    let since = rally.phase_since;
    s.tick += 9;
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    rally.step_with_launch_gate(
        &f,
        &mut AiActions::for_frame(&f),
        &[100, 101, 102, 103],
        (48.5 * 32., 40.5 * 32.),
        (55.5 * 32., 40.5 * 32.),
        false,
    );
    assert_eq!(rally.phase(), RallyPhase::Pointing);
    assert_eq!(rally.phase_since, since);
    let mut reinforcement = s.entities.iter().find(|e| e.id == 100).unwrap().clone();
    reinforcement.id = 104;
    reinforcement.y = 44.5 * 32.;
    s.entities.push(reinforcement);
    s.tick += 9;
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    rally.step_with_launch_gate(
        &f,
        &mut AiActions::for_frame(&f),
        &[100, 101, 102, 103, 104],
        (48.5 * 32., 40.5 * 32.),
        (55.5 * 32., 40.5 * 32.),
        false,
    );
    assert!(
        rally.slots.contains_key(&104),
        "new reachable member gets a real slot"
    );
}

#[test]
fn no_safe_plan_holds_tanks_instead_of_leaving_old_expansion_orders_running() {
    use crate::sdk::actions::AiActionRequest;
    use crate::shared_tactics::response::test_fixture as fixture;
    let (mut start, mut s) = fixture(0, 4, 2);
    start.map.terrain.fill(1);
    for e in s.entities.iter_mut().filter(|e| e.owner == 1) {
        e.state = "move".into();
    }
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    let mut rally = RallyLine::fixed();
    rally.stage(
        (50. * 32., 60. * 32.),
        (73. * 32., 60. * 32.),
        (80. * 32., 60. * 32.),
    );
    let mut a = AiActions::for_frame(&f);
    rally.step(
        &f,
        &mut a,
        &[100, 101, 102, 103],
        (73. * 32., 60. * 32.),
        (80. * 32., 60. * 32.),
    );
    let orders = a.into_requests();
    assert!(rally.slots.is_empty());
    assert_eq!(rally.phase(), RallyPhase::Forming);
    assert_eq!(
        orders
            .iter()
            .filter(|a| matches!(a, AiActionRequest::HoldPosition { .. }))
            .count(),
        4
    );
    assert!(!orders.iter().any(|a| matches!(
        a,
        AiActionRequest::Move { .. } | AiActionRequest::AttackMove { .. }
    )));
}

#[test]
fn casualties_replan_for_a_stationary_previously_disconnected_survivor() {
    use crate::shared_tactics::response::test_fixture as fixture;
    let (mut start, mut s) = fixture(0, 4, 2);
    for x in 0..start.map.width {
        start.map.terrain[(50 * start.map.width + x) as usize] = 1;
    }
    for (i, e) in s.entities.iter_mut().filter(|e| e.owner == 1).enumerate() {
        e.x = 45.5 * 32.;
        e.y = if i == 3 {
            55.5 * 32.
        } else {
            (41.5 + i as f32 * 2.) * 32.
        };
    }
    let mut rally = RallyLine::fixed();
    rally.stage(
        (55.5 * 32., 43.5 * 32.),
        (78.5 * 32., 43.5 * 32.),
        (85.5 * 32., 43.5 * 32.),
    );
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    rally.step_with_launch_gate(
        &f,
        &mut AiActions::for_frame(&f),
        &[100, 101, 102, 103],
        (78.5 * 32., 43.5 * 32.),
        (85.5 * 32., 43.5 * 32.),
        false,
    );
    assert_eq!(rally.slots.len(), 3);
    assert!(!rally.slots.contains_key(&103));
    assert_eq!(rally.phase_since, None);
    s.entities.retain(|e| ![100, 101, 102].contains(&e.id));
    s.tick += 9;
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    rally.step_with_launch_gate(
        &f,
        &mut AiActions::for_frame(&f),
        &[103],
        (78.5 * 32., 43.5 * 32.),
        (85.5 * 32., 43.5 * 32.),
        false,
    );
    assert_eq!(rally.planned.len(), 1);
    assert_eq!(rally.slots.len(), 1);
    assert!(
        rally.slots.contains_key(&103),
        "a surviving reachable alternative replaces dead cohort slots"
    );
}

#[test]
fn open_staging_also_avoids_walk_through_mining_building_footprints() {
    use crate::shared_tactics::response::test_fixture as fixture;
    let (start, mut s) = fixture(0, 1, 1);
    let mut mine = s.entities.iter().find(|e| e.owner == 1).unwrap().clone();
    mine.id = 311;
    mine.kind = "steel_mine".into();
    mine.x = 53.5 * 32.;
    mine.y = 43.5 * 32.;
    s.entities.push(mine);
    let f = AiFrame::from_host(&start, &s, 1, [], Some(&[1, 2])).unwrap();
    let q = WorldQueries::new(&f);
    let point = q.world_point(53.5 * 32., 43.5 * 32.).unwrap();
    assert!(
        !q.unit_staging_clear(point, EntityKind::Tank),
        "open staging avoids the structure even if ordinary movement can pass through it"
    );
}
