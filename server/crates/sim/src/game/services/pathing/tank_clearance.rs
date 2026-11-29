//! Strict Tank transit with bounded body-clear endpoint attachments.
use super::*;
use crate::game::pathfinding::Passability;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

pub(super) fn production_campus(
    occupancy: &Occupancy,
) -> Vec<rts_rules::navigation::NavigationRect> {
    let ts = config::TILE_SIZE as f32;
    let buildings: Vec<_> = occupancy
        .path_graph_topology()
        .iter()
        .filter_map(|&(_, kind, x, y)| {
            if crate::game::entity::static_blocker_class(kind)
                == crate::game::entity::StaticBlockerClass::None
            {
                return None;
            }
            let stats = rts_rules::balance::building_stats(kind)?;
            let tx = (f32::from_bits(x) / ts).floor() as i32 - stats.foot_w as i32 / 2;
            let ty = (f32::from_bits(y) / ts).floor() as i32 - stats.foot_h as i32 / 2;
            Some((
                kind == EntityKind::Factory,
                (
                    tx as f32 * ts,
                    ty as f32 * ts,
                    (tx + stats.foot_w as i32) as f32 * ts,
                    (ty + stats.foot_h as i32) as f32 * ts,
                ),
            ))
        })
        .collect();
    rts_rules::navigation::production_campus_rects(&buildings, ts)
}

pub(super) fn find_path<P: Passability, W: Passability>(
    body: &P,
    wide: &W,
    req: &PathRequest,
    budget: usize,
    scratch: &mut pathfinding::SearchScratch,
    campus: &[rts_rules::navigation::NavigationRect],
) -> (Vec<(i32, i32)>, usize, bool) {
    let labels = component_labels(wide);
    let entries = attachments(body, wide, req.start, &labels, campus);
    let exits = attachments(body, wide, req.goal, &labels, campus);
    let Some((_, entry, exit)) = entries
        .iter()
        .filter_map(|(label, entry)| {
            let exit = exits.get(label)?;
            let a = *entry.last()?;
            let b = *exit.last()?;
            Some((
                entry.len()
                    + exit.len()
                    + (a.0 - b.0).unsigned_abs() as usize
                    + (a.1 - b.1).unsigned_abs() as usize,
                entry,
                exit,
            ))
        })
        .min_by_key(|(score, _, _)| *score)
    else {
        return (Vec::new(), 0, false);
    };
    let (Some(&start), Some(&goal)) = (entry.last(), exit.last()) else {
        return (Vec::new(), 0, false);
    };
    let (middle, expanded, exhausted) = pathfinding::find_path_with_initial_direction(
        wide,
        start,
        goal,
        budget,
        req.route_shape.turn_penalty(),
        req.initial_direction,
        scratch,
    );
    if start != goal && middle.last() != Some(&goal) {
        return (Vec::new(), expanded, exhausted);
    }
    let mut path = entry.clone();
    path.extend(middle);
    path.extend(exit.iter().rev().skip(1).copied());
    if path.first() == Some(&req.start) {
        path.remove(0);
    }
    (path, expanded, exhausted)
}
const DIRECTIONS: [(i32, i32); 8] = [
    (-1, 0),
    (1, 0),
    (0, -1),
    (0, 1),
    (-1, -1),
    (-1, 1),
    (1, -1),
    (1, 1),
];
fn index<P: Passability>(pass: &P, p: (i32, i32)) -> Option<usize> {
    let (w, h) = pass.dimensions();
    if p.0 < 0 || p.1 < 0 || p.0 as u32 >= w || p.1 as u32 >= h {
        return None;
    }
    Some(p.1 as usize * w as usize + p.0 as usize)
}
fn label<P: Passability>(pass: &P, labels: &[usize], p: (i32, i32)) -> Option<usize> {
    index(pass, p)
        .and_then(|i| labels.get(i))
        .copied()
        .filter(|&c| c != usize::MAX)
}
fn component_labels<P: Passability>(wide: &P) -> Vec<usize> {
    let (w, h) = wide.dimensions();
    let mut labels = vec![usize::MAX; (w as usize).saturating_mul(h as usize)];
    let mut count = 0;
    for y in 0..h as i32 {
        for x in 0..w as i32 {
            let i = y as usize * w as usize + x as usize;
            if labels[i] != usize::MAX || !wide.passable(x, y) {
                continue;
            }
            labels[i] = count;
            let mut queue = std::collections::VecDeque::from([(x, y)]);
            while let Some(p) = queue.pop_front() {
                for (dx, dy) in DIRECTIONS {
                    let q = (p.0 + dx, p.1 + dy);
                    let Some(j) = index(wide, q) else { continue };
                    if labels[j] == usize::MAX
                        && wide
                            .edge_extra_cost(
                                p.0,
                                p.1,
                                dx,
                                dy,
                                if dx != 0 && dy != 0 { 14 } else { 10 },
                            )
                            .is_some()
                    {
                        labels[j] = count;
                        queue.push_back(q);
                    }
                }
            }
            count += 1;
        }
    }
    labels
}
fn attachments<P: Passability, W: Passability>(
    body: &P,
    wide: &W,
    start: (i32, i32),
    labels: &[usize],
    campus: &[rts_rules::navigation::NavigationRect],
) -> BTreeMap<usize, Vec<(i32, i32)>> {
    let mut result = BTreeMap::new();
    if !body.passable(start.0, start.1) {
        return result;
    }
    if let Some(c) = label(wide, labels, start) {
        result.insert(c, vec![start]);
        return result;
    }
    collect_attachments(body, wide, start, labels, None, &mut result);
    if in_campus(start, campus) {
        collect_attachments(body, wide, start, labels, Some(campus), &mut result);
    }
    result
}
fn in_campus(p: (i32, i32), campus: &[rts_rules::navigation::NavigationRect]) -> bool {
    let ts = config::TILE_SIZE as f32;
    rts_rules::navigation::point_in_production_campus(
        ((p.0 as f32 + 0.5) * ts, (p.1 as f32 + 0.5) * ts),
        campus,
    )
}
fn collect_attachments<P: Passability, W: Passability>(
    body: &P,
    wide: &W,
    start: (i32, i32),
    labels: &[usize],
    campus: Option<&[rts_rules::navigation::NavigationRect]>,
    out: &mut BTreeMap<usize, Vec<(i32, i32)>>,
) {
    let limit = if campus.is_some() {
        rts_rules::navigation::TANK_PRODUCTION_EGRESS_TILES
    } else {
        rts_rules::navigation::TANK_ENDPOINT_APRON_TILES
    } * 10;
    let mut open = BinaryHeap::from([Reverse((0u32, start))]);
    let mut costs = BTreeMap::from([(start, 0u32)]);
    let mut parent = BTreeMap::new();
    while let Some(Reverse((cost, p))) = open.pop() {
        if costs.get(&p) != Some(&cost) {
            continue;
        }
        if let Some(c) = label(wide, labels, p) {
            let mut path = vec![p];
            let mut cursor = p;
            while cursor != start {
                let Some(&q) = parent.get(&cursor) else {
                    return;
                };
                cursor = q;
                path.push(cursor);
            }
            path.reverse();
            if out.get(&c).is_none_or(|old| old.len() > path.len()) {
                out.insert(c, path);
            }
            continue;
        }
        for (dx, dy) in DIRECTIONS {
            let q = (p.0 + dx, p.1 + dy);
            if campus.is_some_and(|area| !in_campus(q, area)) {
                continue;
            }
            let step = if dx != 0 && dy != 0 { 14 } else { 10 };
            if body.edge_extra_cost(p.0, p.1, dx, dy, step).is_none() {
                continue;
            }
            let next = cost + step;
            if next <= limit && costs.get(&q).is_none_or(|&old| old > next) {
                costs.insert(q, next);
                parent.insert(q, p);
                open.push(Reverse((next, q)));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::entity::EntityStore;
    use crate::game::services::occupancy::footprint_center;
    use crate::protocol::terrain;
    fn map() -> Map {
        Map {
            width: 64,
            height: 48,
            terrain: vec![terrain::GRASS; 64 * 48],
            elevation: vec![0; 64 * 48],
            ..Default::default()
        }
    }
    fn request(
        service: &mut PathingService,
        map: &Map,
        entities: &EntityStore,
        a: (i32, i32),
        b: (i32, i32),
    ) -> Vec<(i32, i32)> {
        let occ = Occupancy::build(map, entities);
        service.request_tile_path(
            map,
            &occ,
            PathRequest {
                kind: EntityKind::Tank,
                start: a,
                goal: b,
                radius_tiles: config::unit_radius_tiles(EntityKind::Tank),
                initial_direction: None,
                route_shape: RouteShape::TankClearance,
                budget: Some(65536),
            },
        )
    }
    #[test]
    fn native_tank_water_corner_transit_keeps_three_world_tiles() {
        let mut map = map();
        for y in 20..27 {
            for x in 20..25 {
                let i = map.index(x, y);
                map.terrain[i] = terrain::WATER;
            }
        }
        let entities = EntityStore::new();
        let mut service = PathingService::new(65536, 32);
        let path = request(&mut service, &map, &entities, (10, 23), (34, 23));
        assert_eq!(path.last(), Some(&(34, 23)));
        for (x, y) in path {
            let p = map.tile_center(x as u32, y as u32);
            let dx = p.0 - p.0.clamp(640., 800.);
            let dy = p.1 - p.1.clamp(640., 864.);
            assert!(dx * dx + dy * dy >= 96. * 96.);
        }
    }
    #[test]
    fn native_tank_works_cluster_keeps_bounded_body_clear_egress() {
        let map = map();
        let mut entities = EntityStore::new();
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
            let p = footprint_center(&map, kind, x, y);
            entities.spawn_building(1, kind, p.0, p.1, true).unwrap();
        }
        let mut service = PathingService::new(65536, 32);
        let path = request(&mut service, &map, &entities, (40, 5), (55, 20));
        assert_eq!(path.last(), Some(&(55, 20)));
        let occ = Occupancy::build(&map, &entities);
        assert!(path
            .iter()
            .skip(12)
            .all(|(x, y)| occ.clearance_at_tile_for_movement_body(
                *x,
                *y,
                MovementBodyClass::VehicleBody
            ) >= 4));
    }
    #[test]
    fn native_tank_does_not_force_a_long_body_width_corridor() {
        let mut map = map();
        for x in 0..64 {
            map.unwalkable_tiles.push((x, 16));
            map.unwalkable_tiles.push((x, 21));
        }
        for y in 0..48 {
            if !(17..21).contains(&y) {
                map.unwalkable_tiles.push((12, y));
                map.unwalkable_tiles.push((51, y));
            }
        }
        let entities = EntityStore::new();
        let mut service = PathingService::new(65536, 32);
        assert!(request(&mut service, &map, &entities, (18, 18), (45, 18)).is_empty());
    }
}

#[cfg(test)]
mod captured_layout_tests {
    use super::*;
    use crate::game::entity::EntityStore;
    #[test]
    fn native_captured_classic_works_connect_to_sixth_site() {
        let captured: serde_json::Value = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../test-fixtures/eco-classic-tick17000-buildings.json"
        )))
        .unwrap();
        let map = Map::load_for_players("Classic", &[(1, 1), (2, 2)], 7).unwrap();
        let mut entities = EntityStore::new();
        for b in captured["buildings"].as_array().unwrap() {
            let kind: EntityKind = b["kind"].as_str().unwrap().parse().unwrap();
            entities.spawn_building(
                b["owner"].as_u64().unwrap() as u32,
                kind,
                b["x"].as_f64().unwrap() as f32,
                b["y"].as_f64().unwrap() as f32,
                true,
            );
        }
        let occ = Occupancy::build(&map, &entities);
        let mut service = PathingService::new(65536, 32);
        // One actual body-clear egress from each captured Works, plus the old
        // right-hand Works' greedy isolated-component failure.
        for p in [
            (832., 304.),
            (944., 560.),
            (1200., 256.),
            (1296., 48.),
            (1504., 176.),
        ] {
            let (tile_x, tile_y) = map.tile_of(p.0, p.1);
            let goal = map.tile_of(1520., 2288.);
            let route = service.request_tile_path(
                &map,
                &occ,
                PathRequest {
                    kind: EntityKind::Tank,
                    start: (tile_x as i32, tile_y as i32),
                    goal: (goal.0 as i32, goal.1 as i32),
                    radius_tiles: config::unit_radius_tiles(EntityKind::Tank),
                    initial_direction: None,
                    route_shape: RouteShape::TankClearance,
                    budget: Some(65536),
                },
            );
            assert_eq!(
                route.last(),
                Some(&(goal.0 as i32, goal.1 as i32)),
                "captured native egress{p:?}"
            );
        }
    }
    #[test]
    fn native_transit_clear_endpoints_cannot_bridge_a_narrow_opening() {
        let mut map = Map {
            width: 64,
            height: 48,
            terrain: vec![crate::protocol::terrain::GRASS; 64 * 48],
            elevation: vec![0; 64 * 48],
            ..Default::default()
        };
        for y in 0..48 {
            if !(22..26).contains(&y) {
                for x in 31..33 {
                    let i = map.index(x, y);
                    map.terrain[i] = crate::protocol::terrain::WATER;
                }
            }
        }
        let entities = EntityStore::new();
        let occ = Occupancy::build(&map, &entities);
        let mut service = PathingService::new(65536, 32);
        let route = service.request_tile_path(
            &map,
            &occ,
            PathRequest {
                kind: EntityKind::Tank,
                start: (26, 23),
                goal: (38, 23),
                radius_tiles: 0,
                initial_direction: None,
                route_shape: RouteShape::TankClearance,
                budget: Some(65536),
            },
        );
        assert!(route.is_empty());
    }
}

#[cfg(test)]
#[path = "tank_clearance/execution_tests.rs"]
mod execution_tests;
