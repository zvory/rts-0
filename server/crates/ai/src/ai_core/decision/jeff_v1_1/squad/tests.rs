use super::*;
use rts_sim::game::command::SimCommand;
use rts_sim::game::entity::EntityKind as SimKind;
use rts_sim::game::lab::{LabOp, LabSpawnEntity};
use rts_sim::game::map::Map;
use rts_sim::game::{Game, PlayerInit};

const TILE: f32 = 32.0;

/// Small deterministic pseudo-random numbers for the synthetic sets.
fn noise(seed: u32, index: u32) -> f32 {
    let mut x = seed
        .wrapping_mul(0x9E37_79B9)
        .wrapping_add(index.wrapping_mul(0x85EB_CA6B))
        .wrapping_add(0x27D4_EB2F);
    x ^= x >> 15;
    x = x.wrapping_mul(0x2C1B_3C6D);
    x ^= x >> 12;
    (x % 10_000) as f32 / 10_000.0
}

#[test]
fn a_line_puts_one_slot_on_every_post_and_seats_every_member_on_its_own_post() {
    let spacing = spacing(EntityKind::Rifleman, TILE);
    let mut built = 0;
    for seed in 0..400u32 {
        let n = 2 + (seed as usize % 12);
        let posts: Vec<(f32, f32)> = (0..n as u32)
            .map(|i| {
                tile_centre(
                    (
                        1000.0 + noise(seed, 2 * i) * 600.0,
                        1000.0 + noise(seed, 2 * i + 1) * 600.0,
                    ),
                    TILE,
                )
            })
            .collect();
        let members: Vec<(u32, (f32, f32))> = (0..n as u32)
            .map(|i| (10 + i * 3, (900.0 + noise(seed, 100 + i) * 800.0, 900.0)))
            .collect();
        let Some(line) = line(&members, &posts, spacing, (4000.0, 4000.0), TILE) else {
            continue;
        };
        built += 1;
        assert!(line.points.len() <= MAX_LINE_POINTS);
        let slots = slots_on(&line.points, n);
        for post in &posts {
            assert!(slots
                .iter()
                .any(|slot| d2(*slot, *post) <= SLOT_PX * SLOT_PX));
        }
        let mut seated: Vec<(f32, f32)> = line.seats.iter().map(|(_, post)| *post).collect();
        seated.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        let mut wanted = posts.clone();
        wanted.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        assert_eq!(seated, wanted, "seed {seed}");
        let mut ids: Vec<u32> = line.seats.iter().map(|(id, _)| *id).collect();
        ids.sort_unstable();
        assert_eq!(ids, members.iter().map(|(id, _)| *id).collect::<Vec<_>>());
    }
    // Posts two to a tile or bent off the map are the only refusals here.
    assert!(built >= 350, "only {built} of 400 sets made a line");
}

#[test]
fn no_line_for_one_unit_or_two_posts_in_one_tile() {
    let spacing = spacing(EntityKind::Rifleman, TILE);
    let bounds = (4000.0, 4000.0);
    assert!(line(&[(1, (0.0, 0.0))], &[(80.0, 80.0)], spacing, bounds, TILE).is_none());
    let members = [(1, (0.0, 0.0)), (2, (40.0, 0.0))];
    assert!(line(
        &members,
        &[(80.0, 80.0), (90.0, 85.0)],
        spacing,
        bounds,
        TILE
    )
    .is_none());
    assert!(line(&members, &[(80.0, 80.0)], spacing, bounds, TILE).is_none());
}

#[test]
fn the_game_hands_slots_out_by_id_each_to_the_nearest_free_one() {
    let slots = [(0.0, 0.0), (100.0, 0.0), (200.0, 0.0)];
    // Unit 5 is nearest slot 0 but goes after unit 2, which takes it first.
    let members = [(5, (10.0, 0.0)), (2, (40.0, 0.0)), (9, (210.0, 0.0))];
    assert_eq!(game_picks(&members, &slots), vec![(2, 0), (5, 1), (9, 2)]);
}

/// The prediction against the game itself: Riflemen sent with one line stand on the posts `line`
/// seated them on, on open ground of three real maps: no unit on another's post, and nearly all on
/// their own (the game moves a slot off a blocked tile to the next free one).
#[test]
fn riflemen_sent_with_one_line_end_on_the_posts_line_predicted() {
    let players: Vec<PlayerInit> = [1u32, 2]
        .iter()
        .map(|id| PlayerInit {
            id: *id,
            team_id: *id,
            faction_id: "kriegsia".to_string(),
            name: format!("p{id}"),
            color: "#ffffff".to_string(),
            is_ai: true,
        })
        .collect();
    let spacing = spacing(EntityKind::Rifleman, TILE);
    let (mut seated, mut on_post, mut lines) = (0usize, 0usize, 0usize);
    let mut swapped = Vec::new();
    for (map_index, map_name) in ["Open Basin", "Crossroads", "Chokes"].iter().enumerate() {
        for trial in 0..4u32 {
            let seed = map_index as u32 * 10 + trial;
            let map = Map::load_for_players(map_name, &[(1, 1), (2, 2)], 1).expect("map");
            let metadata = Map::metadata_for_name(map_name).expect("metadata");
            let bounds = (map.world_width_px() - 1.0, map.world_height_px() - 1.0);
            let mut game = Game::new_lab(&players, 11 + seed, map, metadata);
            let depot = game
                .snapshot_full_for(1)
                .entities
                .iter()
                .find(|e| e.owner == 1 && e.kind == "resource_depot")
                .map(|e| (e.x, e.y))
                .expect("depot");
            for id in [1, 2] {
                let units: Vec<u32> = game
                    .lab_owned_units(id)
                    .expect("units")
                    .into_iter()
                    .map(|(unit, _)| unit)
                    .collect();
                game.apply_lab_op(LabOp::DeleteEntities(units))
                    .expect("delete");
            }
            // Riflemen in a loose group 7 tiles out from the depot, the posts a rank 2.5 tiles
            // apart another 7 tiles out, in one of four directions.
            let angle = noise(seed, 1) * std::f32::consts::TAU;
            let dir = (angle.det_cos(), angle.det_sin());
            let across = (-dir.1, dir.0);
            let n = 3 + (seed as usize % 5);
            let mut members = Vec::new();
            for i in 0..n {
                let at = (
                    depot.0 + dir.0 * 7.0 * TILE + across.0 * (i as f32 - n as f32 * 0.5) * TILE,
                    depot.1 + dir.1 * 7.0 * TILE + across.1 * (i as f32 - n as f32 * 0.5) * TILE,
                );
                let spawned = game.apply_lab_op(LabOp::SpawnEntity(LabSpawnEntity {
                    owner: 1,
                    kind: SimKind::Rifleman,
                    x: at.0,
                    y: at.1,
                    completed: true,
                    dao: None,
                    dao_master: false,
                    faction_id: None,
                }));
                if spawned.is_err() {
                    continue;
                }
                let snapshot = game.snapshot_full_for(1);
                if let Some(unit) = snapshot
                    .entities
                    .iter()
                    .filter(|e| e.owner == 1 && e.kind == "rifleman")
                    .find(|e| !members.iter().any(|(id, _)| *id == e.id))
                {
                    members.push((unit.id, (unit.x, unit.y)));
                }
            }
            if members.len() < 2 {
                continue;
            }
            let count = members.len();
            let posts: Vec<(f32, f32)> = (0..count)
                .map(|i| {
                    let side = (i as f32 - (count as f32 - 1.0) * 0.5) * 2.5;
                    tile_centre(
                        (
                            depot.0 + (dir.0 * 14.0 + across.0 * side) * TILE,
                            depot.1 + (dir.1 * 14.0 + across.1 * side) * TILE,
                        ),
                        TILE,
                    )
                })
                .collect();
            let Some(line) = line(&members, &posts, spacing, bounds, TILE) else {
                continue;
            };
            lines += 1;
            game.enqueue(
                1,
                SimCommand::FormationMove {
                    units: members.iter().map(|(id, _)| *id).collect(),
                    points: line.points.clone(),
                    attack_move: true,
                    queued: false,
                },
            );
            for _ in 0..900 {
                let _ = game.tick();
            }
            let snapshot = game.snapshot_full_for(1);
            for (id, post) in &line.seats {
                let Some(unit) = snapshot.entities.iter().find(|e| e.id == *id) else {
                    continue;
                };
                seated += 1;
                // The game snaps a slot to the nearest free open tile; a blocked post moves.
                if d2((unit.x, unit.y), *post) <= (0.75 * TILE).det_powi(2) {
                    on_post += 1;
                } else {
                    // Off its post only where the game moved it off a blocked tile: still nearest
                    // its own post of all the line's posts.
                    let nearest = line
                        .seats
                        .iter()
                        .min_by(|a, b| {
                            d2((unit.x, unit.y), a.1).total_cmp(&d2((unit.x, unit.y), b.1))
                        })
                        .map(|(other, _)| *other);
                    if nearest != Some(*id) {
                        swapped.push((map_name.to_string(), trial, *id, nearest));
                    }
                }
            }
        }
    }
    assert!(lines >= 8, "only {lines} lines built");
    assert!(
        swapped.is_empty(),
        "units on another unit's post: {swapped:?}"
    );
    assert!(
        on_post * 100 >= seated * 85,
        "{on_post} of {seated} Riflemen on their predicted posts"
    );
}
