use super::*;

#[test]
fn first_response_decision_recalls_selected_cover_and_cancels_unpaid_builder_travel() {
    let (start, mut s, sites) = fixture();
    add_observation_garrisons(&start, &mut s, &sites);
    let template = s
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == "rifleman")
        .unwrap()
        .clone();
    for id in 4000..4040 {
        let mut e = template.clone();
        e.id = id;
        e.kind = if id == 4039 { "tank" } else { "rifleman" }.into();
        s.entities.push(e);
    }
    let f = frame(&start, &s, &sites);
    let site = expansion(&f).unwrap().0;
    let mut eco = EcoStrategy::default();
    eco.army.defense.prepare_expansion(site);
    let mut initial = AiActions::for_frame(&f);
    eco.army.command_army(&f, &owned_sites(&f), &mut initial);
    let screen = eco.army.defense.screen_ids().clone();
    assert!(!screen.is_empty());
    let initial_orders = initial.into_requests();
    for order in &initial_orders {
        if let AiActionRequest::AttackMove { units, x, y, .. } = order {
            for unit in s
                .entities
                .iter_mut()
                .filter(|e| screen.contains(&e.id) && units.contains(&e.id))
            {
                unit.x = (unit.x + x) / 2.;
                unit.y = (unit.y + y) / 2.;
                unit.state = "move".into();
            }
        }
    }
    let destinations = initial_orders
        .iter()
        .filter_map(|a| match a {
            AiActionRequest::AttackMove { units, x, y, .. }
                if units.iter().any(|id| screen.contains(id)) =>
            {
                Some((*x, *y))
            }
            _ => None,
        })
        .collect::<Vec<_>>();
    assert!(!destinations.is_empty());
    let tile = eco.army.defense.depot_tile().unwrap();
    let worker = f
        .owned()
        .iter()
        .find(|e| e.kind == EntityKind::Worker)
        .unwrap()
        .id;
    let mut enemy = template.clone();
    enemy.id = 999;
    enemy.owner = 2;
    enemy.target_id = Some(template.id);
    let book = AiRulebook::for_frame(&f).unwrap();
    let troop_value = |kind| {
        let cost = book.cost(kind).unwrap();
        cost.steel + cost.oil
    };
    let own_value: u32 = f
        .owned()
        .iter()
        .filter(|e| {
            e.kind.is_unit()
                && e.kind != EntityKind::Worker
                && rts_rules::combat::attack_profile(e.kind).range_tiles > 0.
        })
        .map(|e| troop_value(e.kind))
        .sum();
    let enemy_count = own_value.div_ceil(2 * troop_value(EntityKind::Rifleman));
    for i in 0..enemy_count {
        let mut threat = enemy.clone();
        threat.id = 9000 + i;
        s.entities.push(threat);
    }
    s.tick += SCREEN_LEAD_TICKS;
    let pending = AiBuildObservation {
        worker_id: worker,
        kind: EntityKind::ResourceDepot,
        tile_x: tile.x(),
        tile_y: tile.y(),
        phase: AiBuildObservationPhase::TravelingToSite,
    };
    let f = AiFrame::from_host(&start, &s, 1, [pending], Some(&[1, 2]))
        .unwrap()
        .with_base_sites(&sites);
    let mut actions = AiActions::for_frame(&f);
    eco.step(&f, &mut actions);
    let orders = actions.into_requests();
    assert!(eco.army.defense.expansion_paused());
    assert!(
        eco.army.defense.screen_ids().is_empty(),
        "prospective cover claims must release immediately"
    );
    assert!(
        eco.army.defense.expansion_push_ids(&f).is_empty(),
        "prospective armor escort is paused"
    );
    assert!(!eco.army.defense.ready_for_builder(&f, site));
    assert_eq!(
        eco.army.defense.frontier(),
        Some(site),
        "retain the selected site for resumption"
    );
    assert!(orders
        .iter()
        .any(|a| matches!(a, AiActionRequest::HoldPosition {units,..} if units.contains(&worker))));
    assert!(!orders.iter().any(|a| matches!(
        a,
        AiActionRequest::Build {
            building: EntityKind::ResourceDepot,
            ..
        }
    )));
    assert!(
        !orders.iter().any(
            |a| matches!(a, AiActionRequest::AttackMove{x,y,..} if destinations.contains(&(*x,*y)))
        ),
        "no new orders to the paused cover line"
    );
    assert!(orders.iter().any(|a| matches!(a, AiActionRequest::Move{units,..} | AiActionRequest::AttackMove{units,..} if units.iter().any(|id| screen.contains(id)))), "spare selected cover returns to owned-base posts");
    let mut constructing = s.clone();
    let size = start.map.tile_size as f32;
    building(
        &mut constructing,
        8888,
        "resource_depot",
        ((tile.x() as f32 + 2.) * size, (tile.y() as f32 + 2.) * size),
        Some(0.5),
    );
    constructing
        .entities
        .iter_mut()
        .find(|e| e.id == worker)
        .unwrap()
        .state = "build".into();
    let f = frame(&start, &constructing, &sites);
    let mut actions = AiActions::for_frame(&f);
    eco.step(&f, &mut actions);
    assert!(
        !actions.into_requests().iter().any(
            |a| matches!(a, AiActionRequest::HoldPosition {units,..} if units.contains(&worker))
        ),
        "paid construction may finish during the response"
    );

    s.entities.retain(|e| e.owner != 2);
    s.tick += 31 * rts_rules::balance::TICK_HZ;
    let f = frame(&start, &s, &sites);
    eco.step(&f, &mut AiActions::for_frame(&f));
    assert!(
        !eco.army.defense.expansion_paused(),
        "expansion resumes when the response releases"
    );
    assert!(
        !eco.army.defense.screen_ids().is_empty(),
        "rebuild the selected cover wave on resumption"
    );
}

#[test]
fn a_small_scout_response_keeps_selected_expansion_cover_and_tank_escorts() {
    let (start, mut s, sites) = fixture();
    add_observation_garrisons(&start, &mut s, &sites);
    let template = s
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == "rifleman")
        .unwrap()
        .clone();
    for id in 4000..4040 {
        let mut e = template.clone();
        e.id = id;
        e.kind = if id >= 4032 { "tank" } else { "rifleman" }.into();
        s.entities.push(e);
    }
    let f = frame(&start, &s, &sites);
    let site = expansion(&f).unwrap().0;
    let mut eco = EcoStrategy::default();
    eco.army.defense.prepare_expansion(site);
    eco.army
        .command_army(&f, &owned_sites(&f), &mut AiActions::for_frame(&f));
    let escorts = eco.army.defense.expansion_push_ids(&f);
    assert_eq!(escorts.len(), 8);
    let mut scout = template.clone();
    scout.id = 999;
    scout.owner = 2;
    scout.kind = "scout_car".into();
    scout.target_id = Some(template.id);
    s.entities.push(scout);
    s.tick += 9;
    let f = frame(&start, &s, &sites);
    let mut actions = AiActions::for_frame(&f);
    eco.army.command_army(&f, &owned_sites(&f), &mut actions);
    assert!(
        eco.army.defense.has_responders(),
        "small attack still gets its local response"
    );
    assert!(
        !eco.army.defense.expansion_paused(),
        "one scout is below half the full current army"
    );
    assert!(
        !eco.army.defense.screen_ids().is_empty(),
        "prospective infantry cover continues"
    );
    assert_eq!(
        eco.army.defense.expansion_push_ids(&f),
        escorts,
        "the local response must not flip Tank escorts to rear reserve"
    );
    let recorded = eco.army.defense.recorded_state(s.tick, 1);
    assert!(!recorded.active_nodes.contains(&"pause-expansion".into()));
    assert!(recorded.active_nodes.contains(&"continue-expansion".into()));
}
