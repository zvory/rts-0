use super::fixtures::*;
use super::*;

fn cultivator() -> PlayerInit {
    PlayerInit {
        id: 1,
        team_id: 1,
        faction_id: crate::rules::faction::CULTIVATORS_FACTION_ID.into(),
        name: "Cultivator".into(),
        color: "#fff".into(),
        is_ai: false,
    }
}

#[test]
fn bow_novice_portal_production_needs_no_research_and_reserves_two_supply() {
    let mut game = empty_flat_game(&[cultivator()]);
    game.state.players[0].set_resources(50, 0);
    let portal = game
        .state
        .entities
        .spawn_building(1, EntityKind::Portal, 624.0, 624.0, true)
        .unwrap();
    game.enqueue(
        1,
        Command::Train {
            building: portal,
            unit: EntityKind::BowNovice,
        },
    );
    game.tick();
    assert_eq!(game.state.players[0].steel, 0);
    assert_eq!(game.state.players[0].supply_used, 2);
    assert!(game.state.players[0].upgrades.is_empty());
    assert_eq!(
        game.state.entities.get(portal).unwrap().prod_queue()[0].total,
        300
    );
    for _ in 0..300 {
        game.tick();
    }
    let bow = game
        .state
        .entities
        .iter()
        .find(|e| e.kind == EntityKind::BowNovice)
        .unwrap();
    assert_eq!((bow.hp, bow.max_hp), (48, 48));
    assert_eq!((bow.radius(), bow.movement_speed()), (17.0, 2.0));
}
