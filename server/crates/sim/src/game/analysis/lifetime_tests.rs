
use super::*;
#[test]
fn lifetime_collection_is_own_only_and_excludes_starting_bank() {
    let players = [1, 2].map(|id| PlayerInit {
        id,
        team_id: id,
        faction_id: "kriegsia".into(),
        name: format!("P{id}"),
        color: "#ffffff".into(),
        is_ai: true,
    });
    let mut g = Game::new_without_ai_controllers(&players, 7);
    assert_eq!(g.lifetime_mined_for(1).steel, 0);
    let p = g.state.players.iter_mut().find(|p| p.id == 1).unwrap();
    p.add_gathered_resources(EntityKind::Steel, 123, 0);
    p.add_gathered_resources(EntityKind::Oil, 45, 0);
    let totals = g.lifetime_mined_for(1);
    assert_eq!((totals.steel, totals.oil), (123, 45));
    assert_eq!(g.lifetime_mined_for(2).steel, 0);
    assert_eq!(g.lifetime_mined_for(999).oil, 0);
}
