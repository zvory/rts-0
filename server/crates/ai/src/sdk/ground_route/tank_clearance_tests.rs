use super::tests::{fixture, frame};
use super::*;
use rts_sim::protocol::{MapTile, Snapshot, StartPayload};
fn scene() -> (StartPayload, Snapshot) {
    let (mut start, mut s) = fixture();
    start.map.width = 64;
    start.map.height = 48;
    start.map.terrain = vec![0; 64 * 48];
    start.map.unwalkable_tiles.clear();
    start.map.no_vehicle_tiles.clear();
    start.map.resources.clear();
    start.map.doodads.clear();
    s.entities.clear();
    (start, s)
}
#[test]
fn tank_transit_waypoints_stay_three_tiles_clear_of_a_water_corner() {
    let (mut start, s) = scene();
    for y in 20..27 {
        for x in 20..25 {
            start.map.terrain[(y * 64 + x) as usize] = 2;
        }
    }
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let a = q.world_point(10.5 * 32., 23.5 * 32.).unwrap();
    let b = q.world_point(34.5 * 32., 23.5 * 32.).unwrap();
    let route = q.ground_route(a, b, EntityKind::Tank).unwrap();
    assert_eq!(route.first(), Some(&a));
    assert_eq!(route.last(), Some(&b));
    for p in &route {
        let x = p.x().clamp(20. * 32., 25. * 32.);
        let y = p.y().clamp(20. * 32., 27. * 32.);
        let dx = p.x() - x;
        let dy = p.y() - y;
        assert!(
            dx * dx + dy * dy >= 96. * 96.,
            "water corner squeezed {p:?}"
        );
    }
}
#[test]
fn a_long_narrow_transit_lane_has_no_body_width_fallback() {
    let (mut start, s) = scene();
    for x in 0..64 {
        for y in [16, 21] {
            start.map.unwalkable_tiles.push(MapTile { x, y });
        }
    }
    // Join the lane to the map edge so it cannot be bypassed around either wall.
    for y in 0..48 {
        if !(17..21).contains(&y) {
            start.map.unwalkable_tiles.push(MapTile { x: 12, y });
            start.map.unwalkable_tiles.push(MapTile { x: 51, y });
        }
    }
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let a = q.world_point(18.5 * 32., 18.5 * 32.).unwrap();
    let b = q.world_point(45.5 * 32., 18.5 * 32.).unwrap();
    assert!(q.ground_route(a, b, EntityKind::Tank).is_none());
    assert!(q.ground_reachability(a, EntityKind::Tank).is_none());
    assert!(q.ground_route(a, b, EntityKind::Rifleman).is_some());
}
#[test]
fn works_cluster_spawn_can_attach_to_wide_transit_and_keep_reachability() {
    let (mut start, mut s, specimen) = super::tests::layout_fixture();
    start.map.width = 64;
    start.map.height = 48;
    start.map.terrain = vec![0; 64 * 48];
    start.map.unwalkable_tiles.clear();
    start.map.no_vehicle_tiles.clear();
    start.map.resources.clear();
    start.map.doodads.clear();
    s.entities.clear();
    for (kind, x, y) in [
        (EntityKind::ResourceDepot, 21, 7),
        (EntityKind::Barracks, 14, 2),
        (EntityKind::Barracks, 29, 2),
        (EntityKind::Barracks, 34, 9),
        (EntityKind::TrainingCentre, 14, 7),
        (EntityKind::EngineeringComplex, 14, 13),
        (EntityKind::Factory, 28, 12),
        (EntityKind::Factory, 35, 3),
        (EntityKind::Factory, 43, 4),
    ] {
        super::tests::add_building(&mut s, &specimen, kind, x, y);
    }
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let source = q.world_point(40.5 * 32., 5.5 * 32.).unwrap();
    let goal = q.world_point(55.5 * 32., 20.5 * 32.).unwrap();
    assert!(q.ground_route(source, goal, EntityKind::Tank).is_some());
    assert!(q
        .ground_reachability(source, EntityKind::Tank)
        .unwrap()
        .contains(goal));
}

#[test]
fn classic_authored_base_connectivity_with_strict_tank_transit() {
    use rts_sim::game::{Game, PlayerInit};
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: format!("P{id}"),
        color: "#ffffff".into(),
        is_ai: true,
    });
    let map = rts_sim::game::map::Map::load_for_players("Classic", &[(1, 1), (2, 2)], 7).unwrap();
    let game = Game::new_with_random_ai_profiles_and_map(&players, 7, map);
    let start = game.start_payload();
    let mut s = game.snapshot_for(1);
    s.entities.clear();
    let mut cache = crate::ai_core::map_analysis::AiStaticMapContextCache::default();
    let sites = cache.get_or_analyze(&start).base_sites().to_vec();
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let home = sites
        .iter()
        .find(|site| site.id == crate::sdk::AiBaseSiteId::Start(1))
        .unwrap()
        .position;
    let from = q.world_point(home.0, home.1).unwrap();
    let mut reachable = 0;
    for site in &sites {
        let goal = q.world_point(site.position.0, site.position.1).unwrap();
        let ok = q.ground_route(from, goal, EntityKind::Tank).is_some();
        eprintln!(
            "Classic strict Tank {:?} at {:?}: {}",
            site.id,
            site.position,
            if ok { "reachable" } else { "UNREACHABLE" }
        );
        reachable += usize::from(ok);
    }
    eprintln!(
        "Classic strict Tank connectivity: {reachable}/{} bases",
        sites.len()
    );
    assert!(
        reachable > 0,
        "at least the main's open transit component must remain usable"
    );
}

/// Real industrial layout captured from the previous Classic replay at tick17000.
#[test]
fn captured_classic_works_egress_uses_connected_bounded_campus_entries() {
    use rts_sim::game::{Game, PlayerInit};
    let captured: serde_json::Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../test-fixtures/eco-classic-tick17000-buildings.json"
    )))
    .unwrap();
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: format!("P{id}"),
        color: "#ffffff".into(),
        is_ai: true,
    });
    let map = rts_sim::game::map::Map::load_for_players("Classic", &[(1, 1), (2, 2)], 7).unwrap();
    let game = Game::new_with_random_ai_profiles_and_map(&players, 7, map);
    let start = game.start_payload();
    let mut s = game.snapshot_full_for(1);
    let specimen = s
        .entities
        .iter()
        .find(|e| e.kind == "resource_depot")
        .unwrap()
        .clone();
    s.entities.clear();
    for b in captured["buildings"].as_array().unwrap() {
        let mut e = specimen.clone();
        e.id = b["id"].as_u64().unwrap() as u32;
        e.owner = b["owner"].as_u64().unwrap() as u32;
        e.kind = b["kind"].as_str().unwrap().into();
        e.x = b["x"].as_f64().unwrap() as f32;
        e.y = b["y"].as_f64().unwrap() as f32;
        s.entities.push(e);
    }
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let body = RouteGrid::new(&q, EntityKind::Tank).unwrap();
    let wide = RouteGrid::new_tank_transit(&q).unwrap();
    let labels = wide.transit_labels();
    let target = q.world_point(1520., 2288.).unwrap();
    let field = q.ground_reachability(target, EntityKind::Tank).unwrap();
    for works in s
        .entities
        .iter()
        .filter(|e| e.owner == 1 && e.kind == "factory")
    {
        let mut legal = 0;
        let mut reachable = 0;
        for y in -8..=8 {
            for x in -8..=8 {
                let p = (works.x + x as f32 * 16., works.y + y as f32 * 16.);
                let Some(i) = body.world_index(p) else {
                    continue;
                };
                if !body.walk[i] {
                    continue;
                }
                legal += 1;
                let from = q.world_point(p.0, p.1).unwrap();
                let yes = field.contains(from);
                // Reachability and actual route construction agree for every sampled egress.
                let entries = body.tank_attachments(i, &wide, &labels);
                let target_entries = body.tank_attachments(
                    body.world_index(target.as_tuple()).unwrap(),
                    &wide,
                    &labels,
                );
                let route_exists = entries.keys().any(|c| target_entries.contains_key(c));
                assert_eq!(yes, route_exists, "Works{} sample{p:?}", works.id);
                if yes {
                    reachable += 1;
                }
            }
        }
        eprintln!(
            "Captured Works{}: {reachable}/{legal} legal local egress samples connect",
            works.id
        );
        assert!(reachable > 0, "Works{} must have usable egress", works.id);
    }
    // Specific formerly greedy/wrong-component or overly short-apron failures.
    for p in [(832., 304.), (944., 560.), (1296., 48.), (1312., 48.)] {
        let from = q.world_point(p.0, p.1).unwrap();
        assert!(field.contains(from), "captured egress{p:?}");
        assert!(
            q.ground_route(from, target, EntityKind::Tank).is_some(),
            "captured route{p:?}"
        );
    }
}

#[test]
fn transit_clear_endpoints_cannot_bridge_components_through_endpoint_aprons() {
    let (mut start, s) = scene();
    for y in 0..48 {
        if !(22..26).contains(&y) {
            for x in 31..33 {
                start.map.terrain[(y * 64 + x) as usize] = 2;
            }
        }
    }
    let f = frame(&start, &s);
    let q = WorldQueries::new(&f);
    let a = q.world_point(26.5 * 32., 23.5 * 32.).unwrap();
    let b = q.world_point(38.5 * 32., 23.5 * 32.).unwrap();
    let body = RouteGrid::new(&q, EntityKind::Tank).unwrap();
    assert!(body
        .search(
            body.world_index(a.as_tuple()).unwrap(),
            &BTreeSet::from([body.world_index(b.as_tuple()).unwrap()])
        )
        .is_some());
    assert!(q.ground_route(a, b, EntityKind::Tank).is_none());
    assert!(!q
        .ground_reachability(a, EntityKind::Tank)
        .unwrap()
        .contains(b));
}
