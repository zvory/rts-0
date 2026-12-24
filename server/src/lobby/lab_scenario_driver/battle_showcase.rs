//! One opening salvo for the paired Classic checkpoints. IDs refer to the
//! original crews so deleting a launcher never transfers its order to a new one.
use super::{deterministic_request_id, LabScenarioAction, LabScenarioCommand, ScheduledAction};
use crate::protocol::Command;
use rts_rules::faction::AbilityKind;
use rts_sim::game::lab::LabCommandOptions;

const START: u32 = 258;

pub(super) fn schedule() -> Vec<ScheduledAction> {
    use AbilityKind::{Barrage, MortarFire};
    [
        (14, 1, 222, Barrage, 1800.0, 1004.0),
        (14, 2, 234, Barrage, 1528.0, 980.0),
        (35, 1, 219, MortarFire, 1772.0, 864.0),
        (35, 2, 233, MortarFire, 1556.0, 883.2),
        (61, 1, 221, MortarFire, 1772.0, 1100.8),
        (61, 2, 231, MortarFire, 1556.0, 1120.0),
    ]
    .into_iter()
    .map(|(offset, player_id, id, ability, x, y)| {
        let tick = START + offset;
        ScheduledAction {
            tick,
            action: LabScenarioAction::Command(LabScenarioCommand {
                request_id: deterministic_request_id(0x42, tick, player_id),
                player_id,
                command: Command::UseAbility {
                    ability: ability.stable_id().to_owned(),
                    units: vec![id],
                    target_id: None,
                    x: Some(x),
                    y: Some(y),
                    queued: false,
                },
                options: LabCommandOptions {
                    ignore_command_limits: true,
                },
            }),
        }
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use super::START;
    use crate::lobby::lab_scenario_driver::{lab_scenario_driver_for, LabScenarioAction};

    #[test]
    fn battle_showcase_pair_restores_the_same_front_and_fires_once() {
        let mut opening = None;
        for (id, night) in [
            ("battle-showcase-day", false),
            ("battle-showcase-night", true),
        ] {
            let mut game = crate::lab_scenarios::load_lab_scenario_by_id(id)
                .unwrap()
                .build_game()
                .unwrap();
            let mut driver = lab_scenario_driver_for(id).unwrap();
            assert_eq!(game.tick_count(), START);
            assert!(game.lab_god_mode_players().is_empty());
            let start = game.start_payload();
            assert_eq!(start.map.night, night);
            assert_eq!(start.players[0].color, "#009e73");
            assert_eq!(start.players[1].color, "#d55e00");
            let snapshot = game.snapshot_full_for(1);
            for owner in [1, 2] {
                let army: Vec<_> = snapshot
                    .entities
                    .iter()
                    // Exclude the Classic starting squads stationed at the two bases.
                    .filter(|e| {
                        e.owner == owner
                            && (e.x - 1664.0).abs() < 540.0
                            && (e.y - 992.0).abs() < 360.0
                    })
                    .collect();
                let direction = if owner == 1 { 1.0 } else { -1.0 };
                assert_eq!(
                    army.iter()
                        .filter(|e| e.kind == "tank"
                            && e.facing.is_some_and(|a| a.cos() * direction > 0.99))
                        .count(),
                    4
                );
                let beams: Vec<_> = army
                    .iter()
                    .filter(|e| e.kind == "scout_car")
                    .filter_map(|e| e.facing.map(f32::sin))
                    .collect();
                assert_eq!(beams.len(), 2);
                assert!(beams[0] * beams[1] < 0.0);
                assert_eq!(
                    army.iter()
                        .filter(|e| e.occupied_trench_id.is_some())
                        .count(),
                    20
                );
                assert_eq!(
                    army.iter()
                        .filter(|e| e.kind == "panzerfaust" && e.state == "move")
                        .count(),
                    8
                );
                assert_eq!(
                    army.iter()
                        .filter(|e| e.kind == "anti_tank_gun"
                            && e.setup_state.as_deref() == Some("deployed")
                            && snapshot
                                .entities
                                .iter()
                                .any(|target| Some(target.id) == e.target_id
                                    && target.kind == "tank"
                                    && target.owner != owner))
                        .count(),
                    3
                );
            }
            if let Some(previous) = &opening {
                assert!(previous == &snapshot.entities, "opening formations differ");
            }
            opening = Some(snapshot.entities);
            for offset in 0..70 {
                let actions = driver.actions_for_tick(&game);
                assert_eq!(
                    actions.len(),
                    if matches!(offset, 14 | 35 | 61) { 2 } else { 0 }
                );
                for action in actions {
                    let LabScenarioAction::Command(order) = action else {
                        panic!("unexpected setup change")
                    };
                    game.issue_lab_command_as(order.player_id, order.command, order.options)
                        .unwrap();
                }
                game.tick();
                if offset == 17 {
                    assert_eq!(
                        game.snapshot_full_for(1)
                            .entities
                            .iter()
                            .filter(|e| e.kind == "rocket_launcher"
                                && e.rocket_rack_count.is_some_and(|count| count < 18))
                            .count(),
                        2
                    );
                }
            }
        }
    }
}
