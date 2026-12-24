use super::*;
use crate::game::ability::AbilityKind;
use crate::game::entity::Order;
use crate::rules::faction::EMPTY_FIXTURE_FACTION_ID;

fn owned_kind_count(game: &Game, owner: u32, kind: EntityKind) -> usize {
    game.state
        .entities
        .iter()
        .filter(|e| e.owner == owner && e.kind == kind)
        .count()
}

#[test]
fn fixture_faction_start_uses_catalog_loadout_and_shared_resources() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Kriegsia".to_string(),
            color: "#cc1111".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: EMPTY_FIXTURE_FACTION_ID.to_string(),
            name: "Fixture".to_string(),
            color: "#1133bb".to_string(),
            is_ai: false,
        },
    ];
    let game = Game::new(&players, 9);
    game.assert_invariants();

    let fixture = game.state.players.iter().find(|p| p.id == 2).unwrap();
    assert_eq!(fixture.faction_id, EMPTY_FIXTURE_FACTION_ID);
    assert_eq!(fixture.steel, 125);
    assert_eq!(fixture.oil, 25);
    assert_eq!(game.snapshot_for(2).supply_cap, config::PLAYER_SUPPLY_CAP);
    assert_eq!(
        fixture.supply_used,
        crate::rules::economy::supply_cost(EntityKind::ScoutCar)
    );
    assert_eq!(owned_kind_count(&game, 2, EntityKind::Depot), 1);
    assert_eq!(owned_kind_count(&game, 2, EntityKind::ScoutCar), 1);
    assert_eq!(owned_kind_count(&game, 2, EntityKind::ResourceDepot), 0);
    assert_eq!(owned_kind_count(&game, 2, EntityKind::Worker), 0);

    let loadout = game
        .starting_loadouts()
        .iter()
        .find(|loadout| loadout.player_id == 2)
        .unwrap();
    assert_eq!(loadout.faction_id, EMPTY_FIXTURE_FACTION_ID);
    assert_eq!(loadout.loadout_id, "phase2_empty_fixture.scout_depot");
    assert_eq!(loadout.starting_steel, 125);
    assert_eq!(loadout.starting_oil, 25);

    let resource_nodes = game
        .state
        .entities
        .iter()
        .filter(|e| e.kind.is_node())
        .count();
    assert!(
        resource_nodes > 0,
        "fixture starts still use universal Steel/Oil nodes"
    );
}

#[test]
fn unknown_faction_start_and_commands_fail_closed() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: "unknown_faction".to_string(),
        name: "Unknown".to_string(),
        color: "#cc1111".to_string(),
        is_ai: false,
    }];
    let mut game = Game::new(&players, 9);
    game.assert_invariants();

    assert_eq!(
        game.state
            .entities
            .iter()
            .filter(|entity| entity.kind.is_node())
            .count(),
        game.state.map.base_sites.len()
            * (config::STEEL_PATCHES_PER_BASE as usize + config::OIL_PATCHES_PER_BASE as usize),
        "an invalid faction must not leave its permanent start/base site without resources"
    );

    assert_eq!(
        (
            game.state.players[0].steel,
            game.state.players[0].oil,
            game.state.players[0].supply_used,
        ),
        (0, 0, 0)
    );
    assert_eq!(owned_kind_count(&game, 1, EntityKind::ResourceDepot), 0);
    let loadout = &game.starting_loadouts()[0];
    assert_eq!(loadout.loadout_id, "unknown_faction.invalid");
    assert_eq!((loadout.starting_steel, loadout.starting_oil), (0, 0));

    let (x, y) = game.state.map.tile_center(4, 4);
    let worker = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Worker, x, y)
        .unwrap();
    let resource_depot = game
        .state
        .entities
        .spawn_building(1, EntityKind::ResourceDepot, x + 96.0, y, true)
        .unwrap();
    let engineering_complex = game
        .state
        .entities
        .spawn_building(1, EntityKind::EngineeringComplex, x + 448.0, y, true)
        .unwrap();
    let artillery = game
        .state
        .entities
        .spawn_unit(1, EntityKind::Artillery, x, y + 96.0)
        .unwrap();
    let node = game
        .state
        .entities
        .spawn_node(EntityKind::Steel, x + 320.0, y + 320.0)
        .unwrap();
    systems::recompute_supply(&mut game.state.players, &game.state.entities);
    let resources_before = (
        game.state.players[0].steel,
        game.state.players[0].oil,
        game.state.players[0].supply_used,
    );
    assert_eq!(resources_before, (0, 0, 0));

    for cmd in [
        SimCommand::Build {
            units: vec![worker],
            building: EntityKind::Depot,
            tile_x: 8,
            tile_y: 8,
            queued: false,
        },
        SimCommand::Train {
            building: resource_depot,
            unit: EntityKind::Worker,
        },
        SimCommand::Research {
            building: engineering_complex,
            upgrade: upgrade::UpgradeKind::TankUnlock,
        },
        SimCommand::Gather {
            units: vec![worker],
            node,
            queued: false,
        },
        SimCommand::UseAbility {
            target_id: None,
            ability: AbilityKind::PointFire,
            units: vec![artillery],
            x: Some(x + 256.0),
            y: Some(y + 96.0),
            queued: false,
        },
    ] {
        game.enqueue(1, cmd);
    }
    game.tick();

    assert_eq!(
        (
            game.state.players[0].steel,
            game.state.players[0].oil,
            game.state.players[0].supply_used,
        ),
        resources_before,
        "rejected unknown-faction commands must not spend resources or reserve supply"
    );
    assert!(!matches!(
        game.state.entities.get(worker).expect("worker").order(),
        Order::Build(_) | Order::Gather(_)
    ));
    assert!(game
        .state
        .entities
        .get(resource_depot)
        .expect("resource depot")
        .prod_queue()
        .is_empty());
    assert!(game
        .state
        .entities
        .get(engineering_complex)
        .expect("engineering complex")
        .research_queue()
        .is_empty());
    let artillery = game.state.entities.get(artillery).expect("artillery");
    assert!(!matches!(artillery.order(), Order::Ability(_)));
    assert_eq!(artillery.ability_cooldown_ticks(AbilityKind::PointFire), 0);
}

#[test]
fn standard_starting_loadout_matches_phase0_inventory() {
    assert_eq!(config::STARTING_WORKERS, 1);
    assert_eq!(config::STARTING_RIFLEMEN, 4);
    assert_eq!(config::STARTING_STEEL_MINES, 6);
    assert_eq!(config::STARTING_PUMP_JACKS, 1);
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: "kriegsia".to_string(),
            name: "One".to_string(),
            color: "#cc1111".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: "kriegsia".to_string(),
            name: "Two".to_string(),
            color: "#1133bb".to_string(),
            is_ai: false,
        },
    ];
    let game = Game::new(&players, 7);

    assert_eq!(game.starting_steel(), config::STARTING_STEEL);
    assert_eq!(game.starting_oil(), config::STARTING_OIL);
    assert_eq!(game.starting_loadouts()[0].loadout_id, "kriegsia.standard");

    for player in &game.state.players {
        assert_eq!(player.faction_id, DEFAULT_FACTION_ID);
        assert_eq!(player.steel, config::STARTING_STEEL);
        assert_eq!(player.oil, config::STARTING_OIL);
        assert_eq!(
            game.snapshot_for(player.id).supply_cap,
            config::PLAYER_SUPPLY_CAP
        );
        assert_eq!(
            player.supply_used,
            crate::rules::economy::supply_cost(EntityKind::Worker) * config::STARTING_WORKERS
                + crate::rules::economy::supply_cost(EntityKind::Rifleman)
                    * config::STARTING_RIFLEMEN
        );
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::ResourceDepot),
            1
        );
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::Worker),
            config::STARTING_WORKERS as usize
        );
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::Rifleman),
            config::STARTING_RIFLEMEN as usize
        );
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::SteelMine),
            config::STARTING_STEEL_MINES as usize
        );
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::PumpJack),
            config::STARTING_PUMP_JACKS as usize
        );
        assert_eq!(owned_kind_count(&game, player.id, EntityKind::Depot), 0);
        assert_eq!(owned_kind_count(&game, player.id, EntityKind::Barracks), 0);
        assert_eq!(owned_kind_count(&game, player.id, EntityKind::Factory), 0);
        assert_eq!(
            owned_kind_count(&game, player.id, EntityKind::Steelworks),
            0
        );
    }

    assert!(game
        .state
        .entities
        .iter()
        .any(|e| e.owner == 0 && e.kind == EntityKind::Steel));
    assert!(game
        .state
        .entities
        .iter()
        .any(|e| e.owner == 0 && e.kind == EntityKind::Oil));

    let start = game.start_payload();
    assert!(start
        .players
        .iter()
        .all(|player| player.faction_id == DEFAULT_FACTION_ID));
    assert!(game
        .player_inits()
        .iter()
        .all(|player| player.faction_id == DEFAULT_FACTION_ID));
}

#[test]
fn starting_riflemen_form_an_outward_facing_defensive_line() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "One".to_string(),
            color: "#cc1111".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Two".to_string(),
            color: "#1133bb".to_string(),
            is_ai: false,
        },
    ];
    let game = Game::new(&players, 7);
    let tile_size = config::TILE_SIZE as f32;

    for (index, player) in players.iter().enumerate() {
        let start = game.state.map.starts[index];
        let depot = game.state.map.tile_center(start.0, start.1);
        let target = defensive_target_for_player(&game.state.map, &players, index, start);
        let angle = (target.1 - depot.1).det_atan2(target.0 - depot.0);
        let forward = (angle.det_cos(), angle.det_sin());
        let lateral = (-forward.1, forward.0);
        let mut lateral_offsets = game
            .state
            .entities
            .iter()
            .filter(|entity| entity.owner == player.id && entity.kind == EntityKind::Rifleman)
            .map(|entity| {
                let offset = (entity.pos_x() - depot.0, entity.pos_y() - depot.1);
                let forward_distance = offset.0 * forward.0 + offset.1 * forward.1;
                assert!((forward_distance - 4.0 * tile_size).abs() < 0.01);
                assert!((entity.facing() - angle).abs() < 0.001);
                assert!(
                    (entity.weapon_facing().expect("rifleman weapon facing") - angle).abs() < 0.001
                );
                offset.0 * lateral.0 + offset.1 * lateral.1
            })
            .collect::<Vec<_>>();
        lateral_offsets.sort_by(f32::total_cmp);

        let expected = [-1.5, -0.5, 0.5, 1.5].map(|tiles| tiles * tile_size);
        for (actual, expected) in lateral_offsets.into_iter().zip(expected) {
            assert!((actual - expected).abs() < 0.01);
        }
    }
}

#[test]
fn starting_protection_covers_the_defensive_line_without_manhattan_overreach() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: DEFAULT_FACTION_ID.to_string(),
        name: "One".to_string(),
        color: "#cc1111".to_string(),
        is_ai: false,
    }];

    // The outer rifleman is four tiles forward and 1.5 tiles lateral: 4.27 tiles radially.
    assert_eq!(starting_protection_radius_tiles(&players), 5);
}

#[test]
fn free_for_all_defensive_line_targets_the_nearest_enemy_base() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "One".to_string(),
            color: "#cc1111".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Two".to_string(),
            color: "#11cc33".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 3,
            team_id: 3,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Three".to_string(),
            color: "#1133bb".to_string(),
            is_ai: false,
        },
    ];
    let game = Game::new(&players, 7);
    let start = game.state.map.starts[0];
    let target = defensive_target_for_player(&game.state.map, &players, 0, start);
    let enemy_starts = [game.state.map.starts[1], game.state.map.starts[2]];
    let expected = enemy_starts
        .into_iter()
        .min_by_key(|(x, y)| {
            let dx = i64::from(*x) - i64::from(start.0);
            let dy = i64::from(*y) - i64::from(start.1);
            dx * dx + dy * dy
        })
        .map(|tile| game.state.map.tile_center(tile.0, tile.1))
        .expect("FFA should have an enemy start");

    assert_eq!(target, expected);
}

fn spawned_resource_sites(map: &Map) -> EntityStore {
    let mut entities = EntityStore::new();
    for &start in &map.starts {
        spawn_base_resources(&mut entities, map, start);
    }
    for &site in &map.base_sites {
        if !map.starts.contains(&site) {
            spawn_base_resources(&mut entities, map, site);
        }
    }
    entities
}

#[test]
fn default_spawns_resources_for_every_base_site_with_one_player() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: DEFAULT_FACTION_ID.to_string(),
        name: "Solo".to_string(),
        color: "#cc1111".to_string(),
        is_ai: false,
    }];
    let game = Game::new(&players, 0x1020_3040);
    let base_count = game.state.map.base_sites.len();

    assert_eq!(owned_kind_count(&game, 1, EntityKind::Worker), 1);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::SteelMine), 6);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::PumpJack), 1);
    let resource_depot = game
        .state
        .entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::ResourceDepot)
        .map(|entity| entity.id)
        .expect("standard start should contain a Resource Depot");
    for mine in game
        .state
        .entities
        .iter()
        .filter(|entity| entity.owner == 1 && entity.kind == EntityKind::SteelMine)
    {
        assert_eq!(
            mine.resource_extractor_producer_id(),
            Some(resource_depot),
            "starting mines must belong to the depot job that replaces them"
        );
        assert!(game.state.entities.iter().any(|node| {
            node.kind == EntityKind::Steel
                && (node.pos_x() - mine.pos_x()).abs() <= 0.001
                && (node.pos_y() - mine.pos_y()).abs() <= 0.001
        }));
    }
    let pump_jack = game
        .state
        .entities
        .iter()
        .find(|entity| entity.owner == 1 && entity.kind == EntityKind::PumpJack)
        .expect("standard start should contain one completed Pump Jack");
    assert!(!pump_jack.under_construction());
    assert_eq!(
        pump_jack.resource_extractor_producer_id(),
        Some(resource_depot),
        "starting Pump Jack must belong to the home depot's automatic job"
    );
    assert!(game.state.entities.iter().any(|node| {
        node.kind == EntityKind::Oil
            && (node.pos_x() - pump_jack.pos_x()).abs() <= 0.001
            && (node.pos_y() - pump_jack.pos_y()).abs() <= 0.001
    }));

    assert_eq!(
        game.state
            .entities
            .iter()
            .filter(|entity| entity.kind == EntityKind::Steel)
            .count(),
        base_count * config::STEEL_PATCHES_PER_BASE as usize,
    );
    assert_eq!(
        game.state
            .entities
            .iter()
            .filter(|entity| entity.kind == EntityKind::Oil)
            .count(),
        base_count * config::OIL_PATCHES_PER_BASE as usize,
    );
}

#[test]
fn authored_tank_trap_doodads_spawn_completed_neutral_entities() {
    let players = [
        PlayerInit {
            id: 1,
            team_id: 1,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Alpha".to_string(),
            color: "#cc1111".to_string(),
            is_ai: false,
        },
        PlayerInit {
            id: 2,
            team_id: 2,
            faction_id: DEFAULT_FACTION_ID.to_string(),
            name: "Bravo".to_string(),
            color: "#1111cc".to_string(),
            is_ai: false,
        },
    ];
    let mut map = Map {
        width: 64,
        height: 64,
        terrain: vec![crate::protocol::terrain::GRASS; 64 * 64],
        starts: vec![(10, 10), (53, 10)],
        ..Default::default()
    };
    let trap_tile = (32, 50);
    let (x, y) = map.tile_center(trap_tile.0, trap_tile.1);
    map.doodads.push(crate::protocol::MapDoodad {
        id: 1,
        type_id: "unit.tank_trap".to_string(),
        x: x as u32,
        y: y as u32,
        color: None,
    });

    let game = Game::new_with_random_ai_profiles_and_map(&players, 0x7a4a_7001, map);
    let trap = game
        .state
        .entities
        .iter()
        .find(|entity| entity.kind == EntityKind::TankTrap)
        .expect("authored tank trap should spawn");
    let trap_id = trap.id;

    assert_eq!(trap.owner, 0);
    assert_eq!((trap.pos_x(), trap.pos_y()), (x, y));
    assert!(!trap.under_construction());
    assert!(
        game.start_payload().map.doodads.is_empty(),
        "entity-backed authored objects still arrive through recipient-scoped snapshots"
    );
    let trap_index = (trap_tile.1 * game.state.map.width + trap_tile.0) as usize;
    for player in [1, 2] {
        let snapshot = game.snapshot_for(player);
        assert_eq!(snapshot.visible_tiles[trap_index], 0);
        assert_eq!(snapshot.explored_tiles[trap_index], 1);
        assert!(snapshot.entities.iter().all(|entity| entity.id != trap_id));
        assert!(
            snapshot
                .remembered_buildings
                .iter()
                .any(|building| building.id == trap_id),
            "player {player} should know the authored neutral building from match start"
        );
    }

    let occupied =
        crate::game::services::occupancy::Occupancy::build(&game.state.map, &game.state.entities);
    assert!(
        occupied.passable_for_kind(trap_tile.0 as i32, trap_tile.1 as i32, EntityKind::ScoutCar),
        "authored Tank Traps must stay passable for vehicles"
    );
}

#[test]
fn authored_base_resource_counts_control_spawned_patch_totals() {
    let mut map = Map::generate(1, 0x5151_9090);
    let site = map.base_sites[0];
    map.base_resource_counts.insert(
        site,
        crate::game::map::BaseResourceCounts {
            steel_patches: 36,
            oil_patches: 9,
            golden_steel_patches: 2,
            golden_oil_patches: 1,
        },
    );
    let mut entities = EntityStore::new();
    spawn_base_resources(&mut entities, &map, site);
    assert_eq!(
        entities
            .iter()
            .filter(|entity| entity.kind == EntityKind::Steel)
            .count(),
        36
    );
    assert_eq!(
        entities
            .iter()
            .filter(|entity| entity.kind == EntityKind::Oil)
            .count(),
        9
    );
    for (kind, golden_count) in [(EntityKind::Steel, 2), (EntityKind::Oil, 1)] {
        let mut golden = 0;
        for node in entities.iter().filter(|entity| entity.kind == kind) {
            let normal_reserve = crate::rules::economy::node_amount(kind);
            if node
                .resource_node
                .as_ref()
                .is_some_and(|resource| resource.golden)
            {
                golden += 1;
                assert_eq!(node.remaining(), Some(normal_reserve * 2));
            } else {
                assert_eq!(node.remaining(), Some(normal_reserve));
            }
        }
        assert_eq!(golden, golden_count);
    }

    map.base_resource_counts.insert(
        site,
        crate::game::map::BaseResourceCounts {
            steel_patches: 0,
            oil_patches: 0,
            golden_steel_patches: 0,
            golden_oil_patches: 0,
        },
    );
    let mut empty = EntityStore::new();
    spawn_base_resources(&mut empty, &map, site);
    assert_eq!(
        empty.iter().filter(|entity| entity.kind.is_node()).count(),
        0
    );
}

#[test]
fn base_resources_flank_the_centreline_and_put_oil_outward() {
    let players = [
        (1, super::teams::normalize_team_id(1, 1)),
        (2, super::teams::normalize_team_id(2, 2)),
    ];
    let map = Map::generate_for_players(&players, 9);
    let start = map.starts[0];
    let (hx, hy) = map.tile_center(start.0, start.1);
    let center = map.world_width_px() * 0.5;
    let dir_x = center - hx;
    let dir_y = center - hy;
    let len = (dir_x * dir_x + dir_y * dir_y).det_sqrt();
    assert!(len > f32::EPSILON);
    let dir_x = dir_x / len;
    let dir_y = dir_y / len;
    let lateral_x = -dir_y;
    let lateral_y = dir_x;

    let mut entities = EntityStore::new();
    spawn_base_resources(&mut entities, &map, start);

    let mut left_of_centreline = 0;
    let mut right_of_centreline = 0;
    for steel in entities
        .iter()
        .filter(|entity| entity.kind == EntityKind::Steel)
    {
        let projection = (steel.pos_x() - hx) * lateral_x + (steel.pos_y() - hy) * lateral_y;
        if projection > config::TILE_SIZE as f32 {
            right_of_centreline += 1;
        } else if projection < -(config::TILE_SIZE as f32) {
            left_of_centreline += 1;
        }
    }

    assert_eq!(
        right_of_centreline,
        config::STEEL_PATCHES_PER_BASE.div_ceil(2)
    );
    assert_eq!(left_of_centreline, config::STEEL_PATCHES_PER_BASE / 2);
    for oil in entities
        .iter()
        .filter(|entity| entity.kind == EntityKind::Oil)
    {
        let inward_projection = (oil.pos_x() - hx) * dir_x + (oil.pos_y() - hy) * dir_y;
        assert!(
            inward_projection < -(config::TILE_SIZE as f32),
            "oil patch must be behind the base, away from map centre"
        );
    }
}

#[test]
fn bundled_base_sites_fit_resource_depot_between_resource_patches() {
    let stats = config::building_stats(EntityKind::ResourceDepot).unwrap();
    for available_map in Map::list_available() {
        let map = Map::load(&available_map.name, available_map.min_players as usize, 0)
            .unwrap_or_else(|err| panic!("map {} should load: {err}", available_map.name));
        let resources = spawned_resource_sites(&map);
        for &(x, y) in map.starts.iter().chain(&map.base_sites) {
            let rect = services::geometry::building_rect_for_footprint(
                EntityKind::ResourceDepot,
                x.checked_sub(stats.foot_w / 2).expect("base x clearance"),
                y.checked_sub(stats.foot_h / 2).expect("base y clearance"),
            )
            .unwrap();
            for node in resources.iter().filter(|node| node.kind.is_node()) {
                let body = services::geometry::CircleBody {
                    x: node.pos_x(),
                    y: node.pos_y(),
                    radius: node.radius(),
                };
                assert!(
                    !services::geometry::circle_intersects_rect(body, rect),
                    "Resource Depot must clear {:?} patch at base ({x}, {y}) on map={}",
                    node.kind,
                    available_map.name,
                );
            }
        }
    }
}

#[test]
fn bundled_oil_patches_have_buildable_pump_jack_sites() {
    for available_map in Map::list_available() {
        // Base resource placement depends only on authored geometry; player count and seed only
        // choose and assign start locations, so one materialization covers each map's oil sites.
        let map = Map::load(&available_map.name, available_map.min_players as usize, 0)
            .unwrap_or_else(|err| panic!("map {} should load: {err}", available_map.name));
        let entities = spawned_resource_sites(&map);

        for oil in entities
            .iter()
            .filter(|entity| entity.kind == EntityKind::Oil)
        {
            let (tile_x, tile_y) = map.tile_of(oil.pos_x(), oil.pos_y());
            assert!(
                services::standability::building_site_clear(
                    &map,
                    &entities,
                    EntityKind::PumpJack,
                    tile_x,
                    tile_y,
                ),
                "oil node {} at tile ({tile_x}, {tile_y}) should leave a buildable Pump Jack site for map={}",
                oil.id,
                available_map.name
            );
        }
    }
}

#[test]
fn cultivators_start_train_and_mine_with_only_nexus_construction() {
    let players = [PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: crate::rules::faction::CULTIVATORS_FACTION_ID.to_string(),
        name: "Cultivators".to_string(),
        color: "#cc1111".to_string(),
        is_ai: false,
    }];
    let mut game = Game::new(&players, 9);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::ResourceDepot), 1);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::Worker), 1);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::Rifleman), 0);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::Warrior), 2);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::SteelMine), 6);
    assert_eq!(owned_kind_count(&game, 1, EntityKind::PumpJack), 1);
    let worker = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::Worker)
        .unwrap()
        .id;
    let nexus = game
        .state
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == EntityKind::ResourceDepot)
        .unwrap()
        .id;
    game.state.players[0].set_resources(2000, 2000);
    game.enqueue(
        1,
        SimCommand::Build {
            units: vec![worker],
            building: EntityKind::Barracks,
            tile_x: 8,
            tile_y: 8,
            queued: false,
        },
    );
    game.tick();
    assert!(!matches!(
        game.state.entities.get(worker).unwrap().order(),
        Order::Build(_)
    ));
    assert_eq!(owned_kind_count(&game, 1, EntityKind::Barracks), 0);
    game.enqueue(
        1,
        SimCommand::Train {
            building: nexus,
            unit: EntityKind::Worker,
        },
    );
    for _ in 0..config::TICK_HZ * 60 {
        game.tick();
    }
    assert_eq!(owned_kind_count(&game, 1, EntityKind::Worker), 2);
    assert!(
        game.state.players[0].steel > 2000,
        "shared Steel Mine income runs"
    );
    assert!(
        game.state.players[0].oil > 2000,
        "shared Oil Pumpjack income runs"
    );
    game.assert_invariants();
}

#[test]
fn classic_engineers_mirror_the_rifleman_line_across_the_depot() {
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: DEFAULT_FACTION_ID.into(),
        name: id.to_string(),
        color: "#cc1111".into(),
        is_ai: false,
    });
    let map = Map::load("Classic", 2, 0).unwrap();
    let game = Game::new_with_random_ai_profiles_and_map(&players, 0, map);
    let map = &game.state.map;
    let occ = services::occupancy::Occupancy::build(map, &game.state.entities);
    for player in players {
        let owned = |kind| {
            game.state
                .entities
                .iter()
                .filter(move |e| e.owner == player.id && e.kind == kind)
        };
        let depot = owned(EntityKind::ResourceDepot).next().unwrap();
        let engineer = owned(EntityKind::Worker).next().unwrap();
        let rifles = owned(EntityKind::Rifleman).collect::<Vec<_>>();
        assert_eq!(rifles.len(), 4);
        let mid_x = rifles.iter().map(|e| e.pos_x()).sum::<f32>() / 4.0;
        let mid_y = rifles.iter().map(|e| e.pos_y()).sum::<f32>() / 4.0;
        assert!((engineer.pos_x() + mid_x - 2.0 * depot.pos_x()).abs() < 0.01);
        assert!((engineer.pos_y() + mid_y - 2.0 * depot.pos_y()).abs() < 0.01);
        assert!(services::standability::unit_static_standable(
            map,
            &occ,
            engineer.kind,
            engineer.pos_x(),
            engineer.pos_y()
        ));
    }
}
