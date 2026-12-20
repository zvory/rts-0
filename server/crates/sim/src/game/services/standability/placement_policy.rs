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
