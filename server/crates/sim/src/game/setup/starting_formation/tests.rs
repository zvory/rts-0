use super::*;

#[test]
fn engineers_mirror_the_rifleman_line_on_bundled_maps() {
    for available in Map::list_available() {
        let (player_count, map) = (available.min_players..=available.max_players)
            .rev()
            .filter_map(|count| usize::try_from(count).ok())
            .find_map(|count| {
                Map::load(&available.name, count, 0)
                    .ok()
                    .map(|map| (count, map))
            })
            .unwrap_or_else(|| {
                panic!(
                    "{} must load for an advertised player count",
                    available.name
                )
            });
        let players = (1..=player_count as u32)
            .map(|id| PlayerInit {
                id,
                team_id: id,
                faction_id: DEFAULT_FACTION_ID.into(),
                name: id.to_string(),
                color: "#cc1111".into(),
                is_ai: false,
            })
            .collect::<Vec<_>>();
        let game = Game::new_with_random_ai_profiles_and_map(&players, 0, map);
        let map = &game.state.map;
        let occ = services::occupancy::Occupancy::build(map, &game.state.entities);
        for player in &players {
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
            assert!(
                (engineer.pos_x() + mid_x - 2.0 * depot.pos_x()).abs() < 0.01,
                "Engineer x must mirror the line on {}",
                available.name
            );
            assert!(
                (engineer.pos_y() + mid_y - 2.0 * depot.pos_y()).abs() < 0.01,
                "Engineer y must mirror the line on {}",
                available.name
            );
            assert!(
                services::standability::unit_static_standable(
                    map,
                    &occ,
                    engineer.kind,
                    engineer.pos_x(),
                    engineer.pos_y()
                ),
                "Engineer for player {} must be standable on {}",
                player.id,
                available.name
            );
        }
    }
}
