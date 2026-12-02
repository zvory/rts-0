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
