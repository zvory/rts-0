use super::*;

fn actions(steel: u32, oil: u32, free_supply: u32) -> AiActions {
    AiActions::with_budget(ActionBudget::new(steel, oil, 0, free_supply))
}

fn state(actions: &AiActions) -> (ActionBudgetSnapshot, ReservationCounts, usize) {
    (
        actions.remaining_budget(),
        actions.reservation_counts(),
        actions.len(),
    )
}

#[test]
fn unit_group_is_sorted_deduplicated_and_non_empty() {
    assert_eq!(UnitGroup::new([9, 2, 9, 5]).unwrap().units(), &[2, 5, 9]);
    assert_eq!(
        UnitGroup::new([]).unwrap_err().blocker(),
        &ActionBlocker::EmptyGroup
    );
}

#[test]
fn local_blockers_leave_the_entire_batch_unchanged() {
    let mut batch = actions(0, 0, 0);
    let before = state(&batch);
    assert_eq!(
        batch
            .paid_build(&[1], EntityKind::Depot, 4, 5)
            .unwrap_err()
            .blocker(),
        &ActionBlocker::InsufficientBudget {
            steel: rts_rules::economy::cost(EntityKind::Depot).0,
            oil: rts_rules::economy::cost(EntityKind::Depot).1,
            supply: 0,
        }
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch
            .paid_build(&[1], EntityKind::Worker, 4, 5)
            .unwrap_err()
            .blocker(),
        &ActionBlocker::UnsupportedKind(EntityKind::Worker)
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch.gather(&[], &[20], false).unwrap_err().blocker(),
        &ActionBlocker::EmptyCandidates(ReservationNamespace::Actor)
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn known_candidate_and_producer_blockers_are_mutation_free() {
    let mut batch = actions(500, 500, 20);
    batch.resource_ids.insert(40);
    batch.owned_kinds.insert(20, EntityKind::Barracks);
    let before = state(&batch);

    assert_eq!(
        batch.gather(&[1], &[41], false).unwrap_err().blocker(),
        &ActionBlocker::NoKnownCandidate(ReservationNamespace::ResourceNode)
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch.train(&[20], EntityKind::Tank).unwrap_err().blocker(),
        &ActionBlocker::NoCompatibleProducer
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn empty_frame_knowledge_does_not_disable_candidate_validation() {
    let mut batch = actions(500, 500, 20);
    let before = state(&batch);

    assert_eq!(
        batch.gather(&[1], &[40], false).unwrap_err().blocker(),
        &ActionBlocker::NoKnownCandidate(ReservationNamespace::ResourceNode)
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch
            .train(&[20], EntityKind::Worker)
            .unwrap_err()
            .blocker(),
        &ActionBlocker::NoCompatibleProducer
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn reserved_candidate_blocker_identifies_the_known_candidate() {
    let mut batch = actions(500, 500, 20);
    batch.resource_ids.insert(40);
    assert_eq!(batch.gather(&[1], &[40], false), Ok((1, 40)));
    let before = state(&batch);

    assert_eq!(
        batch.gather(&[2], &[999, 40], false).unwrap_err().blocker(),
        &ActionBlocker::AlreadyReserved {
            namespace: ReservationNamespace::ResourceNode,
            id: 40,
        }
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn reservations_are_independent_and_conflicts_are_mutation_free() {
    let mut batch = actions(500, 500, 20);
    batch.resource_ids.extend([7, 8]);
    batch.owned_kinds.insert(7, EntityKind::ResourceDepot);
    assert_eq!(batch.gather(&[7], &[7], false), Ok((7, 7)));
    assert_eq!(batch.train(&[7], EntityKind::Worker), Ok(7));
    assert_eq!(
        batch.reservation_counts(),
        ReservationCounts {
            actors: 1,
            resource_nodes: 1,
            producers: 1,
        }
    );

    let before = state(&batch);
    assert_eq!(
        batch.gather(&[7], &[8], false).unwrap_err().blocker(),
        &ActionBlocker::AlreadyReserved {
            namespace: ReservationNamespace::Actor,
            id: 7,
        }
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch.gather(&[8], &[7], false).unwrap_err().blocker(),
        &ActionBlocker::AlreadyReserved {
            namespace: ReservationNamespace::ResourceNode,
            id: 7,
        }
    );
    assert_eq!(state(&batch), before);

    assert_eq!(
        batch.train(&[7], EntityKind::Worker).unwrap_err().blocker(),
        &ActionBlocker::AlreadyReserved {
            namespace: ReservationNamespace::Producer,
            id: 7,
        }
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn typed_helpers_preserve_mixed_call_order_and_flags() {
    let mut batch = actions(10_000, 10_000, 100);
    batch.owned_kinds.insert(20, EntityKind::ResourceDepot);
    batch.owned_kinds.insert(21, EntityKind::TrainingCentre);
    batch.resource_ids.insert(30);
    batch
        .paid_build(&[4, 3], EntityKind::Depot, 10, 11)
        .unwrap();
    batch
        .resume_build(&[5], EntityKind::Barracks, 12, 13)
        .unwrap();
    batch
        .set_rally(
            20,
            40.0,
            50.0,
            rts_sim::game::entity::RallyKind::AttackMove,
            false,
        )
        .unwrap();
    batch.train(&[20], EntityKind::Worker).unwrap();
    batch.research(&[21], UpgradeKind::Entrenchment).unwrap();
    batch.gather(&[6], &[30], true).unwrap();
    let movers = UnitGroup::new([9, 8, 9]).unwrap();
    batch.move_group(&movers, 1.0, 2.0, true).unwrap();
    let attackers = UnitGroup::new([11, 10]).unwrap();
    batch.attack_move(&attackers, 3.0, 4.0, false).unwrap();
    let direct = UnitGroup::new([12]).unwrap();
    batch.attack(&direct, 99, true).unwrap();
    let holders = UnitGroup::new([13]).unwrap();
    batch.hold_position(&holders, false).unwrap();
    let guns = UnitGroup::new([14]).unwrap();
    batch.setup_anti_tank_guns(&guns, 5.0, 6.0, true).unwrap();

    assert!(matches!(
        batch.requests.as_slice(),
        [
            AiActionRequest::Build { units: build, queued: false, .. },
            AiActionRequest::Build { units: resume, queued: false, .. },
            AiActionRequest::SetRally { building: 20, queued: false, .. },
            AiActionRequest::Train { building: 20, .. },
            AiActionRequest::Research { building: 21, .. },
            AiActionRequest::Gather { units: gather, node: 30, queued: true },
            AiActionRequest::Move { units: moved, queued: true, .. },
            AiActionRequest::AttackMove { units: attack_move, queued: false, .. },
            AiActionRequest::Attack { units: attack, target: 99, queued: true },
            AiActionRequest::HoldPosition { units: hold, queued: false },
            AiActionRequest::SetupAntiTankGuns { units: setup, queued: true, .. },
        ] if build == &[4]
            && resume == &[5]
            && gather == &[6]
            && moved == &[8, 9]
            && attack_move == &[10, 11]
            && attack == &[12]
            && hold == &[13]
            && setup == &[14]
    ));
}

#[test]
fn capacity_blocker_is_mutation_free() {
    let mut batch = actions(1_000, 1_000, 20);
    for id in 0..MAX_ACTIONS_PER_STEP as u32 {
        batch.emit_compat(AiActionRequest::Move {
            units: vec![id],
            x: 0.0,
            y: 0.0,
            queued: false,
        });
    }
    let before = state(&batch);
    let group = UnitGroup::new([999]).unwrap();
    assert_eq!(
        batch
            .move_group(&group, 1.0, 1.0, false)
            .unwrap_err()
            .blocker(),
        &ActionBlocker::ActionCapacity
    );
    assert_eq!(state(&batch), before);
}

#[test]
fn unpaid_research_queue_preserves_budget_and_reserves_producer() {
    let mut batch = actions(0, 0, 0);
    batch.owned_kinds.insert(20, EntityKind::TrainingCentre);
    let budget = batch.remaining_budget();
    assert_eq!(
        batch.queue_research(&[20], UpgradeKind::Methamphetamines),
        Ok(20)
    );
    assert_eq!(batch.remaining_budget(), budget);
    assert_eq!(batch.reservation_counts().producers, 1);
    let before = state(&batch);
    assert!(batch
        .queue_research(&[20], UpgradeKind::Entrenchment)
        .is_err());
    assert_eq!(state(&batch), before);
    assert!(matches!(
        batch.into_requests().as_slice(),
        [AiActionRequest::Research {
            building: 20,
            upgrade: UpgradeKind::Methamphetamines
        }]
    ));
}

#[test]
fn attack_move_route_reserves_once_and_emits_ordered_queue_flags() {
    let mut batch = actions(0, 0, 0);
    let group = UnitGroup::new([9, 2]).unwrap();
    batch
        .attack_move_route(&group, (30.0, 40.0), &[(20.0, 40.0), (10.0, 40.0)])
        .unwrap();
    assert_eq!(batch.reservation_counts().actors, 2);
    let before = state(&batch);
    assert!(batch.hold_position(&group, false).is_err());
    assert_eq!(state(&batch), before);
    assert!(matches!(batch.into_requests().as_slice(), [
        AiActionRequest::AttackMove { units:a,x:30.0,y:40.0,queued:false },
        AiActionRequest::AttackMove { units:b,x:20.0,y:40.0,queued:true },
        AiActionRequest::AttackMove { units:c,x:10.0,y:40.0,queued:true },
    ] if a==&[2,9] && a==b && b==c));
}

#[test]
fn attack_move_route_capacity_failure_does_not_emit_a_partial_route() {
    let mut batch = actions(0, 0, 0);
    for _ in 0..MAX_ACTIONS_PER_STEP - 2 {
        batch.emit_compat(AiActionRequest::HoldPosition {
            units: vec![1],
            queued: false,
        });
    }
    let before = state(&batch);
    let group = UnitGroup::new([9]).unwrap();
    assert_eq!(
        batch
            .attack_move_route(&group, (1.0, 2.0), &[(3.0, 4.0), (5.0, 6.0)])
            .unwrap_err()
            .blocker(),
        &ActionBlocker::ActionCapacity
    );
    assert_eq!(state(&batch), before);
    batch
        .attack_move_route(&group, (1.0, 2.0), &[(3.0, 4.0)])
        .unwrap();
    assert_eq!(batch.len(), MAX_ACTIONS_PER_STEP);
}

#[test]
fn attack_move_route_reservation_failure_leaves_existing_orders_unchanged() {
    let mut batch = actions(0, 0, 0);
    let group = UnitGroup::new([9]).unwrap();
    batch.hold_position(&group, false).unwrap();
    let before = state(&batch);
    assert!(batch
        .attack_move_route(&group, (1.0, 2.0), &[(3.0, 4.0)])
        .is_err());
    assert_eq!(state(&batch), before);
}

#[test]
fn move_route_reserves_once_and_emits_ordered_queue_flags() {
    let mut batch = actions(0, 0, 0);
    let group = UnitGroup::new([9, 2]).unwrap();
    batch
        .move_route(&group, (30.0, 40.0), &[(20.0, 40.0), (10.0, 40.0)])
        .unwrap();
    assert_eq!(batch.reservation_counts().actors, 2);
    let before = state(&batch);
    assert!(batch.hold_position(&group, false).is_err());
    assert_eq!(state(&batch), before);
    assert!(matches!(batch.into_requests().as_slice(), [
        AiActionRequest::Move { units:a,x:30.0,y:40.0,queued:false },
        AiActionRequest::Move { units:b,x:20.0,y:40.0,queued:true },
        AiActionRequest::Move { units:c,x:10.0,y:40.0,queued:true },
    ] if a==&[2,9] && a==b && b==c));
}

#[test]
fn move_route_capacity_failure_does_not_emit_a_partial_route() {
    let mut batch = actions(0, 0, 0);
    for _ in 0..MAX_ACTIONS_PER_STEP - 2 {
        batch.emit_compat(AiActionRequest::HoldPosition {
            units: vec![1],
            queued: false,
        });
    }
    let before = state(&batch);
    let group = UnitGroup::new([9]).unwrap();
    assert_eq!(
        batch
            .move_route(&group, (1.0, 2.0), &[(3.0, 4.0), (5.0, 6.0)])
            .unwrap_err()
            .blocker(),
        &ActionBlocker::ActionCapacity
    );
    assert_eq!(state(&batch), before);
    batch.move_route(&group, (1.0, 2.0), &[(3.0, 4.0)]).unwrap();
    assert_eq!(batch.len(), MAX_ACTIONS_PER_STEP);
}

#[test]
fn move_route_reservation_failure_leaves_existing_orders_unchanged() {
    let mut batch = actions(0, 0, 0);
    let group = UnitGroup::new([9]).unwrap();
    batch.hold_position(&group, false).unwrap();
    let before = state(&batch);
    assert!(batch.move_route(&group, (1.0, 2.0), &[(3.0, 4.0)]).is_err());
    assert_eq!(state(&batch), before);
}

#[test]
fn future_funded_build_reserves_available_cash_without_inventing_funds() {
    let mut batch = actions(100, 0, 20);
    batch
        .build_when_funded(&[1], EntityKind::Barracks, 4, 5)
        .unwrap();
    assert_eq!(batch.remaining_budget().steel, 0);
    assert_eq!(batch.remaining_budget().oil, 0);
    assert_eq!(batch.reservation_counts().actors, 1);
    assert!(matches!(
        batch.requests.first(),
        Some(AiActionRequest::Build {
            building: EntityKind::Barracks,
            ..
        })
    ));
    let before = state(&batch);
    assert!(batch
        .build_when_funded(&[1], EntityKind::Barracks, 8, 8)
        .is_err());
    assert_eq!(state(&batch), before);
    assert!(batch.paid_build(&[2], EntityKind::Barracks, 4, 5).is_err());
}

#[test]
fn manual_queue_helpers_wait_for_native_funding_without_local_accounting() {
    let mut batch = actions(0, 0, 0);
    batch.owned_kinds.insert(1, EntityKind::Worker);
    batch.owned_kinds.insert(20, EntityKind::Barracks);
    let budget = batch.remaining_budget();
    assert_eq!(batch.queue_build(&[1], EntityKind::Barracks, 4, 5), Ok(1));
    assert_eq!(batch.queue_train(&[20], EntityKind::MachineGunner), Ok(20));
    assert_eq!(batch.remaining_budget(), budget);
    assert_eq!(batch.len(), 2);
    assert!(batch.queue_train(&[20], EntityKind::MachineGunner).is_err());
    assert!(batch.queue_build(&[1], EntityKind::Barracks, 6, 5).is_err());
    assert_eq!(batch.remaining_budget(), budget);
    assert_eq!(batch.len(), 2);
}

#[test]
fn ability_requests_share_actor_ownership_and_fail_atomically_when_full() {
    let mut a = actions(0, 0, 0);
    let group = UnitGroup::new([7]).unwrap();
    a.use_ability(&group, AbilityKind::Breakthrough, None, false)
        .unwrap();
    let before = state(&a);
    assert!(a.move_group(&group, 10., 20., false).is_err());
    assert_eq!(state(&a), before);
    assert!(
        matches!(&a.requests[0],AiActionRequest::UseAbility{units,ability:AbilityKind::Breakthrough,x:None,y:None,target_id:None,queued:false}if units==&[7])
    );
    let mut full = actions(0, 0, 0);
    for id in 0..MAX_ACTIONS_PER_STEP as u32 {
        full.hold_position(&UnitGroup::new([id]).unwrap(), false)
            .unwrap();
    }
    let before = state(&full);
    assert_eq!(
        full.use_ability(
            &UnitGroup::new([999]).unwrap(),
            AbilityKind::Breakthrough,
            None,
            false
        )
        .unwrap_err()
        .blocker(),
        &ActionBlocker::ActionCapacity
    );
    assert_eq!(state(&full), before);
}

#[test]
fn formation_orders_preserve_polyline_and_reserve_the_group_atomically() {
    let mut actions = AiActions::with_budget(ActionBudget::new(0, 0, 0, 0));
    let group = UnitGroup::new([3, 2, 3]).unwrap();
    let points = [(100., 200.), (150., 180.), (200., 200.)];
    assert!(actions.formation_move(&group, &[], false, false).is_err());
    assert!(actions
        .formation_move(&group, &[(f32::NAN, 0.)], false, false)
        .is_err());
    assert!(actions.formation_move(&group, &points, true, false).is_ok());
    assert!(actions.move_group(&group, 0., 0., false).is_err());
    let requests = actions.into_requests();
    assert!(
        matches!(requests.as_slice(),[AiActionRequest::FormationMove{units,points: p,attack_move:true,queued:false}] if units==&vec![2,3] && p==&points)
    );
    assert!(
        matches!(crate::action_emitter::emit_request(requests[0].clone()),
        rts_sim::game::command::SimCommand::FormationMove{units,points:p,attack_move:true,queued:false} if units==vec![2,3] && p==points)
    );
}

#[test]
fn formation_geometry_limits_and_capacity_fail_without_reserving_actors() {
    let mut batch = actions(0, 0, 0);
    let group = UnitGroup::new([999]).unwrap();
    let points = (0..rts_protocol::MAX_FORMATION_POINTS)
        .map(|i| (100. + i as f32 * 16., 200.))
        .collect::<Vec<_>>();
    let before = state(&batch);
    let mut oversized = points.clone();
    oversized.push((200., 300.));
    for invalid in [oversized, vec![(100., 200.)], vec![(0., f32::INFINITY)]] {
        assert_eq!(
            batch
                .formation_move(&group, &invalid, false, false)
                .unwrap_err()
                .blocker(),
            &ActionBlocker::InvalidFormation
        );
        assert_eq!(state(&batch), before);
    }
    for id in 0..MAX_ACTIONS_PER_STEP as u32 {
        batch
            .hold_position(&UnitGroup::new([id]).unwrap(), false)
            .unwrap();
    }
    let before = state(&batch);
    assert_eq!(
        batch
            .formation_move(&group, &points, false, true)
            .unwrap_err()
            .blocker(),
        &ActionBlocker::ActionCapacity
    );
    assert_eq!(state(&batch), before);
    let mut available = actions(0, 0, 0);
    available
        .formation_move(&group, &points, false, true)
        .unwrap();
    assert!(matches!(available.into_requests().as_slice(),
        [AiActionRequest::FormationMove { queued: true, points: emitted, .. }]
        if emitted == &points));
}
