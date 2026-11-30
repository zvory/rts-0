//! Cultivator SDK facts and actions, checked against a real simulation: each helper's commands
//! are enqueued like a host would, and the result is read back through a fresh frame.

use rts_rules::faction::CULTIVATORS_FACTION_ID;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::lab::{LabOp, LabSetCompletedResearch, LabSetPlayerResources, LabSpawnEntity};
use rts_sim::game::{Game, PlayerInit};

use crate::sdk::{
    AbilityKind, ActionBlocker, AiActions, AiCost, AiDao, AiEntity, AiFrame, EntityKind, UnitGroup,
    UpgradeKind,
};

const CULT: u32 = 1;

fn game() -> Game {
    let player = |id: u32, faction_id: &str| PlayerInit {
        id,
        team_id: id,
        faction_id: faction_id.to_string(),
        name: format!("P{id}"),
        color: "#808080".to_string(),
        is_ai: true,
    };
    Game::new_without_ai_controllers(
        &[player(CULT, CULTIVATORS_FACTION_ID), player(2, "kriegsia")],
        17,
    )
}

fn frame(game: &Game) -> AiFrame {
    AiFrame::from_host(
        &game.start_payload(),
        &game.snapshot_for(CULT),
        CULT,
        [],
        Some(&[1, 2]),
    )
    .expect("player one frame")
}

fn owned(frame: &AiFrame, kind: EntityKind) -> Vec<AiEntity> {
    frame
        .owned()
        .iter()
        .filter(|entity| entity.kind == kind)
        .cloned()
        .collect()
}

fn nexus(frame: &AiFrame) -> (f32, f32) {
    owned(frame, EntityKind::ResourceDepot)[0].position
}

/// Spawn a completed entity at the first legal point on rings around the Nexus.
fn spawn_near_nexus(game: &mut Game, kind: EntityKind, min_tiles: f32) -> u32 {
    let centre = nexus(&frame(game));
    let before: Vec<u32> = frame(game).owned().iter().map(|e| e.id).collect();
    let tile = game.start_payload().map.tile_size as f32;
    for ring in 0..12 {
        let radius = (min_tiles + ring as f32) * tile;
        for step in 0..16 {
            let angle = step as f32 * std::f32::consts::TAU / 16.0;
            let spawn = LabSpawnEntity {
                owner: CULT,
                kind,
                x: centre.0 + radius * angle.det_cos(),
                y: centre.1 + radius * angle.det_sin(),
                completed: true,
                dao: None,
                dao_master: false,
                faction_id: None,
            };
            if game.apply_lab_op(LabOp::SpawnEntity(spawn)).is_ok() {
                return frame(game)
                    .owned()
                    .iter()
                    .find(|e| e.kind == kind && !before.contains(&e.id))
                    .expect("spawned entity is owned")
                    .id;
            }
        }
    }
    panic!("no legal spawn point for {kind:?}");
}

fn set_resources(game: &mut Game, steel: u32, oil: u32) {
    game.apply_lab_op(LabOp::SetPlayerResources(LabSetPlayerResources {
        player_id: CULT,
        steel,
        oil,
    }))
    .expect("set resources");
}

/// Enqueue a step's actions as the host does, then run `ticks` simulation ticks.
fn run(game: &mut Game, actions: AiActions, ticks: u32) {
    for request in actions.into_requests() {
        game.enqueue(CULT, crate::action_emitter::emit_request(request));
    }
    for _ in 0..ticks {
        game.tick();
    }
}

fn group(ids: impl IntoIterator<Item = u32>) -> UnitGroup {
    UnitGroup::new(ids).expect("non-empty group")
}

fn blocker<T: std::fmt::Debug>(result: Result<T, crate::sdk::ActionError>) -> ActionBlocker {
    result.expect_err("helper must refuse").blocker().clone()
}

#[test]
fn the_frame_shows_cultivator_state_and_a_chosen_dao_reaches_the_novice() {
    let mut game = game();
    let start = frame(&game);
    let novice = &owned(&start, EntityKind::Warrior)[0];
    let state = novice.cultivator.expect("Novices carry Cultivator state");
    assert_eq!(state.insight, 0);
    assert!(!state.master && !state.dao_ready);
    assert_eq!(state.chosen_dao, None);
    assert_eq!(state.item_radiance_tier, Some(0));
    assert_eq!(owned(&start, EntityKind::Worker)[0].cultivator, None);

    let mut actions = AiActions::for_frame(&start);
    actions
        .cast_self(&group([novice.id]), AiDao::War.evolve_ability(), false)
        .expect("a Novice can choose a Dao");
    run(&mut game, actions, 2);

    let after = frame(&game);
    let novice = after.owned().iter().find(|e| e.id == novice.id).unwrap();
    assert_eq!(novice.cultivator.unwrap().chosen_dao, Some(AiDao::War));
}

#[test]
fn cast_helpers_refuse_abilities_a_unit_cannot_use_that_way() {
    let game = game();
    let start = frame(&game);
    let novice = owned(&start, EntityKind::Warrior)[0].id;
    let serf = owned(&start, EntityKind::Worker)[0].id;
    let mut actions = AiActions::for_frame(&start);

    // Throw Sword is a War Adept ability; Dao choice is self-targeted, not aimed.
    let refused = [
        blocker(actions.cast_at(&group([novice]), AbilityKind::ThrowSword, 0.0, 0.0, false)),
        blocker(actions.cast_at(&group([novice]), AbilityKind::EvolveWind, 0.0, 0.0, false)),
        blocker(actions.cast_self(&group([serf]), AbilityKind::EvolveWind, false)),
        blocker(actions.vector_field(&group([novice]), (0.0, 0.0), (1.0, 0.0))),
        blocker(actions.cast_self(&group([novice]), AbilityKind::Regen, false)),
    ];
    for blocker in refused {
        assert!(matches!(blocker, ActionBlocker::UnsupportedAbility(_)));
    }
    assert!(actions.is_empty());
}

#[test]
fn magic_adepts_cast_shield_and_vector_field() {
    let mut game = game();
    let magic = spawn_near_nexus(&mut game, EntityKind::MagicAdept, 6.0);
    // Shield is a Technique Library research; Vector Field needs none.
    game.apply_lab_op(LabOp::SetCompletedResearch(LabSetCompletedResearch {
        player_id: CULT,
        upgrade: UpgradeKind::TechniqueShield,
        completed: true,
    }))
    .expect("grant Shield research");
    let start = frame(&game);
    let at = start
        .owned()
        .iter()
        .find(|e| e.id == magic)
        .unwrap()
        .position;
    let mut actions = AiActions::for_frame(&start);
    actions
        .cast_at(
            &group([magic]),
            AbilityKind::DiscipleShield,
            at.0,
            at.1,
            false,
        )
        .expect("Shield is a free point ability");
    actions
        .vector_field(&group([magic]), (at.0 + 64.0, at.1), (1.0, 0.0))
        .expect("Vector Field has its own helper");
    run(&mut game, actions, 3);

    let after = frame(&game);
    let magic = after.owned().iter().find(|e| e.id == magic).unwrap();
    for ability in [AbilityKind::DiscipleShield, AbilityKind::VectorField] {
        let state = magic
            .abilities
            .iter()
            .find(|state| state.kind == ability)
            .unwrap_or_else(|| panic!("{ability:?} is listed"));
        assert!(state.cooldown_left > 0, "{ability:?} went on cooldown");
    }
}

#[test]
fn a_shop_item_is_paid_and_delivered_once() {
    let mut game = game();
    let shop = spawn_near_nexus(&mut game, EntityKind::Shop, 7.0);
    set_resources(&mut game, 0, 500);
    let start = frame(&game);
    let novice = owned(&start, EntityKind::Warrior)[0].id;
    let mut actions = AiActions::for_frame(&start);
    let price = rts_rules::faction::ability_cost_for_carrier(
        AbilityKind::VitalityTreasure,
        EntityKind::Shop,
    )
    .oil;

    assert_eq!(
        actions.buy_item(&[shop], AbilityKind::VitalityTreasure, novice),
        Ok(shop)
    );
    assert_eq!(actions.remaining_budget().oil, 500 - price);
    assert_eq!(
        blocker(actions.buy_item(&[shop], AbilityKind::VitalityTreasure, novice)),
        ActionBlocker::ItemAlreadyBought {
            recipient: novice,
            item: AbilityKind::VitalityTreasure
        }
    );
    assert!(matches!(
        blocker(actions.buy_item(&[novice], AbilityKind::Regen, novice)),
        ActionBlocker::NoCompatibleProducer
    ));
    assert!(matches!(
        blocker(actions.buy_item(&[shop], AbilityKind::ThrowSword, novice)),
        ActionBlocker::UnsupportedAbility(_)
    ));
    run(&mut game, actions, 150);

    let after = frame(&game);
    // Paid once; the starting Pump Jack adds about 8 Oil over these 150 ticks.
    assert!((500 - price..520 - price).contains(&after.economy().oil));
    let novice = after.owned().iter().find(|e| e.id == novice).unwrap();
    assert_eq!(
        novice.carried_items().collect::<Vec<_>>(),
        vec![AbilityKind::VitalityTreasure]
    );
    assert_eq!(novice.health.maximum, 58 + 150);
    assert_eq!(novice.cultivator.unwrap().item_radiance_tier, Some(1));
}

#[test]
fn four_novices_entering_the_grounds_make_one_adept() {
    let mut game = game();
    let grounds = spawn_near_nexus(&mut game, EntityKind::TournamentGrounds, 8.0);
    let mut novices = owned(&frame(&game), EntityKind::Warrior)
        .iter()
        .map(|e| e.id)
        .collect::<Vec<_>>();
    while novices.len() < 4 {
        novices.push(spawn_near_nexus(&mut game, EntityKind::Warrior, 5.0));
    }
    let start = frame(&game);
    let serf = owned(&start, EntityKind::Worker)[0].id;
    let mut actions = AiActions::for_frame(&start);
    assert!(matches!(
        blocker(actions.enter_tournament(&group([serf]), grounds)),
        ActionBlocker::UnsupportedKind(EntityKind::Worker)
    ));
    assert!(matches!(
        blocker(actions.enter_tournament(&group(novices.clone()), novices[0])),
        ActionBlocker::NoKnownCandidate(_)
    ));
    actions
        .enter_tournament(&group(novices.clone()), grounds)
        .expect("Novices may enter their own Grounds");
    run(&mut game, actions, 900);

    let after = frame(&game);
    assert!(owned(&after, EntityKind::Warrior).is_empty());
    let adepts = after
        .owned()
        .iter()
        .filter(|e| AiDao::ALL.iter().any(|dao| dao.adept() == e.kind))
        .count();
    assert_eq!(adepts, 1);
}

#[test]
fn dao_research_is_priced_by_how_many_daos_are_already_bought() {
    let mut game = game();
    spawn_near_nexus(&mut game, EntityKind::Portal, 7.0);
    let pavilions = [
        spawn_near_nexus(&mut game, EntityKind::ThreeDaoPavilion, 7.0),
        spawn_near_nexus(&mut game, EntityKind::ThreeDaoPavilion, 7.0),
    ];
    set_resources(&mut game, 1_000, 1_000);
    let start = frame(&game);
    let mut actions = AiActions::for_frame(&start);
    let tier = |steel, oil| AiCost { steel, oil };

    assert_eq!(actions.research_cost(UpgradeKind::DaoWind), tier(50, 100));
    assert_eq!(
        actions.research_cost(UpgradeKind::Methamphetamines),
        AiCost {
            steel: rts_sim::game::upgrade::definition(UpgradeKind::Methamphetamines).cost_steel,
            oil: rts_sim::game::upgrade::definition(UpgradeKind::Methamphetamines).cost_oil,
        }
    );
    actions
        .research(&pavilions, UpgradeKind::DaoWind)
        .expect("first Dao");
    assert_eq!(actions.remaining_budget().oil, 900);
    assert_eq!(
        actions.research_cost(UpgradeKind::DaoOfMagic),
        tier(100, 200)
    );
    run(&mut game, actions, 2);

    // The paid, running research holds its tier in the next frame as well.
    let after = frame(&game);
    assert!(
        (900..=902).contains(&after.economy().oil),
        "first Dao paid 100 Oil"
    );
    let actions = AiActions::for_frame(&after);
    assert_eq!(
        actions.research_cost(UpgradeKind::DaoOfMagic),
        tier(100, 200)
    );
}
