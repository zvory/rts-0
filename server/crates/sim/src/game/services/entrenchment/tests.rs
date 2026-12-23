use super::*;
use crate::game::entity::EntityKind;
use crate::protocol::terrain;

fn flat_map(size: u32) -> Map {
    Map {
        width: size,
        height: size,
        terrain: vec![terrain::GRASS; (size * size) as usize],
        starts: vec![(4, 4)],
        ..Default::default()
    }
}

#[test]
fn trench_boundary_queries_use_the_physical_grid() {
    let map = flat_map(32);
    let mut trenches = TrenchStore::new();
    trenches.create(&map, 320.0, 320.0).unwrap();
    let trench = trenches.all()[0];
    let edge = trench.x.to_world() + trench_radius_px(trench);
    // A point just outside the float circle rounds onto the inclusive physical boundary.
    assert!(trench.contains_point(edge + 0.25 / Coord::SCALE as f32, trench.y.to_world(),));
}

#[test]
fn occupation_search_skips_nearest_trench_without_legal_slot() {
    let map = flat_map(32);
    let mut trenches = TrenchStore::new();
    trenches
        .create(&map, 320.0, 320.0)
        .expect("nearest trench should seed");
    let farther = trenches.create(&map, 368.0, 320.0).expect("farther trench");
    let mut entities = EntityStore::new();
    let unit = entities
        .spawn_unit(1, EntityKind::Rifleman, 342.0, 320.0)
        .expect("rifleman");
    let snapshot = entities.get(unit).expect("rifleman should exist").clone();
    entities
        .spawn_unit(2, EntityKind::Rifleman, 320.0, 320.0)
        .expect("center blocker");
    let occ = Occupancy::build(&map, &entities);
    let indexes = EntrenchmentIndexes::build(&map, &entities, &trenches);

    let occupied_trench_counts = build_occupied_trench_counts(&entities);
    let candidate = best_occupation_candidate(
        &map,
        &entities,
        &occ,
        &indexes,
        &occupied_trench_counts,
        &snapshot,
    )
    .expect("farther trench should remain occupiable");

    assert_eq!(candidate.trench_id, farther);
}

#[test]
fn occupation_search_queries_only_local_trench_cells() {
    let map = flat_map(96);
    let mut trenches = TrenchStore::new();
    let center = map.tile_center(48, 48);
    let nearby = trenches
        .create(&map, center.0, center.1)
        .expect("nearby trench should seed");
    let search_radius = SLOT_MAX_CORRECTION_PX;
    for ty in (2..94).step_by(8) {
        for tx in (2..94).step_by(8) {
            let position = map.tile_center(tx, ty);
            if distance_sq(center, position)
                > (search_radius + config::TILE_SIZE as f32).det_powi(2)
            {
                trenches
                    .create(&map, position.0, position.1)
                    .expect("distant trench should seed");
            }
        }
    }
    assert!(
        trenches.all().len() > 100,
        "fixture needs a large trench field"
    );

    let mut entities = EntityStore::new();
    let rifleman = entities
        .spawn_unit(1, EntityKind::Rifleman, center.0, center.1)
        .expect("rifleman should spawn");
    let entity = entities.get(rifleman).expect("rifleman should exist");
    let index = TrenchSpatialIndex::build(&map, &trenches);

    let candidates = index.occupation_candidates(entity).collect::<Vec<_>>();
    assert_eq!(
        candidates
            .iter()
            .map(|trench| trench.id)
            .collect::<Vec<_>>(),
        vec![nearby],
        "distant trenches must not enter this unit's candidate work"
    );
}

#[test]
fn slot_index_tracks_prior_same_tick_slot_relocation() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let candidate_id = entities
        .spawn_unit(1, EntityKind::Rifleman, 320.0, 320.0)
        .expect("candidate should spawn");
    let blocker_id = entities
        .spawn_unit(2, EntityKind::Rifleman, 480.0, 320.0)
        .expect("blocker should spawn");
    let candidate = entities
        .get(candidate_id)
        .expect("candidate should exist")
        .clone();
    let mut index = EntrenchmentEntityIndex::build(&map, &entities);

    assert!(
        !slot_overlaps_other_unit(&entities, &index, &candidate, (320.0, 320.0)),
        "the initial distant blocker should not reject the slot"
    );

    let old_position = (480.0, 320.0);
    let new_position = (320.0, 320.0);
    entities
        .get_mut(blocker_id)
        .expect("blocker should exist")
        .set_position(new_position.0, new_position.1);
    index.relocate(blocker_id, old_position, new_position);

    assert!(
        slot_overlaps_other_unit(&entities, &index, &candidate, new_position),
        "later units must observe an earlier same-tick slot correction"
    );
}

#[test]
fn only_firing_attack_orders_hold_ground() {
    let mut entities = EntityStore::new();
    let rifleman = entities
        .spawn_unit(1, EntityKind::Rifleman, 320.0, 320.0)
        .expect("rifleman");
    let unit = entities.get_mut(rifleman).expect("rifleman should exist");
    unit.set_order(Order::attack(99));

    assert!(
        !holds_ground(unit),
        "chasing explicit attacks should not advance dig-in"
    );

    unit.mark_attack_phase(AttackPhase::Firing);

    assert!(
        holds_ground(unit),
        "in-range firing attacks should count as holding ground"
    );
}

#[test]
fn no_entrenchment_tiles_block_digging_and_trench_occupation() {
    let mut map = flat_map(32);
    let tile = (10, 10);
    let position = map.tile_center(tile.0, tile.1);
    let mut trenches = TrenchStore::new();
    trenches
        .create(&map, position.0, position.1)
        .expect("control trench should seed before the overlay is applied");
    map.no_entrenchment_tiles = vec![tile];

    let mut entities = EntityStore::new();
    let rifleman = entities
        .spawn_unit(1, EntityKind::Rifleman, position.0, position.1)
        .expect("rifleman");
    let entity = entities.get(rifleman).expect("rifleman should exist");
    assert!(!can_create_trench(&map, &|owner| owner == 1, entity));

    let occ = Occupancy::build(&map, &entities);
    let indexes = EntrenchmentIndexes::build(&map, &entities, &trenches);
    let occupied = build_occupied_trench_counts(&entities);
    assert!(
        occupation_candidate(
            &map,
            &entities,
            &|_| None,
            &occ,
            &indexes,
            &occupied,
            entity,
        )
        .is_none(),
        "the same overlay must also reject occupation of a restored or injected trench",
    );

    let adjacent = map.tile_center(tile.0 - 1, tile.1);
    entities
        .get_mut(rifleman)
        .unwrap()
        .set_position(adjacent.0, adjacent.1);
    entrenchment_system(
        &map,
        &mut entities,
        &|_| false,
        &|_| None,
        &occ,
        &mut trenches,
    );
    let unit = entities.get(rifleman).unwrap();
    assert_eq!(active_trench_occupation(unit), None);
    assert_eq!((unit.pos_x(), unit.pos_y()), adjacent);
}

#[test]
fn road_terrain_blocks_entrenchment_without_a_redundant_overlay_record() {
    let mut map = flat_map(32);
    let tile = (10, 10);
    let position = map.tile_center(tile.0, tile.1);
    let index = map.index(tile.0, tile.1);
    map.terrain[index] = terrain::ROAD_BARE;

    let mut entities = EntityStore::new();
    let rifleman = entities
        .spawn_unit(1, EntityKind::Rifleman, position.0, position.1)
        .expect("rifleman");
    let entity = entities.get(rifleman).expect("rifleman should exist");

    assert!(map.no_entrenchment_tiles.is_empty());
    assert!(
        !can_create_trench(&map, &|owner| owner == 1, entity),
        "road terrain itself must enforce the gameplay rule for legacy Lab/checkpoint maps",
    );
}

#[test]
fn healing_seal_does_not_obstruct_trench_slots() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let unit = Entity::new_unit(1, EntityKind::Rifleman, 336.0, 336.0).unwrap();
    entities
        .spawn_building(1, EntityKind::HealingSeal, 336.0, 336.0, true)
        .unwrap();
    let index = EntrenchmentEntityIndex::build(&map, &entities);
    assert!(!slot_intersects_building(
        &map,
        &entities,
        &index,
        &unit,
        (336.0, 336.0)
    ));
    entities
        .spawn_building(1, EntityKind::Shop, 336.0, 336.0, true)
        .unwrap();
    let index = EntrenchmentEntityIndex::build(&map, &entities);
    assert!(slot_intersects_building(
        &map,
        &entities,
        &index,
        &unit,
        (336.0, 336.0)
    ));
}

#[test]
fn occupation_centers_even_inside_the_rim_but_never_moves_over_one_tile() {
    let map = flat_map(32);
    let mut trenches = TrenchStore::new();
    let trench = trenches.create(&map, 320.0, 320.0).unwrap();
    let tile = config::TILE_SIZE as f32;
    for (dx, dy, expected) in [
        (10.0, 0.0, Some(trench)),
        (tile, 0.0, Some(trench)),
        // Squaring these offsets in f32 rounds the sum down to exactly one tile squared.
        (tile, 1.0 / Coord::SCALE as f32, None),
        (tile + 1.0, 0.0, None),
    ] {
        let start = (320.0 + dx, 320.0 + dy);
        let mut entities = EntityStore::new();
        let id = entities
            .spawn_unit(1, EntityKind::Rifleman, start.0, start.1)
            .unwrap();
        let occ = Occupancy::build(&map, &entities);
        entrenchment_system(
            &map,
            &mut entities,
            &|_| false,
            &|_| None,
            &occ,
            &mut trenches,
        );
        let unit = entities.get(id).unwrap();
        assert_eq!(active_trench_occupation(unit), expected, "start {start:?}");
        let end = if expected.is_some() {
            (320.0, 320.0)
        } else {
            start
        };
        assert_eq!((unit.pos_x(), unit.pos_y()), end);
    }
}
