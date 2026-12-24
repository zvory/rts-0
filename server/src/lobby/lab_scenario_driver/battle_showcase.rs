//! Scripted scout flanks and opening salvo for the paired Classic checkpoints.
//! Only the saved vehicles and crews receive orders, even after Lab edits.
use super::{deterministic_request_id, LabScenarioAction, LabScenarioCommand, ScheduledAction};
use crate::protocol::Command;
use rts_rules::faction::AbilityKind;
use rts_sim::game::lab::LabCommandOptions;

const START: u32 = 258;

// World pixels for green's northern approach. Orange rotates these paths
// 180 degrees around the center of the battle at (1664, 992).
const LEAD: [(f32, f32); 7] = [
    (1900.0, 665.0),
    (2020.0, 722.0),
    (2100.0, 828.0),
    (2112.0, 1100.0),
    (2060.0, 1260.0),
    (1910.0, 1360.0),
    (1430.0, 1400.0),
];
const WING: [(f32, f32); 7] = [
    (1920.0, 603.0),
    (2070.0, 701.0),
    (2150.0, 829.0),
    (2150.0, 1140.0),
    (2100.0, 1310.0),
    (1980.0, 1500.0),
    (1430.0, 1510.0),
];

pub(super) fn schedule() -> Vec<ScheduledAction> {
    let mut actions = Vec::new();
    // Four moves per car fill the driver's 16-action budget. Append the
    // remaining legs one tick later, well before the first turn.
    for (player_id, id, path) in [
        (1, 218, LEAD),
        (1, 220, WING),
        (2, 230, LEAD),
        (2, 232, WING),
    ] {
        for (leg, (x, y)) in (0u32..).zip(path) {
            let tick = START + u32::from(leg >= 4);
            let (x, y) = if player_id == 1 {
                (x, y)
            } else {
                (3328.0 - x, 1984.0 - y)
            };
            actions.push(ScheduledAction {
                tick,
                action: LabScenarioAction::Command(LabScenarioCommand {
                    request_id: deterministic_request_id(0x5300 + leg, tick, id),
                    player_id,
                    command: Command::Move {
                        units: vec![id],
                        x,
                        y,
                        queued: leg != 0,
                    },
                    options: LabCommandOptions {
                        ignore_command_limits: true,
                    },
                }),
            });
        }
    }
    actions.extend(opening_salvo());
    actions
}

fn opening_salvo() -> impl Iterator<Item = ScheduledAction> {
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
}

#[cfg(test)]
mod tests {
    use super::START;
    use crate::lobby::lab_scenario_driver::{lab_scenario_driver_for, LabScenarioAction};

    #[test]
    fn battle_showcase_pair_restores_the_same_front_and_runs_the_raid() {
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
            for (id, kind, owner) in [
                (218, "scout_car", 1),
                (220, "scout_car", 1),
                (230, "scout_car", 2),
                (232, "scout_car", 2),
                (219, "mortar_team", 1),
                (221, "mortar_team", 1),
                (231, "mortar_team", 2),
                (233, "mortar_team", 2),
                (222, "rocket_launcher", 1),
                (234, "rocket_launcher", 2),
            ] {
                let entity = snapshot
                    .entities
                    .iter()
                    .find(|entity| entity.id == id)
                    .unwrap_or_else(|| panic!("missing scripted entity {id}"));
                assert_eq!(entity.kind, kind, "scripted entity {id} has wrong kind");
                assert_eq!(entity.owner, owner, "scripted entity {id} has wrong owner");
            }
            for owner in [1, 2] {
                let army: Vec<_> = snapshot
                    .entities
                    .iter()
                    // Exclude the Classic starting squads stationed at the two bases.
                    .filter(|e| {
                        e.owner == owner
                            && (e.x - 1664.0).abs() < 540.0
                            && (e.y - 992.0).abs() < 510.0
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
                let scouts: Vec<_> = army.iter().filter(|e| e.kind == "scout_car").collect();
                assert_eq!(scouts.len(), 2);
                for scout in scouts {
                    assert!((992.0 - scout.y) * direction > 450.0);
                    let heading = scout.facing.unwrap();
                    assert!(heading.cos() * direction > 0.7 && heading.sin() * direction > 0.3);
                }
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
            for offset in 0..420 {
                let actions = driver.actions_for_tick(&game);
                assert_eq!(
                    actions.len(),
                    match offset {
                        0 => 16,
                        1 => 12,
                        14 | 35 | 61 => 2,
                        _ => 0,
                    }
                );
                for action in actions {
                    let LabScenarioAction::Command(order) = action else {
                        panic!("unexpected setup change")
                    };
                    game.issue_lab_command_as(order.player_id, order.command, order.options)
                        .unwrap();
                }
                game.tick();
                if offset == 299 {
                    let raid = game.snapshot_full_for(1);
                    for (owner, truck_id) in [(1, 234), (2, 222)] {
                        let truck = raid.entities.iter().find(|e| e.id == truck_id).unwrap();
                        assert!(
                            truck.hp < truck.max_hp,
                            "the rocket truck should be taking fire"
                        );
                        assert_eq!(
                            raid.entities
                                .iter()
                                .filter(|e| e.owner == owner
                                    && e.kind == "scout_car"
                                    && e.target_id == Some(truck_id)
                                    && e.state == "move")
                                .count(),
                            2
                        );
                    }
                }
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
            let end = game.snapshot_full_for(1);
            assert!(end
                .entities
                .iter()
                .all(|e| !matches!(e.kind.as_str(), "anti_tank_gun" | "rocket_launcher")));
        }
    }
}
