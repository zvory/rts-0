use super::*;
use crate::ai_core::observation::{AiEconomy, AiEntityState, AiMapSummary};

const TS: f32 = config::TILE_SIZE as f32;

fn river() -> AiMapAnalysis {
    use rts_sim::game::map::Map;
    use rts_sim::game::{Game, PlayerInit};
    let players: Vec<_> = (1..=2)
        .map(|id| PlayerInit {
            id,
            team_id: id,
            faction_id: "kriegsia".into(),
            name: format!("P{id}"),
            color: "#ffffff".into(),
            is_ai: true,
        })
        .collect();
    let map = Map::load_for_players("The River", &[(1, 1), (2, 2)], 0).unwrap();
    let game = Game::new_with_random_ai_profiles_and_map_metadata(
        &players,
        0,
        map,
        Map::metadata_for_name("The River").unwrap(),
    );
    AiMapAnalysis::analyze(&game.start_payload())
}

/// A complete player 2 building with its footprint's top-left tile at `top_left`.
fn building(id: u32, kind: EntityKind, top_left: (u32, u32)) -> AiEntitySummary {
    let stats = config::building_stats(kind).unwrap();
    let cx = top_left.0 + stats.foot_w / 2;
    let cy = top_left.1 + stats.foot_h / 2;
    AiEntitySummary {
        id,
        owner: 2,
        kind,
        x: (cx as f32 + 0.5) * TS,
        y: (cy as f32 + 0.5) * TS,
        hp: 100,
        state: AiEntityState::Idle,
        is_complete: true,
        production_queue_len: None,
        production_kind: None,
        latched_node: None,
        target_id: None,
        free_for_combat: true,
        research: None,
    }
}

/// Jeff's main on The River as player 2 at 11:30 of the seed 88 loss to Pressure AI.
fn river_main() -> AiObservation {
    let owned = vec![
        building(1, EntityKind::ResourceDepot, (114, 114)),
        building(2, EntityKind::Barracks, (119, 116)),
        building(3, EntityKind::TrainingCentre, (116, 119)),
        building(4, EntityKind::Barracks, (121, 110)),
        building(5, EntityKind::Factory, (123, 122)),
        building(6, EntityKind::EngineeringComplex, (110, 122)),
        building(7, EntityKind::Factory, (119, 105)),
        building(8, EntityKind::Barracks, (123, 113)),
    ];
    AiObservation {
        player_id: 2,
        tick: 20_700,
        map: AiMapSummary {
            width: 126,
            height: 126,
            tile_size: config::TILE_SIZE,
        },
        economy: AiEconomy {
            steel: 0,
            oil: 0,
            supply_used: 0,
            supply_cap: 100,
        },
        own_start_tile: (116, 116),
        players: Vec::new(),
        owned,
        resources: Vec::new(),
        visible_allies: Vec::new(),
        visible_enemies: Vec::new(),
        ability_states: Vec::new(),
        spent_panzerfausts: Vec::new(),
        smokes: Vec::new(),
        visible_tank_traps: Vec::new(),
        pending_builds: Vec::new(),
        upgrades: Vec::new(),
    }
}

#[test]
fn refuses_the_barracks_that_boxed_in_the_river_corner_factory() {
    let analysis = river();
    let observation = river_main();
    assert!(!keeps_exit(
        &observation,
        &analysis,
        EntityKind::Barracks,
        114,
        122
    ));
}

#[test]
fn allows_sites_that_leave_a_two_tile_way_out() {
    let analysis = river();
    let observation = river_main();
    assert!(keeps_exit(
        &observation,
        &analysis,
        EntityKind::Barracks,
        104,
        110
    ));
    assert!(keeps_exit(
        &observation,
        &analysis,
        EntityKind::Barracks,
        113,
        125 - 2
    ));
}

#[test]
fn an_ordered_building_counts_like_a_standing_one() {
    let analysis = river();
    let mut observation = river_main();
    observation
        .pending_builds
        .push(crate::ai_core::observation::AiBuildIntent::to_site(
            99,
            EntityKind::Barracks,
            114,
            122,
        ));
    // The corner is already shut by the ordered Barracks, so a site elsewhere is not to blame.
    assert!(keeps_exit(
        &observation,
        &analysis,
        EntityKind::Barracks,
        104,
        110
    ));
}

#[test]
fn refuses_a_factory_with_no_way_out_of_its_own() {
    let analysis = river();
    let mut observation = river_main();
    observation
        .owned
        .push(building(9, EntityKind::Barracks, (114, 122)));
    // The pocket the Barracks closed: a new Factory there could never send a Tank out.
    assert!(!keeps_exit(
        &observation,
        &analysis,
        EntityKind::Factory,
        120,
        120
    ));
}
