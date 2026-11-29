use super::*;
use crate::game::command::SimCommand;
use crate::game::lab::{LabOp, LabOpOutcome, LabSpawnEntity};
use crate::game::{Game, PlayerInit};
use crate::protocol::{terrain, Command};
#[test]
fn native_tank_executes_a_water_corner_without_clipping_three_tile_transit_margin() {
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
            map.terrain[i] = terrain::WATER;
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
    game.enqueue(
        1,
        SimCommand::from_protocol(Command::Move {
            units: vec![entity_id],
            x: goal.0,
            y: goal.1,
            queued: false,
        }),
    );
    for _ in 0..1800 {
        game.tick();
        let s = game.snapshot_full_for(1);
        let tank = s.entities.iter().find(|e| e.id == entity_id).unwrap();
        let dx = tank.x - tank.x.clamp(640., 800.);
        let dy = tank.y - tank.y.clamp(640., 864.);
        assert!(
            dx * dx + dy * dy >= 96. * 96. - 0.01,
            "actual Tank center cut inside the three-tile water clearance at {},{}",
            tank.x,
            tank.y
        );
        let dx = tank.x - goal.0;
        let dy = tank.y - goal.1;
        if dx * dx + dy * dy < 16. * 16. {
            return;
        }
    }
    panic!("Tank failed to finish the water detour");
}
#[test]
fn native_tank_executes_captured_factory_campus_egress() {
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
    let map = Map::load_for_players("Classic", &[(1, 1), (2, 2)], 7).unwrap();
    let metadata = Map::metadata_for_name("Classic").unwrap();
    let mut game = Game::new_lab(&players, 7, map, metadata);
    let ids = game
        .snapshot_full_for(1)
        .entities
        .iter()
        .map(|e| e.id)
        .collect();
    game.apply_lab_op(LabOp::DeleteEntities(ids)).unwrap();
    for b in captured["buildings"].as_array().unwrap() {
        game.apply_lab_op(LabOp::SpawnEntity(LabSpawnEntity {
            owner: b["owner"].as_u64().unwrap() as u32,
            kind: b["kind"].as_str().unwrap().parse().unwrap(),
            x: b["x"].as_f64().unwrap() as f32,
            y: b["y"].as_f64().unwrap() as f32,
            completed: true,
            dao: None,
            dao_master: false,
            faction_id: None,
        }))
        .unwrap();
    }
    let LabOpOutcome::Spawned { entity_id } = game
        .apply_lab_op(LabOp::SpawnEntity(LabSpawnEntity {
            owner: 1,
            kind: EntityKind::Tank,
            x: 832.,
            y: 304.,
            completed: true,
            dao: None,
            dao_master: false,
            faction_id: None,
        }))
        .unwrap()
    else {
        panic!("Tank spawn")
    };
    game.enqueue(
        1,
        SimCommand::from_protocol(Command::Move {
            units: vec![entity_id],
            x: 1520.,
            y: 2288.,
            queued: false,
        }),
    );
    let mut last = (832., 304.);
    for tick in 0..6000 {
        game.tick();
        if tick % 15 != 0 {
            continue;
        }
        let s = game.snapshot_full_for(1);
        let tank = s.entities.iter().find(|e| e.id == entity_id).unwrap();
        last = (tank.x, tank.y);
        let dx = tank.x - 1520.;
        let dy = tank.y - 2288.;
        if dx * dx + dy * dy < 32. * 32. {
            return;
        }
    }
    panic!("Tank never left captured campus and reached sixth site: last{last:?}");
}
