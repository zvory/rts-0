use super::*;
use crate::eco::tests::{fixture, frame};
use crate::sdk::actions::AiActionRequest;
use rts_sim::protocol::{AbilityCooldownView, Snapshot, StartPayload};
fn scene(cars: usize) -> (StartPayload, Snapshot, Vec<crate::sdk::AiBaseSite>) {
    let (start, mut s, sites) = fixture();
    let template = s
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == "rifleman")
        .unwrap()
        .clone();
    s.entities
        .retain(|e| e.owner == 1 && e.kind == "resource_depot");
    s.upgrades.push("scout_plane_unlock".into());
    for i in 0..cars {
        let mut e = template.clone();
        e.id = 1000 + i as u32;
        e.kind = "command_car".into();
        e.abilities = vec![AbilityCooldownView {
            ability: "scoutPlane".into(),
            cooldown_left: 0,
            remaining_uses: None,
            available_tick: None,
            lockout_until_tick: None,
            charge_recharge_left: None,
            active_object_id: None,
            autocast_enabled: None,
            expires_in: None,
        }];
        s.entities.push(e);
    }
    (start, s, sites)
}
fn casts(
    recon: &mut Recon,
    start: &StartPayload,
    s: &Snapshot,
    sites: &[crate::sdk::AiBaseSite],
    incoming: Option<(f32, f32)>,
) -> Vec<(u32, (f32, f32))> {
    let f = frame(start, s, sites);
    let mut a = AiActions::for_frame(&f);
    recon.step(&f, &mut a, incoming);
    a.into_requests()
        .into_iter()
        .filter_map(|r| match r {
            AiActionRequest::UseAbility {
                ability: AbilityKind::ScoutPlane,
                units,
                x: Some(x),
                y: Some(y),
                ..
            } => Some((units[0], (x, y))),
            _ => None,
        })
        .collect()
}
#[test]
fn one_car_stays_reserved_but_launches_at_an_incoming_attack() {
    let (start, mut s, sites) = scene(1);
    let mut recon = Recon::default();
    assert!(casts(&mut recon, &start, &s, &sites, None).is_empty());
    let p = (s.entities[0].x + 128., s.entities[0].y + 128.);
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1000, p)]
    );
    s.tick += 9;
    assert!(casts(&mut recon, &start, &s, &sites, Some(p)).is_empty());
}
#[test]
fn spare_cars_scout_distinct_sites_without_spending_the_defensive_reserve() {
    let (start, mut s, sites) = scene(3);
    let mut recon = Recon::default();
    let first = casts(&mut recon, &start, &s, &sites, None);
    assert_eq!(first.len(), 1);
    assert_eq!(first[0].0, 1001);
    s.tick += 9;
    let second = casts(&mut recon, &start, &s, &sites, None);
    assert_eq!(second.len(), 1);
    assert_eq!(second[0].0, 1002);
    assert_ne!(first[0].1, second[0].1);
    s.tick += 9;
    assert!(casts(&mut recon, &start, &s, &sites, None).is_empty());
    let p = (s.entities[0].x + 128., s.entities[0].y + 128.);
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1000, p)]
    );
}
#[test]
fn research_and_cooldown_gate_launches_and_existing_sorties_prevent_duplicates() {
    let (start, mut s, sites) = scene(2);
    let mut recon = Recon::default();
    let p = (s.entities[0].x + 128., s.entities[0].y + 128.);
    s.upgrades.clear();
    assert!(casts(&mut recon, &start, &s, &sites, Some(p)).is_empty());
    s.upgrades.push("scout_plane_unlock".into());
    assert_eq!(casts(&mut recon, &start, &s, &sites, Some(p)).len(), 1);
    let mut plane = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    plane.id = 5000;
    plane.kind = "scout_plane".into();
    s.entities.push(plane);
    s.tick += 9;
    assert!(casts(&mut recon, &start, &s, &sites, Some(p)).is_empty());
    s.tick += u32::from(rts_rules::balance::SCOUT_PLANE_LIFETIME_TICKS);
    assert_eq!(casts(&mut recon, &start, &s, &sites, Some(p)).len(), 1);
}

#[test]
fn native_readiness_gates_do_not_consume_the_reserved_launch() {
    let (start, original, sites) = scene(1);
    let future = original.tick + 9;
    for (name, cooldown, uses, available, lockout) in [
        ("cooldown", 1, None, None, None),
        ("exhausted uses", 0, Some(0), None, None),
        ("availability", 0, None, Some(future), None),
        ("lockout", 0, None, None, Some(future)),
    ] {
        let mut s = original.clone();
        let car = s.entities.iter_mut().find(|e| e.id == 1000).unwrap();
        let ability = &mut car.abilities[0];
        ability.cooldown_left = cooldown;
        ability.remaining_uses = uses;
        ability.available_tick = available;
        ability.lockout_until_tick = lockout;
        let p = (car.x + 128., car.y + 128.);
        let mut recon = Recon::default();
        assert!(
            casts(&mut recon, &start, &s, &sites, Some(p)).is_empty(),
            "{name} must prevent a defensive launch"
        );
        let car = s.entities.iter_mut().find(|e| e.id == 1000).unwrap();
        car.abilities = original
            .entities
            .iter()
            .find(|e| e.id == 1000)
            .unwrap()
            .abilities
            .clone();
        s.tick = future;
        assert_eq!(
            casts(&mut recon, &start, &s, &sites, Some(p)),
            vec![(1000, p)],
            "{name} must not spend the reserve or record a nonexistent flight"
        );
    }
}

#[test]
fn unreachable_defensive_flights_do_not_spend_the_reserve_or_create_phantom_coverage() {
    let (start, mut s, sites) = scene(1);
    let mut recon = Recon::default();
    let p = (
        (start.map.width as f32 - 2.) * start.map.tile_size as f32,
        (start.map.height as f32 - 2.) * start.map.tile_size as f32,
    );
    assert!(casts(&mut recon, &start, &s, &sites, Some(p)).is_empty());
    assert!(recon.launched.is_empty());
    assert!(recon.flights.is_empty());
    let car = s.entities.iter_mut().find(|e| e.id == 1000).unwrap();
    car.x = p.0 - 128.;
    car.y = p.1;
    s.tick += 9;
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1000, p)]
    );
}
#[test]
fn a_nearer_ready_car_can_scout_when_the_other_car_is_out_of_range() {
    let (start, mut s, sites) = scene(2);
    let mut recon = Recon::default();
    let p = (
        (start.map.width as f32 - 2.) * start.map.tile_size as f32,
        (start.map.height as f32 - 2.) * start.map.tile_size as f32,
    );
    let car = s.entities.iter_mut().find(|e| e.id == 1001).unwrap();
    car.x = p.0 - 128.;
    car.y = p.1;
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1001, p)]
    );
    assert!(!recon.launched.contains_key(&1000));
}

#[test]
fn strategy_uses_current_incidents_before_spending_scouting_launches() {
    let (start, mut s, sites) = scene(2);
    let depot = s
        .entities
        .iter()
        .find(|e| e.kind == "resource_depot")
        .unwrap();
    let attack = (depot.x + 256., depot.y);
    let mut enemy = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    enemy.id = 9000;
    enemy.owner = 2;
    enemy.kind = "tank".into();
    enemy.abilities.clear();
    enemy.x = attack.0;
    enemy.y = attack.1;
    s.entities.push(enemy);
    let mut eco = crate::eco::EcoStrategy::default();
    let step = |eco: &mut crate::eco::EcoStrategy, s: &Snapshot| {
        let f = frame(&start, s, &sites);
        let mut a = AiActions::for_frame(&f);
        crate::sdk::AiStrategy::step(eco, &f, &mut a);
        a.into_requests()
            .into_iter()
            .filter_map(|r| match r {
                AiActionRequest::UseAbility {
                    ability: AbilityKind::ScoutPlane,
                    units,
                    x: Some(x),
                    y: Some(y),
                    ..
                } => Some((units[0], (x, y))),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(
        step(&mut eco, &s),
        vec![(1000, attack)],
        "a first-frame attack must take priority over a routine sortie"
    );
    // At the next ready opportunity, current clearance must replace the old incident
    // before scouting. Otherwise the reserve is spent on an already cleared attack.
    s.entities.retain(|e| e.id != 9000);
    s.visible_tiles.fill(1);
    s.tick += u32::from(rts_rules::balance::SCOUT_PLANE_LIFETIME_TICKS);
    let orders = step(&mut eco, &s);
    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].0, 1001);
    assert_ne!(orders[0].1, attack);
}

#[test]
fn same_frame_clearance_resumes_spare_scouting_without_waiting_for_contact_expiry() {
    let (start, mut s, sites) = scene(3);
    let depot = s
        .entities
        .iter()
        .find(|e| e.kind == "resource_depot")
        .unwrap();
    let attack = (depot.x + 256., depot.y);
    let mut enemy = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    enemy.id = 9000;
    enemy.owner = 2;
    enemy.kind = "tank".into();
    enemy.abilities.clear();
    enemy.x = attack.0;
    enemy.y = attack.1;
    s.entities.push(enemy);
    let mut eco = crate::eco::EcoStrategy::default();
    let step = |eco: &mut crate::eco::EcoStrategy, s: &Snapshot| {
        let f = frame(&start, s, &sites);
        let mut a = AiActions::for_frame(&f);
        crate::sdk::AiStrategy::step(eco, &f, &mut a);
        a.into_requests()
            .into_iter()
            .filter_map(|r| match r {
                AiActionRequest::UseAbility {
                    ability: AbilityKind::ScoutPlane,
                    units,
                    x: Some(x),
                    y: Some(y),
                    ..
                } => Some((units[0], (x, y))),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(step(&mut eco, &s), vec![(1000, attack)]);
    s.entities.retain(|e| e.id != 9000);
    s.visible_tiles.fill(1);
    s.tick += 9;
    let orders = step(&mut eco, &s);
    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].0, 1002);
    assert_ne!(orders[0].1, attack);
}

#[test]
fn a_lost_plane_releases_coverage_for_a_replacement_defensive_sortie() {
    let (start, mut s, sites) = scene(2);
    let mut recon = Recon::default();
    let p = (s.entities[0].x + 128., s.entities[0].y + 128.);
    assert_eq!(casts(&mut recon, &start, &s, &sites, Some(p)).len(), 1);
    let mut plane = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    plane.id = 5000;
    plane.kind = "scout_plane".into();
    s.entities.push(plane);
    s.tick += 9;
    assert!(casts(&mut recon, &start, &s, &sites, Some(p)).is_empty());
    s.entities.retain(|e| e.id != 5000);
    s.tick += 9;
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1001, p)]
    );
}

#[test]
fn a_failed_launch_does_not_adopt_an_existing_unrelated_plane() {
    let (start, mut s, sites) = scene(2);
    let mut plane = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    plane.id = 5000;
    plane.kind = "scout_plane".into();
    s.entities.push(plane);
    let mut recon = Recon::default();
    let p = (s.entities[0].x + 128., s.entities[0].y + 128.);
    assert_eq!(casts(&mut recon, &start, &s, &sites, Some(p)).len(), 1);
    s.tick += 9;
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, Some(p)),
        vec![(1001, p)]
    );
}

#[test]
fn offensive_scout_priorities_use_exact_base_destinations() {
    let (start, s, sites) = scene(3);
    let target = sites
        .iter()
        .find(|b| b.id == AiBaseSiteId::Start(2))
        .unwrap()
        .clone();
    let mut recon = Recon::default();
    recon.prioritize(&[target.clone()]);
    assert_eq!(
        casts(&mut recon, &start, &s, &sites, None),
        vec![(1001, target.position)]
    );
}
