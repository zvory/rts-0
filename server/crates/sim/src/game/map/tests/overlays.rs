use super::super::*;

fn authored_map_with_overlays(
    concealment_tiles: serde_json::Value,
    no_vehicle_tiles: serde_json::Value,
) -> String {
    serde_json::json!({
        "version": CURRENT_MAP_VERSION,
        "name": "overlay-test",
        "width": 32,
        "height": 32,
        "description": "sparse gameplay overlay test",
        "_design": "test",
        "terrain": vec![".".repeat(32); 32],
        "startLocations": [{"x": 8, "y": 8}],
        "baseSites": [{"x": 8, "y": 8, "steelPatches": 12, "oilPatches": 3}],
        "doodads": [],
        "forestSpans": [],
        "concealmentTiles": concealment_tiles,
        "noVehicleTiles": no_vehicle_tiles,
        "noBuildingTiles": [],
        "noEntrenchmentTiles": [],
        "damageReductionTiles": [],
        "slowMovementTiles": [],
    })
    .to_string()
}

#[test]
fn reduction_and_slow_layers_are_independent_and_may_overlap_every_other_overlay() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([{"x": 18, "y": 18}]),
        serde_json::json!([{"x": 18, "y": 18}]),
    ))
    .expect("test map JSON");
    authored["damageReductionTiles"] = serde_json::json!([
        {"x": 18, "y": 18}, {"x": 19, "y": 18}
    ]);
    authored["slowMovementTiles"] = serde_json::json!([
        {"x": 18, "y": 18}, {"x": 20, "y": 18}
    ]);
    let map = Map::from_authored_json(1, &authored.to_string(), 0)
        .expect("five independent authored overlays");

    assert_eq!(map.damage_reduction_tiles, vec![(18, 18), (19, 18)]);
    assert_eq!(map.slow_movement_tiles, vec![(18, 18), (20, 18)]);
    let center = map.tile_center(18, 18);
    assert_eq!(map.damage_after_reduction_tile(center.0, center.1, 100), 75);
    assert_eq!(map.slow_movement_multiplier_at(center.0, center.1), 0.75);
    assert_ne!(map.materialized_hash(), {
        let mut without_reduction = map.clone();
        without_reduction.damage_reduction_tiles.clear();
        without_reduction.materialized_hash()
    });
}

#[test]
fn authored_overlays_are_canonicalized_and_hash_as_distinct_layers() {
    let json = authored_map_with_overlays(
        serde_json::json!([{"x": 20, "y": 21}, {"x": 19, "y": 21}]),
        serde_json::json!([{"x": 22, "y": 21}]),
    );
    let map = Map::from_authored_json(1, &json, 0).expect("valid authored overlays");
    assert_eq!(map.concealment_tiles, vec![(19, 21), (20, 21)]);
    assert_eq!(map.no_vehicle_tiles, vec![(22, 21)]);

    let mut no_entrenchment = map.clone();
    no_entrenchment.no_entrenchment_tiles = vec![(22, 21)];
    assert_ne!(
        map.materialized_hash(),
        no_entrenchment.materialized_hash(),
        "the no-entrenchment layer must participate in v10 materialized identity",
    );

    let mut concealment_only = map.clone();
    concealment_only.no_vehicle_tiles.clear();
    concealment_only.concealment_tiles = vec![(22, 21)];
    let mut no_vehicle_only = concealment_only.clone();
    no_vehicle_only.concealment_tiles.clear();
    no_vehicle_only.no_vehicle_tiles = vec![(22, 21)];
    assert_ne!(
        concealment_only.materialized_hash(),
        no_vehicle_only.materialized_hash(),
        "the same coordinate in different gameplay layers must not collide",
    );
}

#[test]
fn overlay_canonicalization_does_not_reorder_authored_starts() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    authored["startLocations"] = serde_json::json!([
        {"x": 24, "y": 8},
        {"x": 8, "y": 8}
    ]);
    authored["baseSites"] = serde_json::json!([
        {"x": 24, "y": 8, "steelPatches": 12, "oilPatches": 3},
        {"x": 8, "y": 8, "steelPatches": 12, "oilPatches": 3}
    ]);

    let materialized =
        Map::materialize_authored_json(&authored.to_string(), 2).expect("valid authored starts");
    assert_eq!(materialized.starts, vec![(24, 8), (8, 8)]);
}

#[test]
fn authored_overlays_reject_duplicates_and_out_of_bounds_tiles() {
    for (tiles, expected) in [
        (
            serde_json::json!([{"x": 20, "y": 21}, {"x": 20, "y": 21}]),
            "duplicates",
        ),
        (serde_json::json!([{"x": 32, "y": 21}]), "outside"),
    ] {
        let json = authored_map_with_overlays(tiles, serde_json::json!([]));
        let error = Map::materialize_authored_json(&json, 1)
            .expect_err("invalid overlay coordinates must be rejected");
        assert!(error.contains(expected), "error was: {error}");
    }
}

#[test]
fn compact_forest_spans_materialize_into_four_composite_layers() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([{"x": 20, "y": 21}]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    authored["forestSpans"] = serde_json::json!([[22, 18, 20], [23, 19, 19]]);
    let materialized = Map::materialize_authored_json(&authored.to_string(), 1)
        .expect("valid compact forest spans");

    let forest = vec![(18, 22), (19, 22), (19, 23), (20, 22)];
    assert_eq!(materialized.no_vehicle_tiles, forest);
    assert_eq!(materialized.no_building_tiles, forest);
    assert!(
        materialized.no_entrenchment_tiles.is_empty(),
        "Forest must not acquire the independent no-entrenchment effect",
    );
    assert_eq!(materialized.damage_reduction_tiles, forest);
    assert!(materialized.slow_movement_tiles.is_empty());
    assert_eq!(
        materialized.concealment_tiles,
        vec![(18, 22), (19, 22), (19, 23), (20, 21), (20, 22)]
    );
}

#[test]
fn shipped_forest_maps_exclude_buildings_on_their_full_semantic_forest_mask() {
    for name in ["Crossroads"] {
        let map = Map::load(name, 1, 0).expect("bundled forest map should load");
        assert!(!map.no_building_tiles.is_empty(), "{name}");
        assert_eq!(map.no_building_tiles, map.no_vehicle_tiles, "{name}");
    }
}

#[test]
fn compact_forest_spans_reject_overlap_and_bad_bounds() {
    for (spans, expected) in [
        (serde_json::json!([[22, 18, 20], [22, 20, 21]]), "overlaps"),
        (serde_json::json!([[22, 20, 18]]), "reversed"),
        (serde_json::json!([[32, 18, 20]]), "outside"),
    ] {
        let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
            serde_json::json!([]),
            serde_json::json!([]),
        ))
        .expect("test map JSON");
        authored["forestSpans"] = spans;
        let error = Map::materialize_authored_json(&authored.to_string(), 1)
            .expect_err("invalid compact forest spans must be rejected");
        assert!(error.contains(expected), "error was: {error}");
    }
}

#[test]
fn current_authored_schema_requires_forest_spans() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    authored
        .as_object_mut()
        .expect("authored map object")
        .remove("forestSpans");

    let error = Map::materialize_authored_json(&authored.to_string(), 1)
        .expect_err("schema-v9 maps must declare forestSpans");
    assert!(
        error.contains("forestSpans must be an array"),
        "error was: {error}"
    );
}

#[test]
fn current_authored_schema_requires_no_building_tiles() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    authored
        .as_object_mut()
        .expect("authored map object")
        .remove("noBuildingTiles");

    let error = Map::materialize_authored_json(&authored.to_string(), 1)
        .expect_err("schema-v10 maps must declare noBuildingTiles");
    assert!(
        error.contains("noBuildingTiles must be an array"),
        "error was: {error}"
    );
}

#[test]
fn current_authored_schema_requires_no_entrenchment_tiles() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    authored
        .as_object_mut()
        .expect("map object")
        .remove("noEntrenchmentTiles");

    let error = Map::materialize_authored_json(&authored.to_string(), 1)
        .expect_err("schema-v10 maps must declare noEntrenchmentTiles");
    assert!(
        error.contains("noEntrenchmentTiles must be an array"),
        "error was: {error}"
    );
}

#[test]
fn unwalkable_annotation_preserves_terrain_and_rejects_bad_coordinates() {
    let mut authored: serde_json::Value = serde_json::from_str(&authored_map_with_overlays(
        serde_json::json!([]),
        serde_json::json!([]),
    ))
    .expect("test map JSON");
    let original = Map::from_authored_json(1, &authored.to_string(), 0).expect("map");
    authored["unwalkableTiles"] = serde_json::json!([
        {"x": 20, "y": 19}, {"x": 19, "y": 20}
    ]);
    let map = Map::from_authored_json(1, &authored.to_string(), 0).expect("annotated map");
    assert_eq!(map.terrain, original.terrain);
    assert_eq!(map.unwalkable_tiles, vec![(19, 20), (20, 19)]);
    assert!(!map.is_passable(20, 19));
    assert!(map.is_passable(19, 19));
    assert_ne!(map.materialized_hash(), original.materialized_hash());
    assert_eq!(map.protocol_overlay_tiles().unwalkable.len(), 2);
    authored["unwalkableTiles"] = serde_json::json!([{"x": 32, "y": 19}]);
    assert!(Map::from_authored_json(1, &authored.to_string(), 0).is_err());
    authored["unwalkableTiles"] = serde_json::json!([{"x": 20, "y": 19}, {"x": 20, "y": 19}]);
    assert!(Map::from_authored_json(1, &authored.to_string(), 0).is_err());
}

#[test]
fn classic_marks_exactly_the_land_disconnected_from_its_starts() {
    use std::collections::{BTreeSet, VecDeque};
    let map = Map::from_authored_json(
        2,
        include_str!("../../../../../../assets/maps/classic.json"),
        0,
    )
    .expect("classic map");
    let mut reachable: BTreeSet<_> = map.starts.iter().copied().collect();
    let mut pending: VecDeque<_> = map.starts.iter().copied().collect();
    while let Some((x, y)) = pending.pop_front() {
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let (tx, ty) = (x as i32 + dx, y as i32 + dy);
            if map.in_bounds(tx, ty)
                && terrain_rules::is_passable_map_code(map.terrain_at(tx as u32, ty as u32))
                && reachable.insert((tx as u32, ty as u32))
            {
                pending.push_back((tx as u32, ty as u32));
            }
        }
    }
    let mut expected = BTreeSet::new();
    for x in 0..map.width {
        for y in 0..map.height {
            if terrain_rules::is_passable_map_code(map.terrain_at(x, y))
                && !reachable.contains(&(x, y))
            {
                expected.insert((x, y));
                assert!(!map.is_passable(x as i32, y as i32));
            }
        }
    }
    assert_eq!(expected.len(), 386);
    assert_eq!(
        map.unwalkable_tiles
            .iter()
            .copied()
            .collect::<BTreeSet<_>>(),
        expected
    );
    assert!(map.base_sites.iter().all(|tile| reachable.contains(tile)));
    assert!(reachable
        .iter()
        .all(|&(x, y)| map.is_passable(x as i32, y as i32)));
}

#[test]
fn classic_cliffs_have_loam_toes_and_no_single_tile_tips() {
    let map = Map::from_authored_json(
        2,
        include_str!("../../../../../../assets/maps/classic.json"),
        0,
    )
    .expect("classic map");
    for y in 0..map.height {
        for x in 0..map.width {
            if map.terrain_at(x, y) != terrain::ROCK {
                continue;
            }
            let mut cliff_sides = 0;
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    if (dx, dy) == (0, 0) {
                        continue;
                    }
                    let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                    if !map.in_bounds(nx, ny) {
                        continue;
                    }
                    let adjacent = map.terrain_at(nx as u32, ny as u32);
                    assert!(
                        matches!(adjacent, terrain::ROCK | terrain::DIRT_A),
                        "cliff at ({x}, {y}) touches non-loam terrain at ({nx}, {ny})"
                    );
                    if dx.abs() + dy.abs() == 1 && adjacent == terrain::ROCK {
                        cliff_sides += 1;
                    }
                }
            }
            assert!(cliff_sides >= 2, "single-tile cliff tip at ({x}, {y})");
        }
    }
}
