use super::*;
use crate::game::entity::{EntityKind, EntityStore, GatherPhase, Order, OrderIntent};
use crate::game::map::Map;
use crate::game::services::move_coordinator::MoveCoordinator;
use crate::game::services::occupancy::{footprint_center, Occupancy};
use crate::game::services::pathing::PathingService;
use crate::game::teams::TeamRelations;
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

fn team_relations(players: &[(u32, u32)]) -> TeamRelations {
    TeamRelations::from_player_teams(players.iter().copied())
}

fn spawn_completed_mining_anchor(entities: &mut EntityStore, owner: u32, x: f32, y: f32) {
    entities
        .spawn_building(
            owner,
            EntityKind::ResourceDepot,
            x - config::TILE_SIZE as f32 * 2.0,
            y,
            true,
        )
        .expect("completed mining anchor should spawn");
}

#[test]
fn entering_harvesting_clears_pending_queued_orders() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (resource_depot_x, resource_depot_y) =
        footprint_center(&map, EntityKind::ResourceDepot, 4, 4);
    entities
        .spawn_building(
            1,
            EntityKind::ResourceDepot,
            resource_depot_x,
            resource_depot_y,
            true,
        )
        .expect("resource depot should spawn");
    let node = entities
        .spawn_node(EntityKind::Steel, resource_depot_x + 48.0, resource_depot_y)
        .expect("steel node should spawn");
    let (nx, ny) = entities
        .get(node)
        .map(|n| (n.pos_x(), n.pos_y()))
        .expect("node pos");
    let worker = entities
        .spawn_unit(1, EntityKind::Worker, nx, ny)
        .expect("worker should spawn");
    {
        let w = entities.get_mut(worker).expect("worker should exist");
        w.set_order(Order::gather(node));
        w.set_target_id(Some(node));
        w.append_queued_order(OrderIntent::move_to(nx + 96.0, ny));
    }

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        1,
    );

    let w = entities.get(worker).expect("worker should exist");
    assert_eq!(
        w.gather_phase(),
        Some(GatherPhase::Harvesting),
        "worker in interact range should transition to harvesting"
    );
    assert!(
        w.queued_orders().is_empty(),
        "harvesting transition is terminal; queued handoff orders should be dropped"
    );
}

#[test]
fn gatherer_waits_at_patch_until_completed_anchor_exists() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let node_pos = map.tile_center(12, 12);
    let node = entities
        .spawn_node(EntityKind::Steel, node_pos.0, node_pos.1)
        .expect("steel node should spawn");
    let worker = entities
        .spawn_unit(1, EntityKind::Worker, node_pos.0, node_pos.1)
        .expect("worker should spawn");
    entities
        .get_mut(worker)
        .expect("worker should exist")
        .set_order(Order::gather(node));

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        1,
    );

    assert_eq!(
        entities
            .get(worker)
            .and_then(|worker| worker.gather_phase()),
        Some(GatherPhase::WaitingForAnchor),
        "worker at an uncovered patch should keep a waiting gather order"
    );
    assert_eq!(entities.node_slot_holder(node), None);

    spawn_completed_mining_anchor(&mut entities, 1, node_pos.0, node_pos.1);
    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        2,
    );

    assert_eq!(
        entities
            .get(worker)
            .and_then(|worker| worker.gather_phase()),
        Some(GatherPhase::Harvesting),
        "worker should harvest as soon as anchor coverage becomes valid"
    );
    assert_eq!(entities.node_slot_holder(node), Some(worker));
}

#[test]
fn worker_direct_oil_gather_order_is_idled() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (resource_depot_x, resource_depot_y) =
        footprint_center(&map, EntityKind::ResourceDepot, 4, 4);
    entities
        .spawn_building(
            1,
            EntityKind::ResourceDepot,
            resource_depot_x,
            resource_depot_y,
            true,
        )
        .expect("resource depot should spawn");
    let oil = entities
        .spawn_node(EntityKind::Oil, resource_depot_x + 48.0, resource_depot_y)
        .expect("oil node should spawn");
    let worker = entities
        .spawn_unit(
            1,
            EntityKind::Worker,
            resource_depot_x + 48.0,
            resource_depot_y,
        )
        .expect("worker should spawn");
    {
        let w = entities.get_mut(worker).expect("worker should exist");
        w.set_order(Order::gather(oil));
        w.set_target_id(Some(oil));
    }

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        1,
    );

    let w = entities.get(worker).expect("worker should exist");
    assert!(
        !matches!(w.order(), Order::Gather(_)),
        "workers must not direct-mine oil patches"
    );
    assert_eq!(
        entities.node_slot_holder(oil),
        None,
        "oil patches should not reserve worker mining slots"
    );
}

#[test]
fn direct_gatherer_cannot_share_a_steel_patch_with_an_extractor() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let node_pos = map.tile_center(12, 12);
    spawn_completed_mining_anchor(&mut entities, 1, node_pos.0, node_pos.1);
    let node = entities
        .spawn_node(EntityKind::Steel, node_pos.0, node_pos.1)
        .expect("steel node should spawn");
    entities
        .spawn_building(1, EntityKind::SteelMine, node_pos.0, node_pos.1, true)
        .expect("steel mine should spawn");
    let gatherer = entities
        .spawn_unit(1, EntityKind::Golem, node_pos.0, node_pos.1)
        .expect("gatherer should spawn");
    entities
        .get_mut(gatherer)
        .expect("gatherer should exist")
        .set_order(Order::gather(node));

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[(1, 1)]),
        1,
    );

    assert_eq!(entities.node_slot_holder(node), None);
    assert!(
        !matches!(
            entities.get(gatherer).expect("gatherer").order(),
            Order::Gather(_)
        ),
        "an extractor-owned patch must not enter direct harvesting"
    );
}

#[test]
fn completed_pump_jack_mines_overlapping_oil_at_worker_rate() {
    for golden in [false, true] {
        let load = config::OIL_LOAD * if golden { 2 } else { 1 };
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let (pump_x, pump_y) = footprint_center(&map, EntityKind::PumpJack, 4, 4);
        let oil = entities
            .spawn_base_node(EntityKind::Oil, pump_x, pump_y, golden)
            .expect("oil node should spawn");
        entities
            .spawn_building(1, EntityKind::PumpJack, pump_x, pump_y, true)
            .expect("pump jack should spawn");
        spawn_completed_mining_anchor(&mut entities, 1, pump_x, pump_y);
        let teams = team_relations(&[(1, 1)]);
        let oil_before = entities
            .get(oil)
            .and_then(|node| node.remaining())
            .expect("oil node remaining");

        let mut payouts = Vec::new();

        for _ in 0..config::HARVEST_TICKS {
            payouts.extend(pump_jack::tick(&mut entities, &teams));
        }

        assert_eq!(payouts.len(), 1);
        assert_eq!(payouts[0].owner, 1);
        assert_eq!(
            payouts[0].amount, load,
            "Pump Jack should pay the same oil load as one worker harvest"
        );
        assert_eq!(
            entities.get(oil).and_then(|node| node.remaining()),
            Some(oil_before - load),
            "Pump Jack income should deplete the oil node by the paid amount"
        );
    }
}

#[test]
fn completed_steel_mine_mines_overlapping_steel_at_extractor_rate() {
    for golden in [false, true] {
        let load = config::STEEL_LOAD * if golden { 2 } else { 1 };
        let map = flat_map(24);
        let mut entities = EntityStore::new();
        let (mine_x, mine_y) = footprint_center(&map, EntityKind::SteelMine, 4, 4);
        let steel = entities
            .spawn_base_node(EntityKind::Steel, mine_x, mine_y, golden)
            .expect("steel node should spawn");
        entities
            .spawn_building(1, EntityKind::SteelMine, mine_x, mine_y, true)
            .expect("steel mine should spawn");
        spawn_completed_mining_anchor(&mut entities, 1, mine_x, mine_y);
        let teams = team_relations(&[(1, 1)]);
        let steel_before = entities
            .get(steel)
            .and_then(|node| node.remaining())
            .expect("steel node remaining");

        let mut payouts = Vec::new();
        for _ in 0..config::HARVEST_TICKS {
            payouts.extend(pump_jack::tick(&mut entities, &teams));
        }

        assert_eq!(payouts.len(), 1);
        assert_eq!(payouts[0].owner, 1);
        assert_eq!(payouts[0].kind, EntityKind::Steel);
        assert_eq!(payouts[0].amount, load);
        assert_eq!(
            entities.get(steel).and_then(|node| node.remaining()),
            Some(steel_before - load)
        );
    }
}

#[test]
fn pump_jack_waits_for_a_completed_friendly_mining_anchor() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let (pump_x, pump_y) = footprint_center(&map, EntityKind::PumpJack, 4, 4);
    let (far_x, far_y) = footprint_center(&map, EntityKind::ResourceDepot, 24, 24);
    let oil = entities
        .spawn_node(EntityKind::Oil, pump_x, pump_y)
        .expect("oil node should spawn");
    let pump = entities
        .spawn_building(1, EntityKind::PumpJack, pump_x, pump_y, true)
        .expect("pump jack should spawn");
    entities
        .spawn_building(1, EntityKind::ResourceDepot, far_x, far_y, true)
        .expect("distant owned resource depot should spawn");
    spawn_completed_mining_anchor(&mut entities, 3, pump_x, pump_y);
    let incomplete_ally = entities
        .spawn_building(
            2,
            EntityKind::ResourceDepot,
            pump_x,
            pump_y - config::TILE_SIZE as f32 * 2.0,
            false,
        )
        .expect("incomplete allied resource depot should spawn");
    let teams = team_relations(&[(1, 7), (2, 7), (3, 3)]);
    let oil_before = entities
        .get(oil)
        .and_then(|node| node.remaining())
        .expect("oil node remaining");

    assert!(
        !ExtractorSites::collect(&entities).active(&entities, &teams, pump),
        "inactive extraction query should match the payout gate"
    );

    for _ in 0..config::HARVEST_TICKS.saturating_mul(2) {
        assert!(pump_jack::tick(&mut entities, &teams).is_empty());
    }
    assert_eq!(
        entities.get(oil).and_then(|node| node.remaining()),
        Some(oil_before),
        "distant owned, nearby enemy, and incomplete allied anchors must not enable extraction"
    );

    let _ = entities.remove(incomplete_ally);
    spawn_completed_mining_anchor(&mut entities, 2, pump_x, pump_y);
    assert!(
        ExtractorSites::collect(&entities).active(&entities, &teams, pump),
        "completed allied anchor should activate the projected extractor state"
    );
    let mut payouts = Vec::new();
    for _ in 0..config::HARVEST_TICKS {
        payouts.extend(pump_jack::tick(&mut entities, &teams));
    }

    assert_eq!(payouts.len(), 1);
    assert_eq!(payouts[0].owner, 1);
    assert_eq!(payouts[0].amount, config::OIL_LOAD);
    assert_eq!(
        entities.get(oil).and_then(|node| node.remaining()),
        Some(oil_before - config::OIL_LOAD),
        "a completed allied mining anchor should activate the Pump Jack"
    );
}

#[test]
fn pump_jack_disappears_with_its_depleted_oil_patch() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (pump_x, pump_y) = footprint_center(&map, EntityKind::PumpJack, 4, 4);
    let oil = entities
        .spawn_node(EntityKind::Oil, pump_x, pump_y)
        .expect("oil node should spawn");
    let pump = entities
        .spawn_building(1, EntityKind::PumpJack, pump_x, pump_y, true)
        .expect("pump jack should spawn");
    spawn_completed_mining_anchor(&mut entities, 1, pump_x, pump_y);
    let teams = team_relations(&[(1, 1)]);
    let remaining_before_final_load = entities
        .get(oil)
        .and_then(|node| node.remaining())
        .expect("oil node remaining")
        .saturating_sub(config::OIL_LOAD);
    entities
        .get_mut(oil)
        .expect("oil node should exist")
        .harvest_resources(remaining_before_final_load);

    for _ in 0..config::HARVEST_TICKS.saturating_sub(1) {
        assert!(pump_jack::tick(&mut entities, &teams).is_empty());
        assert!(entities.contains(pump));
    }

    let payouts = pump_jack::tick(&mut entities, &teams);

    assert_eq!(payouts.len(), 1);
    assert_eq!(payouts[0].amount, config::OIL_LOAD);
    assert_eq!(entities.get(oil).and_then(|node| node.remaining()), Some(0));
    assert!(
        !entities.contains(pump),
        "Pump Jack should disappear when it extracts the last oil"
    );
}

#[test]
fn pump_jack_does_not_retarget_another_oil_patch_after_depletion() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (pump_x, pump_y) = footprint_center(&map, EntityKind::PumpJack, 4, 4);
    let depleted_oil = entities
        .spawn_node(EntityKind::Oil, pump_x, pump_y)
        .expect("oil node should spawn");
    let other_oil = entities
        .spawn_node(
            EntityKind::Oil,
            pump_x + config::TILE_SIZE as f32 * 0.25,
            pump_y,
        )
        .expect("second oil node should spawn");
    let pump = entities
        .spawn_building(1, EntityKind::PumpJack, pump_x, pump_y, true)
        .expect("pump jack should spawn");
    spawn_completed_mining_anchor(&mut entities, 1, pump_x, pump_y);
    let teams = team_relations(&[(1, 1)]);
    let remaining_before_final_load = entities
        .get(depleted_oil)
        .and_then(|node| node.remaining())
        .expect("oil node remaining")
        .saturating_sub(config::OIL_LOAD);
    entities
        .get_mut(depleted_oil)
        .expect("oil node should exist")
        .harvest_resources(remaining_before_final_load);
    let other_oil_before = entities
        .get(other_oil)
        .and_then(|node| node.remaining())
        .expect("second oil node remaining");

    let mut payouts = Vec::new();
    for _ in 0..config::HARVEST_TICKS {
        payouts.extend(pump_jack::tick(&mut entities, &teams));
    }

    assert_eq!(payouts.len(), 1);
    assert_eq!(payouts[0].amount, config::OIL_LOAD);
    assert!(
        !entities.contains(pump),
        "Pump Jack should disappear when its supporting patch is depleted"
    );
    assert_eq!(
        entities.get(other_oil).and_then(|node| node.remaining()),
        Some(other_oil_before),
        "Pump Jack must not retarget another oil patch in its footprint"
    );
}

#[test]
fn pump_jack_mines_only_oil_centered_in_its_footprint() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (pump_x, pump_y) = footprint_center(&map, EntityKind::PumpJack, 4, 4);
    let (adjacent_x, adjacent_y) = footprint_center(&map, EntityKind::PumpJack, 5, 4);
    let adjacent_oil = entities
        .spawn_node(EntityKind::Oil, adjacent_x, adjacent_y)
        .expect("adjacent oil node should spawn");
    let centered_oil = entities
        .spawn_node(EntityKind::Oil, pump_x, pump_y)
        .expect("centered oil node should spawn");
    entities
        .spawn_building(1, EntityKind::PumpJack, pump_x, pump_y, true)
        .expect("pump jack should spawn");
    spawn_completed_mining_anchor(&mut entities, 1, pump_x, pump_y);
    let teams = team_relations(&[(1, 1)]);
    let adjacent_before = entities
        .get(adjacent_oil)
        .and_then(|node| node.remaining())
        .expect("adjacent oil remaining");
    let centered_before = entities
        .get(centered_oil)
        .and_then(|node| node.remaining())
        .expect("centered oil remaining");

    let mut payouts = Vec::new();
    for _ in 0..config::HARVEST_TICKS {
        payouts.extend(pump_jack::tick(&mut entities, &teams));
    }

    assert_eq!(payouts.len(), 1);
    assert_eq!(
        entities.get(adjacent_oil).and_then(|node| node.remaining()),
        Some(adjacent_before),
        "edge-touching adjacent oil must not be depleted by this Pump Jack"
    );
    assert_eq!(
        entities.get(centered_oil).and_then(|node| node.remaining()),
        Some(centered_before - config::OIL_LOAD),
        "Pump Jack should extract from the oil whose center lies inside its footprint"
    );
}

#[test]
fn occupied_resource_arrival_redirects_to_nearest_same_resource_node() {
    let map = flat_map(32);
    let mut entities = EntityStore::new();
    let (resource_depot_x, resource_depot_y) =
        footprint_center(&map, EntityKind::ResourceDepot, 4, 4);
    entities
        .spawn_building(
            1,
            EntityKind::ResourceDepot,
            resource_depot_x,
            resource_depot_y,
            true,
        )
        .expect("resource depot should spawn");
    let occupied = entities
        .spawn_node(EntityKind::Steel, resource_depot_x + 48.0, resource_depot_y)
        .expect("occupied steel node should spawn");
    let nearby = entities
        .spawn_node(
            EntityKind::Steel,
            resource_depot_x + 48.0 + config::TILE_SIZE as f32 * 3.0,
            resource_depot_y,
        )
        .expect("nearby steel node should spawn");
    let farther = entities
        .spawn_node(
            EntityKind::Steel,
            resource_depot_x + 48.0 + config::TILE_SIZE as f32 * 6.0,
            resource_depot_y,
        )
        .expect("farther steel node should spawn");
    let oil = entities
        .spawn_node(
            EntityKind::Oil,
            resource_depot_x + 48.0 + config::TILE_SIZE as f32 * 2.0,
            resource_depot_y,
        )
        .expect("nearby oil node should spawn");
    let (nx, ny) = entities
        .get(occupied)
        .map(|n| (n.pos_x(), n.pos_y()))
        .expect("node pos");
    let holder = entities
        .spawn_unit(1, EntityKind::Worker, nx, ny)
        .expect("slot holder should spawn");
    {
        let h = entities.get_mut(holder).expect("holder should exist");
        h.set_order(Order::gather(occupied));
        h.mark_gather_phase(GatherPhase::Harvesting);
    }
    assert!(entities.claim_miner(occupied, holder));
    let bouncer = entities
        .spawn_unit(1, EntityKind::Worker, nx, ny)
        .expect("bouncing worker should spawn");
    {
        let w = entities.get_mut(bouncer).expect("worker should exist");
        w.set_order(Order::gather(occupied));
        w.set_target_id(Some(occupied));
    }

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        1,
    );

    let w = entities.get(bouncer).expect("worker should exist");
    assert_eq!(w.order().gather_node(), Some(nearby));
    assert_eq!(w.target_id(), Some(nearby));
    assert_ne!(w.order().gather_node(), Some(oil));
    assert_ne!(w.order().gather_node(), Some(farther));
}

#[test]
fn occupied_resource_without_free_neighbor_moves_worker_to_open_grass_and_stops_queue() {
    let map = flat_map(24);
    let mut entities = EntityStore::new();
    let (resource_depot_x, resource_depot_y) =
        footprint_center(&map, EntityKind::ResourceDepot, 4, 4);
    entities
        .spawn_building(
            1,
            EntityKind::ResourceDepot,
            resource_depot_x,
            resource_depot_y,
            true,
        )
        .expect("resource depot should spawn");
    let occupied = entities
        .spawn_node(EntityKind::Steel, resource_depot_x + 48.0, resource_depot_y)
        .expect("occupied steel node should spawn");
    let (nx, ny) = entities
        .get(occupied)
        .map(|n| (n.pos_x(), n.pos_y()))
        .expect("node pos");
    let holder = entities
        .spawn_unit(1, EntityKind::Worker, nx, ny)
        .expect("slot holder should spawn");
    {
        let h = entities.get_mut(holder).expect("holder should exist");
        h.set_order(Order::gather(occupied));
        h.mark_gather_phase(GatherPhase::Harvesting);
    }
    assert!(entities.claim_miner(occupied, holder));
    let bouncer = entities
        .spawn_unit(1, EntityKind::Worker, nx, ny)
        .expect("bouncing worker should spawn");
    {
        let w = entities.get_mut(bouncer).expect("worker should exist");
        w.set_order(Order::gather(occupied));
        w.set_target_id(Some(occupied));
        w.append_queued_order(OrderIntent::move_to(nx + 96.0, ny));
    }

    let occ = Occupancy::build(&map, &entities);
    let mut pathing = PathingService::new(1024, 32);
    pathing.advance_tick(1);
    let mut coordinator = MoveCoordinator::new(&mut pathing, &map, &occ, 1);
    let mut players = Vec::new();

    gather_system(
        &map,
        &mut entities,
        &mut players,
        &occ,
        &mut coordinator,
        &team_relations(&[]),
        1,
    );

    let w = entities.get(bouncer).expect("worker should exist");
    assert!(
        matches!(w.order(), Order::Move(_)),
        "worker should move off the full resource line when no free same-resource node exists"
    );
    assert!(
        w.queued_orders().is_empty(),
        "fallback move is terminal so the worker stops after moving to open grass"
    );
    let goal = w.path_goal().expect("fallback move should have a goal");
    let goal_tile = map.tile_of(goal.0, goal.1);
    assert_eq!(map.terrain_at(goal_tile.0, goal_tile.1), terrain::GRASS);
    assert_ne!(goal_tile, map.tile_of(nx, ny));
}
