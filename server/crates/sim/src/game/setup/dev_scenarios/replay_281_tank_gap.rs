use super::*;
use crate::game::entity::Entity;
use crate::game::state::TrackedRng;
use crate::game::trench::{Trench, TrenchStore};

const CASE_TICK_PERFECT: &str = "tick_perfect";
const CASE_MINIMAL_ATTACK_MOVE: &str = "minimal_attack_move";
const CASE_MINIMAL_MOVE: &str = "minimal_move";
const CASE_MINIMAL_NO_ENEMY: &str = "minimal_no_enemy";

const REPLAY_SEED: u32 = 162_367_300;
const REPLAY_PRE_COMMAND_TICK: u32 = 13_536;
const REPLAY_NEXT_ENTITY_ID: u32 = 335;
const GOAL: (f32, f32) = (1091.3671, 933.82385);
const SOUPMAN: u32 = 15;
const ALEX: u32 = 13;
const LEAD_TANK: u32 = 251;
const REAR_TANK: u32 = 269;
const COMMAND_CAR: u32 = 229;
const TARGET_MACHINE_GUNNER: u32 = 232;
const EXACT_ACTORS: [u32; 6] = [
    174,
    177,
    COMMAND_CAR,
    TARGET_MACHINE_GUNNER,
    LEAD_TANK,
    REAR_TANK,
];
const EXACT_COMMAND_UNITS: [u32; 7] = [COMMAND_CAR, 219, LEAD_TANK, 250, REAR_TANK, 271, 284];
impl Game {
    pub fn new_replay_281_tank_gap_scenario(
        scenario_case: Option<&str>,
        unit: EntityKind,
        unit_count: usize,
        _seed: u32,
    ) -> Result<DevScenarioSetup, String> {
        if unit != EntityKind::Tank || unit_count != 5 {
            return Err(format!(
                "replay-281 tank gap requires the recorded five-Tank selection label, got {unit_count} {unit}"
            ));
        }
        let scenario_case = scenario_case.ok_or_else(|| {
            "missing replay-281 tank gap case; expected tick_perfect, minimal_attack_move, minimal_move, or minimal_no_enemy".to_string()
        })?;
        if !matches!(
            scenario_case,
            CASE_TICK_PERFECT
                | CASE_MINIMAL_ATTACK_MOVE
                | CASE_MINIMAL_MOVE
                | CASE_MINIMAL_NO_ENEMY
        ) {
            return Err(format!(
                "unsupported replay-281 tank gap case {scenario_case}"
            ));
        }

        let keep = match scenario_case {
            CASE_TICK_PERFECT => EXACT_ACTORS.as_slice(),
            CASE_MINIMAL_NO_ENEMY => &[LEAD_TANK, REAR_TANK],
            CASE_MINIMAL_ATTACK_MOVE | CASE_MINIMAL_MOVE => {
                &[TARGET_MACHINE_GUNNER, LEAD_TANK, REAR_TANK]
            }
            _ => unreachable!("validated replay-281 case"),
        };
        let entities = replay_entities(keep)?;
        let map = Map::load("Schone Tage", 2, REPLAY_SEED)
            .map_err(|error| format!("failed to load replay-281 map: {error}"))?;
        let mut game = build_dev_scenario_game_with_teams(
            map,
            entities,
            [(ALEX, 1), (SOUPMAN, 2)],
            SOUPMAN,
            (157, 47),
            REPLAY_SEED,
            "dev:replay_281_tank_gap",
        );
        restore_replay_clock_and_trenches(&mut game);

        let (units, order) = if scenario_case == CASE_TICK_PERFECT {
            (EXACT_COMMAND_UNITS.to_vec(), DevScenarioOrder::AttackMove)
        } else {
            (
                vec![LEAD_TANK, REAR_TANK],
                if scenario_case == CASE_MINIMAL_MOVE {
                    DevScenarioOrder::Move
                } else {
                    DevScenarioOrder::AttackMove
                },
            )
        };

        DevScenarioSetup {
            game,
            player_id: SOUPMAN,
            units,
            goal: GOAL,
            issue_after_ticks: REPLAY_PRE_COMMAND_TICK,
            order,
        }
        .checkpoint_backed(&format!("dev:replay_281_tank_gap:{scenario_case}"))
    }
}

fn replay_entities(keep: &[u32]) -> Result<EntityStore, String> {
    let mut replay_entities: Vec<Entity> =
        serde_json::from_str(include_str!("fixtures/replay_281_tick_13536_entities.json"))
            .map_err(|error| format!("invalid replay-281 entity fixture: {error}"))?;
    replay_entities.retain(|entity| keep.contains(&entity.id));
    replay_entities.sort_by_key(|entity| entity.id);
    if replay_entities
        .windows(2)
        .any(|pair| pair[0].id == pair[1].id)
    {
        return Err("replay-281 entity fixture contains duplicate ids".to_string());
    }
    let entities = EntityStore::from_checkpoint_entities(REPLAY_NEXT_ENTITY_ID, replay_entities);
    if let Some(missing) = keep.iter().find(|id| !entities.contains(**id)) {
        return Err(format!(
            "replay-281 entity fixture is missing required actor {missing}"
        ));
    }
    Ok(entities)
}

fn restore_replay_clock_and_trenches(game: &mut Game) {
    game.state.tick = REPLAY_PRE_COMMAND_TICK;
    game.state.rng = TrackedRng::seed_from_match_seed(REPLAY_SEED);
    game.state.ground_decals.begin_tick(REPLAY_PRE_COMMAND_TICK);
    let radius_tiles = config::ENTRENCHMENT_TRENCH_RADIUS_TILES;
    game.state.trenches = TrenchStore::from_scenario_trenches(
        39,
        vec![
            Trench {
                id: 6,
                x: rts_rules::math::Coord::from_world(1232.0),
                y: rts_rules::math::Coord::from_world(816.0),
                radius_tiles,
            },
            Trench {
                id: 8,
                x: rts_rules::math::Coord::from_world(1232.0),
                y: rts_rules::math::Coord::from_world(848.0),
                radius_tiles,
            },
            Trench {
                id: 38,
                x: rts_rules::math::Coord::from_world(1232.0),
                y: rts_rules::math::Coord::from_world(912.0),
                radius_tiles,
            },
        ],
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixed_checkpoint_keeps_lead_tank_engaged() {
        let mut setup = scenario(CASE_TICK_PERFECT);
        assert_eq!(setup.game.tick_count(), REPLAY_PRE_COMMAND_TICK);
        assert_eq!(setup.issue_after_ticks, REPLAY_PRE_COMMAND_TICK);
        assert_eq!(
            setup.game.state.entities.next_id_for_test(),
            REPLAY_NEXT_ENTITY_ID
        );
        assert_eq!(
            setup
                .game
                .state
                .trenches
                .all()
                .iter()
                .map(|trench| trench.id)
                .collect::<Vec<_>>(),
            vec![6, 8, 38]
        );
        setup.game.enqueue(setup.player_id, setup.command());
        // This authored start originates in an old replay. The versioned fixed-point
        // simulation intentionally has no bitwise trajectory contract with that recording.
        // Keep the gameplay regression: the lead tank stops to engage instead of routing on.
        while setup.game.tick_count() < 13_609 {
            setup.game.tick();
        }
        assert_eq!(setup.game.tick_count(), 13_609);
        let lead_position = setup
            .game
            .state
            .entities
            .get(LEAD_TANK)
            .map(|lead| (lead.pos_x(), lead.pos_y()))
            .expect("lead Tank at replay divergence");
        setup.game.tick();
        let lead = setup
            .game
            .state
            .entities
            .get(LEAD_TANK)
            .expect("lead Tank after replay divergence");
        assert_eq!(setup.game.tick_count(), 13_610);
        assert_eq!((lead.pos_x(), lead.pos_y()), lead_position);
        assert!(lead.target_id().is_some(), "lead Tank should stay engaged");
        assert!(lead.path_is_empty());
    }

    #[test]
    fn minimal_case_reproduces_attack_move_jam_and_move_control_clears_it() {
        let attack = positions_after(CASE_MINIMAL_ATTACK_MOVE, 84);
        let no_enemy = positions_after(CASE_MINIMAL_NO_ENEMY, 84);
        let direct_move = positions_after(CASE_MINIMAL_MOVE, 84);

        assert!(
            attack.0 > 1380.0,
            "lead Tank should stop to attack the MG: {attack:?}"
        );
        assert!(
            attack.1 > 1390.0,
            "rear Tank should queue behind the stopped Tank: {attack:?}"
        );
        assert!(
            no_enemy.0 < 1320.0 && no_enemy.1 < 1370.0,
            "without the target both Tanks advance: {no_enemy:?}"
        );
        assert!(
            direct_move.0 < 1320.0 && direct_move.1 < 1370.0,
            "Move should ignore the target and advance: {direct_move:?}"
        );
    }

    #[test]
    fn replay_cause_is_lead_tank_target_acquisition_not_a_ghost_collider() {
        let mut setup = scenario(CASE_TICK_PERFECT);
        setup.game.enqueue(setup.player_id, setup.command());
        let mut acquired_at = None;
        let mut target_removed_at = None;
        let mut rear_slowed_at = None;
        while setup.game.tick_count() < 13_700 {
            setup.game.tick();
            let tick = setup.game.tick_count();
            let lead = setup.game.state.entities.get(LEAD_TANK).expect("lead Tank");
            if acquired_at.is_none() && lead.target_id() == Some(TARGET_MACHINE_GUNNER) {
                acquired_at = Some(tick);
            }
            if target_removed_at.is_none()
                && !setup.game.state.entities.contains(TARGET_MACHINE_GUNNER)
            {
                target_removed_at = Some(tick);
            }
            let rear = setup.game.state.entities.get(REAR_TANK).expect("rear Tank");
            if rear_slowed_at.is_none()
                && rear.movement.as_ref().is_some_and(|movement| {
                    movement
                        .last_move_delta
                        .0
                        .det_hypot(movement.last_move_delta.1)
                        < 1.0
                })
            {
                rear_slowed_at = Some(tick);
            }
        }
        assert_eq!(acquired_at, Some(13_543));
        let slowed = rear_slowed_at.expect("rear Tank should slow for the stopped lead Tank");
        let removed = target_removed_at.expect("lead Tank should kill the machine gunner");
        assert!(
            13_543 < slowed && slowed < removed,
            "rear Tank should slow while the lead Tank is engaging the machine gunner"
        );

        assert!(setup.game.state.entities.contains(COMMAND_CAR));
        assert!(!setup.game.state.entities.contains(219));
        assert!(!setup.game.state.entities.contains(250));
    }

    fn scenario(case: &str) -> DevScenarioSetup {
        Game::new_replay_281_tank_gap_scenario(Some(case), EntityKind::Tank, 5, 0)
            .expect("replay-281 scenario")
    }

    fn positions_after(case: &str, ticks: usize) -> (f32, f32) {
        let mut setup = scenario(case);
        setup.game.enqueue(setup.player_id, setup.command());
        for _ in 0..ticks {
            setup.game.tick();
        }
        let lead = setup.game.state.entities.get(LEAD_TANK).expect("lead Tank");
        let rear = setup.game.state.entities.get(REAR_TANK).expect("rear Tank");
        (lead.pos_x(), rear.pos_x())
    }
}
