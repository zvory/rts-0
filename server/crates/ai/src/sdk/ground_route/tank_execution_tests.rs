use super::*;
use crate::sdk::{AiActions, AiFrame, UnitGroup};
use rts_sim::game::lab::{LabOp, LabOpOutcome, LabSpawnEntity};
use rts_sim::game::map::Map;
use rts_sim::game::{Game, PlayerInit};
use rts_sim::protocol::terrain;
#[test]
fn sdk_tank_route_executes_static_corners_with_native_arrival_tolerance() {
    for obstacle in [terrain::WATER, terrain::ROCK] {
        execute_corner(obstacle);
    }
}
fn execute_corner(obstacle: u8) {
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: format!("P{id}"),
        color: "#ffffff".into(),
        is_ai: true,
    });
    let mut map = Map::load_for_players("Classic", &[(1, 1), (2, 2)], 7).unwrap();
    map.terrain.fill(terrain::GRASS);
    map.elevation.fill(0);
    map.unwalkable_tiles.clear();
    map.no_vehicle_tiles.clear();
    map.doodads.clear();
    map.base_sites.clear();
    map.slow_movement_tiles.clear();
    map.concealment_tiles.clear();
    for y in 20..27 {
        for x in 20..25 {
            let i = map.index(x, y);
            map.terrain[i] = obstacle;
        }
    }
    let metadata = Map::metadata_for_name("Classic").unwrap();
    let mut game = Game::new_lab(&players, 7, map, metadata);
    let initial = game
        .snapshot_full_for(1)
        .entities
        .iter()
        .map(|e| e.id)
        .collect();
    game.apply_lab_op(LabOp::DeleteEntities(initial)).unwrap();
    let LabOpOutcome::Spawned { entity_id } = game
        .apply_lab_op(LabOp::SpawnEntity(LabSpawnEntity {
            owner: 1,
            kind: EntityKind::Tank,
            x: 10.5 * 32.,
            y: 23.5 * 32.,
            completed: true,
            dao: None,
            dao_master: false,
            faction_id: None,
        }))
        .unwrap()
    else {
        panic!("Tank should spawn")
    };
    let goal = (34.5 * 32., 23.5 * 32.);
    let start = game.start_payload();
    let snapshot = game.snapshot_full_for(1);
    let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
    let queries = WorldQueries::new(&frame);
    let from = queries.world_point(10.5 * 32., 23.5 * 32.).unwrap();
    let to = queries.world_point(goal.0, goal.1).unwrap();
    let route = queries.ground_route(from, to, EntityKind::Tank).unwrap();
    let corners = ground_route_corners(&route.iter().map(|p| p.as_tuple()).collect::<Vec<_>>());
    let points = &corners[1..];
    assert!(points.len() > 1, "SDK route must preserve obstacle corners");
    let mut actions = AiActions::for_frame(&frame);
    actions
        .move_route(
            &UnitGroup::new([entity_id]).unwrap(),
            points[0],
            &points[1..],
        )
        .unwrap();
    for request in actions.into_requests() {
        game.enqueue(1, crate::action_emitter::emit_request(request));
    }
    // Actual execution may turn within the native waypoint acceptance radius.
    // The SDK pads its planned three-tile margin for this tolerance.
    let min_clearance = 3. * 32. - rts_rules::balance::VEHICLE_WAYPOINT_ACCEPTANCE_RADIUS_PX;
    for _ in 0..1800 {
        game.tick();
        let s = game.snapshot_full_for(1);
        let tank = s.entities.iter().find(|e| e.id == entity_id).unwrap();
        let dx = tank.x - tank.x.clamp(640., 800.);
        let dy = tank.y - tank.y.clamp(640., 864.);
        assert!(
            dx * dx + dy * dy >= min_clearance * min_clearance - 0.01,
            "SDK-commanded Tank cut inside the planned clearance minus arrival tolerance at {},{}",
            tank.x,
            tank.y
        );
        let dx = tank.x - goal.0;
        let dy = tank.y - goal.1;
        if dx * dx + dy * dy < 16. * 16. {
            return;
        }
    }
    panic!("SDK-commanded Tank failed to finish the static-obstacle detour");
}
