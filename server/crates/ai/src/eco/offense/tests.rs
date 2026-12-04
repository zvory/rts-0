use super::*;
use crate::eco::tests::{fixture, frame};
use crate::sdk::actions::AiActionRequest;
use rts_sim::protocol::{EntityView, Snapshot, StartPayload};
fn scene() -> (StartPayload, Snapshot, Vec<crate::sdk::AiBaseSite>) {
    let (mut start, mut s, sites) = fixture();
    start.map.terrain.fill(0);
    start.map.unwalkable_tiles.clear();
    start.map.no_vehicle_tiles.clear();
    start.map.doodads.clear();
    start.map.resources.clear();
    let sample = s
        .entities
        .iter()
        .find(|e| e.kind == "rifleman" && e.owner == 1)
        .unwrap()
        .clone();
    s.entities
        .retain(|e| e.kind == "resource_depot" && e.owner == 1);
    for id in 1000..1015 {
        let mut e = sample.clone();
        e.id = id;
        e.kind = if id < 1010 { "machine_gunner" } else { "tank" }.into();
        e.hp = 100;
        e.max_hp = 100;
        e.x = 1000. + (id - 1000) as f32 * 64.;
        e.y = 600.;
        e.state = "idle".into();
        s.entities.push(e);
    }
    s.supply_cap = 300;
    s.supply_used = 300;
    s.visible_tiles = vec![1; (start.map.width * start.map.height) as usize];
    (start, s, sites)
}
fn step(
    off: &mut EcoOffense,
    start: &StartPayload,
    s: &Snapshot,
    sites: &[crate::sdk::AiBaseSite],
    mut claims: Claims,
) -> Vec<AiActionRequest> {
    let f = frame(start, s, sites);
    off.claim(&f, &mut claims);
    let mut a = AiActions::for_frame(&f);
    off.step(&f, &mut a, &claims);
    a.into_requests()
}
fn arm(off: &mut EcoOffense, f: &AiFrame) {
    let counts = BTreeMap::from([(2, BTreeMap::from([(EntityKind::Rifleman, 15)]))]);
    let price = AiRulebook::for_frame(f)
        .unwrap()
        .cost(EntityKind::Rifleman)
        .unwrap();
    let f = f
        .clone()
        .with_losses(&counts)
        .with_lifetime_mined(crate::sdk::AiResourceTotals {
            steel: (price.steel + price.oil) * 100,
            oil: 0,
        });
    let q = WorldQueries::new(&f);
    let targets = (1..=f.base_sites().len() / 2)
        .rev()
        .filter_map(|rank| q.base(2, rank).map(|b| b.site.id))
        .collect::<Vec<_>>();
    off.observe(&f, &targets);
}
#[test]
fn fifteen_percent_latches_and_keeps_the_scouted_target_order() {
    let (start, mut s, sites) = scene();
    s.supply_used = 100;
    let plain = frame(&start, &s, &sites);
    let price = AiRulebook::for_frame(&plain)
        .unwrap()
        .cost(EntityKind::Rifleman)
        .unwrap();
    let q = WorldQueries::new(&plain);
    let targets = [
        q.base(2, 4).unwrap().site.id,
        q.base(2, 2).unwrap().site.id,
        AiBaseSiteId::Start(2),
    ];
    let mut off = EcoOffense::default();
    for count in [14, 15] {
        let f = plain
            .clone()
            .with_lifetime_mined(crate::sdk::AiResourceTotals {
                steel: (price.steel + price.oil) * 100,
                oil: 0,
            })
            .with_losses(&BTreeMap::from([(
                2,
                BTreeMap::from([(EntityKind::Rifleman, count)]),
            )]));
        off.observe(&f, &targets);
        assert_eq!(off.activated, count == 15);
    }
    assert_eq!(off.targets, targets);
    off.observe(&plain, &[]);
    assert!(off.activated);
    assert_eq!(off.targets, targets);
}
#[test]
fn max_supply_or_zero_lifetime_cannot_trigger_the_loss_threshold() {
    let (start, s, sites) = scene();
    let f = frame(&start, &s, &sites);
    let mut off = EcoOffense::default();
    off.observe(&f, &[AiBaseSiteId::Start(2)]);
    assert!(!off.activated);
    let f = f.with_losses(&BTreeMap::from([(
        2,
        BTreeMap::from([(EntityKind::Tank, 10)]),
    )]));
    off.observe(&f, &[AiBaseSiteId::Start(2)]);
    assert!(!off.activated);
}
#[test]
fn trigger_waits_for_scouting_without_losing_its_latch() {
    let (start, s, sites) = scene();
    let f = frame(&start, &s, &sites)
        .with_lifetime_mined(crate::sdk::AiResourceTotals {
            steel: 1000,
            oil: 0,
        })
        .with_losses(&BTreeMap::from([(
            2,
            BTreeMap::from([(EntityKind::Tank, 10)]),
        )]));
    let mut off = EcoOffense::default();
    off.observe(&f, &[]);
    assert!(off.activated);
    assert!(!off.has_targets());
    off.observe(&f, &[AiBaseSiteId::Start(2)]);
    assert!(off.has_targets());
}
#[test]
fn base_clear_requires_observation_and_removes_enemy_buildings_before_restaging() {
    let (start, mut s, sites) = scene();
    let mut off = EcoOffense::default();
    arm(&mut off, &frame(&start, &s, &sites));
    let target = off.target(&frame(&start, &s, &sites)).unwrap();
    off.launched.insert(1000);
    let e = s.entities.iter_mut().find(|e| e.id == 1000).unwrap();
    e.x = target.0;
    e.y = target.1;
    s.visible_tiles.fill(0);
    assert!(!off.clear(&frame(&start, &s, &sites), target));
    s.visible_tiles.fill(1);
    let mut depot: EntityView = s
        .entities
        .iter()
        .find(|e| e.kind == "resource_depot")
        .unwrap()
        .clone();
    depot.id = 9999;
    depot.owner = 2;
    depot.x = target.0;
    depot.y = target.1;
    s.entities.push(depot);
    assert!(!off.clear(&frame(&start, &s, &sites), target));
    s.entities.retain(|e| e.id != 9999);
    assert!(off.clear(&frame(&start, &s, &sites), target));
    step(&mut off, &start, &s, &sites, Claims::default());
    assert_eq!(off.index, 1);
    assert!(off.launched.is_empty());
}
#[test]
fn outbound_troops_yield_to_micro_without_receiving_reserve_or_post_orders() {
    let (start, s, sites) = scene();
    let f = frame(&start, &s, &sites);
    let mut off = EcoOffense::default();
    arm(&mut off, &f);
    let mut defense = crate::eco::tactics::DefenseAssignments::default();
    let owned = crate::eco::owned_sites(&f);
    let guards = defense.prepare_sentries(&f, &owned);
    let mut claims = Claims::default();
    claims.claim(Role::Sentry, guards.iter().copied());
    off.claim(&f, &mut claims);
    let mut planner = crate::sdk::DefensePlanner::new();
    let mut a = AiActions::for_frame(&f);
    defense.step_claimed(&f, &mut a, &mut planner, &owned, &mut claims);
    assert_eq!(claims.ids_outranking(Role::Offense), guards);
    assert!(a.into_requests().iter().all(|r| match r {
        AiActionRequest::Move { units, .. } | AiActionRequest::HoldPosition { units, .. } =>
            units.iter().all(|id| guards.contains(id)),
        _ => false,
    }));
    let mut a = AiActions::for_frame(&f);
    off.step(&f, &mut a, &claims);
    assert!(!a.is_empty());
}

#[test]
fn new_tanks_get_staging_orders_after_infantry_fills_the_center() {
    let (start, mut s, sites) = scene();
    let mut off = EcoOffense::default();
    arm(&mut off, &frame(&start, &s, &sites));
    step(&mut off, &start, &s, &sites, Claims::default());
    let template = s.entities.iter().find(|e| e.id == 1010).unwrap().clone();
    for id in 2000..2006 {
        let mut e = template.clone();
        e.id = id;
        s.entities.push(e);
    }
    s.tick += 90;
    let orders = step(&mut off, &start, &s, &sites, Claims::default());
    for id in 2000..2006 {
        assert!(
            off.slots.contains_key(&id),
            "new Tank {id} has no staging slot"
        );
        assert!(
            orders
                .iter()
                .any(|r| matches!(r, AiActionRequest::Move {units,..} if units.contains(&id))),
            "new Tank {id} has no movement order"
        );
    }
}

/// Single-Tank Move orders: the rally line's slot assignments.
fn tank_moves(orders: &[AiActionRequest], s: &Snapshot) -> BTreeMap<u32, Point> {
    let tank = |id: u32| s.entities.iter().any(|e| e.id == id && e.kind == "tank");
    orders
        .iter()
        .filter_map(|r| match r {
            AiActionRequest::Move {
                units,
                x,
                y,
                queued: false,
            } if units.len() == 1 && tank(units[0]) => Some((units[0], (*x, *y))),
            _ => None,
        })
        .collect()
}
/// Puts the cohort's infantry on their staging posts and its Tanks on their rally slots.
fn obey(off: &EcoOffense, s: &mut Snapshot, tanks: &BTreeMap<u32, Point>) {
    for e in &mut s.entities {
        if let Some(p) = off.slots.get(&e.id).or_else(|| tanks.get(&e.id)) {
            (e.x, e.y) = *p;
        }
    }
}
fn face(s: &mut Snapshot, ids: &[u32], at: Point) {
    for e in s.entities.iter_mut().filter(|e| ids.contains(&e.id)) {
        e.facing = Some((at.1 - e.y).det_atan2(at.0 - e.x));
    }
}
#[test]
fn tank_wave_forms_a_rally_line_35_tiles_short_and_new_production_does_not_join_it() {
    let (start, mut s, sites) = scene();
    let mut off = EcoOffense::default();
    arm(&mut off, &frame(&start, &s, &sites));
    let orders = step(&mut off, &start, &s, &sites, Claims::default());
    let target = off.target(&frame(&start, &s, &sites)).unwrap();
    assert!(off.launched.is_empty());
    assert_eq!(off.cohort.len(), 15);
    // Tanks take rally slots; only the ten infantry take staging posts behind them.
    let tanks = tank_moves(&orders, &s);
    assert_eq!(tanks.len(), 5, "{orders:?}");
    assert_eq!(off.slots.len(), 10);
    let (rally, forward) = off.rally.as_ref().and_then(RallyLine::anchor).unwrap();
    assert!(
        (distance(rally, target) / 32. - 35.).abs() < 1.5,
        "rally {rally:?} target {target:?}"
    );
    for p in off.slots.values() {
        let ahead = (p.0 - rally.0) * forward.0 + (p.1 - rally.1) * forward.1;
        assert!(
            ahead < -32.,
            "infantry post {p:?} is not behind the Tank line"
        );
    }
    let mut new = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    new.id = 2000;
    s.entities.push(new);
    obey(&off, &mut s, &tanks);
    s.tick += 9;
    let orders = step(&mut off, &start, &s, &sites, Claims::default());
    assert_eq!(
        orders
            .iter()
            .filter(|r| matches!(r, AiActionRequest::PointTanks { .. }))
            .count(),
        5,
        "{orders:?}"
    );
    assert!(off.launched.is_empty());
    let ids = tanks.keys().copied().collect::<Vec<_>>();
    face(&mut s, &ids, target);
    s.tick += 9;
    let orders = step(&mut off, &start, &s, &sites, Claims::default());
    let lanes = orders
        .iter()
        .filter(|r| matches!(r, AiActionRequest::AttackMove { units, .. } if units.len() == 1 && ids.contains(&units[0])))
        .count();
    assert_eq!(lanes, 5, "each Tank advances in its own lane: {orders:?}");
    let infantry = orders
        .iter()
        .filter_map(|r| match r {
            AiActionRequest::FormationMove {
                units,
                attack_move: true,
                ..
            } => Some(units.iter().copied()),
            _ => None,
        })
        .flatten()
        .collect::<BTreeSet<_>>();
    assert_eq!(infantry.len(), 10);
    assert!(!infantry.contains(&2000));
    assert!(off.cohort.is_empty());
    // Home defense borrows a launched unit, then releases it while it is still moving.
    s.tick += 9;
    s.entities.iter_mut().find(|e| e.id == 1000).unwrap().state = "move".into();
    let orders = step(&mut off, &start, &s, &sites, {
        let mut claims = Claims::default();
        claims.release([1000]);
        claims
    });
    assert!(orders
        .iter()
        .any(|r| matches!(r,AiActionRequest::FormationMove{units,attack_move:true,..}if units.contains(&1000))));
}
#[test]
fn armored_wave_launches_on_the_rally_gates_without_waiting_for_infantry() {
    let (start, mut s, sites) = scene();
    let mut off = EcoOffense::default();
    arm(&mut off, &frame(&start, &s, &sites));
    let orders = step(&mut off, &start, &s, &sites, Claims::default());
    let target = off.target(&frame(&start, &s, &sites)).unwrap();
    let mut tanks = tank_moves(&orders, &s);
    // Four of five Tanks reach the line (80%); one straggler and all infantry stay home.
    let straggler = *tanks.keys().next().unwrap();
    tanks.remove(&straggler);
    for e in &mut s.entities {
        if let Some(p) = tanks.get(&e.id) {
            (e.x, e.y) = *p;
        }
    }
    s.tick += 9;
    step(&mut off, &start, &s, &sites, Claims::default());
    assert!(off.launched.is_empty(), "pointing comes before the launch");
    let ids = tanks.keys().copied().collect::<Vec<_>>();
    face(&mut s, &ids, target);
    // Ongoing production must not join the frozen wave.
    let mut late = s.entities.iter().find(|e| e.id == 1010).unwrap().clone();
    late.id = 3000;
    s.entities.push(late);
    s.tick += 9;
    step(&mut off, &start, &s, &sites, Claims::default());
    for id in (1000..1015).collect::<Vec<_>>() {
        assert!(
            off.launched.contains(&id),
            "{id} did not launch with the wave"
        );
    }
    assert!(!off.launched.contains(&3000));
}
#[test]
fn attacking_tag_requires_an_accepted_launch_not_just_activation_or_staging() {
    let (start, mut s, sites) = scene();
    let mut off = EcoOffense::default();
    let f = frame(&start, &s, &sites);
    arm(&mut off, &f);
    assert!(off.activated());
    let target = off.target(&f).unwrap();
    let mut claims = Claims::default();
    off.claim(&f, &mut claims);
    let mut actions = AiActions::for_frame(&f);
    off.step(&f, &mut actions, &claims);
    assert!(!actions.take_chat_tags().contains(&AiChatTag::Attacking));
    let tanks = tank_moves(&actions.into_requests(), &s);
    obey(&off, &mut s, &tanks);
    for tick in 0..2 {
        s.tick += 9;
        if tick == 1 {
            face(&mut s, &tanks.keys().copied().collect::<Vec<_>>(), target);
        }
        let f = frame(&start, &s, &sites);
        let mut actions = AiActions::for_frame(&f);
        off.step(&f, &mut actions, &claims);
        let tags = actions.take_chat_tags();
        if tick == 0 {
            assert!(
                !tags.contains(&AiChatTag::Attacking),
                "pointing is not attacking"
            );
        } else {
            assert!(tags.contains(&AiChatTag::Attacking));
            assert!(actions
                .into_requests()
                .iter()
                .any(|a| matches!(a, AiActionRequest::AttackMove { .. })));
        }
    }
}
