//! Replayable orders for the two central armies. The schedule is a pure function of
//! simulation time and live ids, so seeking needs no extra timers or cached casters.
use super::{deterministic_request_id, LabScenarioAction, LabScenarioCommand};
use crate::protocol::Command;
use crate::tools::hellhole_spec::{CENTER, LEG_TICKS, TILE};
use rts_rules::faction::AbilityKind;
use rts_sim::game::entity::EntityKind;
use rts_sim::game::lab::LabCommandOptions;
use rts_sim::game::Game;

pub(super) fn orders(game: &Game, tick: u32, actions: &mut Vec<LabScenarioAction>) {
    use AbilityKind::{Barrage, Breakthrough, MortarFire, ScoutPlane, Smoke};
    use EntityKind::{CommandCar, MortarTeam, RocketLauncher, ScoutCar};

    let phase = tick % LEG_TICKS;
    // Reserve half the battery for manual fire before the first automatic aim can
    // commit. Leave the others free to acquire targets and issue tentative warnings.
    let (carrier, ability, slot, offset) = match phase {
        5 => (MortarTeam, MortarFire, 0, 0.0),
        32 | 52 => (CommandCar, ScoutPlane, (phase - 32) / 20, 3.0),
        65 => (RocketLauncher, Barrage, 0, -2.0),
        104 => (RocketLauncher, Barrage, 1, 2.0),
        350 => (RocketLauncher, Barrage, 2, -1.0),
        625 => (RocketLauncher, Barrage, 3, 1.0),
        _ if phase % 210 == 92 => (MortarTeam, MortarFire, 0, -3.0),
        _ if phase % 210 == 122 => (MortarTeam, MortarFire, 1, 3.0),
        _ if phase % 210 == 152 => (MortarTeam, MortarFire, 2, -1.0),
        _ if phase % 210 == 182 => (MortarTeam, MortarFire, 3, 1.0),
        _ if phase % 120 == 58 => (MortarTeam, Smoke, phase / 120, -2.0),
        _ if phase % 120 == 99 => (ScoutCar, Smoke, phase / 120, 2.0),
        _ if phase % 180 == 72 => (CommandCar, Breakthrough, phase / 180, 0.0),
        _ => return,
    };
    for player_id in [1, 2] {
        let Ok(roster) = game.lab_owned_units(player_id) else {
            continue;
        };
        let mut ids: Vec<_> = roster
            .into_iter()
            .filter_map(|(id, kind)| (kind == carrier).then_some(id))
            .collect();
        ids.sort_unstable();
        let Some(&id) = ids.get(slot as usize) else {
            continue;
        };
        let command = if phase == 5 {
            ids.truncate(4);
            Command::SetAutocast {
                ability: ability.stable_id().to_owned(),
                units: ids,
                enabled: false,
            }
        } else {
            let side = if player_id == 1 { 1.0 } else { -1.0 };
            let targeted = ability != Breakthrough;
            Command::UseAbility {
                ability: ability.stable_id().to_owned(),
                units: vec![id],
                target_id: None,
                x: targeted.then_some(CENTER.0 + side * TILE),
                y: targeted.then_some(CENTER.1 + side * offset * TILE),
                queued: false,
            }
        };
        actions.push(LabScenarioAction::Command(LabScenarioCommand {
            request_id: deterministic_request_id(0x41, tick, player_id),
            player_id,
            command,
            options: LabCommandOptions {
                ignore_command_limits: true,
            },
        }));
    }
}
