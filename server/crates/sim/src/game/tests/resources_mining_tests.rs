use super::*;

fn set_internal_gather_order(game: &mut Game, gatherer: u32, node: u32) {
    let entity = game
        .state
        .entities
        .get_mut(gatherer)
        .expect("gatherer should exist");
    entity.set_order(Order::gather(node));
    entity.mark_gather_phase(GatherPhase::ToNode);
}

#[test]
fn gather_command_accepts_live_steel_without_nearby_completed_mining_anchor() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".to_string(),
        name: "Solo".into(),
        color: "#fff".into(),
        is_ai: false,
    }];
    let mut game = Game::new_for_replay(&players, 0x1234_5678);
    let worker = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .map(|e| e.id)
        .expect("starting worker");
    let resource_depot = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::ResourceDepot)
        .expect("starting Resource Depot");
    let world = game.state.map.world_width_px();
    let far_x = if resource_depot.pos_x() < world * 0.5 {
        world - config::TILE_SIZE as f32 * 0.5
    } else {
        config::TILE_SIZE as f32 * 0.5
    };
    let far_y = if resource_depot.pos_y() < world * 0.5 {
        world - config::TILE_SIZE as f32 * 0.5
    } else {
        config::TILE_SIZE as f32 * 0.5
    };
    let far_node = game
        .state
        .entities
        .spawn_node(EntityKind::Steel, far_x, far_y)
        .expect("far resource node");

    set_internal_gather_order(&mut game, worker, far_node);
    game.tick();

    let worker_entity = game.state.entities.get(worker).expect("worker survives");
    assert!(
        matches!(worker_entity.order(), Order::Gather(_)),
        "worker should retain gather intent for a live patch outside Resource Depot mining range"
    );
    assert_eq!(
        worker_entity.gather_phase(),
        Some(GatherPhase::ToNode),
        "worker should start traveling instead of rejecting the gather order"
    );
}

#[test]
fn gather_command_to_occupied_patch_redirects_without_stealing_slot() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".to_string(),
        name: "Solo".into(),
        color: "#fff".into(),
        is_ai: false,
    }];
    let mut game = Game::new_for_replay(&players, 0x1234_5678);
    let mut workers: Vec<u32> = game
        .state
        .entities
        .iter()
        .filter(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .map(|e| e.id)
        .collect();
    let second = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Worker, 64.0, 64.0)
        .expect("second internal gatherer");
    workers.push(second);
    workers.sort_unstable();
    let holder = workers[0];
    let ordered = workers[1];
    let node = game
        .state
        .entities
        .iter()
        .find(|e| e.is_node())
        .map(|e| e.id)
        .expect("starting resource node");
    let (node_x, node_y) = game
        .state
        .entities
        .get(node)
        .map(|e| (e.pos_x(), e.pos_y()))
        .expect("node position");

    {
        let holder_entity = game.state.entities.get_mut(holder).expect("holder worker");
        holder_entity.set_position(node_x, node_y);
        holder_entity.set_order(Order::gather(node));
        holder_entity.mark_gather_phase(GatherPhase::Harvesting);
    }
    assert!(game.state.entities.claim_miner(node, holder));
    let node_tile = game.state.map.tile_of(node_x, node_y);
    let tile_origin = (
        node_tile.0 as f32 * config::TILE_SIZE as f32,
        node_tile.1 as f32 * config::TILE_SIZE as f32,
    );
    {
        let node_entity = game.state.entities.get_mut(node).expect("resource node");
        node_entity.set_position(tile_origin.0 + 31.0, tile_origin.1 + 22.0);
    }
    {
        let ordered_entity = game
            .state
            .entities
            .get_mut(ordered)
            .expect("ordered worker");
        ordered_entity.set_position(tile_origin.0 + 7.0, tile_origin.1 + 2.0);
    }

    set_internal_gather_order(&mut game, ordered, node);
    for _ in 0..30 {
        game.tick();
        if game
            .state
            .entities
            .get(ordered)
            .is_some_and(|worker| worker.order().gather_node() != Some(node))
        {
            break;
        }
    }

    let ordered_worker = game.state.entities.get(ordered).expect("worker survives");
    assert_ne!(
        ordered_worker.order().gather_node(),
        Some(node),
        "occupied patches should redirect extra workers away from the held node"
    );
    assert_eq!(
        game.state.entities.node_slot_holder(node),
        Some(holder),
        "the original worker should remain the single active miner"
    );
}

#[test]
fn same_tile_gather_outside_interaction_range_keeps_approaching() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".to_string(),
        name: "Solo".into(),
        color: "#fff".into(),
        is_ai: false,
    }];
    let mut game = Game::new_for_replay(&players, 0x1234_5678);
    let worker = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .map(|e| e.id)
        .expect("starting worker");
    let node = game
        .state
        .entities
        .iter()
        .find(|e| e.kind == EntityKind::Steel)
        .map(|e| e.id)
        .expect("starting steel node");
    let (node_x, node_y) = game
        .state
        .entities
        .get(node)
        .map(|e| (e.pos_x(), e.pos_y()))
        .expect("node position");
    let node_tile = game.state.map.tile_of(node_x, node_y);
    let tile_origin = (
        node_tile.0 as f32 * config::TILE_SIZE as f32,
        node_tile.1 as f32 * config::TILE_SIZE as f32,
    );
    let engineered_node = (tile_origin.0 + 31.0, tile_origin.1 + 22.0);
    let engineered_worker = (tile_origin.0 + 7.0, tile_origin.1 + 2.0);
    {
        let node_entity = game.state.entities.get_mut(node).expect("resource node");
        node_entity.set_position(engineered_node.0, engineered_node.1);
    }
    {
        let worker_entity = game.state.entities.get_mut(worker).expect("worker");
        worker_entity.set_position(engineered_worker.0, engineered_worker.1);
    }

    let interact = {
        let worker_entity = game.state.entities.get(worker).expect("worker");
        let node_entity = game.state.entities.get(node).expect("resource node");
        worker_entity.radius() + node_entity.radius() + config::TILE_SIZE as f32 * 0.1
    };
    let initial_distance = ((engineered_worker.0 - engineered_node.0).det_powi(2)
        + (engineered_worker.1 - engineered_node.1).det_powi(2))
    .det_sqrt();
    assert_eq!(
        game.state
            .map
            .tile_of(engineered_worker.0, engineered_worker.1),
        game.state.map.tile_of(engineered_node.0, engineered_node.1),
        "fixture must place the worker and resource in the same navigation tile"
    );
    assert!(
        initial_distance > interact,
        "fixture must start outside interaction range ({initial_distance} <= {interact})"
    );

    set_internal_gather_order(&mut game, worker, node);
    for _ in 0..30 {
        game.tick();
        if game
            .state
            .entities
            .get(worker)
            .is_some_and(|worker| worker.gather_phase() == Some(GatherPhase::Harvesting))
        {
            break;
        }
    }

    assert_eq!(
        game.state
            .entities
            .get(worker)
            .and_then(|worker| worker.gather_phase()),
        Some(GatherPhase::Harvesting),
        "same-tile gatherer should finish its local approach and latch"
    );
    assert_eq!(game.state.entities.node_slot_holder(node), Some(worker));
}

#[test]
fn worker_already_touching_resource_body_starts_harvesting() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".to_string(),
        name: "Solo".into(),
        color: "#fff".into(),
        is_ai: false,
    }];
    let mut game = Game::new_for_replay(&players, 0x1234_5678);
    let worker = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .map(|e| e.id)
        .expect("starting worker");
    let node = game
        .state
        .entities
        .iter()
        .find(|e| e.is_node())
        .map(|e| e.id)
        .expect("starting resource node");
    let (node_x, node_y) = game
        .state
        .entities
        .get(node)
        .map(|e| (e.pos_x(), e.pos_y()))
        .expect("node position");
    let worker_radius = game.state.entities.get(worker).expect("worker").radius();
    let node_radius = game.state.entities.get(node).expect("node").radius();
    {
        let worker_entity = game.state.entities.get_mut(worker).expect("worker");
        worker_entity.set_position(node_x + worker_radius + node_radius - 1.0, node_y);
    }

    set_internal_gather_order(&mut game, worker, node);
    game.tick();

    assert_eq!(
        game.state
            .entities
            .get(worker)
            .and_then(|e| e.gather_phase()),
        Some(GatherPhase::Harvesting),
        "worker already touching the resource body should not need to reach the exact node center"
    );
}

#[test]
fn active_mining_waits_and_resumes_when_nearby_resource_depot_is_rebuilt() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "kriegsia".to_string(),
        name: "Solo".into(),
        color: "#fff".into(),
        is_ai: false,
    }];
    let mut game = Game::new_for_replay(&players, 0x1234_5678);
    let worker = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .map(|e| e.id)
        .expect("starting worker");
    let (worker_x, worker_y) = game
        .state
        .entities
        .get(worker)
        .map(|e| (e.pos_x(), e.pos_y()))
        .expect("worker position");
    let mut node = game
        .state
        .entities
        .iter()
        .filter(|e| e.kind == EntityKind::Steel)
        .min_by(|a, b| {
            let da = (a.pos_x() - worker_x).det_powi(2) + (a.pos_y() - worker_y).det_powi(2);
            let db = (b.pos_x() - worker_x).det_powi(2) + (b.pos_y() - worker_y).det_powi(2);
            da.total_cmp(&db).then_with(|| a.id.cmp(&b.id))
        })
        .map(|e| e.id)
        .expect("starting steel patch");

    set_internal_gather_order(&mut game, worker, node);
    for _ in 0..600 {
        game.tick();
        if matches!(
            game.state
                .entities
                .get(worker)
                .and_then(|e| e.gather_phase()),
            Some(GatherPhase::Harvesting)
        ) {
            break;
        }
    }
    assert_eq!(
        game.state
            .entities
            .get(worker)
            .and_then(|e| e.gather_phase()),
        Some(GatherPhase::Harvesting),
        "worker should reach and latch the starting patch before the Resource Depot is removed"
    );
    node = game
        .state
        .entities
        .get(worker)
        .and_then(|worker| worker.order().gather_node())
        .expect("worker should retain the patch selected after any occupied-node redirect");

    let (resource_depot, resource_depot_pos) = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::ResourceDepot)
        .map(|e| (e.id, (e.pos_x(), e.pos_y())))
        .expect("starting Resource Depot");
    game.state.entities.remove(resource_depot);
    let steel_before = game.state.players.iter().find(|p| p.id == 1).unwrap().steel;

    game.tick();
    assert_eq!(
        game.state
            .entities
            .get(worker)
            .and_then(|worker| worker.gather_phase()),
        Some(GatherPhase::WaitingForAnchor),
        "worker should retain its gather order and wait at the patch when coverage disappears"
    );
    assert_eq!(
        game.state.entities.node_slot_holder(node),
        None,
        "an anchor-waiting worker must release the patch mining slot"
    );
    assert_eq!(
        game.snapshot_for(1)
            .entities
            .iter()
            .find(|entity| entity.id == worker)
            .and_then(|entity| entity.latched_node),
        None,
        "anchor-waiting workers must not project a mining latch/X over the steel patch"
    );

    for _ in 0..(config::HARVEST_TICKS + 5) {
        game.tick();
    }

    let steel_after = game.state.players.iter().find(|p| p.id == 1).unwrap().steel;
    assert_eq!(
        steel_after, steel_before,
        "mining should not continue without a Resource Depot"
    );
    assert!(
        matches!(
            game.state.entities.get(worker).map(|e| e.order()),
            Some(Order::Gather(_))
        ),
        "worker should keep waiting without Resource Depot coverage"
    );

    game.state
        .entities
        .spawn_building(
            1,
            EntityKind::ResourceDepot,
            resource_depot_pos.0,
            resource_depot_pos.1,
            true,
        )
        .expect("replacement Resource Depot");
    game.tick();

    assert_eq!(
        game.state
            .entities
            .get(worker)
            .and_then(|worker| worker.gather_phase()),
        Some(GatherPhase::Harvesting),
        "waiting worker should begin mining when completed anchor coverage returns"
    );
    assert_eq!(
        game.state.entities.node_slot_holder(node),
        Some(worker),
        "resumed worker should claim the mining slot only after coverage is valid"
    );
}

#[test]
fn resource_snapshots_include_remaining_even_through_fog() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: "kriegsia".to_string(),
            name: "A".into(),
            color: "#fff".into(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: "kriegsia".to_string(),
            name: "B".into(),
            color: "#000".into(),
            is_ai: false,
        },
    ];
    let game = Game::new_for_replay(&players, 0x1234_5678);
    let snapshot = game.snapshot_for(1);
    let resources: Vec<_> = snapshot
        .entities
        .iter()
        .filter(|e| e.owner == 0 && (e.kind == kinds::STEEL || e.kind == kinds::OIL))
        .collect();

    assert!(
        resources.iter().all(|e| e.remaining.is_some()),
        "current resource snapshots expose remaining for all static resource nodes"
    );
}

/// Every player must receive the same relative resource layout, and all starting resources
/// must fall within the configured min/max distance from the Resource Depot.
#[test]
fn spawn_resource_distances_are_fair_and_symmetric() {
    let counts = [1, 2, 3, 4];
    for &pc in &counts {
        let players: Vec<PlayerInit> = (1..=pc)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: "kriegsia".to_string(),
                name: format!("P{id}"),
                color: "#fff".into(),
                is_ai: false,
            })
            .collect();
        let game = Game::new_for_replay(&players, 0x1234_5678);

        let mut all_player_dists: Vec<Vec<(EntityKind, f32)>> = Vec::new();
        for p in &game.state.players {
            let resource_depot = game
                .state
                .entities
                .iter()
                .find(|e| e.owner == p.id && e.kind == EntityKind::ResourceDepot)
                .expect("Resource Depot exists for every player");

            let mut dists = Vec::new();
            for e in game.state.entities.iter() {
                if e.owner != 0 || (!e.is_node()) {
                    continue;
                }
                let d_x = e.pos_x() - resource_depot.pos_x();
                let d_y = e.pos_y() - resource_depot.pos_y();
                let dist_tiles = (d_x * d_x + d_y * d_y).det_sqrt() / config::TILE_SIZE as f32;

                // Only consider nodes that belong to this player's start cluster.
                if dist_tiles <= config::START_RESOURCE_MAX_DIST_TILES + 1.0 {
                    dists.push((e.kind, dist_tiles));
                    assert!(
                        dist_tiles >= config::START_RESOURCE_MIN_DIST_TILES,
                        "player {} has a {:?} node too close ({:.2} tiles) to their Resource Depot",
                        p.id,
                        e.kind,
                        dist_tiles
                    );
                    assert!(
                        dist_tiles <= config::START_RESOURCE_MAX_DIST_TILES,
                        "player {} has a {:?} node too far ({:.2} tiles) from their Resource Depot",
                        p.id,
                        e.kind,
                        dist_tiles
                    );
                }
            }
            // Sort for deterministic comparison.
            dists.sort_by(|a, b| {
                let kind_ord =
                    crate::protocol::kind_to_wire(a.0).cmp(crate::protocol::kind_to_wire(b.0));
                if kind_ord != std::cmp::Ordering::Equal {
                    return kind_ord;
                }
                a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal)
            });
            all_player_dists.push(dists);
        }

        // Every player in the same match must have identical distance sets.
        if let Some(first) = all_player_dists.first() {
            for (i, other) in all_player_dists.iter().enumerate().skip(1) {
                assert_eq!(
                    first.len(),
                    other.len(),
                    "player count {}: player {} has a different number of nearby resources",
                    pc,
                    i + 1
                );
                for (j, ((ek_a, da), (ek_b, db))) in first.iter().zip(other.iter()).enumerate() {
                    assert_eq!(*ek_a, *ek_b, "mismatched resource kind at index {j}");
                    assert!(
                            (da - db).abs() < 0.01,
                            "player count {pc}: resource {j} distance mismatch — player 1 has {:.3} tiles, player {} has {:.3} tiles",
                            da,
                            i + 1,
                            db
                        );
                }
            }
        }
    }
}

#[test]
fn generated_oil_nodes_spawn_at_tile_centers() {
    for player_count in 1..=4 {
        let players: Vec<PlayerInit> = (1..=player_count)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: "kriegsia".to_string(),
                name: format!("P{id}"),
                color: "#fff".into(),
                is_ai: false,
            })
            .collect();

        for seed in [0, 1, 0x1234_5678] {
            let game = Game::new_for_replay(&players, seed);
            let mut oil_count = 0;
            let mut oil_tiles = Vec::new();
            for oil in game
                .state
                .entities
                .iter()
                .filter(|entity| entity.kind == EntityKind::Oil)
            {
                oil_count += 1;
                let (tile_x, tile_y) = game.state.map.tile_of(oil.pos_x(), oil.pos_y());
                let (center_x, center_y) = game.state.map.tile_center(tile_x, tile_y);
                assert!(
                    (oil.pos_x() - center_x).abs() < 0.001
                        && (oil.pos_y() - center_y).abs() < 0.001,
                    "oil node {} should be centered on tile ({tile_x}, {tile_y}), got ({:.3}, {:.3}) vs center ({:.3}, {:.3})",
                    oil.id,
                    oil.pos_x(),
                    oil.pos_y(),
                    center_x,
                    center_y
                );
                oil_tiles.push((oil.id, tile_x, tile_y));
            }
            for (index, &(a_id, a_x, a_y)) in oil_tiles.iter().enumerate() {
                for &(b_id, b_x, b_y) in oil_tiles.iter().skip(index + 1) {
                    assert!(
                        a_x.abs_diff(b_x) > 1 || a_y.abs_diff(b_y) > 1,
                        "oil nodes {a_id} and {b_id} should have one free tile between them, got tiles ({a_x}, {a_y}) and ({b_x}, {b_y})"
                    );
                }
            }
            assert!(
                oil_count > 0,
                "generated games should include oil nodes for player count {player_count}"
            );
        }
    }
}
