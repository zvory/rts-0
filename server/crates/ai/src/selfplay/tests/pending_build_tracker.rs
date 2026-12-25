use super::super::pending_build::{
    PendingBuildTracker, BUILD_SITE_CLEARANCE_GRACE_TICKS, PENDING_BUILD_STALE_TICKS,
};
use super::super::player_view::PlayerView;
use crate::config;
use rts_sim::game::command::SimCommand as Command;
use rts_sim::game::entity::EntityKind;
use rts_sim::protocol::{
    kinds, states, terrain, EntityView, MapInfo, PlayerStart, Snapshot, StartPayload,
};

#[cfg(test)]
fn pending_tracker_start_payload() -> StartPayload {
    StartPayload {
        player_id: 1,
        spectator: false,
        prediction_build_id: None,
        prediction_version: 0,
        match_run_id: None,
        capabilities: Default::default(),
        diagnostics: Default::default(),
        replay: None,
        lab: None,
        observer_view: None,
        tick: 0,
        map: MapInfo {
            width: 96,
            height: 96,
            tile_size: config::TILE_SIZE,
            terrain: vec![terrain::GRASS; 96 * 96],
            elevation: vec![0; 96 * 96],
            sun: None,
            night: false,
            weather: Default::default(),
            weather_cycle: None,
            moon_direction: rts_contract::default_moon_direction(),
            resources: Vec::new(),
            doodads: Vec::new(),
            concealment_tiles: Vec::new(),
            no_vehicle_tiles: Vec::new(),
            no_building_tiles: Vec::new(),
            no_entrenchment_tiles: Vec::new(),
            damage_reduction_tiles: Vec::new(),
            slow_movement_tiles: Vec::new(),
            unwalkable_tiles: Vec::new(),
        },
        players: vec![PlayerStart {
            id: 1,
            team_id: 1,
            faction_id: "kriegsia".to_string(),
            name: "Alpha".into(),
            color: "#4cc9f0".into(),
            is_ai: true,
            start_tile_x: 10,
            start_tile_y: 85,
        }],
    }
}

#[cfg(test)]
fn pending_tracker_snapshot(tick: u32, worker_x: f32, worker_y: f32) -> Snapshot {
    Snapshot {
        cosmic_energy: 0,
        tick,
        ground_decal_revision: 0,
        ground_decal_delta: None,
        world_combat_position: None,
        steel: 0,
        oil: 0,
        supply_used: 1,
        supply_cap: 10,
        auto_build: None,
        entities: vec![EntityView::new(
            2,
            1,
            kinds::WORKER,
            worker_x,
            worker_y,
            40,
            40,
            states::BUILD,
        )],
        resource_reset: false,
        resource_deltas: Vec::new(),
        smokes: Vec::new(),
        ability_objects: Vec::new(),
        trenches: Vec::new(),
        visible_tiles: Vec::new(),
        explored_tiles: Vec::new(),
        remembered_buildings: Vec::new(),
        remembered_anti_tank_guns: Vec::new(),
        events: Vec::new(),
        upgrades: Vec::new(),
        player_resources: Vec::new(),
        player_factions: Vec::new(),
        net_status: rts_sim::protocol::SnapshotNetStatus::default(),
    }
}

#[cfg(test)]
fn pending_tracker_view<'a>(
    tick: u32,
    start: &'a StartPayload,
    snapshot: &'a Snapshot,
) -> PlayerView<'a> {
    static EMPTY_LOSSES: std::collections::BTreeMap<
        u32,
        std::collections::BTreeMap<EntityKind, u32>,
    > = std::collections::BTreeMap::new();
    PlayerView {
        known_losses: &EMPTY_LOSSES,
        own_lifetime_mined: Default::default(),
        match_seed: 0,
        player_id: 1,
        tick,
        start,
        snapshot,
        alive_player_ids: &[1],
    }
}

#[test]
fn pending_build_tracker_keeps_moving_worker_past_stale_window() {
    let start = pending_tracker_start_payload();
    let mut tracker = PendingBuildTracker::default();
    tracker.record_commands(
        10,
        &[Command::Build {
            units: vec![2],
            building: EntityKind::ResourceDepot,
            tile_x: 48,
            tile_y: 70,
            queued: false,
        }],
    );

    for tick in [70, 130, 190, 250, 310, 370, 430] {
        let snapshot = pending_tracker_snapshot(tick, 100.0 + tick as f32, 200.0);
        tracker.observe(pending_tracker_view(tick, &start, &snapshot));
        assert_eq!(
            tracker.intents().len(),
            1,
            "moving expansion builder should remain reserved at tick {tick}"
        );
    }
}

#[test]
fn pending_build_tracker_expires_stuck_worker() {
    let start = pending_tracker_start_payload();
    let mut tracker = PendingBuildTracker::default();
    tracker.record_commands(
        10,
        &[Command::Build {
            units: vec![2],
            building: EntityKind::ResourceDepot,
            tile_x: 48,
            tile_y: 70,
            queued: false,
        }],
    );

    let first_snapshot = pending_tracker_snapshot(20, 100.0, 200.0);
    tracker.observe(pending_tracker_view(20, &start, &first_snapshot));
    let stale_tick = 20 + PENDING_BUILD_STALE_TICKS;
    let stale_snapshot = pending_tracker_snapshot(stale_tick, 100.0, 200.0);
    tracker.observe(pending_tracker_view(stale_tick, &start, &stale_snapshot));

    assert!(tracker.intents().is_empty());
    assert!(tracker.failed(EntityKind::ResourceDepot, 48, 70));
}

#[test]
fn pending_factory_build_waits_for_clearance_then_excludes_failed_site() {
    let start = pending_tracker_start_payload();
    let mut tracker = PendingBuildTracker::default();
    tracker.record_commands_with_factory_clearance(
        10,
        &[Command::Build {
            units: vec![2],
            building: EntityKind::Factory,
            tile_x: 20,
            tile_y: 70,
            queued: false,
        }],
        true,
    );

    let idle_snapshot = pending_tracker_snapshot(20, 100.0, 200.0);
    let mut idle_snapshot = idle_snapshot;
    idle_snapshot.entities[0].state = states::IDLE.to_string();
    tracker.observe(pending_tracker_view(20, &start, &idle_snapshot));
    assert_eq!(tracker.intents().len(), 1);
    assert!(!tracker.failed(EntityKind::Factory, 20, 70));

    let expiry_tick = 10 + BUILD_SITE_CLEARANCE_GRACE_TICKS;
    let expiry_snapshot = pending_tracker_snapshot(expiry_tick, 100.0, 200.0);
    let mut expiry_snapshot = expiry_snapshot;
    expiry_snapshot.entities[0].state = states::IDLE.to_string();
    tracker.observe(pending_tracker_view(expiry_tick, &start, &expiry_snapshot));

    assert!(tracker.intents().is_empty());
    assert!(tracker.failed(EntityKind::Factory, 20, 70));
}

#[test]
fn eco_keeps_stationary_resource_waits_then_expires_funded_stuck_orders() {
    let start = pending_tracker_start_payload();
    let mut tracker = PendingBuildTracker::default();
    tracker.record_commands(
        10,
        &[Command::Build {
            units: vec![2],
            building: EntityKind::Barracks,
            tile_x: 48,
            tile_y: 70,
            queued: false,
        }],
    );
    for tick in [20, 20 + PENDING_BUILD_STALE_TICKS, 2000] {
        let snapshot = pending_tracker_snapshot(tick, 100., 200.);
        tracker.observe_unfunded(pending_tracker_view(tick, &start, &snapshot));
        assert_eq!(tracker.intents().len(), 1);
        assert!(!tracker.failed(EntityKind::Barracks, 48, 70));
    }
    let tick = 2000 + PENDING_BUILD_STALE_TICKS;
    let mut funded = pending_tracker_snapshot(tick, 100., 200.);
    funded.steel = 10000;
    funded.oil = 10000;
    tracker.observe_unfunded(pending_tracker_view(tick, &start, &funded));
    assert!(tracker.intents().is_empty());
}
