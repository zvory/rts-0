use super::*;

/// Check a future build against this worker's earlier build stages and completed structures.
pub(super) fn queued_build_requirement_met(
    research_met: bool,
    entities: &EntityStore,
    player: u32,
    worker: u32,
    faction_id: &str,
    building: EntityKind,
    replace_queued: bool,
) -> bool {
    if !research_met {
        return false;
    }
    let Some(entity) = entities.get(worker).filter(|e| e.owner == player) else {
        return false;
    };
    if !rules::economy::can_build_for_faction(faction_id, entity.kind, building) {
        return false;
    }
    let mut available = world_query::completed_building_kinds(entities, player);
    if let Order::Build(active) = entity.order() {
        available.push(active.intent.kind);
    }
    if !replace_queued {
        available.extend(
            entity
                .queued_orders()
                .iter()
                .filter_map(|order| match order {
                    OrderIntent::Build(build) => Some(build.kind),
                    _ => None,
                }),
        );
    }
    rules::economy::build_requirement_met_for_faction(faction_id, building, &available)
}
