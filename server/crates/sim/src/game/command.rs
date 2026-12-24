//! Internal gameplay commands.
//!
//! Wire commands are decoded in `protocol.rs` and translated into this domain shape at the
//! networking/replay boundary. Simulation services consume `SimCommand` so they can work with
//! typed entity kinds instead of JSON-facing strings.
use crate::game::ability::AbilityKind;
use crate::game::entity::{EntityKind, RallyKind};
use crate::game::upgrade::UpgradeKind;
use crate::protocol;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum SimCommand {
    Move {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    FormationMove {
        units: Vec<u32>,
        points: Vec<(f32, f32)>,
        attack_move: bool,
        queued: bool,
    },
    AttackMove {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    ClearObstacleArea {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    Attack {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    AttackTankTrapCluster {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    Repair {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    Deconstruct {
        units: Vec<u32>,
        target: u32,
        queued: bool,
    },
    SetupAntiTankGuns {
        units: Vec<u32>,
        x: f32,
        y: f32,
        queued: bool,
    },
    TearDownAntiTankGuns {
        units: Vec<u32>,
    },
    UseAbility {
        #[serde(default)]
        target_id: Option<u32>,
        ability: AbilityKind,
        units: Vec<u32>,
        x: Option<f32>,
        y: Option<f32>,
        queued: bool,
    },
    VectorField {
        units: Vec<u32>,
        x: f32,
        y: f32,
        direction_x: f32,
        direction_y: f32,
    },
    ArtilleryFire {
        units: Vec<u32>,
        x: f32,
        y: f32,
        radius_tiles: f32,
        queued: bool,
    },
    RecastAbility {
        ability: AbilityKind,
        units: Vec<u32>,
        target_object_id: Option<u32>,
        queued: bool,
    },
    SetAutoRepair {
        units: Vec<u32>,
        enabled: bool,
    },
    SetAutocast {
        ability: AbilityKind,
        units: Vec<u32>,
        enabled: bool,
    },
    Gather {
        units: Vec<u32>,
        node: u32,
        queued: bool,
    },
    Build {
        units: Vec<u32>,
        building: EntityKind,
        tile_x: u32,
        tile_y: u32,
        queued: bool,
    },
    Train {
        building: u32,
        unit: EntityKind,
    },
    AdjustProductionRepeat {
        buildings: Vec<u32>,
        unit: EntityKind,
        delta: i8,
    },
    SetAutoBuildSettings {
        paused: bool,
        reserve_steel: u32,
        reserve_oil: u32,
    },
    Research {
        building: u32,
        upgrade: UpgradeKind,
    },
    Cancel {
        building: u32,
        #[serde(default)]
        construction: bool,
    },
    PointTanks {
        units: Vec<u32>,
        x: f32,
        y: f32,
        #[serde(default)]
        queued: bool,
    },
    Stop {
        units: Vec<u32>,
    },
    HoldPosition {
        units: Vec<u32>,
        queued: bool,
    },
    SetRally {
        #[serde(default)]
        points: Vec<(f32, f32)>,
        building: u32,
        x: f32,
        y: f32,
        kind: RallyKind,
        queued: bool,
    },
    Rejected {
        reason: CommandRejection,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CommandRejection {
    Building,
    Unit,
    Upgrade,
    Ability,
}

impl CommandRejection {
    pub(crate) fn notice_message(self) -> &'static str {
        match self {
            CommandRejection::Building => "Unknown building",
            CommandRejection::Unit => "Unknown unit",
            CommandRejection::Upgrade => "Unknown upgrade",
            CommandRejection::Ability => "Unknown ability",
        }
    }
}

impl SimCommand {
    pub fn from_protocol(command: protocol::Command) -> Self {
        match command {
            protocol::Command::Move {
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
            protocol::Command::FormationMove {
                units,
                points,
                attack_move,
                queued,
            } => SimCommand::FormationMove {
                units,
                points: points.into_iter().map(|point| (point.x, point.y)).collect(),
                attack_move,
                queued,
            },
            protocol::Command::AttackMove {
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
            protocol::Command::ClearObstacleArea {
                units,
                target,
                queued,
            } => SimCommand::ClearObstacleArea {
                units,
                target,
                queued,
            },
            protocol::Command::Attack {
                units,
                target,
                tank_trap_cluster,
                queued,
            } => {
                if tank_trap_cluster {
                    SimCommand::AttackTankTrapCluster {
                        units,
                        target,
                        queued,
                    }
                } else {
                    SimCommand::Attack {
                        units,
                        target,
                        queued,
                    }
                }
            }
            protocol::Command::Repair {
                units,
                target,
                queued,
            } => SimCommand::Repair {
                units,
                target,
                queued,
            },
            protocol::Command::Deconstruct {
                units,
                target,
                queued,
            } => SimCommand::Deconstruct {
                units,
                target,
                queued,
            },
            protocol::Command::SetupAntiTankGuns {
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
            protocol::Command::TearDownAntiTankGuns { units } => {
                SimCommand::TearDownAntiTankGuns { units }
            }
            protocol::Command::Charge { units } => SimCommand::UseAbility {
                target_id: None,
                ability: AbilityKind::Charge,
                units,
                x: None,
                y: None,
                queued: false,
            },
            protocol::Command::UseAbility {
                target_id,
                ability,
                units,
                x,
                y,
                queued,
            } => match ability.parse::<AbilityKind>() {
                Ok(ability) => SimCommand::UseAbility {
                    target_id,
                    ability,
                    units,
                    x,
                    y,
                    queued,
                },
                Err(_) => SimCommand::Rejected {
                    reason: CommandRejection::Ability,
                },
            },
            protocol::Command::VectorField {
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
            protocol::Command::ArtilleryFire {
                units,
                x,
                y,
                radius_tiles,
                queued,
            } => SimCommand::ArtilleryFire {
                units,
                x,
                y,
                radius_tiles,
                queued,
            },
            protocol::Command::RecastAbility {
                ability,
                units,
                target_object_id,
                queued,
            } => match ability.parse::<AbilityKind>() {
                Ok(ability) => SimCommand::RecastAbility {
                    ability,
                    units,
                    target_object_id,
                    queued,
                },
                Err(_) => SimCommand::Rejected {
                    reason: CommandRejection::Ability,
                },
            },
            protocol::Command::SetAutocast {
                ability,
                units,
                enabled,
            } if ability == "repair" => SimCommand::SetAutoRepair { units, enabled },
            protocol::Command::SetAutocast {
                ability,
                units,
                enabled,
            } => match ability.parse::<AbilityKind>() {
                Ok(ability) => SimCommand::SetAutocast {
                    ability,
                    units,
                    enabled,
                },
                Err(_) => SimCommand::Rejected {
                    reason: CommandRejection::Ability,
                },
            },
            protocol::Command::Gather {
                units,
                node,
                queued,
            } => SimCommand::Gather {
                units,
                node,
                queued,
            },
            protocol::Command::Build {
                units,
                building,
                tile_x,
                tile_y,
                queued,
            } => match building.parse::<EntityKind>() {
                Ok(building) if building.is_building() => SimCommand::Build {
                    units,
                    building,
                    tile_x,
                    tile_y,
                    queued,
                },
                _ => SimCommand::Rejected {
                    reason: CommandRejection::Building,
                },
            },
            protocol::Command::Train { building, unit } => match unit.parse::<EntityKind>() {
                Ok(unit)
                    if unit.is_unit()
                        || unit.is_resource_extractor()
                        || unit == EntityKind::ObservationPost =>
                {
                    SimCommand::Train { building, unit }
                }
                _ => SimCommand::Rejected {
                    reason: CommandRejection::Unit,
                },
            },
            protocol::Command::AdjustProductionRepeat {
                buildings,
                unit,
                delta,
            } => match unit.parse::<EntityKind>() {
                Ok(unit) if unit.is_unit() || unit.is_resource_extractor() => {
                    SimCommand::AdjustProductionRepeat {
                        buildings,
                        unit,
                        delta,
                    }
                }
                _ => SimCommand::Rejected {
                    reason: CommandRejection::Unit,
                },
            },
            protocol::Command::SetAutoBuildSettings {
                paused,
                reserve_steel,
                reserve_oil,
            } => SimCommand::SetAutoBuildSettings {
                paused,
                reserve_steel,
                reserve_oil,
            },
            protocol::Command::Research { building, upgrade } => {
                match upgrade.parse::<UpgradeKind>() {
                    Ok(upgrade) => SimCommand::Research { building, upgrade },
                    _ => SimCommand::Rejected {
                        reason: CommandRejection::Upgrade,
                    },
                }
            }
            protocol::Command::Cancel {
                building,
                construction,
            } => SimCommand::Cancel {
                building,
                construction,
            },
            protocol::Command::PointTanks {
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
            protocol::Command::Stop { units } => SimCommand::Stop { units },
            protocol::Command::HoldPosition { units, queued } => {
                SimCommand::HoldPosition { units, queued }
            }
            protocol::Command::SetRally {
                points,
                building,
                x,
                y,
                kind,
                queued,
            } => match RallyKind::from_protocol_str(kind.as_deref()) {
                Some(kind) => SimCommand::SetRally {
                    points: points.into_iter().map(|p| (p.x, p.y)).collect(),
                    building,
                    x,
                    y,
                    kind,
                    queued,
                },
                None => SimCommand::Rejected {
                    reason: CommandRejection::Unit,
                },
            },
        }
    }

    pub fn to_protocol(&self) -> Option<protocol::Command> {
        Some(match self {
            SimCommand::Move {
                units,
                x,
                y,
                queued,
            } => protocol::Command::Move {
                units: units.clone(),
                x: *x,
                y: *y,
                queued: *queued,
            },
            SimCommand::FormationMove {
                units,
                points,
                attack_move,
                queued,
            } => protocol::Command::FormationMove {
                units: units.clone(),
                points: points
                    .iter()
                    .map(|&(x, y)| protocol::FormationPoint { x, y })
                    .collect(),
                attack_move: *attack_move,
                queued: *queued,
            },
            SimCommand::AttackMove {
                units,
                x,
                y,
                queued,
            } => protocol::Command::AttackMove {
                units: units.clone(),
                x: *x,
                y: *y,
                queued: *queued,
            },
            SimCommand::ClearObstacleArea {
                units,
                target,
                queued,
            } => protocol::Command::ClearObstacleArea {
                units: units.clone(),
                target: *target,
                queued: *queued,
            },
            SimCommand::Attack {
                units,
                target,
                queued,
            } => protocol::Command::Attack {
                units: units.clone(),
                target: *target,
                tank_trap_cluster: false,
                queued: *queued,
            },
            SimCommand::AttackTankTrapCluster {
                units,
                target,
                queued,
            } => protocol::Command::Attack {
                units: units.clone(),
                target: *target,
                tank_trap_cluster: true,
                queued: *queued,
            },
            SimCommand::Repair {
                units,
                target,
                queued,
            } => protocol::Command::Repair {
                units: units.clone(),
                target: *target,
                queued: *queued,
            },
            SimCommand::Deconstruct {
                units,
                target,
                queued,
            } => protocol::Command::Deconstruct {
                units: units.clone(),
                target: *target,
                queued: *queued,
            },
            SimCommand::SetupAntiTankGuns {
                units,
                x,
                y,
                queued,
            } => protocol::Command::SetupAntiTankGuns {
                units: units.clone(),
                x: *x,
                y: *y,
                queued: *queued,
            },
            SimCommand::TearDownAntiTankGuns { units } => protocol::Command::TearDownAntiTankGuns {
                units: units.clone(),
            },
            SimCommand::UseAbility {
                target_id,
                ability,
                units,
                x,
                y,
                queued,
            } => protocol::Command::UseAbility {
                target_id: *target_id,
                ability: ability.to_protocol_str().to_string(),
                units: units.clone(),
                x: *x,
                y: *y,
                queued: *queued,
            },
            SimCommand::VectorField {
                units,
                x,
                y,
                direction_x,
                direction_y,
            } => protocol::Command::VectorField {
                units: units.clone(),
                x: *x,
                y: *y,
                direction_x: *direction_x,
                direction_y: *direction_y,
            },
            SimCommand::ArtilleryFire {
                units,
                x,
                y,
                radius_tiles,
                queued,
            } => protocol::Command::ArtilleryFire {
                units: units.clone(),
                x: *x,
                y: *y,
                radius_tiles: *radius_tiles,
                queued: *queued,
            },
            SimCommand::RecastAbility {
                ability,
                units,
                target_object_id,
                queued,
            } => protocol::Command::RecastAbility {
                ability: ability.to_protocol_str().to_string(),
                units: units.clone(),
                target_object_id: *target_object_id,
                queued: *queued,
            },
            SimCommand::SetAutoRepair { units, enabled } => protocol::Command::SetAutocast {
                ability: "repair".into(),
                units: units.clone(),
                enabled: *enabled,
            },
            SimCommand::SetAutocast {
                ability,
                units,
                enabled,
            } => protocol::Command::SetAutocast {
                ability: ability.to_protocol_str().to_string(),
                units: units.clone(),
                enabled: *enabled,
            },
            SimCommand::Gather {
                units,
                node,
                queued,
            } => protocol::Command::Gather {
                units: units.clone(),
                node: *node,
                queued: *queued,
            },
            SimCommand::Build {
                units,
                building,
                tile_x,
                tile_y,
                queued,
            } => protocol::Command::Build {
                units: units.clone(),
                building: protocol::kind_to_wire(*building).to_string(),
                tile_x: *tile_x,
                tile_y: *tile_y,
                queued: *queued,
            },
            SimCommand::Train { building, unit } => protocol::Command::Train {
                building: *building,
                unit: protocol::kind_to_wire(*unit).to_string(),
            },
            SimCommand::AdjustProductionRepeat {
                buildings,
                unit,
                delta,
            } => protocol::Command::AdjustProductionRepeat {
                buildings: buildings.clone(),
                unit: protocol::kind_to_wire(*unit).to_string(),
                delta: *delta,
            },
            SimCommand::SetAutoBuildSettings {
                paused,
                reserve_steel,
                reserve_oil,
            } => protocol::Command::SetAutoBuildSettings {
                paused: *paused,
                reserve_steel: *reserve_steel,
                reserve_oil: *reserve_oil,
            },
            SimCommand::Research { building, upgrade } => protocol::Command::Research {
                building: *building,
                upgrade: upgrade.to_protocol_str().to_string(),
            },
            SimCommand::Cancel {
                building,
                construction,
            } => protocol::Command::Cancel {
                building: *building,
                construction: *construction,
            },
            SimCommand::PointTanks {
                units,
                x,
                y,
                queued,
            } => protocol::Command::PointTanks {
                units: units.clone(),
                x: *x,
                y: *y,
                queued: *queued,
            },
            SimCommand::Stop { units } => protocol::Command::Stop {
                units: units.clone(),
            },
            SimCommand::HoldPosition { units, queued } => protocol::Command::HoldPosition {
                units: units.clone(),
                queued: *queued,
            },
            SimCommand::SetRally {
                points,
                building,
                x,
                y,
                kind,
                queued,
            } => protocol::Command::SetRally {
                points: points
                    .iter()
                    .map(|&(x, y)| protocol::FormationPoint { x, y })
                    .collect(),
                building: *building,
                x: *x,
                y: *y,
                kind: Some(kind.to_protocol_str().to_string()),
                queued: *queued,
            },
            SimCommand::Rejected { .. } => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::kinds;

    #[test]
    fn protocol_build_command_translates_kind() {
        let command = protocol::Command::Build {
            units: vec![7],
            building: kinds::BARRACKS.to_string(),
            tile_x: 4,
            tile_y: 8,
            queued: false,
        };

        assert_eq!(
            SimCommand::from_protocol(command),
            SimCommand::Build {
                units: vec![7],
                building: EntityKind::Barracks,
                tile_x: 4,
                tile_y: 8,
                queued: false,
            }
        );
    }

    #[test]
    fn protocol_build_command_requires_units() {
        let decoded = serde_json::from_str::<protocol::Command>(
            r#"{"c":"build","worker":7,"building":"barracks","tileX":4,"tileY":8}"#,
        );

        assert!(
            decoded.is_err(),
            "build commands must use the current units[] payload"
        );
    }

    #[test]
    fn protocol_queued_flag_defaults_false_and_round_trips_when_true() {
        let decoded: protocol::Command =
            serde_json::from_str(r#"{"c":"move","units":[1],"x":10.0,"y":20.0}"#)
                .expect("omitted queued flag should deserialize");
        assert_eq!(
            SimCommand::from_protocol(decoded),
            SimCommand::Move {
                units: vec![1],
                x: 10.0,
                y: 20.0,
                queued: false,
            }
        );

        let command = protocol::Command::Move {
            units: vec![1],
            x: 10.0,
            y: 20.0,
            queued: true,
        };
        let encoded = serde_json::to_string(&command).expect("queued command should serialize");
        assert!(
            encoded.contains(r#""queued":true"#),
            "serialized command log entry should preserve queued=true"
        );
        assert_eq!(
            SimCommand::from_protocol(command),
            SimCommand::Move {
                units: vec![1],
                x: 10.0,
                y: 20.0,
                queued: true,
            }
        );
    }

    #[test]
    fn protocol_rally_round_trips() {
        let command: protocol::Command = serde_json::from_str(
            r#"{"c":"setRally","building":3,"x":10.0,"y":20.0,"kind":"move"}"#,
        )
        .expect("rally should deserialize");
        assert_eq!(
            SimCommand::from_protocol(command),
            SimCommand::SetRally {
                points: Vec::new(),
                building: 3,
                x: 10.0,
                y: 20.0,
                kind: RallyKind::Move,
                queued: false,
            }
        );

        let command = SimCommand::SetRally {
            points: vec![(10.0, 20.0), (200.0, 400.0)],
            building: 3,
            x: 10.0,
            y: 20.0,
            kind: RallyKind::Move,
            queued: false,
        };
        let protocol = command.to_protocol().expect("rally should encode");
        let encoded = serde_json::to_string(&protocol).expect("rally should serialize");
        assert!(!encoded.contains(r#""node""#));
        assert_eq!(SimCommand::from_protocol(protocol), command);
    }

    #[test]
    fn protocol_unknown_train_unit_becomes_rejected_command() {
        let command = protocol::Command::Train {
            building: 3,
            unit: "made_up".to_string(),
        };

        assert_eq!(
            SimCommand::from_protocol(command),
            SimCommand::Rejected {
                reason: CommandRejection::Unit,
            }
        );
    }

    #[test]
    fn protocol_anti_tank_gun_setup_commands_round_trip() {
        let setup = protocol::Command::SetupAntiTankGuns {
            units: vec![3, 5],
            x: 100.0,
            y: 200.0,
            queued: true,
        };
        assert_eq!(
            SimCommand::from_protocol(setup.clone()),
            SimCommand::SetupAntiTankGuns {
                units: vec![3, 5],
                x: 100.0,
                y: 200.0,
                queued: true,
            }
        );
        assert_eq!(
            SimCommand::from_protocol(setup.clone()).to_protocol(),
            Some(setup)
        );

        let teardown = protocol::Command::TearDownAntiTankGuns { units: vec![7] };
        assert_eq!(
            SimCommand::from_protocol(teardown.clone()),
            SimCommand::TearDownAntiTankGuns { units: vec![7] }
        );
        assert_eq!(
            SimCommand::from_protocol(teardown.clone()).to_protocol(),
            Some(teardown)
        );
    }

    #[test]
    fn protocol_deconstruct_command_round_trips() {
        let command = protocol::Command::Deconstruct {
            units: vec![3, 5],
            target: 77,
            queued: true,
        };

        assert_eq!(
            SimCommand::from_protocol(command.clone()),
            SimCommand::Deconstruct {
                units: vec![3, 5],
                target: 77,
                queued: true,
            }
        );
        assert_eq!(
            SimCommand::from_protocol(command.clone()).to_protocol(),
            Some(command)
        );
    }

    #[test]
    fn protocol_use_ability_command_round_trips() {
        let command = protocol::Command::UseAbility {
            target_id: None,
            ability: protocol::abilities::SMOKE.to_string(),
            units: vec![10, 11],
            x: Some(320.0),
            y: Some(384.0),
            queued: true,
        };

        assert_eq!(
            SimCommand::from_protocol(command.clone()),
            SimCommand::UseAbility {
                target_id: None,
                ability: AbilityKind::Smoke,
                units: vec![10, 11],
                x: Some(320.0),
                y: Some(384.0),
                queued: true,
            }
        );
        assert_eq!(
            SimCommand::from_protocol(command.clone()).to_protocol(),
            Some(command)
        );
    }

    #[test]
    fn blanket_fire_protocol_command_round_trips() {
        let command = protocol::Command::UseAbility {
            target_id: None,
            ability: protocol::abilities::BLANKET_FIRE.to_string(),
            units: vec![10],
            x: Some(704.0),
            y: Some(768.0),
            queued: true,
        };

        assert_eq!(
            SimCommand::from_protocol(command.clone()),
            SimCommand::UseAbility {
                target_id: None,
                ability: AbilityKind::BlanketFire,
                units: vec![10],
                x: Some(704.0),
                y: Some(768.0),
                queued: true,
            }
        );
        assert_eq!(
            SimCommand::from_protocol(command.clone()).to_protocol(),
            Some(command)
        );
    }

    #[test]
    fn protocol_recast_ability_command_round_trips() {
        let command = protocol::Command::RecastAbility {
            ability: protocol::abilities::EKAT_TELEPORT.to_string(),
            units: vec![21],
            target_object_id: Some(77),
            queued: false,
        };

        assert_eq!(
            SimCommand::from_protocol(command.clone()),
            SimCommand::RecastAbility {
                ability: AbilityKind::EkatTeleport,
                units: vec![21],
                target_object_id: Some(77),
                queued: false,
            }
        );
        assert_eq!(
            SimCommand::from_protocol(command.clone()).to_protocol(),
            Some(command)
        );
    }
}
