use super::*;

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
