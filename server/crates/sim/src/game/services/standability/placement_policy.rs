use crate::game::entity::EntityKind;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum BuildPlacementPolicy {
    AllGround,
    GroundField,
    VehicleBodyOnly,
    Extractor {
        resource: EntityKind,
        building: EntityKind,
    },
}

pub(super) fn build_placement_policy(building: EntityKind) -> BuildPlacementPolicy {
    if let Some(resource) = building.extracted_resource_kind() {
        return BuildPlacementPolicy::Extractor { resource, building };
    }
    match building {
        EntityKind::HealingSeal => BuildPlacementPolicy::GroundField,
        EntityKind::TankTrap | EntityKind::BarbedWire => BuildPlacementPolicy::VehicleBodyOnly,
        _ => BuildPlacementPolicy::AllGround,
    }
}
