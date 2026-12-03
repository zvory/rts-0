use crate::sdk::actions::AiActionRequest;
use rts_sim::game::command::SimCommand;

pub(crate) fn emit_request(request: AiActionRequest) -> SimCommand {
    match request {
        AiActionRequest::FormationMove {
            units,
            points,
            attack_move,
            queued,
        } => SimCommand::FormationMove {
            units,
            points,
            attack_move,
            queued,
        },
        AiActionRequest::Move {
            units,
            x,
            y,
            queued,
        } => SimCommand::Move {
            units,
            x,
            y,
            queued,
        },
        AiActionRequest::AttackMove {
            units,
            x,
            y,
            queued,
        } => SimCommand::AttackMove {
            units,
            x,
            y,
            queued,
        },
        AiActionRequest::Attack {
            units,
            target,
            queued,
        } => SimCommand::Attack {
            units,
            target,
            queued,
        },
        AiActionRequest::ClearObstacleArea {
            units,
            target,
            queued,
        } => SimCommand::ClearObstacleArea {
            units,
            target,
            queued,
        },
        AiActionRequest::Gather {
            units,
            node,
            queued,
        } => SimCommand::Gather {
            units,
            node,
            queued,
        },
        AiActionRequest::Build {
            units,
            building,
            tile_x,
            tile_y,
            queued,
        } => SimCommand::Build {
            units,
            building,
            tile_x,
            tile_y,
            queued,
        },
        AiActionRequest::Train { building, unit } => SimCommand::Train { building, unit },
        AiActionRequest::SetRally {
            building,
            x,
            y,
            kind,
            queued,
        } => SimCommand::SetRally {
            points: Vec::new(),
            building,
            x,
            y,
            kind,
            queued,
        },
        AiActionRequest::AdjustProductionRepeat {
            buildings,
            unit,
            delta,
        } => SimCommand::AdjustProductionRepeat {
            buildings,
            unit,
            delta,
        },
        AiActionRequest::Research { building, upgrade } => {
            SimCommand::Research { building, upgrade }
        }
        AiActionRequest::HoldPosition { units, queued } => {
            SimCommand::HoldPosition { units, queued }
        }
        AiActionRequest::PointTanks {
            units,
            x,
            y,
            queued,
        } => SimCommand::PointTanks {
            units,
            x,
            y,
            queued,
        },
        AiActionRequest::SetupAntiTankGuns {
            units,
            x,
            y,
            queued,
        } => SimCommand::SetupAntiTankGuns {
            units,
            x,
            y,
            queued,
        },
        AiActionRequest::UseAbility {
            units,
            ability,
            target_id,
            x,
            y,
            queued,
        } => SimCommand::UseAbility {
            target_id,
            units,
            ability,
            x,
            y,
            queued,
        },
        AiActionRequest::VectorField {
            units,
            x,
            y,
            direction_x,
            direction_y,
        } => SimCommand::VectorField {
            units,
            x,
            y,
            direction_x,
            direction_y,
        },
    }
}
